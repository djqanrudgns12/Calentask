-- Phase 0A + Phase 1 동기화 P0/P1 안정화·병렬화·진행률 정밀화 마이그레이션
-- 주의: 2회 이상 재적용해도 안전(Idempotent)하며, 모든 SECURITY DEFINER RPC는 search_path='' 및 service_role 전용 권한을 유지한다.

-- 1) 작업 진행률 "변경 없음(unchanged)" 전용 카운터 분리 (BUG-23)
alter table public.calendar_sync_jobs
  add column if not exists unchanged integer not null default 0;

-- 2) rerun_requested 원자적 소비 RPC (BUG-18)
create or replace function public.sync_consume_rerun(
  p_conn uuid,
  p_owner uuid,
  p_gen bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  select exists (
    select 1
    from public.calendar_connections cc
    where cc.id = p_conn
      and cc.lock_owner = p_owner
      and cc.generation = p_gen
  ) into v_ok;

  if not coalesce(v_ok, false) then
    raise exception 'FENCED';
  end if;

  update public.calendar_connections
  set rerun_requested = false,
      updated_at = now()
  where id = p_conn
    and lock_owner = p_owner
    and generation = p_gen
    and rerun_requested = true;

  return found;
end $$;

revoke all on function public.sync_consume_rerun(uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.sync_consume_rerun(uuid, uuid, bigint) to service_role;

-- 3) Outbox claim 강화: RUNNING 중복 및 동일 배치 내 activity_id 중복 클레임 차단 (C6/병렬 안전)
create or replace function public.sync_claim_outbox(
  p_conn uuid,
  p_owner uuid,
  p_gen bigint,
  p_limit integer default 20,
  p_ignore_coalesce boolean default false
)
returns setof public.calendar_sync_outbox
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
  v_mirror_pending boolean := false;
begin
  select
    true,
    coalesce((cc.settings->'mirrorGate'->>'status') = 'pending', false)
    into v_ok, v_mirror_pending
  from public.calendar_connections cc
  where cc.id = p_conn
    and cc.lock_owner = p_owner
    and cc.generation = p_gen;

  if not coalesce(v_ok, false) then
    raise exception 'FENCED';
  end if;

  if v_mirror_pending then
    return;
  end if;

  perform private.calentask_recover_orphans(p_conn, p_owner, false);

  return query
  with locked as (
    select
      sub.id,
      sub.activity_id,
      (sub.job_id is not null) as has_job
    from public.calendar_sync_outbox sub
    where sub.connection_id = p_conn
      and sub.status = 'PENDING'
      and (p_ignore_coalesce or sub.available_at <= now())
      and not exists (
        select 1
        from public.calendar_sync_outbox r
        where r.connection_id = p_conn
          and r.activity_id = sub.activity_id
          and r.status = 'RUNNING'
      )
    order by (sub.job_id is not null) desc, sub.id asc
    limit greatest(coalesce(p_limit, 20), 1)
    for update of sub skip locked
  ),
  deduped as (
    select d.id
    from (
      select
        l.id,
        row_number() over (partition by l.activity_id order by l.has_job desc, l.id asc) as rn
      from locked l
    ) d
    where d.rn = 1
  )
  update public.calendar_sync_outbox o
  set
    status = 'RUNNING',
    locked_by = p_owner,
    locked_at = now(),
    updated_at = now()
  from deduped
  where o.id = deduped.id
  returning o.*;
end $$;

revoke all on function public.sync_claim_outbox(uuid, uuid, bigint, integer, boolean) from public, anon, authenticated;
grant execute on function public.sync_claim_outbox(uuid, uuid, bigint, integer, boolean) to service_role;

-- 4) 잡 적재 방어: IMPORT_ONLY / mirrorGatePending 중 push 잡 생성 차단 (BUG-07/S14)
create or replace function public.sync_enqueue_job(
  p_conn uuid,
  p_kind text,
  p_force boolean default false,
  p_activity_ids uuid[] default null,
  p_since timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn record;
  v_existing_id uuid;
  v_job_id uuid;
  v_total int := 0;
  v_mirror_pending boolean := false;
begin
  select * into v_conn from public.calendar_connections where id = p_conn for update;
  if not found then
    raise exception 'Connection not found';
  end if;

  v_mirror_pending := coalesce((v_conn.settings->'mirrorGate'->>'status') = 'pending', false);
  if p_kind <> 'SEED_PULL' and (
    coalesce(v_conn.settings->>'direction', 'TWO_WAY') = 'IMPORT_ONLY'
    or v_mirror_pending
  ) then
    return null;
  end if;

  select id into v_existing_id
  from public.calendar_sync_jobs
  where connection_id = p_conn and status in ('RUNNING', 'PAUSED')
  limit 1;

  if v_existing_id is not null then
    return v_existing_id;
  end if;

  insert into public.calendar_sync_jobs (user_id, connection_id, kind, status)
  values (v_conn.user_id, p_conn, p_kind, 'RUNNING')
  returning id into v_job_id;

  if p_kind = 'RETRY' then
    update public.calendar_sync_outbox p
    set
      job_id = v_job_id,
      force = (p.force or p_force),
      available_at = now(),
      updated_at = now()
    where p.connection_id = p_conn
      and p.status = 'PENDING'
      and exists (
        select 1 from public.calendar_sync_outbox f
        where f.connection_id = p_conn
          and f.activity_id = p.activity_id
          and f.status = 'FAILED'
          and (p_activity_ids is null or f.activity_id = any(p_activity_ids))
      );

    delete from public.calendar_sync_outbox f
    where f.connection_id = p_conn
      and f.status = 'FAILED'
      and (p_activity_ids is null or f.activity_id = any(p_activity_ids))
      and exists (
        select 1 from public.calendar_sync_outbox p
        where p.connection_id = p_conn and p.activity_id = f.activity_id and p.status = 'PENDING'
      );

    update public.calendar_sync_outbox
    set
      status = 'PENDING',
      job_id = v_job_id,
      force = (force or p_force),
      attempts = 0,
      available_at = now(),
      locked_by = null,
      locked_at = null,
      updated_at = now()
    where connection_id = p_conn
      and status = 'FAILED'
      and (p_activity_ids is null or activity_id = any(p_activity_ids));
  elsif p_kind in ('FULL', 'FORCE', 'SEED_PUSH', 'ROUTE_MIGRATE') then
    insert into public.calendar_sync_outbox (
      user_id, connection_id, activity_id, op, force, job_id, status, available_at
    )
    select
      v_conn.user_id,
      p_conn,
      a.id,
      'UPSERT',
      p_force or (p_kind = 'FORCE'),
      v_job_id,
      'PENDING',
      now()
    from public.activities a
    where a.user_id = v_conn.user_id
      and a.parent_activity_id is null
      and a.deleted_at is null
      and coalesce(a.type::text, 'EVENT') = 'EVENT'
      and (p_activity_ids is null or a.id = any(p_activity_ids))
      and (p_since is null or a.end_time >= p_since)
      and not exists (
        select 1 from public.calendar_event_links l
        where l.connection_id = p_conn
          and l.activity_id = a.id
          and (l.read_only or l.sync_state = 'detached')
      )
    on conflict (connection_id, activity_id) where (status = 'PENDING')
    do update set
      op = 'UPSERT',
      force = (public.calendar_sync_outbox.force or excluded.force),
      job_id = excluded.job_id,
      available_at = now(),
      updated_at = now();
  end if;

  select count(*)::int
    into v_total
  from public.calendar_sync_outbox
  where connection_id = p_conn
    and job_id = v_job_id
    and status = 'PENDING';

  update public.calendar_sync_jobs
  set
    total = v_total,
    status = case when v_total = 0 and p_kind <> 'SEED_PULL' then 'SUCCEEDED' else 'RUNNING' end,
    finished_at = case when v_total = 0 and p_kind <> 'SEED_PULL' then now() else null end,
    updated_at = now()
  where id = v_job_id;

  return v_job_id;
end $$;

revoke all on function public.sync_enqueue_job(uuid, text, boolean, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.sync_enqueue_job(uuid, text, boolean, uuid[], timestamptz) to service_role;

-- 5) 커서 커밋: 원격 캘린더 삭제(removed: true) 반영 (BUG-11)
create or replace function public.sync_commit_cursors(
  p_conn uuid,
  p_owner uuid,
  p_gen bigint,
  p_cursors jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
  v_cur jsonb;
begin
  select exists (
    select 1
    from public.calendar_connections cc
    where cc.id = p_conn
      and cc.lock_owner = p_owner
      and cc.generation = p_gen
  ) into v_ok;

  if not coalesce(v_ok, false) then
    raise exception 'FENCED';
  end if;

  for v_cur in select * from jsonb_array_elements(coalesce(p_cursors, '[]'::jsonb)) loop
    if coalesce((v_cur->>'removed')::boolean, false) then
      update public.calendar_calendars
      set
        removed_at = coalesce(removed_at, now()),
        sync_role = 'ignore',
        is_default_write = false,
        watch_channel_id = null,
        watch_resource_id = null,
        watch_token_hash = null,
        watch_expires_at = null,
        updated_at = now()
      where connection_id = p_conn
        and remote_key = v_cur->>'remote_key';
    elsif coalesce((v_cur->>'complete')::boolean, false) then
      update public.calendar_calendars
      set
        sync_token = coalesce(nullif(v_cur->>'sync_token', ''), sync_token),
        ctag = coalesce(nullif(v_cur->>'ctag', ''), ctag),
        full_resync_required = false,
        last_synced_at = now(),
        updated_at = now()
      where connection_id = p_conn
        and remote_key = v_cur->>'remote_key';
    end if;
  end loop;

  update public.calendar_connections
  set
    last_pull_at = now(),
    consecutive_failures = 0,
    last_error = null,
    updated_at = now()
  where id = p_conn;
end $$;

revoke all on function public.sync_commit_cursors(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_commit_cursors(uuid, uuid, bigint, jsonb) to service_role;

-- 6) sync_apply_remote: calendar_event_links_conn_remote unique_violation 격리
create or replace function public.sync_apply_remote(
  p_conn uuid,
  p_owner uuid,
  p_gen bigint,
  p_ops jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn record;
  v_op jsonb;
  v_kind text;
  v_act jsonb;
  v_fields jsonb;
  v_act_id uuid;
  v_act_mode text;
  v_is_all_day boolean := false;
  v_cat_ids uuid[];
  v_ov jsonb;
  v_ov_fields jsonb;
  v_ov_id uuid;
  v_occ timestamptz;
  v_ts_text text;
  v_link jsonb;
  v_op_read_only boolean := false;
  v_applied integer := 0;
  v_results jsonb := '[]'::jsonb;
begin
  select *
    into v_conn
  from public.calendar_connections cc
  where cc.id = p_conn
    and cc.lock_owner = p_owner
    and cc.generation = p_gen
  for update;

  if not found then
    raise exception 'FENCED';
  end if;

  perform set_config('calentask.sync_origin', p_conn::text, true);

  for v_op in select * from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    v_kind := v_op->>'kind';
    v_op_read_only := false;
    perform set_config('calentask.sync_origin_read_only', 'false', true);

    if v_kind = 'upsert_series' then
      v_act := v_op->'activity';
      v_act_mode := coalesce(v_act->>'mode', 'none');
      v_fields := coalesce(v_act->'fields', '{}'::jsonb);

      if v_op ? 'link' and jsonb_typeof(v_op->'link') = 'object' then
        v_op_read_only := coalesce((v_op->'link'->>'read_only')::boolean, false) or exists (
          select 1
          from public.calendar_calendars cal
          where cal.connection_id = p_conn
            and cal.remote_key = nullif(v_op->'link'->>'remote_calendar_key', '')
            and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
        );
      end if;
      perform set_config('calentask.sync_origin_read_only', case when v_op_read_only then 'true' else 'false' end, true);

      begin
        if v_act_mode = 'create' then
        v_is_all_day := coalesce((v_fields->>'is_all_day')::boolean, false);
        v_act_id := coalesce(nullif(v_act->>'activity_id', '')::uuid, gen_random_uuid());

        insert into public.activities (
          id, user_id, title, memo, start_time, end_time, is_all_day,
          recurrence_rule, reminders, type, deleted_at, attachments
        ) values (
          v_act_id,
          v_conn.user_id,
          coalesce(v_fields->>'title', ''),
          coalesce(v_fields->>'memo', ''),
          (v_fields->>'start_time')::timestamptz,
          (v_fields->>'end_time')::timestamptz,
          v_is_all_day,
          nullif(v_fields->>'recurrence_rule', ''),
          coalesce(v_fields->'reminders', '[]'::jsonb),
          'EVENT',
          null,
          '[]'::jsonb
        );

        if jsonb_typeof(v_act->'category_ids') = 'array' then
          select array_agg(val::uuid)
            into v_cat_ids
          from jsonb_array_elements_text(v_act->'category_ids') as val;

          if v_cat_ids is not null and array_length(v_cat_ids, 1) > 0 then
            insert into public.activity_category_map (activity_id, category_id)
            select v_act_id, cid
            from unnest(v_cat_ids) as cid
            join public.categories c on c.id = cid and c.user_id = v_conn.user_id
            on conflict do nothing;
          end if;
        end if;

      elsif v_act_mode in ('patch', 'restore') then
        v_act_id := (v_act->>'activity_id')::uuid;

        update public.activities a
        set
          title = case when v_fields ? 'title' then coalesce(v_fields->>'title', '') else a.title end,
          memo = case when v_fields ? 'memo' then v_fields->>'memo' else a.memo end,
          start_time = case when v_fields ? 'start_time' then (v_fields->>'start_time')::timestamptz else a.start_time end,
          end_time = case when v_fields ? 'end_time' then (v_fields->>'end_time')::timestamptz else a.end_time end,
          is_all_day = case when v_fields ? 'is_all_day' then coalesce((v_fields->>'is_all_day')::boolean, false) else a.is_all_day end,
          recurrence_rule = case when v_fields ? 'recurrence_rule' then nullif(v_fields->>'recurrence_rule', '') else a.recurrence_rule end,
          reminders = case when v_fields ? 'reminders' then coalesce(v_fields->'reminders', '[]'::jsonb) else a.reminders end,
          deleted_at = case
            when v_act_mode = 'restore' then null
            when v_fields ? 'deleted_at' then nullif(v_fields->>'deleted_at', '')::timestamptz
            else a.deleted_at
          end
        where a.id = v_act_id
          and a.user_id = v_conn.user_id
        returning coalesce(a.is_all_day, false) into v_is_all_day;

        if not found then
          continue;
        end if;

        if v_act ? 'category_ids' and jsonb_typeof(v_act->'category_ids') = 'array' then
          select array_agg(val::uuid)
            into v_cat_ids
          from jsonb_array_elements_text(v_act->'category_ids') as val;

          delete from public.activity_category_map where activity_id = v_act_id;
          if v_cat_ids is not null and array_length(v_cat_ids, 1) > 0 then
            insert into public.activity_category_map (activity_id, category_id)
            select v_act_id, cid
            from unnest(v_cat_ids) as cid
            join public.categories c on c.id = cid and c.user_id = v_conn.user_id
            on conflict do nothing;
          end if;
        end if;

      else
        v_act_id := (v_act->>'activity_id')::uuid;
        select coalesce(a.is_all_day, false)
          into v_is_all_day
        from public.activities a
        where a.id = v_act_id and a.user_id = v_conn.user_id;

        if not found then
          continue;
        end if;
      end if;

      for v_ov in select * from jsonb_array_elements(coalesce(v_op->'overrides', '[]'::jsonb)) loop
        v_ov_fields := coalesce(v_ov->'fields', '{}'::jsonb);
        v_occ := (v_ov->>'original_start_time')::timestamptz;
        if coalesce(v_is_all_day, false) then
          v_occ := (((v_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul');
        end if;

        if (v_ov->>'mode') = 'soft_delete' then
          update public.activities
          set deleted_at = coalesce(deleted_at, now())
          where parent_activity_id = v_act_id
            and user_id = v_conn.user_id
            and deleted_at is null
            and (
              original_start_time = v_occ
              or (
                coalesce(v_is_all_day, false)
                and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
              )
            );
        elsif (v_ov->>'mode') = 'upsert' then
          select o.id
            into v_ov_id
          from public.activities o
          where o.parent_activity_id = v_act_id
            and o.user_id = v_conn.user_id
            and o.deleted_at is null
            and (
              o.original_start_time = v_occ
              or (
                coalesce(v_is_all_day, false)
                and (o.original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
              )
            )
          order by coalesce(o.content_updated_at, o.updated_at) desc nulls last
          limit 1;

          if v_ov_id is not null then
            update public.activities o
            set
              title = case when v_ov_fields ? 'title' then coalesce(v_ov_fields->>'title', '') else o.title end,
              memo = case when v_ov_fields ? 'memo' then v_ov_fields->>'memo' else o.memo end,
              start_time = case when v_ov_fields ? 'start_time' then (v_ov_fields->>'start_time')::timestamptz else o.start_time end,
              end_time = case when v_ov_fields ? 'end_time' then (v_ov_fields->>'end_time')::timestamptz else o.end_time end,
              is_all_day = case when v_ov_fields ? 'is_all_day' then coalesce((v_ov_fields->>'is_all_day')::boolean, false) else o.is_all_day end,
              reminders = case when v_ov_fields ? 'reminders' then coalesce(v_ov_fields->'reminders', '[]'::jsonb) else o.reminders end,
              original_start_time = v_occ,
              recurrence_rule = null
            where o.id = v_ov_id;
          else
            insert into public.activities (
              id, user_id, parent_activity_id, original_start_time,
              title, memo, start_time, end_time, is_all_day,
              recurrence_rule, reminders, type, deleted_at, attachments
            )
            select
              coalesce(nullif(v_ov->>'activity_id', '')::uuid, gen_random_uuid()),
              v_conn.user_id,
              v_act_id,
              v_occ,
              coalesce(v_ov_fields->>'title', m.title),
              case when v_ov_fields ? 'memo' then v_ov_fields->>'memo' else m.memo end,
              coalesce(nullif(v_ov_fields->>'start_time', '')::timestamptz, m.start_time),
              coalesce(nullif(v_ov_fields->>'end_time', '')::timestamptz, m.end_time),
              case when v_ov_fields ? 'is_all_day' then coalesce((v_ov_fields->>'is_all_day')::boolean, false) else coalesce(m.is_all_day, false) end,
              null,
              case when v_ov_fields ? 'reminders' then coalesce(v_ov_fields->'reminders', '[]'::jsonb) else coalesce(m.reminders, '[]'::jsonb) end,
              'EVENT',
              null,
              '[]'::jsonb
            from public.activities m
            where m.id = v_act_id and m.user_id = v_conn.user_id
            returning id into v_ov_id;

            if v_ov_id is not null then
              insert into public.activity_category_map (activity_id, category_id)
              select v_ov_id, mcm.category_id
              from public.activity_category_map mcm
              where mcm.activity_id = v_act_id
              on conflict do nothing;
            end if;
          end if;
        end if;
      end loop;

      for v_ts_text in select * from jsonb_array_elements_text(coalesce(v_op->'exdates'->'insert', '[]'::jsonb)) loop
        v_occ := v_ts_text::timestamptz;
        if coalesce(v_is_all_day, false) then
          v_occ := (((v_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul');
        end if;

        insert into public.activity_exdates (user_id, activity_id, original_start_time, source)
        values (v_conn.user_id, v_act_id, v_occ, v_conn.provider)
        on conflict (activity_id, original_start_time) do nothing;

        update public.activities
        set deleted_at = coalesce(deleted_at, now())
        where parent_activity_id = v_act_id
          and user_id = v_conn.user_id
          and deleted_at is null
          and (
            original_start_time = v_occ
            or (
              coalesce(v_is_all_day, false)
              and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
            )
          );
      end loop;

      for v_ts_text in select * from jsonb_array_elements_text(coalesce(v_op->'exdates'->'delete', '[]'::jsonb)) loop
        v_occ := v_ts_text::timestamptz;
        if coalesce(v_is_all_day, false) then
          v_occ := (((v_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul');
        end if;

        delete from public.activity_exdates
        where activity_id = v_act_id
          and user_id = v_conn.user_id
          and original_start_time = v_occ;

        delete from public.activities
        where parent_activity_id = v_act_id
          and user_id = v_conn.user_id
          and deleted_at is not null
          and (
            original_start_time = v_occ
            or (
              coalesce(v_is_all_day, false)
              and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
            )
          );
      end loop;

      if v_op ? 'link' and jsonb_typeof(v_op->'link') = 'object' then
        v_link := v_op->'link';
        insert into public.calendar_event_links (
            user_id, connection_id, activity_id, remote_calendar_key, remote_event_id, ical_uid,
            etag, remote_updated_at, base_snapshot, base_hash, component_hashes,
            raw_payload, preserved_recurrence, is_origin, read_only, sync_state,
            last_error, last_error_at, remote_apply_count, remote_apply_window_at
          ) values (
            v_conn.user_id,
            p_conn,
            v_act_id,
            nullif(v_link->>'remote_calendar_key', ''),
            v_link->>'remote_event_id',
            nullif(v_link->>'ical_uid', ''),
            nullif(v_link->>'etag', ''),
            nullif(v_link->>'remote_updated_at', '')::timestamptz,
            v_link->'base_snapshot',
            nullif(v_link->>'base_hash', ''),
            coalesce(v_link->'component_hashes', '{}'::jsonb),
            v_link->>'raw_payload',
            coalesce(
              (select array_agg(x) from jsonb_array_elements_text(coalesce(v_link->'preserved_recurrence', '[]'::jsonb)) x),
              '{}'::text[]
            ),
            coalesce((v_link->>'is_origin')::boolean, false),
            coalesce((v_link->>'read_only')::boolean, false),
            coalesce(nullif(v_link->>'sync_state', ''), 'synced'),
            v_link->>'last_error',
            nullif(v_link->>'last_error_at', '')::timestamptz,
            coalesce((v_link->>'remote_apply_count')::int, 0),
            nullif(v_link->>'remote_apply_window_at', '')::timestamptz
          )
          on conflict (connection_id, activity_id) do update set
            remote_calendar_key = excluded.remote_calendar_key,
            remote_event_id = excluded.remote_event_id,
            ical_uid = coalesce(excluded.ical_uid, public.calendar_event_links.ical_uid),
            etag = excluded.etag,
            remote_updated_at = excluded.remote_updated_at,
            base_snapshot = coalesce(excluded.base_snapshot, public.calendar_event_links.base_snapshot),
            base_hash = coalesce(excluded.base_hash, public.calendar_event_links.base_hash),
            component_hashes = coalesce(excluded.component_hashes, public.calendar_event_links.component_hashes),
            raw_payload = coalesce(excluded.raw_payload, public.calendar_event_links.raw_payload),
            preserved_recurrence = excluded.preserved_recurrence,
            read_only = excluded.read_only,
            sync_state = excluded.sync_state,
            last_error = excluded.last_error,
            last_error_at = excluded.last_error_at,
            remote_apply_count = excluded.remote_apply_count,
            remote_apply_window_at = excluded.remote_apply_window_at,
            updated_at = now();
      end if;

      if coalesce((v_op->>'pushBack')::boolean, false) then
        insert into public.calendar_sync_outbox (
          user_id, connection_id, activity_id, op, force, origin_connection_id, status, available_at
        ) values (
          v_conn.user_id, p_conn, v_act_id, 'UPSERT', false, null, 'PENDING', now()
        )
        on conflict (connection_id, activity_id) where (status = 'PENDING')
        do update set available_at = now(), updated_at = now();
      end if;

      if v_act_mode in ('create', 'patch', 'restore') then
        v_applied := v_applied + 1;
      end if;

      v_results := v_results || jsonb_build_object('activity_id', v_act_id, 'ok', true);
      exception when unique_violation then
        if v_act_mode <> 'create' and v_act_id is not null then
          update public.calendar_event_links
          set sync_state = 'error',
              last_error = 'Duplicate remote_event_id conflict',
              last_error_at = now(),
              updated_at = now()
          where connection_id = p_conn
            and activity_id = v_act_id;
        end if;
        v_results := v_results || jsonb_build_object(
          'activity_id', v_act_id,
          'ok', false,
          'error', 'Duplicate remote_event_id conflict'
        );
      end;

    elsif v_kind = 'delete_series' then
      v_act_id := (v_op->>'activity_id')::uuid;
      v_link := coalesce(v_op->'link_update', '{}'::jsonb);

      if coalesce((v_op->>'soft_delete_local')::boolean, false) then
        update public.activities
        set deleted_at = coalesce(deleted_at, now())
        where id = v_act_id
          and user_id = v_conn.user_id
          and deleted_at is null;
        if found then
          v_applied := v_applied + 1;
        end if;
      end if;

      if v_op ? 'link_update' and jsonb_typeof(v_op->'link_update') = 'object' then
        update public.calendar_event_links
        set
          sync_state = coalesce(nullif(v_link->>'sync_state', ''), sync_state),
          etag = case when v_link ? 'etag' then nullif(v_link->>'etag', '') else etag end,
          base_snapshot = case when v_link ? 'base_snapshot' then v_link->'base_snapshot' else base_snapshot end,
          base_hash = case when v_link ? 'base_hash' then nullif(v_link->>'base_hash', '') else base_hash end,
          last_error = case when v_link ? 'last_error' then v_link->>'last_error' else last_error end,
          last_error_at = case when v_link ? 'last_error_at' then nullif(v_link->>'last_error_at', '')::timestamptz else last_error_at end,
          updated_at = now()
        where connection_id = p_conn
          and activity_id = v_act_id;
      end if;

      if coalesce((v_op->>'pushBack')::boolean, false) then
        insert into public.calendar_sync_outbox (
          user_id, connection_id, activity_id, op, force, origin_connection_id, status, available_at
        ) values (
          v_conn.user_id, p_conn, v_act_id, 'UPSERT', false, null, 'PENDING', now()
        )
        on conflict (connection_id, activity_id) where (status = 'PENDING')
        do update set available_at = now(), updated_at = now();
      end if;

      v_results := v_results || jsonb_build_object('activity_id', v_act_id, 'ok', true);
    end if;
  end loop;

  perform set_config('calentask.sync_origin', '', true);
  perform set_config('calentask.sync_origin_read_only', 'false', true);

  return jsonb_build_object('applied', v_applied, 'results', v_results);
end $$;

revoke all on function public.sync_apply_remote(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_remote(uuid, uuid, bigint, jsonb) to service_role;

-- 7) sync_record_push: 'release' 분기 + unique_violation 격리 + unchanged/skipped/failed/processed 정합성 (BUG-18/23)
create or replace function public.sync_record_push(
  p_conn uuid,
  p_owner uuid,
  p_gen bigint,
  p_results jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn record;
  v_item jsonb;
  v_outbox_id bigint;
  v_act_id uuid;
  v_job_id uuid;
  v_outcome text;
  v_link jsonb;
  v_dual jsonb;
  v_attempts int;
  v_max_attempts constant int := 8;
  v_auth_failed boolean := false;
  v_job_ids uuid[] := '{}';
  v_exhausted_outbox_ids bigint[] := '{}';
  v_jid uuid;
  v_still_open boolean;
  v_inc_processed int;
  v_inc_synced int;
  v_inc_unchanged int;
  v_inc_skipped int;
  v_inc_failed int;
  v_inc_not_bumped int;
  v_new_failed_items jsonb;
  v_new_logs jsonb;
  v_orig_force boolean := false;
begin
  select *
    into v_conn
  from public.calendar_connections cc
  where cc.id = p_conn
    and cc.lock_owner = p_owner
    and cc.generation = p_gen
  for update;

  if not found then
    raise exception 'FENCED';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    v_outbox_id := (v_item->>'outbox_id')::bigint;
    v_act_id := (v_item->>'activity_id')::uuid;
    v_job_id := nullif(v_item->>'job_id', '')::uuid;
    v_outcome := v_item->>'outcome';

    if v_job_id is not null and v_outcome <> 'release' and not (v_job_id = any(v_job_ids)) then
      v_job_ids := array_append(v_job_ids, v_job_id);
    end if;

    if v_outcome = 'synced' then
      delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;

      if v_item ? 'link' and jsonb_typeof(v_item->'link') = 'object' then
        v_link := v_item->'link';
        begin
          insert into public.calendar_event_links (
            user_id, connection_id, activity_id, remote_calendar_key, remote_event_id, ical_uid,
            etag, remote_updated_at, base_snapshot, base_hash, component_hashes,
            raw_payload, preserved_recurrence, is_origin, read_only, sync_state,
            last_error, last_error_at
          ) values (
            v_conn.user_id,
            p_conn,
            v_act_id,
            nullif(v_link->>'remote_calendar_key', ''),
            v_link->>'remote_event_id',
            nullif(v_link->>'ical_uid', ''),
            nullif(v_link->>'etag', ''),
            nullif(v_link->>'remote_updated_at', '')::timestamptz,
            v_link->'base_snapshot',
            nullif(v_link->>'base_hash', ''),
            coalesce(v_link->'component_hashes', '{}'::jsonb),
            v_link->>'raw_payload',
            coalesce(
              (select array_agg(x) from jsonb_array_elements_text(coalesce(v_link->'preserved_recurrence', '[]'::jsonb)) x),
              '{}'::text[]
            ),
            coalesce((v_link->>'is_origin')::boolean, false),
            coalesce((v_link->>'read_only')::boolean, false),
            coalesce(nullif(v_link->>'sync_state', ''), 'synced'),
            null,
            null
          )
          on conflict (connection_id, activity_id) do update set
            remote_calendar_key = excluded.remote_calendar_key,
            remote_event_id = excluded.remote_event_id,
            ical_uid = coalesce(excluded.ical_uid, public.calendar_event_links.ical_uid),
            etag = excluded.etag,
            remote_updated_at = excluded.remote_updated_at,
            base_snapshot = excluded.base_snapshot,
            base_hash = excluded.base_hash,
            component_hashes = excluded.component_hashes,
            raw_payload = coalesce(excluded.raw_payload, public.calendar_event_links.raw_payload),
            preserved_recurrence = excluded.preserved_recurrence,
            sync_state = excluded.sync_state,
            last_error = null,
            last_error_at = null,
            updated_at = now();
        exception when unique_violation then
          update public.calendar_event_links
          set sync_state = 'error',
              last_error = 'Duplicate remote_event_id conflict',
              last_error_at = now(),
              updated_at = now()
          where connection_id = p_conn
            and activity_id = v_act_id;
        end;
      elsif coalesce((v_item->>'deleted_remote')::boolean, false) then
        update public.calendar_event_links
        set sync_state = 'remote_deleted', last_error = null, updated_at = now()
        where connection_id = p_conn and activity_id = v_act_id;
      end if;

      if v_conn.provider = 'google' and v_item ? 'dual_write' and jsonb_typeof(v_item->'dual_write') = 'object' then
        v_dual := v_item->'dual_write';
        update public.activities a
        set
          google_event_id = v_dual->>'google_event_id',
          google_calendar_id = v_dual->>'google_calendar_id',
          google_ical_uid = v_dual->>'google_ical_uid'
        where a.id = v_act_id
          and a.user_id = v_conn.user_id
          and (
            a.google_event_id is distinct from (v_dual->>'google_event_id')
            or a.google_calendar_id is distinct from (v_dual->>'google_calendar_id')
            or a.google_ical_uid is distinct from (v_dual->>'google_ical_uid')
          );
      end if;

    elsif v_outcome = 'skipped' then
      delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;

    elsif v_outcome = 'release' then
      select coalesce(force, false)
        into v_orig_force
      from public.calendar_sync_outbox
      where id = v_outbox_id and connection_id = p_conn;

      begin
        update public.calendar_sync_outbox
        set
          status = 'PENDING',
          locked_by = null,
          locked_at = null,
          updated_at = now()
        where id = v_outbox_id and connection_id = p_conn;
      exception when unique_violation then
        update public.calendar_sync_outbox p
        set
          job_id = coalesce(p.job_id, v_job_id),
          force = (p.force or coalesce(v_orig_force, false)),
          updated_at = now()
        where p.connection_id = p_conn
          and p.activity_id = v_act_id
          and p.status = 'PENDING';

        delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
      end;

    elsif v_outcome = 'stale_requeue' then
      select coalesce(attempts, 0) + 1
        into v_attempts
      from public.calendar_sync_outbox
      where id = v_outbox_id and connection_id = p_conn;

      if exists (
        select 1 from public.calendar_sync_outbox p
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id
      ) then
        update public.calendar_sync_outbox p
        set
          job_id = coalesce(p.job_id, v_job_id),
          attempts = greatest(p.attempts, coalesce(v_attempts, 1)),
          available_at = now(),
          updated_at = now()
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id;

        delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
      else
        begin
          update public.calendar_sync_outbox
          set
            status = 'PENDING',
            attempts = coalesce(v_attempts, 1),
            available_at = now(),
            last_error = v_item->>'error',
            locked_by = null,
            locked_at = null,
            updated_at = now()
          where id = v_outbox_id and connection_id = p_conn;
        exception when unique_violation then
          update public.calendar_sync_outbox p
          set
            job_id = coalesce(p.job_id, v_job_id),
            attempts = greatest(p.attempts, coalesce(v_attempts, 1)),
            available_at = now(),
            updated_at = now()
          where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING';

          delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
        end;
      end if;

    elsif v_outcome = 'failed_permanent' then
      update public.calendar_sync_outbox
      set status = 'SKIPPED', last_error = v_item->>'error', locked_by = null, locked_at = null, updated_at = now()
      where id = v_outbox_id and connection_id = p_conn;

      update public.calendar_event_links
      set sync_state = 'error', last_error = v_item->>'error', last_error_at = now(), updated_at = now()
      where connection_id = p_conn and activity_id = v_act_id;

    elsif v_outcome = 'failed_retry' then
      select coalesce(attempts, 0) + 1
        into v_attempts
      from public.calendar_sync_outbox
      where id = v_outbox_id and connection_id = p_conn;

      if coalesce(v_attempts, 1) >= v_max_attempts then
        v_exhausted_outbox_ids := array_append(v_exhausted_outbox_ids, v_outbox_id);

        update public.calendar_sync_outbox
        set
          status = 'FAILED',
          attempts = coalesce(v_attempts, v_max_attempts),
          last_error = v_item->>'error',
          locked_by = null,
          locked_at = null,
          updated_at = now()
        where id = v_outbox_id and connection_id = p_conn;

        update public.calendar_event_links
        set sync_state = 'error', last_error = v_item->>'error', last_error_at = now(), updated_at = now()
        where connection_id = p_conn and activity_id = v_act_id;
      else
        if exists (
          select 1 from public.calendar_sync_outbox p
          where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id
        ) then
          update public.calendar_sync_outbox p
          set
            job_id = coalesce(p.job_id, v_job_id),
            attempts = greatest(p.attempts, coalesce(v_attempts, 1)),
            last_error = v_item->>'error',
            updated_at = now()
          where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id;

          delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
        else
          begin
            update public.calendar_sync_outbox
            set
              status = 'PENDING',
              attempts = coalesce(v_attempts, 1),
              available_at = coalesce(nullif(v_item->>'next_available_at', '')::timestamptz, now() + interval '30 seconds'),
              last_error = v_item->>'error',
              locked_by = null,
              locked_at = null,
              updated_at = now()
            where id = v_outbox_id and connection_id = p_conn;
          exception when unique_violation then
            update public.calendar_sync_outbox p
            set
              job_id = coalesce(p.job_id, v_job_id),
              attempts = greatest(p.attempts, coalesce(v_attempts, 1)),
              last_error = v_item->>'error',
              updated_at = now()
            where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING';

            delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
          end;
        end if;
      end if;

    elsif v_outcome = 'auth' then
      v_auth_failed := true;
      if exists (
        select 1 from public.calendar_sync_outbox p
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id
      ) then
        update public.calendar_sync_outbox p
        set
          job_id = null,
          last_error = coalesce(v_item->>'error', '인증이 필요합니다.'),
          updated_at = now()
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id;

        delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
      else
        begin
          update public.calendar_sync_outbox
          set
            status = 'PENDING',
            job_id = null,
            locked_by = null,
            locked_at = null,
            last_error = coalesce(v_item->>'error', '인증이 필요합니다.'),
            updated_at = now()
          where id = v_outbox_id and connection_id = p_conn;
        exception when unique_violation then
          update public.calendar_sync_outbox p
          set
            job_id = null,
            last_error = coalesce(v_item->>'error', '인증이 필요합니다.'),
            updated_at = now()
          where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING';

          delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
        end;
      end if;
    end if;
  end loop;

  if v_auth_failed then
    update public.calendar_connections
    set status = 'needs_reauth',
        last_error = '인증이 만료되었거나 거부되었습니다.',
        updated_at = now()
    where id = p_conn;
  else
    update public.calendar_connections
    set last_push_at = now(),
        consecutive_failures = 0,
        updated_at = now()
    where id = p_conn;
  end if;

  foreach v_jid in array v_job_ids loop
    select
      count(*) filter (
        where (el->>'outcome') in ('synced', 'skipped', 'failed_permanent')
           or ((el->>'outcome') = 'failed_retry' and (el->>'outbox_id')::bigint = any(v_exhausted_outbox_ids))
      )::int,
      count(*) filter (where (el->>'outcome') = 'synced')::int,
      count(*) filter (
        where (el->>'outcome') = 'skipped' and coalesce((el->>'unchanged')::boolean, false)
      )::int,
      count(*) filter (
        where (el->>'outcome') = 'skipped' and not coalesce((el->>'unchanged')::boolean, false)
      )::int,
      count(*) filter (
        where (el->>'outcome') = 'failed_permanent'
           or ((el->>'outcome') = 'failed_retry' and (el->>'outbox_id')::bigint = any(v_exhausted_outbox_ids))
      )::int,
      count(*) filter (where coalesce((el->>'not_bumped')::boolean, false))::int,
      coalesce(
        jsonb_agg(jsonb_build_object('activity_id', el->>'activity_id', 'title', el->>'title', 'error', el->>'error'))
          filter (
            where (el->>'outcome') in ('failed_permanent', 'auth')
               or ((el->>'outcome') = 'failed_retry' and (el->>'outbox_id')::bigint = any(v_exhausted_outbox_ids))
          ),
        '[]'::jsonb
      ),
      coalesce(
        jsonb_agg(jsonb_build_object('activity_id', el->>'activity_id', 'title', el->>'title', 'outcome', el->>'outcome', 'at', now()))
          filter (where (el->>'outcome') not in ('stale_requeue', 'release')),
        '[]'::jsonb
      )
    into v_inc_processed, v_inc_synced, v_inc_unchanged, v_inc_skipped, v_inc_failed, v_inc_not_bumped, v_new_failed_items, v_new_logs
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) as el
    where nullif(el->>'job_id', '')::uuid = v_jid;

    update public.calendar_sync_jobs j
    set
      processed = case
        when j.total > 0 then least(j.total, j.processed + v_inc_processed)
        else j.processed + v_inc_processed
      end,
      synced = j.synced + v_inc_synced,
      unchanged = j.unchanged + v_inc_unchanged,
      skipped = j.skipped + v_inc_skipped,
      failed = j.failed + v_inc_failed,
      not_bumped = j.not_bumped + v_inc_not_bumped,
      failed_items = (
        select coalesce(jsonb_agg(elem), '[]'::jsonb)
        from (
          select elem from jsonb_array_elements(v_new_failed_items || j.failed_items) elem
          limit 50
        ) t
      ),
      recent_log = (
        select coalesce(jsonb_agg(elem), '[]'::jsonb)
        from (
          select elem from jsonb_array_elements(v_new_logs || j.recent_log) elem
          limit 30
        ) t
      ),
      heartbeat_at = now(),
      updated_at = now()
    where j.id = v_jid
      and j.connection_id = p_conn
      and j.status <> 'CANCELLED';

    if v_auth_failed then
      update public.calendar_sync_outbox
      set job_id = null,
          locked_by = null,
          locked_at = null,
          updated_at = now()
      where connection_id = p_conn
        and job_id = v_jid
        and status in ('PENDING', 'RUNNING');

      update public.calendar_sync_jobs
      set
        status = 'FAILED',
        error_message = coalesce(nullif(error_message, ''), '인증이 만료되었거나 거부되었습니다.'),
        finished_at = now(),
        heartbeat_at = now(),
        updated_at = now()
      where id = v_jid
        and connection_id = p_conn
        and status in ('RUNNING', 'PAUSED');
    else
      select exists (
        select 1
        from public.calendar_sync_outbox o
        where o.job_id = v_jid
          and o.status in ('PENDING', 'RUNNING')
      ) into v_still_open;

      if not coalesce(v_still_open, false) then
        update public.calendar_sync_jobs
        set
          status = 'SUCCEEDED',
          finished_at = now(),
          heartbeat_at = now(),
          updated_at = now()
        where id = v_jid
          and connection_id = p_conn
          and status in ('RUNNING', 'PAUSED');
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'auth_failed', v_auth_failed);
end $$;

revoke all on function public.sync_record_push(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_record_push(uuid, uuid, bigint, jsonb) to service_role;

notify pgrst, 'reload schema';
