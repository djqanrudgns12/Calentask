-- P1 Expand: Google + Naver CalDAV 하이브리드 양방향 동기화 기반 스키마 (Additive Only)
-- 기존 데이터·동작 변화 없음 (engine_version = 1 유지, 2회 적용 멱등)

-- 0) 트리거 내부 헬퍼 격리용 private 스키마 (PostgREST 노출 원천 차단)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to postgres, service_role;

-- 1) 연결
create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'naver_caldav')),
  status text not null default 'active' check (status in ('active', 'paused', 'needs_reauth')),
  engine_version smallint not null default 1 check (engine_version in (1, 2)),
  account_ref_hash text,
  account_display text,
  settings jsonb not null default '{}'::jsonb,
  capabilities jsonb not null default '{}'::jsonb,
  lock_owner uuid,
  lock_expires_at timestamptz,
  rerun_requested boolean not null default false,
  generation bigint not null default 0,
  next_poll_at timestamptz not null default now(),
  last_pull_at timestamptz,
  last_push_at timestamptz,
  last_error text,
  consecutive_failures int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_connections_user_provider_key unique (user_id, provider)
);

-- 2) 비밀 (서버 전용 · 정책 0개 + FORCE RLS)
create table if not exists public.calendar_connection_secrets (
  connection_id uuid primary key references public.calendar_connections(id) on delete cascade,
  key_version smallint not null,
  iv_b64 text not null,
  tag_b64 text not null,
  ciphertext_b64 text not null,
  updated_at timestamptz not null default now()
);

-- 3) 원격 캘린더 (+watch 흡수)
create table if not exists public.calendar_calendars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  remote_key text not null,
  display_name text,
  color text,
  is_writable boolean not null default false,
  supports_vevent boolean not null default true,
  is_primary boolean not null default false,
  mirror_suspect boolean not null default false,
  sync_role text not null default 'ignore' check (sync_role in ('write', 'import', 'ignore')),
  is_default_write boolean not null default false,
  sync_token text,
  ctag text,
  full_resync_required boolean not null default true,
  last_synced_at timestamptz,
  removed_at timestamptz,
  watch_channel_id text,
  watch_resource_id text,
  watch_token_hash text,
  watch_expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_calendars_conn_remote_key unique (connection_id, remote_key),
  constraint calendar_calendars_write_requires_writable check (sync_role <> 'write' or is_writable),
  constraint calendar_calendars_default_requires_write check (not is_default_write or sync_role = 'write')
);
create unique index if not exists calendar_calendars_one_default_write
  on public.calendar_calendars (connection_id) where is_default_write;
create unique index if not exists calendar_calendars_watch_channel
  on public.calendar_calendars (watch_channel_id) where watch_channel_id is not null;
create index if not exists calendar_calendars_user on public.calendar_calendars (user_id);

-- 4) 이벤트 링크 (시리즈 루트 단위, Realtime 비발행)
create table if not exists public.calendar_event_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  remote_calendar_key text,
  remote_event_id text not null,
  ical_uid text,
  etag text,
  remote_updated_at timestamptz,
  base_snapshot jsonb,
  base_hash text,
  component_hashes jsonb not null default '{}'::jsonb,
  raw_payload text,
  preserved_recurrence text[] not null default '{}',
  is_origin boolean not null default false,
  read_only boolean not null default false,
  sync_state text not null default 'synced'
    check (sync_state in ('synced', 'pending', 'error', 'conflict', 'remote_deleted', 'detached')),
  last_error text,
  last_error_at timestamptz,
  remote_apply_count int not null default 0,
  remote_apply_window_at timestamptz,
  legacy_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists calendar_event_links_conn_activity
  on public.calendar_event_links (connection_id, activity_id);
create unique index if not exists calendar_event_links_conn_remote
  on public.calendar_event_links (connection_id, remote_event_id);
create index if not exists calendar_event_links_user_activity
  on public.calendar_event_links (user_id, activity_id);
create index if not exists calendar_event_links_user_uid
  on public.calendar_event_links (user_id, ical_uid) where ical_uid is not null;
create index if not exists calendar_event_links_attention
  on public.calendar_event_links (connection_id, sync_state) where sync_state <> 'synced';

-- 5) 잡 (Realtime 발행)
create table if not exists public.calendar_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  kind text not null check (kind in ('SEED_PULL', 'SEED_PUSH', 'FULL', 'FORCE', 'RETRY', 'ROUTE_MIGRATE')),
  status text not null default 'RUNNING' check (status in ('RUNNING', 'PAUSED', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
  total int not null default 0,
  processed int not null default 0,
  synced int not null default 0,
  skipped int not null default 0,
  failed int not null default 0,
  not_bumped int not null default 0,
  failed_items jsonb not null default '[]'::jsonb,
  recent_log jsonb not null default '[]'::jsonb,
  error_message text,
  heartbeat_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists calendar_sync_jobs_one_active
  on public.calendar_sync_jobs (connection_id) where status in ('RUNNING', 'PAUSED');
create index if not exists calendar_sync_jobs_user_created
  on public.calendar_sync_jobs (user_id, created_at desc);

-- 6) Outbox (DONE 행은 즉시 삭제, Realtime 비발행)
create table if not exists public.calendar_sync_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  activity_id uuid not null,
  op text not null check (op in ('UPSERT', 'DELETE')),
  force boolean not null default false,
  job_id uuid references public.calendar_sync_jobs(id) on delete set null,
  origin_connection_id uuid,
  remote_snapshot jsonb,
  status text not null default 'PENDING' check (status in ('PENDING', 'RUNNING', 'FAILED', 'SKIPPED', 'CANCELLED')),
  attempts int not null default 0,
  available_at timestamptz not null default now(),
  locked_by uuid,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists calendar_sync_outbox_pending_key
  on public.calendar_sync_outbox (connection_id, activity_id) where status = 'PENDING';
create index if not exists calendar_sync_outbox_ready
  on public.calendar_sync_outbox (connection_id, available_at) where status = 'PENDING';
create index if not exists calendar_sync_outbox_user
  on public.calendar_sync_outbox (user_id);

-- 7) 회차 제외(EXDATE) — updated_at 없음, Realtime 발행
create table if not exists public.activity_exdates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  original_start_time timestamptz not null,
  source text not null default 'local' check (source in ('local', 'google', 'naver_caldav', 'legacy_backfill')),
  created_at timestamptz not null default now(),
  constraint activity_exdates_master_occurrence unique (activity_id, original_start_time)
);
create index if not exists activity_exdates_user_master
  on public.activity_exdates (user_id, activity_id);

-- 8) 서버리스 레이트 리밋 카운터 (updated_at 없음, 정책 0개 + FORCE RLS)
create table if not exists public.sync_rate_limits (
  bucket_key text primary key,
  window_start timestamptz not null default now(),
  hit_count int not null default 1
);

-- 9) 기존 테이블 Additive 확장
alter table public.activities
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists content_updated_at timestamptz,
  add column if not exists content_origin_id uuid;

alter table public.sync_history
  add column if not exists connection_id uuid,
  add column if not exists provider text default 'google';

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sync_history_provider_check'
      and conrelid = 'public.sync_history'::regclass
  ) then
    alter table public.sync_history
      add constraint sync_history_provider_check check (provider in ('google', 'naver_caldav'));
  end if;
end $$;

create index if not exists idx_sync_history_connection
  on public.sync_history (connection_id) where connection_id is not null;

-- 10) updated_at 트리거 (updated_at 컬럼이 있는 6개 신규 테이블에만 부착)
do $$
declare
  tbl text;
  tables text[] := array[
    'calendar_connections',
    'calendar_connection_secrets',
    'calendar_calendars',
    'calendar_event_links',
    'calendar_sync_jobs',
    'calendar_sync_outbox'
  ];
begin
  foreach tbl in array tables loop
    execute format('drop trigger if exists %I on public.%I', 'on_' || tbl || '_updated', tbl);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.handle_updated_at()',
      'on_' || tbl || '_updated',
      tbl
    );
  end loop;
end $$;

-- 11) Realtime 발행 (멱등)
alter table public.calendar_sync_jobs replica identity full;
alter table public.activity_exdates replica identity full;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'calendar_sync_jobs'
    ) then
      alter publication supabase_realtime add table public.calendar_sync_jobs;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity_exdates'
    ) then
      alter publication supabase_realtime add table public.activity_exdates;
    end if;
  end if;
end $$;

-- 12) RLS & 권한
do $$
declare
  tbl text;
  select_only_tables text[] := array[
    'calendar_connections',
    'calendar_calendars',
    'calendar_event_links',
    'calendar_sync_jobs',
    'calendar_sync_outbox'
  ];
begin
  foreach tbl in array select_only_tables loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_select_own', tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      tbl || '_select_own',
      tbl
    );
  end loop;
end $$;

alter table public.calendar_connection_secrets enable row level security;
alter table public.calendar_connection_secrets force row level security;
revoke all on public.calendar_connection_secrets from public, anon, authenticated;

alter table public.sync_rate_limits enable row level security;
alter table public.sync_rate_limits force row level security;
revoke all on public.sync_rate_limits from public, anon, authenticated;

alter table public.activity_exdates enable row level security;
drop policy if exists activity_exdates_own on public.activity_exdates;
create policy activity_exdates_own
  on public.activity_exdates
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.activities a
      where a.id = activity_id and a.user_id = (select auth.uid())
    )
  );

-- 13) 콘텐츠 시각 트리거 + 경로 무관 Outbox 적재 트리거
create or replace function public.calentask_activity_content_changed(o public.activities, n public.activities)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (o.title, o.memo, o.start_time, o.end_time, o.is_all_day, o.recurrence_rule, o.reminders,
          o.deleted_at, o.type, o.parent_activity_id, o.original_start_time)
     is distinct from
         (n.title, n.memo, n.start_time, n.end_time, n.is_all_day, n.recurrence_rule, n.reminders,
          n.deleted_at, n.type, n.parent_activity_id, n.original_start_time);
$$;

create or replace function public.calentask_activities_content_clock()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.content_updated_at := now();
    new.content_origin_id := nullif(current_setting('calentask.sync_origin', true), '')::uuid;
  elsif public.calentask_activity_content_changed(old, new) then
    new.content_updated_at := now();
    new.content_origin_id := nullif(current_setting('calentask.sync_origin', true), '')::uuid;
  end if;
  return new;
end $$;

drop trigger if exists calentask_content_clock on public.activities;
create trigger calentask_content_clock
  before insert or update on public.activities
  for each row execute function public.calentask_activities_content_clock();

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

    if p_op = 'DELETE' then
      select l.remote_calendar_key, l.remote_event_id, l.ical_uid, l.sync_state
        into v_link
      from public.calendar_event_links l
      where l.connection_id = v_conn.id
        and l.activity_id = p_root;

      if not found or v_link.sync_state in ('remote_deleted', 'detached') then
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

create or replace function public.calentask_trg_activities_root_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.parent_activity_id is null
       and new.deleted_at is null
       and coalesce(new.type::text, 'EVENT') = 'EVENT' then
      perform private.calentask_enqueue_sync(new.user_id, new.id, 'UPSERT');
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.parent_activity_id is not null and old.parent_activity_id is not null then
      return new;
    end if;

    if not public.calentask_activity_content_changed(old, new) then
      return new;
    end if;

    if new.parent_activity_id is null then
      if (old.deleted_at is null and new.deleted_at is not null)
         or (coalesce(old.type::text, 'EVENT') = 'EVENT' and coalesce(new.type::text, 'EVENT') = 'TASK') then
        perform private.calentask_enqueue_sync(new.user_id, new.id, 'DELETE');
      elsif old.deleted_at is not null and new.deleted_at is not null then
        -- 이미 삭제 상태인 행의 메타 업데이트는 무시
        null;
      elsif new.deleted_at is null and coalesce(new.type::text, 'EVENT') = 'EVENT' then
        perform private.calentask_enqueue_sync(new.user_id, new.id, 'UPSERT');
      end if;
    end if;
  end if;

  return new;
end $$;

create or replace function public.calentask_trg_activities_root_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.parent_activity_id is null and coalesce(old.type::text, 'EVENT') = 'EVENT' then
    perform private.calentask_enqueue_sync(old.user_id, old.id, 'DELETE');
  end if;
  return old;
end $$;

create or replace function public.calentask_trg_activities_child_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.parent_activity_id is not null then
      perform private.calentask_enqueue_sync(new.user_id, new.parent_activity_id, 'UPSERT');
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if public.calentask_activity_content_changed(old, new) then
      if old.parent_activity_id is not null then
        perform private.calentask_enqueue_sync(old.user_id, old.parent_activity_id, 'UPSERT');
      end if;
      if new.parent_activity_id is not null and new.parent_activity_id is distinct from old.parent_activity_id then
        perform private.calentask_enqueue_sync(new.user_id, new.parent_activity_id, 'UPSERT');
      end if;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.parent_activity_id is not null then
      perform private.calentask_enqueue_sync(old.user_id, old.parent_activity_id, 'UPSERT');
    end if;
    return old;
  end if;
  return null;
end $$;

create or replace function public.calentask_trg_category_map_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_act_id uuid;
  v_row record;
begin
  v_act_id := case when tg_op = 'DELETE' then old.activity_id else new.activity_id end;
  select a.user_id, coalesce(a.parent_activity_id, a.id) as root_id
    into v_row
  from public.activities a
  where a.id = v_act_id;

  if found then
    perform private.calentask_enqueue_sync(v_row.user_id, v_row.root_id, 'UPSERT');
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function public.calentask_trg_exdates_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_master_id uuid;
begin
  if tg_op = 'DELETE' then
    v_user_id := old.user_id;
    v_master_id := old.activity_id;
  else
    v_user_id := new.user_id;
    v_master_id := new.activity_id;
  end if;

  perform private.calentask_enqueue_sync(v_user_id, v_master_id, 'UPSERT');
  return case when tg_op = 'DELETE' then old else new end;
end $$;

revoke all on function public.calentask_trg_activities_root_sync() from public, anon, authenticated;
revoke all on function public.calentask_trg_activities_root_before_delete() from public, anon, authenticated;
revoke all on function public.calentask_trg_activities_child_sync() from public, anon, authenticated;
revoke all on function public.calentask_trg_category_map_sync() from public, anon, authenticated;
revoke all on function public.calentask_trg_exdates_sync() from public, anon, authenticated;

drop trigger if exists calentask_activities_root_sync on public.activities;
create trigger calentask_activities_root_sync
  after insert or update on public.activities
  for each row execute function public.calentask_trg_activities_root_sync();

drop trigger if exists calentask_activities_root_before_delete on public.activities;
create trigger calentask_activities_root_before_delete
  before delete on public.activities
  for each row execute function public.calentask_trg_activities_root_before_delete();

drop trigger if exists calentask_activities_child_sync on public.activities;
create trigger calentask_activities_child_sync
  after insert or update or delete on public.activities
  for each row execute function public.calentask_trg_activities_child_sync();

drop trigger if exists calentask_category_map_sync on public.activity_category_map;
create trigger calentask_category_map_sync
  after insert or delete on public.activity_category_map
  for each row execute function public.calentask_trg_category_map_sync();

drop trigger if exists calentask_exdates_sync on public.activity_exdates;
create trigger calentask_exdates_sync
  after insert or delete on public.activity_exdates
  for each row execute function public.calentask_trg_exdates_sync();

notify pgrst, 'reload schema';
