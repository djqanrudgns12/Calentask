import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { buildCalDavEventFilename, resolveCalDavPutLocationHref } from '@/lib/caldav/hrefPolicy'
import { toGoogleEventId } from '@/lib/google/correlation'
import {
  classifyGoogleError,
  executeGoogleMasterPush,
  isGoogleEventTypeErrorMessage,
  isImmutableGoogleEvent,
  type GoogleCalendarPushApi,
} from '@/lib/sync/google/pushPolicy'
import { buildSyncApplyPlan, type RichLocalSeries } from '@/lib/sync/hubCore'
import { buildMatchIndexes, matchRemoteSeries, type MatchableLink, type MatchableLocalActivity } from '@/lib/sync/merge'
import { projectLocalSeries, type ProjectionOptions } from '@/lib/sync/projection'
import type { CanonicalSeries, ConnectionSettings, LinkState, PullBatch, SyncLogger } from '@/lib/sync/types'

const NOOP_LOG: Pick<SyncLogger, 'warn'> = {
  warn: () => {},
}

const NAVER_CONN = 'conn-naver'
const CLUB_CAL = '/caldav/u/calendar/club/'
const OTHER_CAL = '/caldav/u/calendar/work/'

const NAVER_PROJ: ProjectionOptions = {
  includeReminders: false,
  isPrivate: false,
  provider: 'naver_caldav',
  reminderMethodPolicy: 'caldav_display',
  includeLocation: false,
}

function makeHttpError(status: number, message: string, reason?: string) {
  return Object.assign(new Error(message), {
    response: {
      status,
      data: {
        error: {
          message,
          ...(reason ? { errors: [{ reason }] } : {}),
        },
      },
    },
  })
}

function makeBaseGoogleLink(overrides: Partial<LinkState> = {}): LinkState {
  return {
    id: 'link-1',
    connectionId: 'conn-g',
    activityId: '37d88538-3f33-4c7d-b6b6-d649c1ebbe71',
    remoteCalendarKey: 'cal-old@group.calendar.google.com',
    remoteEventId: '37d885383f334c7db6b6d649c1ebbe71',
    icalUid: 'uid-1@google.com',
    etag: '"etag-1"',
    remoteUpdatedAt: '2026-12-01T00:00:00Z',
    baseSnapshot: null,
    baseHash: null,
    componentHashes: {},
    rawPayload: null,
    preservedRecurrence: [],
    isOrigin: false,
    readOnly: false,
    syncState: 'synced',
    legacySyncedAt: null,
    ...overrides,
  }
}

test('Naver 정준 href 파일명 및 PUT Location 해석 규칙을 검증한다', () => {
  assert.equal(
    buildCalDavEventFilename('calentask-1234@calentask', 'act-1'),
    'calentask-1234@calentask.ics'
  )
  assert.equal(buildCalDavEventFilename('already.ics', 'act-1'), 'already.ics')
  assert.equal(buildCalDavEventFilename('../bad/uid', 'act-1'), 'act-1.ics')
  assert.equal(buildCalDavEventFilename('a'.repeat(181), 'act-1'), 'act-1.ics')

  assert.equal(
    resolveCalDavPutLocationHref(
      'https://caldav.calendar.naver.com/caldav/u/calendar/c1/canonical-uid.ics',
      '/caldav/u/calendar/c1/',
      '/caldav/u/calendar/c1/fallback.ics'
    ),
    '/caldav/u/calendar/c1/canonical-uid.ics'
  )
  assert.equal(
    resolveCalDavPutLocationHref('/caldav/u/calendar/c1/', '/caldav/u/calendar/c1/', '/caldav/u/calendar/c1/fallback.ics'),
    '/caldav/u/calendar/c1/fallback.ics'
  )
})

test('I-14: 동일 CalDAV 컬렉션 내 동일 UID의 다른 href는 자가 치유(matched)하고, 다른 컬렉션·중복 사본은 차단한다', () => {
  const actId = 'd147b39f-4e75-4962-996f-0862406a24dc'
  const oldHref = `${CLUB_CAL}${actId}.ics`
  const canonicalHref = `${CLUB_CAL}calentask-${actId}@calentask.ics`

  const activities: MatchableLocalActivity[] = [
    {
      id: actId,
      title: 'AI 정보과학',
      startTime: '2026-11-16T05:40:00Z',
      deletedAt: null,
      contentUpdatedAt: '2026-12-01T00:00:00Z',
    },
  ]
  const links: MatchableLink[] = [
    {
      id: 'lk-1',
      connectionId: NAVER_CONN,
      provider: 'naver_caldav',
      activityId: actId,
      remoteCalendarKey: CLUB_CAL,
      remoteEventId: oldHref,
      icalUid: `calentask-${actId}@calentask`,
      isOrigin: false,
      readOnly: false,
      syncState: 'synced',
    },
  ]
  const idx = buildMatchIndexes(activities, links, NAVER_CONN)

  const sameCalCanonical: CanonicalSeries = {
    uid: `calentask-${actId}@calentask`,
    remoteEventId: canonicalHref,
    remoteCalendarKey: CLUB_CAL,
    readOnly: false,
    calentaskTagId: actId,
    master: {
      title: 'AI 정보과학',
      description: '',
      startTime: '2026-11-16T05:40:00Z',
      endTime: '2026-11-16T06:40:00Z',
      isAllDay: false,
      rrule: null,
      reminders: [],
    },
    overrides: {},
    exdates: [],
    preservedRecurrence: [],
  }

  // 1) 같은 컬렉션 · 다른 href · 아직 이번 배치에 매칭 안 됨 -> matched
  const matchedIds = new Set<string>()
  const m1 = matchRemoteSeries(sameCalCanonical, idx, {
    connectionId: NAVER_CONN,
    provider: 'naver_caldav',
    alreadyMatchedActivityIds: matchedIds,
  })
  assert.equal(m1.kind, 'matched')
  if (m1.kind === 'matched') {
    assert.equal(m1.via, 'ical_uid')
    matchedIds.add(m1.activityId)
  }

  // 2) 같은 배치에서 이미 매칭된 활동이 또 들어오면 duplicate
  const m2 = matchRemoteSeries(sameCalCanonical, idx, {
    connectionId: NAVER_CONN,
    provider: 'naver_caldav',
    alreadyMatchedActivityIds: matchedIds,
  })
  assert.deepEqual(m2, { kind: 'duplicate', activityId: actId, reason: 'already_linked_uid' })

  // 3) 다른 캘린더에 존재하는 동일 UID 사본은 여전히 duplicate
  const otherCalSeries: CanonicalSeries = {
    ...sameCalCanonical,
    remoteCalendarKey: OTHER_CAL,
    remoteEventId: `${OTHER_CAL}copy.ics`,
  }
  const m3 = matchRemoteSeries(otherCalSeries, idx, {
    connectionId: NAVER_CONN,
    provider: 'naver_caldav',
    alreadyMatchedActivityIds: new Set(),
  })
  assert.deepEqual(m3, { kind: 'duplicate', activityId: actId, reason: 'already_linked_uid' })

  // 4) buildSyncApplyPlan 통합: CONFLICT 0건, link.remote_event_id가 canonicalHref로 자가 치유
  const base = {
    activityId: actId,
    userId: 'u-1',
    categoryIds: ['cat-club'],
    contentUpdatedAt: '2026-12-01T00:00:00Z',
    master: sameCalCanonical.master,
    overrides: [],
    exdates: [],
  }
  const localMap = new Map<string, RichLocalSeries>([
    [
      actId,
      {
        ...base,
        deletedAt: null,
        linksByConn: {
          [NAVER_CONN]: {
            remoteEventId: oldHref,
            remoteCalendarKey: CLUB_CAL,
            etag: '"etag-old"',
            icalUid: sameCalCanonical.uid,
            baseSnapshot: projectLocalSeries(base, NAVER_PROJ),
            remoteUpdatedAt: null,
            legacySyncedAt: null,
            componentHashes: {},
            preservedRecurrence: [],
            rawPayload: null,
            syncState: 'synced',
            isOrigin: false,
            readOnly: false,
          },
        },
      },
    ],
  ])
  const settings: ConnectionSettings = {
    direction: 'TWO_WAY',
    conflictStrategy: 'LATEST_WINS',
    routes: [{ categoryId: 'cat-club', calendarKey: CLUB_CAL }],
  }
  const batch: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: CLUB_CAL,
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 'tok-2' },
        changes: [{ kind: 'upsert', calendarKey: CLUB_CAL, series: sameCalCanonical }],
      },
    ],
  }

  const plan = buildSyncApplyPlan({
    connectionId: NAVER_CONN,
    provider: 'naver_caldav',
    settings,
    includeReminders: false,
    batch,
    pulledAllActiveCalendars: true,
    localSeriesMap: localMap,
    allUserLinks: links,
    categories: [{ id: 'cat-club', name: '동아리' }],
  })

  assert.equal(plan.historyEntries.some((h) => h.action === 'CONFLICT'), false)
  const upsertOp = plan.ops.find((o) => o.kind === 'upsert_series') as
    | { activity: { mode: string }; link?: { remote_event_id?: string } }
    | undefined
  assert.ok(upsertOp)
  assert.equal(upsertOp.activity.mode, 'none')
  assert.equal(upsertOp.link?.remote_event_id, canonicalHref)
})

test('Google 특수 eventType · 불변 이벤트 분류 및 오류 분류기를 검증한다', () => {
  assert.equal(
    isGoogleEventTypeErrorMessage("'birthday' event type must not have private extended properties."),
    true
  )
  assert.deepEqual(
    classifyGoogleError(makeHttpError(400, "'birthday' event type must not have private extended properties.")),
    {
      type: 'permanent',
      reason: 'event_type',
      message: "'birthday' event type must not have private extended properties.",
    }
  )

  assert.equal(isImmutableGoogleEvent({ eventType: 'birthday' }), 'event_type')
  assert.equal(isImmutableGoogleEvent({ eventType: 'default', locked: true }), 'immutable_remote')
  assert.equal(
    isImmutableGoogleEvent({ eventType: 'default', organizer: { self: false }, guestsCanModify: false }),
    'immutable_remote'
  )
  assert.equal(
    isImmutableGoogleEvent({ eventType: 'default', organizer: { self: false }, guestsCanModify: true }),
    null
  )
  assert.equal(isImmutableGoogleEvent({ eventType: 'default', organizer: { self: true } }), null)
})

test('Google pushActivity: remote_deleted + 타 캘린더 이동 시 move 없이 대상 캘린더에 직접 insert한다', async () => {
  const calls: string[] = []
  const calendar: GoogleCalendarPushApi = {
    events: {
      insert: async ({ calendarId, requestBody }) => {
        calls.push(`insert:${calendarId}:${requestBody.id ?? 'fresh'}`)
        return { data: { id: requestBody.id || 'new-id', etag: '"e2"', updated: '2026-12-08T00:00:00Z' } }
      },
      patch: async () => {
        calls.push('patch')
        throw new Error('patch should not be called')
      },
      move: async () => {
        calls.push('move')
        throw new Error('move should not be called')
      },
      get: async () => {
        calls.push('get')
        throw new Error('get should not be called')
      },
    },
    calendarList: {
      get: async () => ({ data: { accessRole: 'owner' } }),
    },
  }

  const link = makeBaseGoogleLink({ syncState: 'remote_deleted' })
  const res = await executeGoogleMasterPush({
    calendar,
    activityId: link.activityId,
    requestBody: { summary: '성환형님, 희엽형님 밥약속' },
    targetCalendarKey: 'cal-personal@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })

  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.activeCalKey, 'cal-personal@group.calendar.google.com')
    assert.equal(res.remoteEventId, toGoogleEventId(link.activityId))
  }
  assert.deepEqual(calls, [`insert:cal-personal@group.calendar.google.com:${toGoogleEventId(link.activityId)}`])
})

test('Google pushActivity: events.move 404 시 대상 캘린더에 insert로 복구한다', async () => {
  const calls: string[] = []
  const calendar: GoogleCalendarPushApi = {
    events: {
      move: async () => {
        calls.push('move')
        throw makeHttpError(404, 'Not Found')
      },
      insert: async ({ calendarId, requestBody }) => {
        calls.push(`insert:${calendarId}`)
        return { data: { id: requestBody.id || 'new-id', etag: '"e2"' } }
      },
      patch: async () => {
        calls.push('patch')
        throw new Error('patch should not be called')
      },
      get: async () => ({ data: {} }),
    },
    calendarList: {
      get: async () => ({ data: { accessRole: 'owner' } }),
    },
  }

  const link = makeBaseGoogleLink()
  const res = await executeGoogleMasterPush({
    calendar,
    activityId: link.activityId,
    requestBody: { summary: '이동 테스트' },
    targetCalendarKey: 'cal-new@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })

  assert.equal(res.ok, true)
  if (res.ok) assert.equal(res.activeCalKey, 'cal-new@group.calendar.google.com')
  assert.deepEqual(calls, ['move', 'insert:cal-new@group.calendar.google.com'])
})

test('Google pushActivity: patch 403 -> cancelled 확인 + 결정적 ID 409/403 소진 시 서버 신규 ID로 재생성한다', async () => {
  const calls: string[] = []
  const link = makeBaseGoogleLink({ remoteCalendarKey: 'cal-target@group.calendar.google.com' })
  const detId = toGoogleEventId(link.activityId)

  const calendar: GoogleCalendarPushApi = {
    events: {
      move: async () => ({ data: {} }),
      patch: async ({ calendarId, eventId }) => {
        calls.push(`patch:${calendarId}:${eventId}`)
        throw makeHttpError(403, 'Forbidden', 'forbidden')
      },
      get: async ({ calendarId, eventId }) => {
        calls.push(`get:${calendarId}:${eventId}`)
        return { data: { id: eventId, status: 'cancelled' } }
      },
      insert: async ({ calendarId, requestBody }) => {
        calls.push(`insert:${calendarId}:${requestBody.id ?? 'fresh'}`)
        if (requestBody.id === detId) {
          throw makeHttpError(409, 'The requested identifier already exists.')
        }
        return { data: { id: 'server-fresh-id-999', etag: '"e-fresh"', iCalUID: 'fresh@google.com' } }
      },
    },
    calendarList: {
      get: async () => ({ data: { accessRole: 'owner' } }),
    },
  }

  const res = await executeGoogleMasterPush({
    calendar,
    activityId: link.activityId,
    requestBody: { summary: '성환형님, 희엽형님 밥약속', extendedProperties: { private: { calentask_id: link.activityId } } },
    targetCalendarKey: 'cal-target@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })

  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.remoteEventId, 'server-fresh-id-999')
    assert.equal(res.activeCalKey, 'cal-target@group.calendar.google.com')
  }
  assert.deepEqual(calls, [
    `patch:cal-target@group.calendar.google.com:${detId}`,
    `get:cal-target@group.calendar.google.com:${detId}`,
    `insert:cal-target@group.calendar.google.com:${detId}`,
    `patch:cal-target@group.calendar.google.com:${detId}`,
    'insert:cal-target@group.calendar.google.com:fresh',
  ])
})

test('Google pushActivity: patch 403 후 활성 birthday/비주최자/캘린더 reader를 정밀 판정해 격리 사유를 돌려준다', async () => {
  const link = makeBaseGoogleLink({ remoteCalendarKey: 'cal-a@group.calendar.google.com' })

  const birthdayCal: GoogleCalendarPushApi = {
    events: {
      move: async () => ({ data: {} }),
      insert: async () => ({ data: {} }),
      patch: async () => {
        throw makeHttpError(403, 'Forbidden')
      },
      get: async () => ({ data: { status: 'confirmed', eventType: 'birthday' } }),
    },
    calendarList: { get: async () => ({ data: { accessRole: 'owner' } }) },
  }
  const r1 = await executeGoogleMasterPush({
    calendar: birthdayCal,
    activityId: link.activityId,
    requestBody: { summary: 'Happy birthday!' },
    targetCalendarKey: 'cal-a@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })
  assert.equal(r1.ok, false)
  if (!r1.ok) {
    assert.equal(r1.error.type, 'permanent')
    if (r1.error.type === 'permanent') assert.equal(r1.error.reason, 'event_type')
  }

  const nonOrgCal: GoogleCalendarPushApi = {
    events: {
      move: async () => ({ data: {} }),
      insert: async () => ({ data: {} }),
      patch: async () => {
        throw makeHttpError(403, 'Forbidden')
      },
      get: async () => ({
        data: { status: 'confirmed', eventType: 'default', organizer: { self: false }, guestsCanModify: false },
      }),
    },
    calendarList: { get: async () => ({ data: { accessRole: 'owner' } }) },
  }
  const r2 = await executeGoogleMasterPush({
    calendar: nonOrgCal,
    activityId: link.activityId,
    requestBody: { summary: '초대된 회의' },
    targetCalendarKey: 'cal-a@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })
  assert.equal(r2.ok, false)
  if (!r2.ok) {
    assert.equal(r2.error.type, 'permanent')
    if (r2.error.type === 'permanent') assert.equal(r2.error.reason, 'immutable_remote')
  }

  const readerCal: GoogleCalendarPushApi = {
    events: {
      move: async () => ({ data: {} }),
      insert: async () => ({ data: {} }),
      patch: async () => {
        throw makeHttpError(403, 'Forbidden')
      },
      get: async () => ({ data: { status: 'confirmed', eventType: 'default', organizer: { self: true } } }),
    },
    calendarList: { get: async () => ({ data: { accessRole: 'reader' } }) },
  }
  const r3 = await executeGoogleMasterPush({
    calendar: readerCal,
    activityId: link.activityId,
    requestBody: { summary: '공유 캘린더 일정' },
    targetCalendarKey: 'cal-a@group.calendar.google.com',
    currentCalKey: link.remoteCalendarKey,
    link,
    force: false,
    log: NOOP_LOG,
  })
  assert.equal(r3.ok, false)
  if (!r3.ok) {
    assert.equal(r3.error.type, 'permanent')
    if (r3.error.type === 'permanent') {
      assert.equal(r3.error.reason, 'calendar_read_only')
      assert.equal(r3.error.calendarKey, 'cal-a@group.calendar.google.com')
    }
  }
})

test('hubCore: __immutable_remote 격리 표식 보존 및 keep_local_and_recreate_remote __needs_recreate 기록을 검증한다', () => {
  const actId = 'act-imm-1'
  const baseMaster = {
    title: 'Happy birthday!',
    description: '',
    startTime: '2026-07-02T00:00:00Z',
    endTime: '2026-07-03T00:00:00Z',
    isAllDay: true,
    rrule: null,
    reminders: [],
  }
  const base = {
    activityId: actId,
    userId: 'u-1',
    categoryIds: ['cat-1'],
    contentUpdatedAt: '2026-12-01T00:00:00Z',
    master: baseMaster,
    overrides: [],
    exdates: [],
  }
  const localMap = new Map<string, RichLocalSeries>([
    [
      actId,
      {
        ...base,
        deletedAt: null,
        linksByConn: {
          'conn-g': {
            remoteEventId: 'ev-bday',
            remoteCalendarKey: 'primary@gmail.com',
            etag: '"e1"',
            icalUid: 'bday-uid',
            baseSnapshot: projectLocalSeries(base, { includeReminders: false, isPrivate: false }),
            remoteUpdatedAt: null,
            legacySyncedAt: null,
            componentHashes: { __immutable_remote: { hash: 'event_type' } },
            preservedRecurrence: [],
            rawPayload: null,
            syncState: 'synced',
            isOrigin: true,
            readOnly: true,
          },
        },
      },
    ],
  ])

  const batch: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: 'primary@gmail.com',
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 't2' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: 'primary@gmail.com',
            series: {
              uid: 'bday-uid',
              remoteEventId: 'ev-bday',
              remoteCalendarKey: 'primary@gmail.com',
              etag: '"e2"',
              readOnly: false,
              master: baseMaster,
              overrides: {},
              exdates: [],
              preservedRecurrence: [],
            },
          },
        ],
      },
    ],
  }

  const plan = buildSyncApplyPlan({
    connectionId: 'conn-g',
    provider: 'google',
    settings: { direction: 'TWO_WAY', conflictStrategy: 'LATEST_WINS' },
    includeReminders: false,
    batch,
    pulledAllActiveCalendars: true,
    localSeriesMap: localMap,
    allUserLinks: [
      {
        id: 'lk-bday',
        connectionId: 'conn-g',
        provider: 'google',
        activityId: actId,
        remoteCalendarKey: 'primary@gmail.com',
        remoteEventId: 'ev-bday',
        icalUid: 'bday-uid',
        isOrigin: true,
        readOnly: true,
        syncState: 'synced',
      },
    ],
    categories: [{ id: 'cat-1', name: '개인' }],
  })

  const upsertOp = plan.ops.find((o) => o.kind === 'upsert_series') as
    | { link?: { read_only?: boolean; component_hashes?: Record<string, { hash: string }> } }
    | undefined
  assert.ok(upsertOp)
  assert.equal(upsertOp.link?.read_only, true)
  assert.equal(upsertOp.link?.component_hashes?.__immutable_remote?.hash, 'event_type')

  // keep_local_and_recreate_remote -> __needs_recreate 기록
  const editedLocalMap = new Map<string, RichLocalSeries>([
    [
      actId,
      {
        ...base,
        master: { ...baseMaster, title: '로컬에서 수정한 제목' },
        deletedAt: null,
        linksByConn: {
          'conn-g': {
            remoteEventId: 'ev-del',
            remoteCalendarKey: 'cal-old@group.calendar.google.com',
            etag: '"e1"',
            icalUid: 'del-uid',
            baseSnapshot: projectLocalSeries(base, { includeReminders: false, isPrivate: false }),
            remoteUpdatedAt: null,
            legacySyncedAt: null,
            componentHashes: {},
            preservedRecurrence: [],
            rawPayload: null,
            syncState: 'synced',
            isOrigin: false,
            readOnly: false,
          },
        },
      },
    ],
  ])
  const delBatch: PullBatch = {
    tombstoneSeen: true,
    calendars: [
      {
        calendarKey: 'cal-old@group.calendar.google.com',
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 't3' },
        changes: [
          { kind: 'delete', calendarKey: 'cal-old@group.calendar.google.com', remoteEventId: 'ev-del', evidence: 'tombstone' },
        ],
      },
    ],
  }
  const recreatePlan = buildSyncApplyPlan({
    connectionId: 'conn-g',
    provider: 'google',
    settings: { direction: 'TWO_WAY', conflictStrategy: 'LATEST_WINS' },
    includeReminders: false,
    batch: delBatch,
    pulledAllActiveCalendars: true,
    localSeriesMap: editedLocalMap,
    allUserLinks: [
      {
        id: 'lk-del',
        connectionId: 'conn-g',
        provider: 'google',
        activityId: actId,
        remoteCalendarKey: 'cal-old@group.calendar.google.com',
        remoteEventId: 'ev-del',
        icalUid: 'del-uid',
        isOrigin: false,
        readOnly: false,
        syncState: 'synced',
      },
    ],
    categories: [{ id: 'cat-1', name: '개인' }],
  })
  const recreateOp = recreatePlan.ops.find((o) => o.kind === 'upsert_series') as
    | { pushBack?: boolean; link?: { sync_state?: string; component_hashes?: Record<string, { hash: string }> } }
    | undefined
  assert.ok(recreateOp)
  assert.equal(recreateOp.pushBack, true)
  assert.equal(recreateOp.link?.sync_state, 'remote_deleted')
  assert.equal(recreateOp.link?.component_hashes?.__needs_recreate?.hash, 'cal-old@group.calendar.google.com')
})

test('SQL 마이그레이션 및 worker.ts / syncIntegrations.ts 오류 강화 계약을 검증한다', () => {
  const migrationSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261208000000_sync_error_hardening.sql'),
    'utf8'
  )
  const workerTs = fs.readFileSync(path.join(process.cwd(), 'src/lib/sync/worker.ts'), 'utf8')
  const actionsTs = fs.readFileSync(path.join(process.cwd(), 'src/app/actions/syncIntegrations.ts'), 'utf8')

  assert.match(migrationSql, /create or replace function private\.calentask_enqueue_sync/i)
  assert.match(migrationSql, /create or replace function public\.sync_enqueue_outbox_items/i)
  assert.match(migrationSql, /set search_path = ''/i)
  assert.match(migrationSql, /grant execute on function public\.sync_enqueue_outbox_items.*to service_role/i)
  assert.match(migrationSql, /coalesce\(l\.read_only, false\) = true/i)
  assert.match(migrationSql, /l\.sync_state = 'error'/i)

  assert.match(workerTs, /isReadOnlyLink/)
  assert.match(workerTs, /__immutable_remote/)
  assert.match(workerTs, /auto_quarantined_readonly/)

  assert.match(actionsTs, /\.eq\('read_only', false\)/)
  assert.match(actionsTs, /\.is\('activities\.deleted_at', null\)/)
  assert.match(actionsTs, /읽기 전용 일정은 외부 캘린더로 다시 보낼 수 없습니다/)
})
