-- 동기화 오류 처리 강화: 읽기 전용 링크 Outbox 적재 차단 + 기존 오탐 일괄 정상화 (I-9)
-- 주의: 2회 이상 재적용해도 안전(Idempotent)하며, 모든 SECURITY DEFINER 함수는 search_path='' 및 service_role 전용 권한을 유지한다.

-- 1) 트리거 적재 함수: UPSERT/DELETE 모두 대상 연결의 read_only/detached/import-only 링크를 사전 제외
create or replace function private.calentask_enqueue_sync(p_user uuid, p_root uuid, p_op text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origin_conn uuid;
  v_origin_mirror_pending boolean := false;
  v_is_root_active_event boolean := false;
  v_origin_read_only boolean := false;
  v_conn record;
  v_link record;
  v_snapshot jsonb;
begin
  if p_user is null or p_root is null then
    return;
  end if;

  if coalesce(nullif(current_setting('calentask.outbox_suppress', true), ''), 'off') = 'on' then
    return;
  end if;

  v_origin_conn := nullif(current_setting('calentask.sync_origin', true), '')::uuid;

  if p_op = 'UPSERT' then
    select exists (
      select 1
      from public.activities a
      where a.id = p_root
        and a.user_id = p_user
        and a.deleted_at is null
        and coalesce(a.type::text, 'EVENT') = 'EVENT'
    ) into v_is_root_active_event;

    if not v_is_root_active_event then
      return;
    end if;
  end if;

  if v_origin_conn is not null then
    select coalesce((occ.settings->'mirrorGate'->>'status') = 'pending', false)
      into v_origin_mirror_pending
    from public.calendar_connections occ
    where occ.id = v_origin_conn;
  end if;

  if coalesce(current_setting('calentask.sync_origin_read_only', true), 'false') = 'true' then
    v_origin_read_only := true;
  elsif v_origin_conn is not null then
    select (
      coalesce(l.read_only, false)
      or exists (
        select 1
        from public.calendar_calendars cal
        where cal.connection_id = v_origin_conn
          and cal.remote_key = l.remote_calendar_key
          and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
      )
    )
    into v_origin_read_only
    from public.calendar_event_links l
    where l.connection_id = v_origin_conn
      and l.activity_id = p_root;

    v_origin_read_only := coalesce(v_origin_read_only, false);
  end if;

  for v_conn in
    select cc.*
    from public.calendar_connections cc
    where cc.user_id = p_user
      and cc.engine_version = 2
      and coalesce(cc.settings->>'direction', 'TWO_WAY') <> 'IMPORT_ONLY'
      and cc.id is distinct from v_origin_conn
  loop
    if v_origin_conn is not null and (
      coalesce(v_origin_mirror_pending, false)
      or coalesce((v_conn.settings->'mirrorGate'->>'status') = 'pending', false)
    ) then
      continue;
    end if;

    if v_origin_read_only and not coalesce((v_conn.settings->>'propagateImportedReadOnly')::boolean, false) then
      continue;
    end if;

    v_snapshot := null;

    if p_op = 'UPSERT' then
      -- I-9: 대상 연결에 이미 read_only / detached / 비쓰기 캘린더 링크가 있으면 푸시 Outbox를 만들지 않는다
      if exists (
        select 1
        from public.calendar_event_links l
        where l.connection_id = v_conn.id
          and l.activity_id = p_root
          and (
            coalesce(l.read_only, false) = true
            or l.sync_state = 'detached'
            or exists (
              select 1
              from public.calendar_calendars cal
              where cal.connection_id = v_conn.id
                and cal.remote_key = l.remote_calendar_key
                and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
            )
          )
      ) then
        continue;
      end if;
    elsif p_op = 'DELETE' then
      select l.remote_calendar_key, l.remote_event_id, l.ical_uid, l.sync_state, l.read_only
        into v_link
      from public.calendar_event_links l
      where l.connection_id = v_conn.id
        and l.activity_id = p_root;

      if not found or coalesce(v_link.read_only, false) or v_link.sync_state in ('remote_deleted', 'detached') then
        continue;
      end if;

      v_snapshot := jsonb_build_object(
        'remote_calendar_key', v_link.remote_calendar_key,
        'remote_event_id', v_link.remote_event_id,
        'ical_uid', v_link.ical_uid
      );
    end if;

    insert into public.calendar_sync_outbox (
      user_id,
      connection_id,
      activity_id,
      op,
      force,
      origin_connection_id,
      remote_snapshot,
      status,
      available_at
    ) values (
      p_user,
      v_conn.id,
      p_root,
      p_op,
      false,
      v_origin_conn,
      v_snapshot,
      'PENDING',
      now() + interval '1500 milliseconds'
    )
    on conflict (connection_id, activity_id) where (status = 'PENDING')
    do update set
      op = excluded.op,
      origin_connection_id = excluded.origin_connection_id,
      remote_snapshot = coalesce(excluded.remote_snapshot, public.calendar_sync_outbox.remote_snapshot),
      job_id = coalesce(excluded.job_id, public.calendar_sync_outbox.job_id),
      force = (public.calendar_sync_outbox.force or excluded.force),
      available_at = least(public.calendar_sync_outbox.available_at, excluded.available_at),
      updated_at = now();
  end loop;
end $$;

revoke all on function private.calentask_enqueue_sync(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.calentask_enqueue_sync(uuid, uuid, text) to service_role;

-- 2) 단건·소량 수동 재전송 RPC: read_only 및 비쓰기 캘린더 링크 적재 차단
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

    if exists (
      select 1
      from public.calendar_event_links l
      where l.connection_id = p_conn
        and l.activity_id = v_aid
        and (
          coalesce(l.read_only, false) = true
          or exists (
            select 1
            from public.calendar_calendars cal
            where cal.connection_id = p_conn
              and cal.remote_key = l.remote_calendar_key
              and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
          )
        )
    ) then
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

revoke all on function public.sync_enqueue_outbox_items(uuid, uuid[], text, boolean) from public, anon, authenticated;
grant execute on function public.sync_enqueue_outbox_items(uuid, uuid[], text, boolean) to service_role;

-- 3) 기존 읽기 전용 링크 오류 오탐 일괄 정상화 + 대기 Outbox 정리 (멱등)
update public.calendar_event_links l
set
  read_only = true,
  sync_state = case when l.sync_state = 'error' then 'synced' else l.sync_state end,
  last_error = case when l.sync_state = 'error' then null else l.last_error end,
  last_error_at = case when l.sync_state = 'error' then null else l.last_error_at end,
  updated_at = now()
where (
  l.read_only = true
  or exists (
    select 1
    from public.calendar_calendars cal
    where cal.connection_id = l.connection_id
      and cal.remote_key = l.remote_calendar_key
      and (coalesce(cal.is_writable, true) = false or cal.sync_role = 'import')
  )
)
and (l.sync_state = 'error' or l.read_only = false);

update public.calendar_sync_outbox o
set
  status = 'CANCELLED',
  locked_by = null,
  locked_at = null,
  updated_at = now()
from public.calendar_event_links l
where o.connection_id = l.connection_id
  and o.activity_id = l.activity_id
  and o.status = 'PENDING'
  and l.read_only = true;

notify pgrst, 'reload schema';
