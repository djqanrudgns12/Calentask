-- =============================================================================
-- [운영 DB 수동 승인 전용] Phase 0B 무손실 알림 복구 런북 (PRD §3.1.2 / C1 + C3)
--
-- 실행 전제:
--   1. Phase 0 코드 + 마이그레이션 20261203000000 배포 완료 후 실행한다.
--   2. 만약 마이그레이션 20261205000000(activities.location)을 이미 적용한 상태라면
--      반드시 Step 4 실행 전에 `npx tsx scripts/backfill-location.ts --apply`를 먼저 완료해야
--      Naver FORCE push 시 원격 LOCATION이 덮어씌워지는 사고를 막을 수 있다.
--   3. 각 Step을 순서대로(Step 1 -> 배포 확인 -> Step 3 -> [필요시 location 백필] -> Step 4) 실행한다.
--   4. Step 4 완료 직후 write 킥이 아니라 UI "지금 동기화"(pull-first) 또는 sync-poll 크론을 1회 실행한다.
--   5. 자동 실행 금지! 운영 Supabase SQL Editor에서 사람이 직접 검토 후 단계별 실행한다.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- [Step 1] Naver 알림 임시 차단 + conditional_write: false 확정
--          (Naver Pull이 VALARM 부재 44건의 로컬 알림을 지우지 못하게 차단)
-- -----------------------------------------------------------------------------
begin;

update public.calendar_connections
set
  capabilities = jsonb_set(coalesce(capabilities, '{}'::jsonb), '{reminders}', 'false'::jsonb, true)
    || '{"conditional_write": false}'::jsonb,
  updated_at = now()
where provider = 'naver_caldav';

-- 점검: naver_caldav 모든 연결의 reminders=false 확인
select id, provider, status, capabilities
from public.calendar_connections
where provider = 'naver_caldav';

commit;

-- -----------------------------------------------------------------------------
-- [Step 2] 앱 코드 배포 확인 (수동)
--   - Vercel Production Ready(VALARM 생성 + hubCore C3 과도기 가드 포함 커밋) 확인 후 아래 진행.
-- -----------------------------------------------------------------------------

-- -----------------------------------------------------------------------------
-- [Step 3] Naver VALARM 미보유 링크 기준값 재정렬 (base_snapshot 내 reminders -> [])
--          raw_payload에 'BEGIN:VALARM'이 없는 Naver 링크들에 한해
--          base_snapshot.master.reminders 및 overrides[*].reminders 를 '[]'로 정렬하고
--          base_hash = null 로 비워 다음 pull 시 B=[], R=[] 이 되게 한다.
-- -----------------------------------------------------------------------------
begin;

-- 사전 대상 건수 점검
select count(*) as target_naver_links_without_valarm
from public.calendar_event_links l
join public.calendar_connections c on c.id = l.connection_id
where c.provider = 'naver_caldav'
  and coalesce(l.raw_payload, '') not ilike '%BEGIN:VALARM%'
  and l.base_snapshot is not null;

update public.calendar_event_links l
set
  base_snapshot = jsonb_set(
    case
      when jsonb_typeof(l.base_snapshot->'overrides') = 'object' then
        jsonb_set(
          l.base_snapshot,
          '{overrides}',
          coalesce((
            select jsonb_object_agg(
              kv.key,
              case
                when jsonb_typeof(kv.value) = 'object'
                  then jsonb_set(kv.value, '{reminders}', '[]'::jsonb, true)
                else kv.value
              end
            )
            from jsonb_each(l.base_snapshot->'overrides') kv
          ), '{}'::jsonb),
          true
        )
      else l.base_snapshot
    end,
    '{master,reminders}',
    '[]'::jsonb,
    true
  ),
  base_hash = null,
  updated_at = now()
from public.calendar_connections c
where c.id = l.connection_id
  and c.provider = 'naver_caldav'
  and coalesce(l.raw_payload, '') not ilike '%BEGIN:VALARM%'
  and l.base_snapshot is not null;

commit;

-- -----------------------------------------------------------------------------
-- [Step 4] Naver 로컬 알림 보유건(약 44건) + Google 알림 보유건 FORCE 선적재 & capabilities 정식화
-- -----------------------------------------------------------------------------
begin;

-- 4A) Naver: 로컬 activities(마스터 또는 살아있는 override)에 알림이 있는 쓰기 가능 링크 FORCE enqueue
do $$
declare
  v_rec record;
  v_ids uuid[];
begin
  for v_rec in
    select id from public.calendar_connections where provider = 'naver_caldav' and status = 'active'
  loop
    select array_agg(distinct l.activity_id)
      into v_ids
    from public.calendar_event_links l
    join public.activities a on a.id = l.activity_id
    where l.connection_id = v_rec.id
      and l.read_only = false
      and l.sync_state not in ('detached', 'remote_deleted')
      and a.deleted_at is null
      and (
        jsonb_array_length(coalesce(a.reminders, '[]'::jsonb)) > 0
        or exists (
          select 1 from public.activities ov
          where ov.parent_activity_id = a.id
            and ov.deleted_at is null
            and jsonb_array_length(coalesce(ov.reminders, '[]'::jsonb)) > 0
        )
      );

    if v_ids is not null and array_length(v_ids, 1) > 0 then
      perform public.sync_enqueue_outbox_items(v_rec.id, v_ids, 'UPSERT', true);
    end if;
  end loop;
end $$;

-- 4B) Google: 로컬 알림 보유건 FORCE 선적재 (C3: R=[30] 덮어쓰기 방지)
do $$
declare
  v_rec record;
  v_ids uuid[];
begin
  for v_rec in
    select id from public.calendar_connections where provider = 'google' and status = 'active'
  loop
    select array_agg(distinct l.activity_id)
      into v_ids
    from public.calendar_event_links l
    join public.activities a on a.id = l.activity_id
    where l.connection_id = v_rec.id
      and l.read_only = false
      and l.sync_state not in ('detached', 'remote_deleted')
      and a.deleted_at is null
      and (
        jsonb_array_length(coalesce(a.reminders, '[]'::jsonb)) > 0
        or exists (
          select 1 from public.activities ov
          where ov.parent_activity_id = a.id
            and ov.deleted_at is null
            and jsonb_array_length(coalesce(ov.reminders, '[]'::jsonb)) > 0
        )
      );

    if v_ids is not null and array_length(v_ids, 1) > 0 then
      perform public.sync_enqueue_outbox_items(v_rec.id, v_ids, 'UPSERT', true);
    end if;
  end loop;
end $$;

-- 4C) 정식 capabilities 활성화
update public.calendar_connections
set
  capabilities = coalesce(capabilities, '{}'::jsonb) || jsonb_build_object(
    'etag_reliable', true,
    'conditional_write', false,
    'reminders', true,
    'supports_multiget', true,
    'can_create_calendar', false,
    'can_edit_calendar_meta', false
  ),
  updated_at = now()
where provider = 'naver_caldav';

update public.calendar_connections
set
  capabilities = coalesce(capabilities, '{}'::jsonb) || jsonb_build_object(
    'etag_reliable', true,
    'conditional_write', true,
    'reminders', true,
    'supports_multiget', false,
    'can_create_calendar', true,
    'can_edit_calendar_meta', true
  ),
  updated_at = now()
where provider = 'google';

-- 4D) 최종 확인: 각 연결 capabilities + 적재된 outbox 수 확인 (이후 sync-poll 크론 또는 UI "지금 동기화" 1회 실행)
select
  c.id,
  c.provider,
  c.status,
  c.capabilities,
  (select count(*) from public.calendar_sync_outbox o where o.connection_id = c.id and o.status = 'PENDING') as pending_outbox
from public.calendar_connections c
order by c.provider, c.created_at;

commit;
