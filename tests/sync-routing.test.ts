import assert from 'node:assert/strict'
import test from 'node:test'
import {
  diffNewRouteAssignments,
  findInactiveRouteTarget,
  pickDestinationForActivity,
  planRouteTargetPromotions,
  type RouteCalendarInfo,
} from '@/lib/sync/hubCore'
import type { CalendarCursorState, ConnectionSettings, SyncRoute } from '@/lib/sync/types'

function cursor(
  remoteKey: string,
  syncRole: CalendarCursorState['syncRole'],
  opts: { isDefaultWrite?: boolean; isWritable?: boolean } = {}
): CalendarCursorState {
  return {
    remoteKey,
    syncRole,
    isDefaultWrite: Boolean(opts.isDefaultWrite),
    isWritable: opts.isWritable ?? true,
    syncToken: null,
    ctag: null,
    fullResyncRequired: false,
  }
}

const MY = '/caldav/u/calendar/my/'
const WORK = '/caldav/u/calendar/work/'
const SHARED = '/caldav/u/calendar/shared/'

test('버그 1 재현: 라우트 대상이 ignore면 목적지가 기본 캘린더로 떨어진다', () => {
  const calendars = [cursor(MY, 'write', { isDefaultWrite: true }), cursor(WORK, 'ignore')]
  const settings: ConnectionSettings = { routes: [{ categoryId: 'cat-work', calendarKey: WORK }] }

  const dest = pickDestinationForActivity(['cat-work'], calendars, MY, settings)
  assert.equal(dest?.calendarKey, MY)

  const skipped = findInactiveRouteTarget(['cat-work'], calendars, settings)
  assert.deepEqual(skipped, { categoryId: 'cat-work', calendarKey: WORK, reason: 'target_not_active' })
})

test('R1: 승격 계획은 쓰기 가능한 비활성 대상만 고르고, 쓸 수 없거나 사라진 대상은 무효로 분리한다', () => {
  const routes: SyncRoute[] = [
    { categoryId: 'cat-work', calendarKey: WORK },
    { categoryId: 'cat-work-2', calendarKey: WORK },
    { categoryId: 'cat-my', calendarKey: MY },
    { categoryId: 'cat-shared', calendarKey: SHARED },
    { categoryId: 'cat-gone', calendarKey: '/caldav/u/calendar/gone/' },
  ]
  const calendars: RouteCalendarInfo[] = [
    { remoteKey: MY, syncRole: 'write', isWritable: true },
    { remoteKey: WORK, syncRole: 'ignore', isWritable: true },
    { remoteKey: SHARED, syncRole: 'import', isWritable: false },
  ]

  const plan = planRouteTargetPromotions(routes, calendars)
  assert.deepEqual(plan.promote, [WORK])
  assert.deepEqual(plan.invalid, [
    { calendarKey: SHARED, reason: 'target_readonly' },
    { calendarKey: '/caldav/u/calendar/gone/', reason: 'target_missing' },
  ])
})

test('R1: 예전 import(읽기 전용) 상태의 쓰기 가능 캘린더도 승격 대상이다', () => {
  const plan = planRouteTargetPromotions(
    [{ categoryId: 'cat-work', calendarKey: WORK }],
    [{ remoteKey: WORK, syncRole: 'import', isWritable: true }]
  )
  assert.deepEqual(plan.promote, [WORK])
})

test('R1: VEVENT를 지원하지 않거나 제거된 캘린더는 승격하지 않는다', () => {
  const plan = planRouteTargetPromotions(
    [
      { categoryId: 'a', calendarKey: WORK },
      { categoryId: 'b', calendarKey: MY },
    ],
    [
      { remoteKey: WORK, syncRole: 'ignore', isWritable: true, supportsVevent: false },
      { remoteKey: MY, syncRole: 'ignore', isWritable: true, removed: true },
    ]
  )
  assert.deepEqual(plan.promote, [])
  assert.deepEqual(plan.invalid, [
    { calendarKey: WORK, reason: 'target_readonly' },
    { calendarKey: MY, reason: 'target_missing' },
  ])
})

test('R1 적용 후: 승격된 대상이면 라우트대로 목적지가 정해지고 건너뜀 경고가 사라진다', () => {
  const calendars = [cursor(MY, 'write', { isDefaultWrite: true }), cursor(WORK, 'write')]
  const settings: ConnectionSettings = { routes: [{ categoryId: 'cat-work', calendarKey: WORK }] }

  assert.equal(pickDestinationForActivity(['cat-work'], calendars, MY, settings)?.calendarKey, WORK)
  assert.equal(findInactiveRouteTarget(['cat-work'], calendars, settings), null)
})

test('R2: 더 앞선 라우트가 유효하면 뒤쪽 비활성 라우트는 경고하지 않는다', () => {
  const calendars = [cursor(MY, 'write', { isDefaultWrite: true }), cursor(WORK, 'ignore')]
  const settings: ConnectionSettings = {
    routes: [
      { categoryId: 'cat-my', calendarKey: MY },
      { categoryId: 'cat-work', calendarKey: WORK },
    ],
  }
  assert.equal(findInactiveRouteTarget(['cat-my', 'cat-work'], calendars, settings), null)
})

test('R2: 목록에서 빠진 캘린더·쓰기 권한 없는 캘린더는 각각의 이유로 보고한다', () => {
  const settings: ConnectionSettings = { routes: [{ categoryId: 'cat-work', calendarKey: WORK }] }
  assert.equal(
    findInactiveRouteTarget(['cat-work'], [cursor(MY, 'write', { isDefaultWrite: true })], settings)?.reason,
    'target_missing'
  )
  assert.equal(
    findInactiveRouteTarget(['cat-work'], [cursor(WORK, 'import', { isWritable: false })], settings)?.reason,
    'target_readonly'
  )
})

test('라우트가 없는 카테고리는 경고 대상이 아니다', () => {
  const calendars = [cursor(MY, 'write', { isDefaultWrite: true })]
  assert.equal(findInactiveRouteTarget(['cat-none'], calendars, { routes: [] }), null)
})

test('R1: 새로 배정되거나 대상이 바뀐 라우트만 승격 후보로 본다(다른 설정 저장은 예전 라우트를 켜지 않음)', () => {
  const prev: SyncRoute[] = [
    { categoryId: 'cat-legacy', calendarKey: WORK },
    { categoryId: 'cat-my', calendarKey: MY },
  ]
  // 방향·우선순위만 바꾼 저장: 같은 라우트 순서만 바뀜
  assert.deepEqual(diffNewRouteAssignments(prev, [...prev].reverse()), [])
  // 새 카테고리 배정 + 기존 카테고리 대상 변경
  const next: SyncRoute[] = [
    { categoryId: 'cat-legacy', calendarKey: WORK },
    { categoryId: 'cat-my', calendarKey: SHARED },
    { categoryId: 'cat-new', calendarKey: WORK, privacy: 'private' },
  ]
  assert.deepEqual(
    diffNewRouteAssignments(prev, next).map((r) => r.categoryId),
    ['cat-my', 'cat-new']
  )
})
