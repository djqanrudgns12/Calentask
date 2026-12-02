-- =============================================================================
-- [운영 DB 수동 승인 전용] PRD B단계 — 라우트 대상 캘린더 일괄 복구 런북
--   근거: docs/PRD_NAVER_CALDAV_GROUP_ROUTING.md 4절 R3, 부록 B
--
-- 무엇을 고치나
--   A단계 배포 전에 저장된 카테고리 라우트가 "동기화 꺼짐(ignore/import)" 캘린더를 가리키면
--   푸시 목적지 계산이 그 라우트를 건너뛰어 일정이 기본 캘린더에 머문다(버그 1).
--   이 런북은 그런 캘린더를 write로 켜고, 그 캘린더로 가야 할 기존 일정을 Outbox에 예약한다.
--   카드마다 있는 [켜고 일정 옮기기] 단추를 모든 사용자·캘린더에 한 번에 누르는 것과 같다.
--
-- 실행 전제
--   1. A·C·D·F단계 코드(커밋 2fa4e25 이후)가 운영에 배포되어 있어야 한다.
--   2. 운영 Supabase SQL Editor에서 사람이 직접, 단계 순서대로 실행한다(자동 실행 금지).
--   3. [0단계]를 먼저 실행해 대상 건수를 확인하고, 예상과 다르면 멈춘다.
--   4. 기본 대상은 Naver CalDAV 연결뿐이다. Google도 포함하려면 아래 매개변수의 providers를 바꾼다.
--
-- 알아 둘 점
--   - 데이터를 지우지 않는다. 바꾸는 것은 calendar_calendars.sync_role / full_resync_required,
--     sync_history(기록 추가), calendar_sync_outbox(예약 추가)뿐이다.
--   - 켜진 캘린더는 다음 동기화에서 처음부터 읽는다(full_resync_required). 그 캘린더에 원래 있던
--     네이버 일정도 연결의 가져오기 범위(기본: 오늘 이후)대로 Calentask에 들어온다(PRD 결정 D-1).
--   - 예약은 force=false다. 이미 제자리에 있는 일정은 워커가 "변경 사항 없음"으로 건너뛰고,
--     다른 캘린더에 있는 일정만 MOVE(실패 시 PUT+DELETE)로 옮긴다.
--   - 미러 게이트가 pending인 연결은 푸시가 멈춰 있어 예약만 쌓인다([0단계] B-2로 확인).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- [0단계] 읽기 전용 진단 — 바꾸는 것 없음
-- -----------------------------------------------------------------------------

-- 0-1. 켜야 할 라우트 대상 캘린더 (연결·캘린더별, 배정 카테고리 수)
with conns as (
  select cc.id, cc.user_id, cc.provider, cc.settings
  from public.calendar_connections cc
  where cc.provider = any (array['naver_caldav']::text[])
    and cc.engine_version = 2
),
routes as (
  select c.id as connection_id, r->>'categoryId' as category_id, r->>'calendarKey' as calendar_key
  from conns c
  cross join lateral jsonb_array_elements(coalesce(c.settings->'routes', '[]'::jsonb)) as t(r)
)
select
  cal.connection_id,
  cal.id as calendar_row_id,
  cal.display_name,
  cal.sync_role as current_role,
  cal.is_writable,
  cal.supports_vevent,
  count(distinct ro.category_id) as routed_category_count
from routes ro
join public.calendar_calendars cal
  on cal.connection_id = ro.connection_id and cal.remote_key = ro.calendar_key
where cal.removed_at is null
  and cal.sync_role <> 'write'
group by 1, 2, 3, 4, 5, 6
order by 1, 3;
-- is_writable=false 또는 supports_vevent=false인 행은 켜지 않는다(쓸 수 없는 캘린더). 사용자에게 재배정 안내.

-- 0-2. 이동 예약 대상 일정 수 (연결별)
with conns as (
  select cc.id, cc.user_id, cc.settings
  from public.calendar_connections cc
  where cc.provider = any (array['naver_caldav']::text[])
    and cc.engine_version = 2
),
routes as (
  select c.id as connection_id, c.user_id, r->>'categoryId' as category_id, r->>'calendarKey' as calendar_key
  from conns c
  cross join lateral jsonb_array_elements(coalesce(c.settings->'routes', '[]'::jsonb)) as t(r)
),
targets as (
  select distinct ro.connection_id, ro.user_id, cal.remote_key
  from routes ro
  join public.calendar_calendars cal
    on cal.connection_id = ro.connection_id and cal.remote_key = ro.calendar_key
  where cal.removed_at is null
    and cal.sync_role <> 'write'
    and cal.is_writable
    and cal.supports_vevent
)
select t.connection_id, count(distinct a.id) as activity_count
from targets t
join routes ro on ro.connection_id = t.connection_id and ro.calendar_key = t.remote_key
join public.activity_category_map m on m.category_id::text = ro.category_id
join public.activities a on a.id = m.activity_id and a.user_id = t.user_id
where a.deleted_at is null
  and a.parent_activity_id is null
  and coalesce(a.type::text, 'EVENT') = 'EVENT'
  and not exists (
    select 1 from public.calendar_event_links l
    where l.connection_id = t.connection_id
      and l.activity_id = a.id
      and (l.sync_state = 'detached' or l.read_only)
  )
group by 1
order by 1;

-- 0-3. 미러 게이트 대기(푸시 정지) 연결 — 있으면 사용자가 게이트를 확인해야 이동이 실제로 일어난다
select id as connection_id, settings->'mirrorGate'->>'status' as mirror_gate
from public.calendar_connections
where provider = 'naver_caldav'
  and settings->'mirrorGate'->>'status' = 'pending';


-- -----------------------------------------------------------------------------
-- [1단계] 복구 — 아래 begin ~ commit을 한 번에 실행한다
--   매개변수: providers(기본 naver_caldav만), only_user_id(특정 사용자만 할 때 uuid, 전체는 null)
-- -----------------------------------------------------------------------------
begin;

create temp table _phase_b_params on commit drop as
select
  array['naver_caldav']::text[] as providers,  -- Google 포함: array['naver_caldav','google']
  null::uuid as only_user_id;                   -- 한 사용자만: 'xxxxxxxx-...'::uuid

create temp table _phase_b_conns on commit drop as
select cc.id, cc.user_id, cc.provider, cc.settings
from public.calendar_connections cc, _phase_b_params p
where cc.provider = any (p.providers)
  and cc.engine_version = 2
  and (p.only_user_id is null or cc.user_id = p.only_user_id);

create temp table _phase_b_routes on commit drop as
select c.id as connection_id, c.user_id, c.provider,
       r->>'categoryId' as category_id, r->>'calendarKey' as calendar_key
from _phase_b_conns c
cross join lateral jsonb_array_elements(coalesce(c.settings->'routes', '[]'::jsonb)) as t(r);

-- 켤 캘린더(쓰기 가능·VEVENT·제거되지 않음·아직 write가 아님)
create temp table _phase_b_targets on commit drop as
select distinct
  ro.connection_id, ro.user_id, ro.provider,
  cal.id as calendar_row_id, cal.remote_key, cal.display_name, cal.sync_role as prev_role
from _phase_b_routes ro
join public.calendar_calendars cal
  on cal.connection_id = ro.connection_id and cal.remote_key = ro.calendar_key
where cal.removed_at is null
  and cal.sync_role <> 'write'
  and cal.is_writable
  and cal.supports_vevent;

-- 그 캘린더로 배정된 카테고리의 기존 일정(반복 예외·삭제·할 일·연동 분리·읽기 전용 제외)
create temp table _phase_b_affected on commit drop as
select distinct t.connection_id, a.id as activity_id
from _phase_b_targets t
join _phase_b_routes ro on ro.connection_id = t.connection_id and ro.calendar_key = t.remote_key
join public.activity_category_map m on m.category_id::text = ro.category_id
join public.activities a on a.id = m.activity_id and a.user_id = t.user_id
where a.deleted_at is null
  and a.parent_activity_id is null
  and coalesce(a.type::text, 'EVENT') = 'EVENT'
  and not exists (
    select 1 from public.calendar_event_links l
    where l.connection_id = t.connection_id
      and l.activity_id = a.id
      and (l.sync_state = 'detached' or l.read_only)
  );

-- 1-1. 캘린더 켜기(write) + 처음부터 다시 읽기
update public.calendar_calendars cal
set sync_role = 'write',
    full_resync_required = true,
    updated_at = now()
from _phase_b_targets t
where cal.id = t.calendar_row_id
  and cal.sync_role <> 'write';

-- 1-2. 되돌리기용 기록(원래 역할·행 ID)
insert into public.sync_history (
  user_id, connection_id, provider, calendar_id, calendar_name,
  action, status, error_message, metadata
)
select
  t.user_id, t.connection_id, t.provider, 'ALL', t.display_name,
  'UPDATED', 'SUCCESS',
  'B단계 일괄 복구: 카테고리가 배정된 캘린더를 동기화 대상으로 켰습니다.',
  jsonb_build_object(
    'kind', 'route_target_promoted',
    'source', 'phase_b_runbook',
    'prevRole', t.prev_role,
    'calendarRowId', t.calendar_row_id
  )
from _phase_b_targets t;

-- 1-3. 이동 예약(연결별, force=false)
select
  connection_id,
  public.sync_enqueue_outbox_items(connection_id, array_agg(activity_id), 'UPSERT', false) as enqueued
from _phase_b_affected
group by connection_id
order by connection_id;

-- 1-4. 이번에 켠 캘린더 요약(커밋 전 확인용)
select t.connection_id, t.display_name, t.prev_role, cal.sync_role as now_role, cal.full_resync_required
from _phase_b_targets t
join public.calendar_calendars cal on cal.id = t.calendar_row_id
order by 1, 2;

commit;
-- 결과가 예상과 다르면 commit 대신 rollback; 을 실행한다(이 묶음 안의 변경이 모두 취소됨).


-- -----------------------------------------------------------------------------
-- [2단계] 실행 — SQL 아님
--   해당 사용자가 Calentask를 열고 외부 연동 → Naver 카드의 [지금 동기화]를 누른다
--   (또는 sync-poll 크론 1회). 먼저 켜진 캘린더를 읽어 기존 사본과 연결한 뒤 예약된 이동을 처리한다.
--   쓰기 직후 킥(일정 수정)만으로는 pull이 돌지 않으므로 [지금 동기화]를 권장한다.
-- -----------------------------------------------------------------------------


-- -----------------------------------------------------------------------------
-- [3단계] 확인 — 읽기 전용
-- -----------------------------------------------------------------------------

-- 3-1. 아직 꺼져 있는 라우트 대상(쓰기 가능한 것은 0행이어야 정상)
with conns as (
  select cc.id, cc.settings
  from public.calendar_connections cc
  where cc.provider = any (array['naver_caldav']::text[])
    and cc.engine_version = 2
),
routes as (
  select c.id as connection_id, r->>'calendarKey' as calendar_key
  from conns c
  cross join lateral jsonb_array_elements(coalesce(c.settings->'routes', '[]'::jsonb)) as t(r)
)
select distinct cal.connection_id, cal.display_name, cal.sync_role, cal.is_writable
from routes ro
join public.calendar_calendars cal
  on cal.connection_id = ro.connection_id and cal.remote_key = ro.calendar_key
where cal.removed_at is null
  and cal.sync_role <> 'write';

-- 3-2. 예약 처리 상태(PENDING이 남아 있으면 [지금 동기화]가 아직 안 돈 것, FAILED는 last_error 확인)
select o.connection_id, o.status, count(*) as items, max(o.updated_at) as last_update
from public.calendar_sync_outbox o
where o.connection_id in (
  select distinct h.connection_id
  from public.sync_history h
  where h.metadata->>'source' = 'phase_b_runbook'
)
  and o.created_at > now() - interval '1 day'
group by 1, 2
order by 1, 2;

-- 3-3. 이번 복구 기록
select h.created_at, h.connection_id, h.calendar_name, h.metadata->>'prevRole' as prev_role
from public.sync_history h
where h.metadata->>'source' = 'phase_b_runbook'
order by h.created_at desc;

-- 3-4. 캘린더 간 이동 결과(최근 1일, 워커 기록) — 실패가 있으면 error_message 확인
select h.status, count(*) as entries
from public.sync_history h
where h.provider = 'naver_caldav'
  and h.created_at > now() - interval '1 day'
  and h.action in ('UPDATED', 'ERROR')
group by 1
order by 1;


-- -----------------------------------------------------------------------------
-- [되돌리기] 필요할 때만 — 켠 캘린더의 역할을 원래대로(ignore/import) 돌린다
--   - 기본 쓰기 캘린더로 바뀐 행은 건드리지 않는다(제약: 기본 쓰기는 write여야 함).
--   - 이미 옮겨진 일정은 그대로 남는다. 역할을 되돌리면 그 일정은 다음 수정 때 기본 캘린더로
--     다시 옮겨질 수 있으므로, 되돌리기 전에 사용자와 범위를 정한다.
--   - 예약된 Outbox 항목은 되돌릴 필요가 없다(대상이 꺼지면 워커가 현재 위치를 유지하거나 건너뜀).
-- -----------------------------------------------------------------------------
-- begin;
--
-- update public.calendar_calendars cal
-- set sync_role = h.metadata->>'prevRole',
--     updated_at = now()
-- from public.sync_history h
-- where h.metadata->>'source' = 'phase_b_runbook'
--   and h.metadata->>'kind' = 'route_target_promoted'
--   and cal.id = (h.metadata->>'calendarRowId')::uuid
--   and cal.sync_role = 'write'
--   and not cal.is_default_write
--   and h.metadata->>'prevRole' in ('ignore', 'import');
--
-- insert into public.sync_history (user_id, connection_id, provider, calendar_id, calendar_name, action, status, error_message, metadata)
-- select cal.user_id, cal.connection_id, cc.provider, 'ALL', cal.display_name, 'UPDATED', 'SUCCESS',
--        'B단계 복구 되돌리기: 캘린더 역할을 원래대로 돌렸습니다.',
--        jsonb_build_object('kind', 'route_target_promotion_reverted', 'source', 'phase_b_runbook_revert')
-- from public.calendar_calendars cal
-- join public.calendar_connections cc on cc.id = cal.connection_id
-- where cal.sync_role <> 'write'
--   and cal.id in (
--     select (h.metadata->>'calendarRowId')::uuid
--     from public.sync_history h
--     where h.metadata->>'source' = 'phase_b_runbook'
--   );
--
-- commit;
