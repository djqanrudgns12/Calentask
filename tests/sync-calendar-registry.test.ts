import assert from 'node:assert/strict'
import test from 'node:test'
import { planCalendarRegistrySync, type CalendarRegistryRow } from '@/lib/sync/hubCore'
import type { RemoteCalendar } from '@/lib/sync/types'

const WORK = '/caldav/u/calendar/work/'
const MY = '/caldav/u/calendar/my/'
const NEW = '/caldav/u/calendar/new/'

function row(remoteKey: string, over: Partial<CalendarRegistryRow> = {}): CalendarRegistryRow {
  return {
    id: `id-${remoteKey}`,
    remote_key: remoteKey,
    display_name: '이름',
    color: '#111111',
    is_writable: true,
    supports_vevent: true,
    is_primary: false,
    mirror_suspect: false,
    sync_role: 'write',
    is_default_write: false,
    removed_at: null,
    ...over,
  }
}

function remote(remoteKey: string, over: Partial<RemoteCalendar> = {}): RemoteCalendar {
  return {
    remoteKey,
    displayName: '이름',
    color: '#111111',
    isWritable: true,
    supportsVevent: true,
    isPrimary: false,
    mirrorSuspect: false,
    ...over,
  }
}

test('R20: 네이버 앱에서 새로 만든 캘린더는 ignore로 등록한다(배정하면 R1로 켜짐)', () => {
  const plan = planCalendarRegistrySync(
    [row(MY, { is_default_write: true })],
    [remote(MY), remote(NEW, { displayName: '새 그룹' })],
    'naver_caldav'
  )
  assert.equal(plan.inserts.length, 1)
  assert.equal(plan.inserts[0].remote_key, NEW)
  assert.equal(plan.inserts[0].sync_role, 'ignore')
  assert.equal(plan.inserts[0].is_default_write, false)
  assert.deepEqual(plan.removals, [])
})

test('R20: 원격에서 사라진 캘린더는 removed_at만 표시하고, 다시 나타나면 복원한다', () => {
  const gone = planCalendarRegistrySync([row(MY), row(WORK)], [remote(MY)], 'naver_caldav')
  assert.deepEqual(
    gone.removals.map((r) => r.remoteKey),
    [WORK]
  )

  const back = planCalendarRegistrySync(
    [row(MY), row(WORK, { removed_at: '2026-12-01T00:00:00Z' })],
    [remote(MY), remote(WORK)],
    'naver_caldav'
  )
  assert.deepEqual(back.updates, [{ id: `id-${WORK}`, patch: { removed_at: null } }])
})

test('R20: 원격 목록이 비어 있으면 일시 오류로 보고 아무것도 제거하지 않는다', () => {
  const plan = planCalendarRegistrySync([row(MY), row(WORK)], [], 'naver_caldav')
  assert.deepEqual(plan.removals, [])
  assert.deepEqual(plan.inserts, [])
})

test('R20: 이름·색 변경을 반영하고, 쓸 수 없게 된 write 캘린더는 import로 낮추며 기본 쓰기를 해제한다', () => {
  const plan = planCalendarRegistrySync(
    [row(WORK, { is_default_write: true })],
    [remote(WORK, { displayName: '업무(바뀜)', color: '#222222', isWritable: false })],
    'naver_caldav'
  )
  assert.deepEqual(plan.updates, [
    {
      id: `id-${WORK}`,
      patch: {
        display_name: '업무(바뀜)',
        color: '#222222',
        is_writable: false,
        sync_role: 'import',
        is_default_write: false,
      },
    },
  ])
})

test('R20: 네이버 주소는 인코딩·끝 슬래시 차이를 같은 캘린더로 본다', () => {
  const plan = planCalendarRegistrySync(
    [row('/caldav/u/calendar/%EC%97%85%EB%AC%B4/')],
    [remote('/caldav/u/calendar/업무')],
    'naver_caldav'
  )
  assert.deepEqual(plan.inserts, [])
  assert.deepEqual(plan.removals, [])
})
