-- 읽기 전용 진단 쿼리 (PRD 3.6 · 적용 전후 실행 및 결과 보관용)
-- 데이터 변경 쿼리 없음

-- D-1: activities 총 행 수 및 콘텐츠 해시 (P1 Expand+Backfill 전후 반드시 동일해야 함)
select
  count(*)::bigint as total_rows,
  md5(
    coalesce(
      string_agg(
        concat_ws(
          '|',
          id::text,
          coalesce(title, ''),
          coalesce(memo, ''),
          start_time::text,
          end_time::text,
          coalesce(is_all_day::text, ''),
          coalesce(recurrence_rule, ''),
          coalesce(deleted_at::text, ''),
          coalesce(parent_activity_id::text, ''),
          coalesce(original_start_time::text, ''),
          coalesce(type::text, '')
        ),
        E'\n' order by id
      ),
      ''
    )
  ) as content_md5
from public.activities;

-- D-2: 활성 반복 회차 예외 중복 (exact + 종일 마스터의 KST 날짜 논리 중복 포함)
select
  'exact' as check_kind,
  parent_activity_id,
  original_start_time::text as occ_key,
  count(*)::int as dup_count
from public.activities
where parent_activity_id is not null
  and deleted_at is null
  and original_start_time is not null
group by parent_activity_id, original_start_time
having count(*) > 1
union all
select
  'all_day_kst_date' as check_kind,
  ch.parent_activity_id,
  ((ch.original_start_time at time zone 'Asia/Seoul')::date)::text as occ_key,
  count(*)::int as dup_count
from public.activities ch
join public.activities m on m.id = ch.parent_activity_id
where ch.parent_activity_id is not null
  and ch.deleted_at is null
  and ch.original_start_time is not null
  and coalesce(m.is_all_day, false)
group by ch.parent_activity_id, (ch.original_start_time at time zone 'Asia/Seoul')::date
having count(*) > 1;

-- D-3: 동일 (user_id, google_event_id) 루트 중복 건수 (B2 탈락 후보)
select user_id, google_event_id, count(*)::int as dup_count
from public.activities
where google_event_id is not null
  and google_event_id <> 'ACADEMIC_SHEET'
  and parent_activity_id is null
  and coalesce(type::text, 'EVENT') = 'EVENT'
group by user_id, google_event_id
having count(*) > 1;

-- D-4: activity_category_map 타인 카테고리 참조 건수 (S4 영향 범위)
select count(*)::bigint as cross_owner_tag_rows
from public.activity_category_map m
join public.activities a on a.id = m.activity_id
join public.categories c on c.id = m.category_id
where a.user_id <> c.user_id;

-- D-5: 레거시 EXDATE 삭제 마커 vs activity_exdates 건수 비교
select
  (select count(*)::bigint
   from public.activities
   where parent_activity_id is not null and deleted_at is not null and original_start_time is not null) as legacy_exdate_markers,
  (select count(*)::bigint from public.activity_exdates) as activity_exdate_rows;

-- D-6: 활성 override와 exdate가 같은 회차에 공존하는 건수 (R2 잔재)
select
  o.parent_activity_id,
  o.original_start_time,
  e.id as exdate_id
from public.activities o
join public.activities m on m.id = o.parent_activity_id
join public.activity_exdates e
  on e.activity_id = o.parent_activity_id
 and (
   e.original_start_time = o.original_start_time
   or (
     coalesce(m.is_all_day, false)
     and (e.original_start_time at time zone 'Asia/Seoul')::date = (o.original_start_time at time zone 'Asia/Seoul')::date
   )
 )
where o.parent_activity_id is not null
  and o.deleted_at is null;

-- P5 사전 게이트 확인 쿼리 (0건이어야 P5 Contract 진입 가능)
select
  (select count(*)::bigint
   from public.calendar_connections c
   where c.status = 'active'
     and not exists (select 1 from public.calendar_connection_secrets s where s.connection_id = c.id)
  ) as active_connections_without_secret,
  (select count(*)::bigint
   from public.calendar_connections
   where engine_version = 1
  ) as remaining_v1_connections;
