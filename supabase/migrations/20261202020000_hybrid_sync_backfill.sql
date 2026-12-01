-- P1 무손실 백필 (INSERT ... SELECT 전용, 기존 public.activities UPDATE 0회)
-- 2회 반복 실행해도 멱등하다.

-- B1. 레거시 Google 사용자 → calendar_connections (engine_version=1: 트리거 적재 0건, 만료 계정 포함)
insert into public.calendar_connections (
  user_id,
  provider,
  status,
  engine_version,
  account_display,
  settings
)
select
  u.id,
  'google',
  case when u.google_refresh_token is not null then 'active' else 'needs_reauth' end,
  1,
  u.google_email,
  jsonb_build_object(
    'legacy_settings', coalesce(u.google_sync_settings, '{}'::jsonb),
    'legacy_write_calendar_id', u.google_sync_calendar_id,
    'legacy_write_calendar_name', u.google_sync_calendar_name
  )
from public.users u
where u.google_refresh_token is not null
   or u.is_google_linked = true
on conflict (user_id, provider) do nothing;

-- B2. 링크 복사 (루트 EVENT만, 원격 ID 중복은 활성·최신 1건만)
insert into public.calendar_event_links (
  user_id,
  connection_id,
  activity_id,
  remote_calendar_key,
  remote_event_id,
  ical_uid,
  legacy_synced_at,
  is_origin,
  sync_state
)
select distinct on (c.id, a.google_event_id)
  a.user_id,
  c.id,
  a.id,
  a.google_calendar_id,
  a.google_event_id,
  a.google_ical_uid,
  a.google_synced_at,
  a.google_event_id <> replace(a.id::text, '-', ''),
  case when a.deleted_at is not null then 'remote_deleted' else 'synced' end
from public.activities a
join public.calendar_connections c
  on c.user_id = a.user_id
 and c.provider = 'google'
where a.google_event_id is not null
  and a.google_event_id <> 'ACADEMIC_SHEET'
  and a.parent_activity_id is null
  and coalesce(a.type::text, 'EVENT') = 'EVENT'
order by c.id, a.google_event_id, (a.deleted_at is null) desc, a.google_synced_at desc nulls last, a.id
on conflict do nothing;

-- B3. EXDATE 복사 (삭제된 자식 = 회차 제외). 종일 마스터는 KST 자정으로 정규화
insert into public.activity_exdates (user_id, activity_id, original_start_time, source)
select
  ch.user_id,
  ch.parent_activity_id,
  case
    when coalesce(m.is_all_day, false)
      then (((ch.original_start_time at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
    else ch.original_start_time
  end,
  'legacy_backfill'
from public.activities ch
join public.activities m on m.id = ch.parent_activity_id
where ch.parent_activity_id is not null
  and ch.deleted_at is not null
  and ch.original_start_time is not null
on conflict (activity_id, original_start_time) do nothing;
