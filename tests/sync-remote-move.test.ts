import assert from 'node:assert/strict'
import test from 'node:test'
import { extractIcsCalentaskTag, extractIcsUid } from '@/lib/caldav/icsCore'
import {
  buildSyncApplyPlan,
  categoriesAfterRemoteMove,
  type RichLocalSeries,
} from '@/lib/sync/hubCore'
import { projectLocalSeries, type ProjectionOptions } from '@/lib/sync/projection'
import type { CanonicalSeries, ConnectionSettings, PullBatch } from '@/lib/sync/types'

const CONN = 'conn-n'
const MY = '/caldav/u/calendar/my/'
const WORK = '/caldav/u/calendar/work/'
const HIDDEN = '/caldav/u/calendar/hidden/'
const OLD_HREF = `${MY}act-1.ics`
const NEW_HREF = `${WORK}moved-by-app.ics`

const NAVER_PROJ: ProjectionOptions = {
  includeReminders: false,
  isPrivate: false,
  provider: 'naver_caldav',
  reminderMethodPolicy: 'caldav_display',
  includeLocation: false,
}

const MASTER = {
  title: '주간 회의',
  description: '',
  startTime: '2026-12-10T01:00:00Z',
  endTime: '2026-12-10T02:00:00Z',
  isAllDay: false,
  rrule: null,
  reminders: [],
}

const SETTINGS: ConnectionSettings = {
  direction: 'TWO_WAY',
  conflictStrategy: 'LATEST_WINS',
  importPolicy: 'window',
  routes: [
    { categoryId: 'cat-work', calendarKey: WORK },
    { categoryId: 'cat-my', calendarKey: MY },
  ],
}

const CATEGORIES = [
  { id: 'cat-work', name: '업무' },
  { id: 'cat-my', name: '개인' },
  { id: 'cat-free', name: '메모' },
]

function makeLocal(
  categoryIds: string[],
  componentHashes: Record<string, { hash: string }> = {},
  linkOver: { syncState?: string; remoteEventId?: string; remoteCalendarKey?: string } = {}
): Map<string, RichLocalSeries> {
  const base = {
    activityId: 'act-1',
    userId: 'u-1',
    categoryIds,
    contentUpdatedAt: '2026-12-01T00:00:00Z',
    master: MASTER,
    overrides: [],
    exdates: [],
  }
  return new Map([
    [
      'act-1',
      {
        ...base,
        deletedAt: null,
        linksByConn: {
          [CONN]: {
            remoteEventId: linkOver.remoteEventId ?? OLD_HREF,
            remoteCalendarKey: linkOver.remoteCalendarKey ?? MY,
            etag: null,
            icalUid: 'uid-1',
            // L = B 상태: 예전 코드라면 원격 404만으로 로컬이 삭제되는 조건
            baseSnapshot: projectLocalSeries(base, NAVER_PROJ),
            remoteUpdatedAt: null,
            legacySyncedAt: null,
            componentHashes,
            preservedRecurrence: [],
            rawPayload: null,
            syncState: linkOver.syncState ?? 'synced',
            isOrigin: false,
            readOnly: false,
          },
        },
      },
    ],
  ])
}

const LINKS: Array<{
  id: string
  connectionId: string
  provider: 'naver_caldav'
  activityId: string
  remoteCalendarKey: string
  remoteEventId: string
  icalUid: string | null
  isOrigin: boolean
  readOnly: boolean
  syncState: string
  movedOutOfScope?: boolean
}> = [
  {
    id: 'lk-n',
    connectionId: CONN,
    provider: 'naver_caldav' as const,
    activityId: 'act-1',
    remoteCalendarKey: MY,
    remoteEventId: OLD_HREF,
    icalUid: 'uid-1',
    isOrigin: false,
    readOnly: false,
    syncState: 'synced',
  },
]

function movedSeries(overrides: Partial<CanonicalSeries> = {}): CanonicalSeries {
  return {
    uid: 'uid-1',
    remoteEventId: NEW_HREF,
    remoteCalendarKey: WORK,
    readOnly: false,
    calentaskTagId: 'act-1',
    master: MASTER,
    overrides: {},
    exdates: [],
    preservedRecurrence: [],
    ...overrides,
  }
}

function deleteOnlyBatch(): PullBatch {
  return {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: MY,
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 'tok-my-2', ctag: 'ctag-my-2' },
        changes: [
          { kind: 'delete', calendarKey: MY, remoteEventId: OLD_HREF, evidence: 'sync-collection-404' },
        ],
      },
    ],
  }
}

function moveBatch(): PullBatch {
  const batch = deleteOnlyBatch()
  batch.calendars.push({
    calendarKey: WORK,
    complete: true,
    fullResync: false,
    nextCursor: { syncToken: 'tok-work-2', ctag: 'ctag-work-2' },
    changes: [{ kind: 'upsert', calendarKey: WORK, series: movedSeries() }],
  })
  return batch
}

function plan(params: {
  batch: PullBatch
  categoryIds?: string[]
  pulledAll?: boolean
  componentHashes?: Record<string, { hash: string }>
  linkOver?: { syncState?: string; remoteEventId?: string; remoteCalendarKey?: string }
  links?: typeof LINKS
  relocatedRemoteIds?: Map<string, { calendarKey: string; remoteEventId: string }>
  holdRemoteIds?: Set<string>
  deferDeleteRemoteIds?: Set<string>
}) {
  return buildSyncApplyPlan({
    connectionId: CONN,
    provider: 'naver_caldav',
    settings: SETTINGS,
    includeReminders: false,
    batch: params.batch,
    pulledAllActiveCalendars: params.pulledAll ?? true,
    localSeriesMap: makeLocal(params.categoryIds ?? ['cat-my'], params.componentHashes, params.linkOver),
    allUserLinks: params.links ?? LINKS,
    categories: CATEGORIES,
    relocatedRemoteIds: params.relocatedRemoteIds,
    holdRemoteIds: params.holdRemoteIds,
    deferDeleteRemoteIds: params.deferDeleteRemoteIds,
  })
}

type UpsertOp = {
  kind: 'upsert_series'
  activity: { mode: string; activity_id: string; category_ids?: string[] }
  link?: Record<string, unknown>
}

function upsertOps(ops: unknown[]): UpsertOp[] {
  return (ops as Array<{ kind: string }>).filter((o) => o.kind === 'upsert_series') as UpsertOp[]
}

function hasSoftDelete(ops: unknown[]): boolean {
  return (ops as Array<{ kind: string }>).some((o) => o.kind === 'soft_delete_series')
}

test('R4: 동기화 중인 캘린더끼리 옮기면(원래 위치 404 + 새 위치 같은 UID) 삭제하지 않고 따라간다', () => {
  const res = plan({ batch: moveBatch() })

  assert.equal(hasSoftDelete(res.ops), false)
  const [op] = upsertOps(res.ops)
  assert.ok(op)
  assert.equal(op.link?.remote_calendar_key, WORK)
  assert.equal(op.link?.remote_event_id, NEW_HREF)
  // 새 캘린더 라우트(업무)에 맞춰 카테고리를 바꿔야 다음 push가 원래 캘린더로 되돌리지 않는다
  assert.equal(op.activity.mode, 'patch')
  assert.deepEqual(op.activity.category_ids, ['cat-work'])
  assert.ok(
    res.historyEntries.some((h) => (h.metadata as { kind?: string } | undefined)?.kind === 'remote_calendar_move')
  )
})

test('R4: 일부 캘린더만 읽은 실행에서 삭제 후보가 나오면 전체 pull로 승격한다', () => {
  const res = plan({ batch: deleteOnlyBatch(), pulledAll: false })
  assert.equal(res.needFullConnectionPull, true)
  assert.equal(res.ops.length, 0)
  assert.equal(res.cursorsToCommit.length, 0)
})

test('R4: 동기화하지 않는 캘린더로 옮겨졌으면 삭제하지 않고 연동만 멈춘다(링크는 새 위치)', () => {
  const res = plan({
    batch: deleteOnlyBatch(),
    relocatedRemoteIds: new Map([[OLD_HREF, { calendarKey: HIDDEN, remoteEventId: `${HIDDEN}x.ics` }]]),
  })

  assert.equal(hasSoftDelete(res.ops), false)
  const [op] = upsertOps(res.ops)
  assert.equal(op.activity.mode, 'none')
  assert.equal(op.link?.sync_state, 'detached')
  assert.equal(op.link?.remote_calendar_key, HIDDEN)
  assert.equal(op.link?.remote_event_id, `${HIDDEN}x.ics`)
})

test('R4: 새 위치 조회를 끝내지 못했으면 삭제를 미루고 그 캘린더 커서를 올리지 않는다', () => {
  const res = plan({ batch: deleteOnlyBatch(), deferDeleteRemoteIds: new Set([OLD_HREF]) })
  assert.equal(res.ops.length, 0)
  assert.equal(
    res.cursorsToCommit.some((c) => c.remote_key === MY),
    false
  )
})

test('회귀: 어디에서도 찾지 못한 진짜 삭제는 그대로 로컬에 반영된다', () => {
  const res = plan({ batch: deleteOnlyBatch() })
  assert.equal(hasSoftDelete(res.ops), true)
  assert.ok(res.cursorsToCommit.some((c) => c.remote_key === MY))
})

test('R4: 이미 새 캘린더 라우트의 카테고리라면 카테고리를 바꾸지 않고 링크만 옮긴다', () => {
  const res = plan({ batch: moveBatch(), categoryIds: ['cat-work'] })
  const [op] = upsertOps(res.ops)
  assert.equal(op.link?.remote_calendar_key, WORK)
  assert.equal(op.activity.category_ids, undefined)
})

test('R5: 이동 정리 표식은 pull이 지우지 않고, 그 자리가 현재 위치가 되면 버린다', () => {
  const sameSpot: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: MY,
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 'tok-my-3' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: MY,
            series: movedSeries({
              remoteEventId: OLD_HREF,
              remoteCalendarKey: MY,
              master: { ...MASTER, description: '원격에서 메모 추가' },
            }),
          },
        ],
      },
    ],
  }

  const kept = plan({
    batch: sameSpot,
    componentHashes: { __pending_cleanup: { hash: `${WORK}stale-copy.ics` } },
  })
  const keptHashes = upsertOps(kept.ops)[0].link?.component_hashes as Record<string, { hash: string }>
  assert.equal(keptHashes.__pending_cleanup?.hash, `${WORK}stale-copy.ics`)

  const dropped = plan({
    batch: sameSpot,
    componentHashes: { __pending_cleanup: { hash: OLD_HREF } },
  })
  const droppedHashes = upsertOps(dropped.ops)[0].link?.component_hashes as Record<string, { hash: string }>
  assert.equal(droppedHashes.__pending_cleanup, undefined)
})

test('categoriesAfterRemoteMove: 라우트 없는 카테고리는 유지하고 새 캘린더 카테고리를 넣는다', () => {
  const next = categoriesAfterRemoteMove({
    categoryIds: ['cat-my', 'cat-free'],
    routes: SETTINGS.routes!,
    newCalendarKey: WORK,
    series: movedSeries(),
    categories: CATEGORIES,
  })
  assert.deepEqual(next, ['cat-free', 'cat-work'])
})

test('categoriesAfterRemoteMove: 라우트가 없는 캘린더로 옮기면 다른 곳으로 보내는 카테고리만 뺀다', () => {
  const next = categoriesAfterRemoteMove({
    categoryIds: ['cat-my', 'cat-free'],
    routes: SETTINGS.routes!,
    newCalendarKey: HIDDEN,
    series: movedSeries({ remoteCalendarKey: HIDDEN }),
    categories: CATEGORIES,
  })
  assert.deepEqual(next, ['cat-free'])
})

test('categoriesAfterRemoteMove: 새 캘린더로 오는 라우트가 여럿이면 제목 단서가 유일한 카테고리를 고른다', () => {
  const routes = [
    { categoryId: 'cat-meet', calendarKey: WORK },
    { categoryId: 'cat-trip', calendarKey: WORK },
    { categoryId: 'cat-my', calendarKey: MY },
  ]
  const next = categoriesAfterRemoteMove({
    categoryIds: ['cat-my'],
    routes,
    newCalendarKey: WORK,
    series: movedSeries({ master: { ...MASTER, title: '출장 보고' } }),
    categories: [
      { id: 'cat-meet', name: '회의' },
      { id: 'cat-trip', name: '출장' },
      { id: 'cat-my', name: '개인' },
    ],
  })
  assert.deepEqual(next, ['cat-trip'])
})

test('categoriesAfterRemoteMove: 실효 라우트가 이미 새 캘린더면 변경 없음', () => {
  assert.equal(
    categoriesAfterRemoteMove({
      categoryIds: ['cat-work', 'cat-my'],
      routes: SETTINGS.routes!,
      newCalendarKey: WORK,
      series: movedSeries(),
      categories: CATEGORIES,
    }),
    null
  )
})

test('ICS UID·태그 추출: 접힌 줄과 매개변수를 처리한다', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID;X-PARAM=1:calentask-abc',
    ' def@calentask',
    'x-calentask-id:act-1',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
  assert.equal(extractIcsUid(ics), 'calentask-abcdef@calentask')
  assert.equal(extractIcsCalentaskTag(ics), 'act-1')
  assert.equal(extractIcsUid('BEGIN:VCALENDAR\r\nEND:VCALENDAR'), null)
})

// ───────────── 남은 한계 보완 (2026-12-02) ─────────────

function withUpsert(batch: PullBatch, calendarKey: string, series: CanonicalSeries): PullBatch {
  batch.calendars.push({
    calendarKey,
    complete: true,
    fullResync: false,
    nextCursor: { syncToken: `tok-${calendarKey}` },
    changes: [{ kind: 'upsert', calendarKey, series }],
  })
  return batch
}

test('보완: UID·태그가 모두 바뀐 이동도 같은 실행의 내용 지문으로 이동 판정한다(삭제 안 함)', () => {
  const res = plan({
    batch: withUpsert(deleteOnlyBatch(), WORK, movedSeries({ uid: 'naver-new-uid', calentaskTagId: null })),
  })
  assert.equal(hasSoftDelete(res.ops), false)
  const [op] = upsertOps(res.ops)
  assert.equal(op.activity.activity_id, 'act-1')
  assert.equal(op.link?.remote_event_id, NEW_HREF)
  assert.deepEqual(op.activity.category_ids, ['cat-work'])
})

test('보완: 같은 지문이 여럿이면 이동으로 확정하지 않고 삭제도 하지 않는다(연동만 멈춤)', () => {
  const batch = withUpsert(deleteOnlyBatch(), WORK, movedSeries({ uid: 'x1', calentaskTagId: null }))
  // 같은 제목·시각의 두 번째 로컬 일정이 같은 실행에서 함께 사라진 상황
  const local = makeLocal(['cat-my'])
  const base = local.get('act-1')!
  local.set('act-2', {
    ...base,
    activityId: 'act-2',
    linksByConn: {
      [CONN]: { ...base.linksByConn![CONN], remoteEventId: `${MY}act-2.ics`, icalUid: 'uid-2' },
    },
  })
  batch.calendars[0].changes.push({
    kind: 'delete',
    calendarKey: MY,
    remoteEventId: `${MY}act-2.ics`,
    evidence: 'sync-collection-404',
  })
  const res = buildSyncApplyPlan({
    connectionId: CONN,
    provider: 'naver_caldav',
    settings: SETTINGS,
    includeReminders: false,
    batch,
    pulledAllActiveCalendars: true,
    localSeriesMap: local,
    allUserLinks: [
      ...LINKS,
      { ...LINKS[0], id: 'lk-2', activityId: 'act-2', remoteEventId: `${MY}act-2.ics`, icalUid: 'uid-2' },
    ],
    categories: CATEGORIES,
    newActivityIdFactory: () => 'act-new',
  })
  assert.equal(hasSoftDelete(res.ops), false)
  const held = upsertOps(res.ops).filter((o) => o.link?.sync_state === 'detached')
  assert.deepEqual(
    held.map((o) => o.activity.activity_id).sort(),
    ['act-1', 'act-2']
  )
})

test('보완: 조회 결과 위치가 애매(hold)하면 삭제하지 않고 그 자리에서 연동만 멈춘다', () => {
  const res = plan({ batch: deleteOnlyBatch(), holdRemoteIds: new Set([OLD_HREF]) })
  assert.equal(hasSoftDelete(res.ops), false)
  const [op] = upsertOps(res.ops)
  assert.equal(op.link?.sync_state, 'detached')
  assert.equal(op.link?.remote_event_id, OLD_HREF)
  const hashes = op.link?.component_hashes as Record<string, { hash: string }>
  assert.equal(hashes.__moved_out_of_scope?.hash, MY)
})

test('보완: 꺼진 캘린더로 옮겨 멈춘 일정에는 재연결 표식(원래 캘린더)을 남긴다', () => {
  const res = plan({
    batch: deleteOnlyBatch(),
    relocatedRemoteIds: new Map([[OLD_HREF, { calendarKey: HIDDEN, remoteEventId: `${HIDDEN}x.ics` }]]),
  })
  const hashes = upsertOps(res.ops)[0].link?.component_hashes as Record<string, { hash: string }>
  assert.equal(hashes.__moved_out_of_scope?.hash, MY)
})

test('보완: 그 캘린더를 켜서 다시 보이면 자동 재연결하고 카테고리를 그 캘린더에 맞춘다', () => {
  const hiddenHref = `${HIDDEN}x.ics`
  const batch: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: HIDDEN,
        complete: true,
        fullResync: true,
        nextCursor: { syncToken: 'tok-hidden-1' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: HIDDEN,
            series: movedSeries({ remoteEventId: hiddenHref, remoteCalendarKey: HIDDEN }),
          },
        ],
      },
    ],
  }
  const res = plan({
    batch,
    categoryIds: ['cat-my', 'cat-free'],
    componentHashes: { __moved_out_of_scope: { hash: MY } },
    linkOver: { syncState: 'detached', remoteEventId: hiddenHref, remoteCalendarKey: HIDDEN },
    links: [{ ...LINKS[0], remoteEventId: hiddenHref, remoteCalendarKey: HIDDEN, syncState: 'detached', movedOutOfScope: true }],
  })
  const [op] = upsertOps(res.ops)
  assert.equal(op.link?.sync_state, 'synced')
  // 라우트가 없는 캘린더에 머물도록 다른 캘린더로 보내는 카테고리(개인 → 내 캘린더)를 뺀다
  assert.deepEqual(op.activity.category_ids, ['cat-free'])
  const hashes = op.link?.component_hashes as Record<string, unknown>
  assert.equal(hashes.__moved_out_of_scope, undefined)
  assert.ok(
    res.historyEntries.some((h) => (h.metadata as { kind?: string } | undefined)?.kind === 'remote_reattached')
  )
})

test('보완: 앱에서 동기화 중인 캘린더로 다시 옮겨도(같은 UID, 새 주소) 자동 재연결한다', () => {
  const backHref = `${WORK}back.ics`
  const res = plan({
    batch: withUpsert({ tombstoneSeen: false, calendars: [] }, WORK, movedSeries({ remoteEventId: backHref })),
    componentHashes: { __moved_out_of_scope: { hash: MY } },
    linkOver: { syncState: 'detached', remoteEventId: `${HIDDEN}x.ics`, remoteCalendarKey: HIDDEN },
    links: [{ ...LINKS[0], remoteEventId: `${HIDDEN}x.ics`, remoteCalendarKey: HIDDEN, syncState: 'detached', movedOutOfScope: true }],
  })
  const [op] = upsertOps(res.ops)
  assert.equal(op.link?.sync_state, 'synced')
  assert.equal(op.link?.remote_event_id, backHref)
  assert.deepEqual(op.activity.category_ids, ['cat-work'])
})

test('보완: 사용자가 직접 연동을 분리한 일정은 원격 변경도 원격 삭제도 반영하지 않는다', () => {
  const userDetached = { syncState: 'detached' }
  const changed: PullBatch = withUpsert(
    { tombstoneSeen: false, calendars: [] },
    MY,
    movedSeries({ remoteEventId: OLD_HREF, remoteCalendarKey: MY, master: { ...MASTER, title: '원격에서 바뀐 제목' } })
  )
  const res1 = plan({
    batch: changed,
    linkOver: userDetached,
    links: [{ ...LINKS[0], syncState: 'detached' }],
  })
  assert.equal(res1.ops.length, 0)

  const res2 = plan({ batch: deleteOnlyBatch(), linkOver: userDetached, links: [{ ...LINKS[0], syncState: 'detached' }] })
  assert.equal(hasSoftDelete(res2.ops), false)
  assert.equal(res2.ops.length, 0)
})
