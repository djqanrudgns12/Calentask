-- Phase 3: 정식 location(장소) 컬럼 및 양방향 동기화 확장 마이그레이션

-- 1) activities.location 컬럼 추가
alter table public.activities
  add column if not exists location text;

-- 2) 콘텐츠 변경 판별 함수에 location 포함 (F1: hex_color는 여전히 제외)
create or replace function public.calentask_activity_content_changed(o public.activities, n public.activities)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (o.title, o.memo, o.location, o.start_time, o.end_time, o.is_all_day, o.recurrence_rule, o.reminders,
          o.deleted_at, o.type, o.parent_activity_id, o.original_start_time)
     is distinct from
         (n.title, n.memo, n.location, n.start_time, n.end_time, n.is_all_day, n.recurrence_rule, n.reminders,
          n.deleted_at, n.type, n.parent_activity_id, n.original_start_time);
$$;

-- 3) sync_apply_remote: 마스터 + override location 반영 (unique_violation 격리 + presentation_hash 보존 유지)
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
          id, user_id, title, memo, location, start_time, end_time, is_all_day,
          recurrence_rule, reminders, type, deleted_at, attachments
        ) values (
          v_act_id,
          v_conn.user_id,
          coalesce(v_fields->>'title', ''),
          coalesce(v_fields->>'memo', ''),
          nullif(v_fields->>'location', ''),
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
          location = case when v_fields ? 'location' then nullif(v_fields->>'location', '') else a.location end,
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
              location = case when v_ov_fields ? 'location' then nullif(v_ov_fields->>'location', '') else o.location end,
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
              title, memo, location, start_time, end_time, is_all_day,
              recurrence_rule, reminders, type, deleted_at, attachments
            )
            select
              coalesce(nullif(v_ov->>'activity_id', '')::uuid, gen_random_uuid()),
              v_conn.user_id,
              v_act_id,
              v_occ,
              coalesce(v_ov_fields->>'title', m.title),
              case when v_ov_fields ? 'memo' then v_ov_fields->>'memo' else m.memo end,
              case when v_ov_fields ? 'location' then nullif(v_ov_fields->>'location', '') else m.location end,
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
            etag, remote_updated_at, base_snapshot, base_hash, presentation_hash, component_hashes,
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
            case when v_link ? 'presentation_hash' then nullif(v_link->>'presentation_hash', '') else null end,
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
            presentation_hash = case
              when v_link ? 'presentation_hash' then excluded.presentation_hash
              else public.calendar_event_links.presentation_hash
            end,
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
          presentation_hash = case when v_link ? 'presentation_hash' then nullif(v_link->>'presentation_hash', '') else presentation_hash end,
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

-- 4) 반복 편집 RPC 2종: location 읽기/쓰기/마스터 상속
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
      location = case when p_patch ? 'location' then nullif(p_patch->>'location', '') else o.location end,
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
      title, memo, location, start_time, end_time, is_all_day,
      recurrence_rule, reminders, attachments, hex_color, type
    ) values (
      v_uid,
      v_master_id,
      v_occ,
      coalesce(p_patch->>'title', v_master.title),
      case when p_patch ? 'memo' then p_patch->>'memo' else v_master.memo end,
      case when p_patch ? 'location' then nullif(p_patch->>'location', '') else v_master.location end,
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
    title, memo, location, start_time, end_time, is_all_day,
    recurrence_rule, reminders, attachments, hex_color, type
  ) values (
    v_uid,
    null,
    null,
    coalesce(p_new_master->>'title', v_master.title),
    case when p_new_master ? 'memo' then p_new_master->>'memo' else v_master.memo end,
    case when p_new_master ? 'location' then nullif(p_new_master->>'location', '') else v_master.location end,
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

grant execute on function public.recurrence_edit_occurrence(uuid, timestamptz, jsonb, uuid[]) to authenticated;
grant execute on function public.recurrence_split_series(uuid, timestamptz, text, jsonb, uuid[], boolean) to authenticated;

notify pgrst, 'reload schema';
