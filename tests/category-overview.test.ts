import assert from 'node:assert/strict'
import test from 'node:test'
import type { Activity, Category } from '@/app/actions/calendar'
import { buildCategoryOverviewSnapshot, getKstMonthBounds } from '@/lib/categoryOverview'
import { SYS_ANNIVERSARY_CATEGORY } from '@/lib/systemCategories'
import { shouldOpenMobileInspectorSheet } from '@/components/system/InspectorSplit'

const workCategory: Category = {
  id: 'cat-work',
  user_id: 'user-1',
  name: '업무',
  hex_color: '#3B82F6',
  is_default: false,
}

const tripCategory: Category = {
  id: 'cat-trip',
  user_id: 'user-1',
  name: '출장',
  hex_color: '#EC4899',
  is_default: false,
}

function makeActivity(overrides: Partial<Activity>): Activity {
  return {
    id: 'act-1',
    user_id: 'user-1',
    title: '일정',
    start_time: '2026-12-08T01:00:00.000Z',
    end_time: '2026-12-08T02:00:00.000Z',
    is_all_day: false,
    memo: null,
    type: 'EVENT',
    hex_color: null,
    template_id: null,
    deleted_at: null,
    categories: [],
    attachments: [],
    reminders: null,
    recurrence_rule: null,
    parent_activity_id: null,
    original_start_time: null,
    ...overrides,
  }
}

test('데스크톱에서는 mobileInspectorOpen이 true여도 모바일 Sheet를 열지 않는다', () => {
  assert.equal(shouldOpenMobileInspectorSheet(true, true), false)
  assert.equal(shouldOpenMobileInspectorSheet(false, true), false)
  assert.equal(shouldOpenMobileInspectorSheet(true, false), true)
  assert.equal(shouldOpenMobileInspectorSheet(false, false), false)
})

test('KST 월 경계 계산은 한국 시간 월초 00:00과 다음 달 1일 00:00을 정확히 산출한다', () => {
  // 2026-11-30T15:00:00Z === 2026-12-01T00:00:00+09:00
  const bounds = getKstMonthBounds(new Date('2026-11-30T15:00:00.000Z'))
  assert.equal(bounds.year, 2026)
  assert.equal(bounds.month, 12)
  assert.equal(bounds.fromYmd, '2026-12-01')
  assert.equal(bounds.toYmd, '2026-12-31')
  assert.equal(bounds.startIso, '2026-11-30T15:00:00.000Z')
  assert.equal(bounds.endIso, '2026-12-31T15:00:00.000Z')
})

test('반복 일정은 전체 카테고리 지표에서 마스터 1건으로 집계하고 이번 달은 KST 발생 횟수·EXDATE를 반영한다', () => {
  const now = new Date('2026-12-08T05:00:00.000Z') // 2026-12-08 14:00 KST

  // 매주 화요일 10:00 KST 반복 일정 (2026-12월 화요일: 1, 8, 15, 22, 29일 → 5회 중 15일은 EXDATE 제외, 22일은 레거시 삭제 마커 제외 → 3회)
  const weeklyMaster = makeActivity({
    id: 'master-weekly',
    title: '주간 업무 회의',
    start_time: '2026-12-01T01:00:00.000Z', // 2026-12-01 10:00 KST (화)
    end_time: '2026-12-01T02:00:00.000Z',
    recurrence_rule: 'FREQ=WEEKLY;BYDAY=TU',
    categories: [workCategory],
  })

  const legacyDeletedChild = makeActivity({
    id: 'child-deleted',
    title: '주간 업무 회의',
    start_time: '2026-12-22T01:00:00.000Z',
    end_time: '2026-12-22T02:00:00.000Z',
    parent_activity_id: 'master-weekly',
    original_start_time: '2026-12-22T01:00:00.000Z',
    deleted_at: '2026-12-02T00:00:00.000Z',
    categories: [workCategory],
  })

  // KST 월 경계 테스트: 2026-11-30T15:00:00Z = 2026-12-01 00:00 KST (포함)
  const kstDecStart = makeActivity({
    id: 'kst-dec-start',
    title: '12월 첫 순간 일정',
    start_time: '2026-11-30T15:00:00.000Z',
    end_time: '2026-11-30T16:00:00.000Z',
    categories: [],
  })

  // KST 다음 달 경계 테스트: 2026-12-31T15:00:00Z = 2027-01-01 00:00 KST (제외)
  const kstJanStart = makeActivity({
    id: 'kst-jan-start',
    title: '1월 첫 순간 일정',
    start_time: '2026-12-31T15:00:00.000Z',
    end_time: '2026-12-31T16:00:00.000Z',
    categories: [tripCategory],
  })

  const academicEvent = makeActivity({
    id: 'academic:aca-1',
    title: '겨울방학식',
    start_time: '2026-12-24T00:00:00+09:00',
    end_time: '2026-12-24T23:59:59+09:00',
    is_all_day: true,
    categories: [tripCategory],
    calendar_source: 'academic',
    isReadOnly: true,
  })

  const snapshot = buildCategoryOverviewSnapshot({
    activities: [weeklyMaster, legacyDeletedChild, kstDecStart, kstJanStart],
    monthActivities: [weeklyMaster, legacyDeletedChild, kstDecStart, kstJanStart],
    monthExdates: [
      {
        activity_id: 'master-weekly',
        original_start_time: '2026-12-15T01:00:00.000Z',
      },
    ],
    academicEvents: [academicEvent],
    anniversaries: [
      {
        id: 'ann-1',
        user_id: 'user-1',
        title: '개교기념일',
        base_date: '2026-05-15',
        is_lunar: false,
      },
    ],
    now,
  })

  // 전체 items: 삭제/자식 제외한 topLevel(3) + academic(1) + anniversary(1) = 5건
  assert.equal(snapshot.items.length, 5)
  assert.equal(
    snapshot.items.filter((i) => i.categories.some((c) => c.id === workCategory.id)).length,
    1,
  )
  assert.equal(
    snapshot.items.filter((i) => i.categories.some((c) => c.id === tripCategory.id)).length,
    2,
  )
  const annItems = snapshot.items.filter((i) =>
    i.categories.some((c) => c.id === SYS_ANNIVERSARY_CATEGORY.id),
  )
  assert.equal(annItems.length, 1)
  assert.equal(annItems[0].id, 'anniversary:ann-1')

  // 이번 달 활성 일정: 주간 반복(3) + kstDecStart(1, 미분류) + academicEvent(1, 분류) = 5건
  assert.deepEqual(snapshot.thisMonth, {
    total: 5,
    categorized: 4,
    uncategorized: 1,
  })
})
