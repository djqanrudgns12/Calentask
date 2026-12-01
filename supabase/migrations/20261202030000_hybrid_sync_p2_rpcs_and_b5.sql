-- P2 RPCs + B5 활성 override UNIQUE 인덱스
-- 전 함수 set search_path = '' + public./private. 완전 수식 + PgBouncer 안전(set_config is_local=true)

-- 1) B5. 활성 반복 회차 예외 UNIQUE 인덱스 (중복 존재 시 안전하게 보류 Notice)
do $$ begin
  if not exists (
    select 1
    from public.activities
    where parent_activity_id is not null
      and deleted_at is null
      and original_start_time is not null
    group by parent_activity_id, original_start_time
    having count(*) > 1
  ) then
    create unique index if not exists activities_active_override_unique
      on public.activities (parent_activity_id, original_start_time)
      where parent_activity_id is not null and deleted_at is null and original_start_time is not null;
  else
    raise notice '활성 회차 예외 중복이 있어 UNIQUE 인덱스를 보류함. scripts/sync-diagnostics.sql D-2 검토 후 사용자 승인 하에 정리';
  end if;
end $$;

-- 2) 내부 헬퍼: 크래시 고아 RUNNING Outbox 회수 (같은 활동 PENDING 존재 시 병합 후 삭제)
create or replace function private.calentask_recover_orphans(
  p_conn uuid,
  p_owner uuid,
  p_include_own_stale boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orphan record;
  v_pending_id bigint;
begin
  for v_orphan in
    select *
    from public.calendar_sync_outbox o
    where o.connection_id = p_conn
      and o.status = 'RUNNING'
      and (
        o.locked_by is distinct from p_owner
        or (p_include_own_stale and o.locked_at < now() - interval '2 minutes')
      )
    order by o.id
    for update
  loop
    select p.id
      into v_pending_id
    from public.calendar_sync_outbox p
    where p.connection_id = p_conn
      and p.activity_id = v_orphan.activity_id
      and p.status = 'PENDING'
    limit 1
    for update;

    if v_pending_id is not null then
      update public.calendar_sync_outbox
      set
        job_id = coalesce(v_orphan.job_id, job_id),
        force = (force or v_orphan.force),
        remote_snapshot = coalesce(v_orphan.remote_snapshot, remote_snapshot),
        available_at = least(available_at, now()),
        updated_at = now()
      where id = v_pending_id;

      delete from public.calendar_sync_outbox where id = v_orphan.id;
    else
      begin
        update public.calendar_sync_outbox
        set
          status = 'PENDING',
          locked_by = null,
          locked_at = null,
          available_at = now(),
          updated_at = now()
        where id = v_orphan.id;
      exception when unique_violation then
        update public.calendar_sync_outbox
        set
          job_id = coalesce(v_orphan.job_id, job_id),
          force = (force or v_orphan.force),
          remote_snapshot = coalesce(v_orphan.remote_snapshot, remote_snapshot),
          available_at = least(available_at, now()),
          updated_at = now()
        where connection_id = p_conn
          and activity_id = v_orphan.activity_id
          and status = 'PENDING';

        delete from public.calendar_sync_outbox where id = v_orphan.id;
      end;
    end if;
  end loop;
end $$;

revoke all on function private.calentask_recover_orphans(uuid, uuid, boolean) from public, anon, authenticated;

-- 3) 리스 획득 (Fencing)
create or replace function public.sync_acquire_lease(
  p_conn uuid,
  p_owner uuid,
  p_ttl_s integer default 90
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gen bigint;
begin
  update public.calendar_connections
  set
    lock_owner = p_owner,
    lock_expires_at = now() + make_interval(secs => greatest(coalesce(p_ttl_s, 90), 10)),
    rerun_requested = false,
    updated_at = now()
  where id = p_conn
    and (lock_owner is null or lock_expires_at < now())
  returning generation into v_gen;

  if v_gen is null then
    update public.calendar_connections
    set rerun_requested = true,
        updated_at = now()
    where id = p_conn;
    return null;
  end if;

  perform private.calentask_recover_orphans(p_conn, p_owner, true);
  return v_gen;
end $$;

-- 4) 리스 연장
create or replace function public.sync_renew_lease(
  p_conn uuid,
  p_owner uuid,
  p_ttl_s integer default 90
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.calendar_connections
  set
    lock_expires_at = now() + make_interval(secs => greatest(coalesce(p_ttl_s, 90), 10)),
    updated_at = now()
  where id = p_conn
    and lock_owner = p_owner;

  return found;
end $$;

-- 5) 리스 해제 (CAS)
create or replace function public.sync_release_lease(
  p_conn uuid,
  p_owner uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rerun boolean := false;
begin
  select cc.rerun_requested
    into v_rerun
  from public.calendar_connections cc
  where cc.id = p_conn
    and cc.lock_owner = p_owner
  for update;

  if not found then
    return false;
  end if;

  update public.calendar_connections
  set
    lock_owner = null,
    lock_expires_at = null,
    rerun_requested = false,
    updated_at = now()
  where id = p_conn
    and lock_owner = p_owner;

  return coalesce(v_rerun, false);
end $$;

-- 6) Outbox Claim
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
  update public.calendar_sync_outbox o
  set
    status = 'RUNNING',
    locked_by = p_owner,
    locked_at = now(),
    updated_at = now()
  where o.id in (
    select sub.id
    from public.calendar_sync_outbox sub
    where sub.connection_id = p_conn
      and sub.status = 'PENDING'
      and (p_ignore_coalesce or sub.available_at <= now())
    order by (sub.job_id is not null) desc, sub.id asc
    limit greatest(coalesce(p_limit, 20), 1)
    for update skip locked
  )
  returning o.*;
end $$;

-- 7) 원격 변경 원자 적용 (허브 병합 결과 커밋 + 1-hop GUC + M≠R 직접 push-back 적재)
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
  v_cat_elem text;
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

  -- 트랜잭션 로컬 GUC: PgBouncer Transaction Pooling 안전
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
        v_applied := v_applied + 1;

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
        v_applied := v_applied + 1;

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

      -- Overrides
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

      -- EXDATE insert / delete
      for v_ts_text in select * from jsonb_array_elements_text(coalesce(v_op->'exdates'->'insert', '[]'::jsonb)) loop
        v_occ := v_ts_text::timestamptz;
        if coalesce(v_is_all_day, false) then
          v_occ := (((v_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul');
        end if;

        insert into public.activity_exdates (user_id, activity_id, original_start_time, source)
        values (v_conn.user_id, v_act_id, v_occ, v_conn.provider)
        on conflict (activity_id, original_start_time) do nothing;

        -- EXDATE가 override를 이긴다 (상호 배타)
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

      -- Link Upsert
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

      -- M ≠ R push-back: sync_origin 필터를 우회하여 이 연결 Outbox에 직접 적재
      if coalesce((v_op->>'pushBack')::boolean, false) then
        insert into public.calendar_sync_outbox (
          user_id, connection_id, activity_id, op, force, origin_connection_id, status, available_at
        ) values (
          v_conn.user_id, p_conn, v_act_id, 'UPSERT', false, null, 'PENDING', now()
        )
        on conflict (connection_id, activity_id) where (status = 'PENDING')
        do update set
          op = 'UPSERT',
          available_at = least(public.calendar_sync_outbox.available_at, now()),
          updated_at = now();
      end if;

      v_results := v_results || jsonb_build_array(jsonb_build_object('activity_id', v_act_id, 'kind', v_kind));

    elsif v_kind = 'soft_delete_series' then
      v_act_id := (v_op->>'activity_id')::uuid;
      select (
        coalesce(l.read_only, false)
        or exists (
          select 1 from public.calendar_calendars cal
          where cal.connection_id = p_conn
            and cal.remote_key = l.remote_calendar_key
            and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
        )
      )
      into v_op_read_only
      from public.calendar_event_links l
      where l.connection_id = p_conn and l.activity_id = v_act_id;

      perform set_config(
        'calentask.sync_origin_read_only',
        case when coalesce(v_op_read_only, false) then 'true' else 'false' end,
        true
      );

      update public.activities
      set deleted_at = coalesce(deleted_at, now())
      where id = v_act_id and user_id = v_conn.user_id;

      update public.calendar_event_links
      set sync_state = 'remote_deleted', updated_at = now()
      where connection_id = p_conn and activity_id = v_act_id;

      v_applied := v_applied + 1;

    elsif v_kind = 'record_diagnostic' then
      v_act_id := nullif(v_op->>'activity_id', '')::uuid;
      if v_act_id is not null then
        update public.calendar_event_links
        set
          sync_state = coalesce(nullif(v_op->>'sync_state', ''), sync_state),
          last_error = coalesce(v_op->>'last_error', last_error),
          last_error_at = case when v_op ? 'last_error' then now() else last_error_at end,
          remote_apply_count = coalesce((v_op->>'remote_apply_count')::int, remote_apply_count),
          remote_apply_window_at = coalesce(nullif(v_op->>'remote_apply_window_at', '')::timestamptz, remote_apply_window_at),
          updated_at = now()
        where connection_id = p_conn and activity_id = v_act_id;
      end if;
    end if;
  end loop;

  return jsonb_build_object('applied', v_applied, 'results', v_results);
end $$;

-- 8) Push 결과 기록 + 링크 갱신 + dual-write (IS DISTINCT FROM 가드) + 잡 마감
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
  v_jid uuid;
  v_still_open boolean;
  v_inc_processed int;
  v_inc_synced int;
  v_inc_skipped int;
  v_inc_failed int;
  v_inc_not_bumped int;
  v_new_failed_items jsonb;
  v_new_logs jsonb;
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

    if v_job_id is not null and not (v_job_id = any(v_job_ids)) then
      v_job_ids := array_append(v_job_ids, v_job_id);
    end if;

    if v_outcome = 'synced' then
      delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;

      if v_item ? 'link' and jsonb_typeof(v_item->'link') = 'object' then
        v_link := v_item->'link';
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
      elsif coalesce((v_item->>'deleted_remote')::boolean, false) then
        update public.calendar_event_links
        set sync_state = 'remote_deleted', last_error = null, updated_at = now()
        where connection_id = p_conn and activity_id = v_act_id;
      end if;

      -- Google v2~P4 롤백용 ID dual-write (실제 변경 시에만 써서 Realtime 폭풍 방지)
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

    elsif v_outcome = 'stale_requeue' then
      if exists (
        select 1 from public.calendar_sync_outbox p
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id
      ) then
        update public.calendar_sync_outbox p
        set
          job_id = coalesce(p.job_id, v_job_id),
          available_at = now(),
          updated_at = now()
        where p.connection_id = p_conn and p.activity_id = v_act_id and p.status = 'PENDING' and p.id <> v_outbox_id;

        delete from public.calendar_sync_outbox where id = v_outbox_id and connection_id = p_conn;
      else
        begin
          update public.calendar_sync_outbox
          set
            status = 'PENDING',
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

  -- 잡 카운터 및 완료 전이
  foreach v_jid in array v_job_ids loop
    select
      count(*) filter (where (el->>'outcome') <> 'stale_requeue')::int,
      count(*) filter (where (el->>'outcome') = 'synced')::int,
      count(*) filter (where (el->>'outcome') in ('skipped', 'failed_permanent'))::int,
      count(*) filter (where (el->>'outcome') in ('failed_retry', 'auth'))::int,
      count(*) filter (where coalesce((el->>'not_bumped')::boolean, false))::int,
      coalesce(
        jsonb_agg(jsonb_build_object('activity_id', el->>'activity_id', 'title', el->>'title', 'error', el->>'error'))
          filter (where (el->>'outcome') in ('failed_retry', 'failed_permanent', 'auth')),
        '[]'::jsonb
      ),
      coalesce(
        jsonb_agg(jsonb_build_object('activity_id', el->>'activity_id', 'title', el->>'title', 'outcome', el->>'outcome', 'at', now()))
          filter (where (el->>'outcome') <> 'stale_requeue'),
        '[]'::jsonb
      )
    into v_inc_processed, v_inc_synced, v_inc_skipped, v_inc_failed, v_inc_not_bumped, v_new_failed_items, v_new_logs
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) as el
    where nullif(el->>'job_id', '')::uuid = v_jid;

    update public.calendar_sync_jobs j
    set
      processed = j.processed + v_inc_processed,
      synced = j.synced + v_inc_synced,
      skipped = j.skipped + v_inc_skipped,
      failed = j.failed + v_inc_failed,
      not_bumped = j.not_bumped + v_inc_not_bumped,
      failed_items = (
        select coalesce(jsonb_agg(elem), '[]'::jsonb)
        from (
          select elem from jsonb_array_elements(j.failed_items || v_new_failed_items) elem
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

-- 9) 커서 커밋 (성공한 캘린더만)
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
    if coalesce((v_cur->>'complete')::boolean, false) then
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

-- 10) 배치 잡 적재 (실제 job_id 부여된 행 수로 total 확정, 활성 잡 UNIQUE 시 기존 잡 반환)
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
begin
  select * into v_conn from public.calendar_connections where id = p_conn for update;
  if not found then
    raise exception 'Connection not found';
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
    -- 이미 같은 활동의 PENDING 행이 있으면 job_id/force만 흡수하고 FAILED 행은 정리한다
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

-- 11) 연결 초기화 (세대 증가 + 리스 해제 + 커서·Outbox·활성 잡 취소)
create or replace function public.sync_reset_connection(p_conn uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gen bigint;
begin
  update public.calendar_connections
  set
    generation = generation + 1,
    lock_owner = null,
    lock_expires_at = null,
    rerun_requested = false,
    updated_at = now()
  where id = p_conn
  returning generation into v_gen;

  if v_gen is null then
    return 0;
  end if;

  update public.calendar_calendars
  set sync_token = null, ctag = null, full_resync_required = true,
      watch_channel_id = null, watch_resource_id = null, watch_token_hash = null, watch_expires_at = null,
      updated_at = now()
  where connection_id = p_conn;

  update public.calendar_sync_outbox
  set status = 'CANCELLED', locked_by = null, locked_at = null, updated_at = now()
  where connection_id = p_conn and status in ('PENDING', 'RUNNING');

  update public.calendar_sync_jobs
  set status = 'CANCELLED', finished_at = now(), updated_at = now()
  where connection_id = p_conn and status in ('RUNNING', 'PAUSED');

  return v_gen;
end $$;

-- 12) 서버리스 레이트 리밋 검사 RPC (N20: Naver 연결 테스트)
create or replace function public.sync_check_rate_limit(
  p_bucket_key text,
  p_window_s integer default 600,
  p_max_hits integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_now timestamptz := now();
  v_retry_after integer := 0;
begin
  select *
    into v_row
  from public.sync_rate_limits
  where bucket_key = p_bucket_key
  for update;

  if not found or v_row.window_start + make_interval(secs => p_window_s) <= v_now then
    insert into public.sync_rate_limits (bucket_key, window_start, hit_count)
    values (p_bucket_key, v_now, 1)
    on conflict (bucket_key) do update set
      window_start = v_now,
      hit_count = 1;
    return jsonb_build_object('allowed', true, 'remaining', greatest(p_max_hits - 1, 0), 'retry_after_s', 0);
  end if;

  if v_row.hit_count >= p_max_hits then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_row.window_start + make_interval(secs => p_window_s) - v_now)))::int);
    return jsonb_build_object('allowed', false, 'remaining', 0, 'retry_after_s', v_retry_after);
  end if;

  update public.sync_rate_limits
  set hit_count = v_row.hit_count + 1
  where bucket_key = p_bucket_key;

  return jsonb_build_object(
    'allowed', true,
    'remaining', greatest(p_max_hits - (v_row.hit_count + 1), 0),
    'retry_after_s', 0
  );
end $$;

-- 12.5) 단건·소량 수동 재전송용 부분 유니크 인덱스 안전 Outbox 적재 RPC
create or replace function public.sync_enqueue_outbox_items(
  p_conn uuid,
  p_activity_ids uuid[],
  p_op text default 'UPSERT',
  p_force boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_aid uuid;
  v_count integer := 0;
begin
  if p_op not in ('UPSERT', 'DELETE') then
    raise exception 'Unsupported outbox op: %', p_op;
  end if;

  select cc.user_id
    into v_user_id
  from public.calendar_connections cc
  where cc.id = p_conn;

  if v_user_id is null or p_activity_ids is null or array_length(p_activity_ids, 1) is null then
    return 0;
  end if;

  foreach v_aid in array p_activity_ids loop
    if v_aid is null then
      continue;
    end if;

    insert into public.calendar_sync_outbox (
      user_id, connection_id, activity_id, op, force, status, available_at
    ) values (
      v_user_id, p_conn, v_aid, p_op, coalesce(p_force, false), 'PENDING', now()
    )
    on conflict (connection_id, activity_id) where (status = 'PENDING')
    do update set
      op = excluded.op,
      force = (public.calendar_sync_outbox.force or excluded.force),
      available_at = least(public.calendar_sync_outbox.available_at, now()),
      updated_at = now();

    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

-- sync_* 및 private 함수 권한 회수 (service_role 전용)
revoke all on function public.sync_acquire_lease(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.sync_acquire_lease(uuid, uuid, integer) to service_role;

revoke all on function public.sync_renew_lease(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.sync_renew_lease(uuid, uuid, integer) to service_role;

revoke all on function public.sync_release_lease(uuid, uuid) from public, anon, authenticated;
grant execute on function public.sync_release_lease(uuid, uuid) to service_role;

revoke all on function public.sync_claim_outbox(uuid, uuid, bigint, integer, boolean) from public, anon, authenticated;
grant execute on function public.sync_claim_outbox(uuid, uuid, bigint, integer, boolean) to service_role;

revoke all on function public.sync_apply_remote(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_apply_remote(uuid, uuid, bigint, jsonb) to service_role;

revoke all on function public.sync_record_push(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_record_push(uuid, uuid, bigint, jsonb) to service_role;

revoke all on function public.sync_commit_cursors(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.sync_commit_cursors(uuid, uuid, bigint, jsonb) to service_role;

revoke all on function public.sync_enqueue_job(uuid, text, boolean, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.sync_enqueue_job(uuid, text, boolean, uuid[], timestamptz) to service_role;

revoke all on function public.sync_reset_connection(uuid) from public, anon, authenticated;
grant execute on function public.sync_reset_connection(uuid) to service_role;

revoke all on function public.sync_check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.sync_check_rate_limit(text, integer, integer) to service_role;

revoke all on function public.sync_enqueue_outbox_items(uuid, uuid[], text, boolean) from public, anon, authenticated;
grant execute on function public.sync_enqueue_outbox_items(uuid, uuid[], text, boolean) to service_role;

-- 13) 사용자 반복 편집 RPC 4종 (SECURITY INVOKER, RLS 준수)
create or replace function public.recurrence_edit_occurrence(
  p_master_or_item uuid,
  p_occ timestamptz,
  p_patch jsonb,
  p_category_ids uuid[] default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_master_id uuid;
  v_master record;
  v_occ timestamptz;
  v_ov_id uuid;
  v_cat_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(a.parent_activity_id, a.id)
    into v_master_id
  from public.activities a
  where a.id = p_master_or_item
    and a.user_id = v_uid;

  v_master_id := coalesce(v_master_id, p_master_or_item);

  select *
    into v_master
  from public.activities a
  where a.id = v_master_id
    and a.user_id = v_uid
  for update;

  if not found then
    raise exception 'Master activity not found';
  end if;

  v_occ := case
    when coalesce(v_master.is_all_day, false)
      then (((p_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
    else p_occ
  end;

  -- 동일 회차 EXDATE + 레거시 삭제 자식 마커 동시 정리(합집합 영구 숨김 방지)
  delete from public.activity_exdates
  where activity_id = v_master_id
    and user_id = v_uid
    and (
      original_start_time = v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
      )
    );

  delete from public.activities
  where parent_activity_id = v_master_id
    and user_id = v_uid
    and deleted_at is not null
    and (
      original_start_time = v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
      )
    );

  select o.id
    into v_ov_id
  from public.activities o
  where o.parent_activity_id = v_master_id
    and o.user_id = v_uid
    and o.deleted_at is null
    and (
      o.original_start_time = v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (o.original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
      )
    )
  order by coalesce(o.content_updated_at, o.updated_at) desc nulls last
  limit 1;

  if v_ov_id is not null then
    update public.activities o
    set
      title = case when p_patch ? 'title' then coalesce(p_patch->>'title', '') else o.title end,
      memo = case when p_patch ? 'memo' then p_patch->>'memo' else o.memo end,
      start_time = case when p_patch ? 'start_time' then (p_patch->>'start_time')::timestamptz else o.start_time end,
      end_time = case when p_patch ? 'end_time' then (p_patch->>'end_time')::timestamptz else o.end_time end,
      is_all_day = case when p_patch ? 'is_all_day' then coalesce((p_patch->>'is_all_day')::boolean, false) else o.is_all_day end,
      reminders = case when p_patch ? 'reminders' then coalesce(p_patch->'reminders', '[]'::jsonb) else o.reminders end,
      attachments = case when p_patch ? 'attachments' then coalesce(p_patch->'attachments', '[]'::jsonb) else o.attachments end,
      hex_color = case when p_patch ? 'hex_color' then p_patch->>'hex_color' else o.hex_color end,
      original_start_time = v_occ,
      recurrence_rule = null
    where o.id = v_ov_id;

    if p_category_ids is not null then
      delete from public.activity_category_map where activity_id = v_ov_id;
      if array_length(p_category_ids, 1) > 0 then
        insert into public.activity_category_map (activity_id, category_id)
        select v_ov_id, cid
        from unnest(p_category_ids) as cid
        join public.categories c on c.id = cid and c.user_id = v_uid
        on conflict do nothing;
      end if;
    end if;
  else
    insert into public.activities (
      user_id, parent_activity_id, original_start_time,
      title, memo, start_time, end_time, is_all_day,
      recurrence_rule, reminders, attachments, hex_color, type
    ) values (
      v_uid,
      v_master_id,
      v_occ,
      coalesce(p_patch->>'title', v_master.title),
      case when p_patch ? 'memo' then p_patch->>'memo' else v_master.memo end,
      coalesce(nullif(p_patch->>'start_time', '')::timestamptz, v_occ),
      coalesce(nullif(p_patch->>'end_time', '')::timestamptz, v_occ + (v_master.end_time - v_master.start_time)),
      coalesce((p_patch->>'is_all_day')::boolean, v_master.is_all_day, false),
      null,
      coalesce(p_patch->'reminders', v_master.reminders, '[]'::jsonb),
      coalesce(p_patch->'attachments', v_master.attachments, '[]'::jsonb),
      case when p_patch ? 'hex_color' then p_patch->>'hex_color' else v_master.hex_color end,
      'EVENT'
    )
    returning id into v_ov_id;

    if p_category_ids is not null then
      if array_length(p_category_ids, 1) > 0 then
        insert into public.activity_category_map (activity_id, category_id)
        select v_ov_id, cid
        from unnest(p_category_ids) as cid
        join public.categories c on c.id = cid and c.user_id = v_uid
        on conflict do nothing;
      end if;
    else
      insert into public.activity_category_map (activity_id, category_id)
      select v_ov_id, mcm.category_id
      from public.activity_category_map mcm
      where mcm.activity_id = v_master_id
      on conflict do nothing;
    end if;
  end if;

  return v_ov_id;
end $$;

create or replace function public.recurrence_delete_occurrence(
  p_master_or_item uuid,
  p_occ timestamptz
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_master_id uuid;
  v_master record;
  v_occ timestamptz;
  v_marker_exists boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(a.parent_activity_id, a.id)
    into v_master_id
  from public.activities a
  where a.id = p_master_or_item
    and a.user_id = v_uid;

  v_master_id := coalesce(v_master_id, p_master_or_item);

  select *
    into v_master
  from public.activities a
  where a.id = v_master_id
    and a.user_id = v_uid
  for update;

  if not found then
    return;
  end if;

  v_occ := case
    when coalesce(v_master.is_all_day, false)
      then (((p_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
    else p_occ
  end;

  insert into public.activity_exdates (user_id, activity_id, original_start_time, source)
  values (v_uid, v_master_id, v_occ, 'local')
  on conflict (activity_id, original_start_time) do nothing;

  update public.activities
  set deleted_at = now()
  where parent_activity_id = v_master_id
    and user_id = v_uid
    and deleted_at is null
    and (
      original_start_time = v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
      )
    );

  -- P2~P4 롤백용 정제 레거시 삭제 마커 dual-write (링크 컬럼 복사 금지 N12)
  select exists (
    select 1
    from public.activities ch
    where ch.parent_activity_id = v_master_id
      and ch.user_id = v_uid
      and ch.deleted_at is not null
      and (
        ch.original_start_time = v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (ch.original_start_time at time zone 'Asia/Seoul')::date = (v_occ at time zone 'Asia/Seoul')::date
        )
      )
  ) into v_marker_exists;

  if not v_marker_exists then
    insert into public.activities (
      user_id, parent_activity_id, original_start_time,
      title, start_time, end_time, is_all_day,
      recurrence_rule, google_event_id, google_calendar_id, google_ical_uid,
      deleted_at, type
    ) values (
      v_uid, v_master_id, v_occ,
      v_master.title, v_occ, v_occ + (v_master.end_time - v_master.start_time), coalesce(v_master.is_all_day, false),
      null, null, null, null,
      now(), 'EVENT'
    );
  end if;
end $$;

create or replace function public.recurrence_split_series(
  p_master_or_item uuid,
  p_occ timestamptz,
  p_old_rrule text,
  p_new_master jsonb,
  p_category_ids uuid[] default null,
  p_shape_changed boolean default false
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_master_id uuid;
  v_master record;
  v_occ timestamptz;
  v_new_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(a.parent_activity_id, a.id)
    into v_master_id
  from public.activities a
  where a.id = p_master_or_item
    and a.user_id = v_uid;

  v_master_id := coalesce(v_master_id, p_master_or_item);

  select *
    into v_master
  from public.activities a
  where a.id = v_master_id
    and a.user_id = v_uid
  for update;

  if not found then
    raise exception 'Master activity not found';
  end if;

  v_occ := case
    when coalesce(v_master.is_all_day, false)
      then (((p_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
    else p_occ
  end;

  update public.activities
  set recurrence_rule = p_old_rrule
  where id = v_master_id
    and user_id = v_uid;

  insert into public.activities (
    user_id, parent_activity_id, original_start_time,
    title, memo, start_time, end_time, is_all_day,
    recurrence_rule, reminders, attachments, hex_color, type
  ) values (
    v_uid,
    null,
    null,
    coalesce(p_new_master->>'title', v_master.title),
    case when p_new_master ? 'memo' then p_new_master->>'memo' else v_master.memo end,
    coalesce(nullif(p_new_master->>'start_time', '')::timestamptz, v_occ),
    coalesce(nullif(p_new_master->>'end_time', '')::timestamptz, v_occ + (v_master.end_time - v_master.start_time)),
    coalesce((p_new_master->>'is_all_day')::boolean, v_master.is_all_day, false),
    nullif(p_new_master->>'recurrence_rule', ''),
    coalesce(p_new_master->'reminders', v_master.reminders, '[]'::jsonb),
    coalesce(p_new_master->'attachments', v_master.attachments, '[]'::jsonb),
    case when p_new_master ? 'hex_color' then p_new_master->>'hex_color' else v_master.hex_color end,
    'EVENT'
  )
  returning id into v_new_id;

  if p_category_ids is not null then
    if array_length(p_category_ids, 1) > 0 then
      insert into public.activity_category_map (activity_id, category_id)
      select v_new_id, cid
      from unnest(p_category_ids) as cid
      join public.categories c on c.id = cid and c.user_id = v_uid
      on conflict do nothing;
    end if;
  else
    insert into public.activity_category_map (activity_id, category_id)
    select v_new_id, mcm.category_id
    from public.activity_category_map mcm
    where mcm.activity_id = v_master_id
    on conflict do nothing;
  end if;

  if p_shape_changed then
    -- 일정 형태(시각·요일·RRULE 패턴) 변경 시 이후 예외·EXDATE·레거시 마커 정리
    update public.activities
    set deleted_at = now()
    where parent_activity_id = v_master_id
      and user_id = v_uid
      and deleted_at is null
      and (
        original_start_time >= v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
        )
      );

    delete from public.activity_exdates
    where activity_id = v_master_id
      and user_id = v_uid
      and (
        original_start_time >= v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
        )
      );

    delete from public.activities
    where parent_activity_id = v_master_id
      and user_id = v_uid
      and deleted_at is not null
      and (
        original_start_time >= v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
        )
      );
  else
    -- 형태 불변 시 이후 override·exdate·레거시 마커를 새 마스터로 이관
    update public.activities
    set parent_activity_id = v_new_id,
        recurrence_rule = null
    where parent_activity_id = v_master_id
      and user_id = v_uid
      and (
        original_start_time >= v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
        )
      );

    update public.activity_exdates
    set activity_id = v_new_id
    where activity_id = v_master_id
      and user_id = v_uid
      and (
        original_start_time >= v_occ
        or (
          coalesce(v_master.is_all_day, false)
          and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
        )
      );
  end if;

  return v_new_id;
end $$;

create or replace function public.recurrence_delete_following(
  p_master_or_item uuid,
  p_occ timestamptz,
  p_old_rrule text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_master_id uuid;
  v_master record;
  v_occ timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(a.parent_activity_id, a.id)
    into v_master_id
  from public.activities a
  where a.id = p_master_or_item
    and a.user_id = v_uid;

  v_master_id := coalesce(v_master_id, p_master_or_item);

  select *
    into v_master
  from public.activities a
  where a.id = v_master_id
    and a.user_id = v_uid
  for update;

  if not found then
    return;
  end if;

  v_occ := case
    when coalesce(v_master.is_all_day, false)
      then (((p_occ at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
    else p_occ
  end;

  update public.activities
  set recurrence_rule = p_old_rrule
  where id = v_master_id
    and user_id = v_uid;

  update public.activities
  set deleted_at = now()
  where parent_activity_id = v_master_id
    and user_id = v_uid
    and deleted_at is null
    and (
      original_start_time >= v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
      )
    );

  delete from public.activity_exdates
  where activity_id = v_master_id
    and user_id = v_uid
    and (
      original_start_time >= v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
      )
    );

  delete from public.activities
  where parent_activity_id = v_master_id
    and user_id = v_uid
    and deleted_at is not null
    and (
      original_start_time >= v_occ
      or (
        coalesce(v_master.is_all_day, false)
        and (original_start_time at time zone 'Asia/Seoul')::date >= (v_occ at time zone 'Asia/Seoul')::date
      )
    );
end $$;

create or replace function public.reset_all_activities(p_mode text default 'local_and_disconnect')
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  if p_mode not in ('local_and_disconnect', 'remote_too') then
    raise exception 'Unsupported reset mode: %', p_mode;
  end if;

  if p_mode = 'local_and_disconnect' then
    perform set_config('calentask.outbox_suppress', 'on', true);
  end if;

  delete from public.activities
  where user_id = v_uid;

  delete from public.upload_history
  where user_id = v_uid;
end $$;

grant execute on function public.recurrence_edit_occurrence(uuid, timestamptz, jsonb, uuid[]) to authenticated;
grant execute on function public.recurrence_delete_occurrence(uuid, timestamptz) to authenticated;
grant execute on function public.recurrence_split_series(uuid, timestamptz, text, jsonb, uuid[], boolean) to authenticated;
grant execute on function public.recurrence_delete_following(uuid, timestamptz, text) to authenticated;
grant execute on function public.reset_all_activities(text) to authenticated;

notify pgrst, 'reload schema';
