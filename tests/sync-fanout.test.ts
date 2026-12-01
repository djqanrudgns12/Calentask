import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSyncApplyPlan,
  pickDestinationForActivity,
  isRoutePrivateForCategories,
  reverseMapCategoryIds,
  type RichLocalSeries,
} from '@/lib/sync/hubCore'
import { projectLocalSeries } from '@/lib/sync/projection'
import type { ConnectionRow, ConnectionSettings, PullBatch } from '@/lib/sync/types'

function makeConn(provider: 'google' | 'naver_caldav', id: string): ConnectionRow {
  return {
    id,
    user_id: 'u-1',
    provider,
    status: 'active',
    engine_version: 2,
    account_display: provider === 'google' ? 'a@gmail.com' : 'na***',
    account_ref_hash: 'hash',
    settings: {
      direction: 'TWO_WAY',
      conflictStrategy: 'LATEST_WINS',
      importPolicy: 'window',
      exportPolicy: 'window',
      routes: [],
    },
    capabilities: { etag_reliable: provider === 'google' },
    generation: 1,
    consecutive_failures: 0,
  }
}

test('다중 카테고리 routes 우선순위(#1 우선), 비공개 여부, 역매핑을 검증한다', () => {
  const settings: ConnectionSettings = {
    routes: [
      { categoryId: 'cat-work', calendarKey: 'cal-work', privacy: 'private' },
      { categoryId: 'cat-personal', calendarKey: 'cal-personal', privacy: 'default' },
    ],
  }
  const calendars = [
    { remoteKey: 'cal-default', syncRole: 'write' as const, isWritable: true, isDefaultWrite: true, syncToken: null, ctag: null, fullResyncRequired: false },
    { remoteKey: 'cal-work', syncRole: 'write' as const, isWritable: true, isDefaultWrite: false, syncToken: null, ctag: null, fullResyncRequired: false },
    { remoteKey: 'cal-personal', syncRole: 'write' as const, isWritable: true, isDefaultWrite: false, syncToken: null, ctag: null, fullResyncRequired: false },
  ]

  // cat-personal이 먼저 전달되어도 routes #1인 cat-work 목적지가 선택된다
  const dest = pickDestinationForActivity(['cat-personal', 'cat-work'], calendars, null, settings)
  assert.ok(dest)
  assert.equal(dest.calendarKey, 'cal-work')
  assert.equal(dest.isPrivate, true)
  assert.equal(isRoutePrivateForCategories(['cat-personal', 'cat-work'], settings), true)

  // 역매핑: 캘린더 키 일치 시 카테고리 추론
  const rev = reverseMapCategoryIds(
    {
      uid: 'u1',
      remoteEventId: 'e1',
      remoteCalendarKey: 'cal-personal',
      readOnly: false,
      master: {
        title: '아무 일정',
        description: '',
        startTime: '2026-09-10T01:00:00Z',
        endTime: '2026-09-10T02:00:00Z',
        isAllDay: false,
        rrule: null,
        reminders: [],
      },
      overrides: {},
      exdates: [],
      preservedRecurrence: [],
    },
    settings.routes!,
    [
      { id: 'cat-work', name: '업무' },
      { id: 'cat-personal', name: '개인' },
    ]
  )
  assert.deepEqual(rev, ['cat-personal'])
})

test('가상 2어댑터 팬아웃: 출처 제외 1-hop 전달, 에코 0건, 2-hop 0건, 삼각 UID 귀속을 검증한다', () => {
  const connGoogle = makeConn('google', 'conn-g')
  const connNaver = makeConn('naver_caldav', 'conn-n')

  // 1) Google에서 신규 일정 1건(uid-fanout-1) 유입
  const googlePull: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: 'primary',
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 'g-tok-1' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: 'primary',
            series: {
              uid: 'uid-fanout-1',
              remoteEventId: 'g-ev-100',
              remoteCalendarKey: 'primary',
              etag: '"g-etag-1"',
              remoteUpdatedAt: '2026-09-10T05:00:00Z',
              readOnly: false,
              master: {
                title: '외부 생성 일정',
                description: '구글에서 만듦',
                startTime: '2026-09-12T02:00:00Z',
                endTime: '2026-09-12T03:00:00Z',
                isAllDay: false,
                rrule: null,
                reminders: [],
              },
              overrides: {},
              exdates: [],
              preservedRecurrence: [],
            },
          },
        ],
      },
    ],
  }

  const planFromGoogle = buildSyncApplyPlan({
    connectionId: connGoogle.id,
    provider: 'google',
    settings: connGoogle.settings,
    includeReminders: true,
    batch: googlePull,
    pulledAllActiveCalendars: true,
    localSeriesMap: new Map(),
    allUserLinks: [],
    categories: [],
    newActivityIdFactory: () => 'act-fan-1',
  })

  assert.equal(planFromGoogle.changedActivityIds.length, 1)
  assert.equal(planFromGoogle.ops[0]?.kind, 'upsert_series')
  const upsertOp = planFromGoogle.ops[0] as { pushBack?: boolean }
  assert.equal(upsertOp.pushBack, false) // 출처 연결에 바로 에코 push 안 함

  // 2) 로컬 반영 후 상태(Google=origin, Naver=1-hop 아웃박스로 전송 완료 가정)
  const localMap = new Map<string, RichLocalSeries>([
    [
      'act-fan-1',
      {
        activityId: 'act-fan-1',
        userId: 'u-1',
        categoryIds: [],
        deletedAt: null,
        contentUpdatedAt: '2026-09-10T05:00:00Z',
        master: {
          title: '외부 생성 일정',
          description: '구글에서 만듦',
          startTime: '2026-09-12T02:00:00Z',
          endTime: '2026-09-12T03:00:00Z',
          isAllDay: false,
          rrule: null,
          reminders: [],
        },
        overrides: [],
        exdates: [],
        linksByConn: {
          [connGoogle.id]: {
            remoteEventId: 'g-ev-100',
            remoteCalendarKey: 'primary',
            etag: '"g-etag-1"',
            icalUid: 'uid-fanout-1',
            baseSnapshot: projectLocalSeries(
              {
                activityId: 'act-fan-1',
                userId: 'u-1',
                categoryIds: [],
                contentUpdatedAt: '2026-09-10T05:00:00Z',
                master: {
                  title: '외부 생성 일정',
                  description: '구글에서 만듦',
                  startTime: '2026-09-12T02:00:00Z',
                  endTime: '2026-09-12T03:00:00Z',
                  isAllDay: false,
                  rrule: null,
                  reminders: [],
                },
                overrides: [],
                exdates: [],
              },
              { includeReminders: true, isPrivate: false }
            ),
            remoteUpdatedAt: null,
            legacySyncedAt: null,
            componentHashes: {},
            preservedRecurrence: [],
            rawPayload: null,
            syncState: 'synced',
            isOrigin: true,
            readOnly: false,
          },
        },
      },
    ],
  ])

  const allLinks = [
    {
      id: 'lk-g',
      connectionId: connGoogle.id,
      provider: 'google' as const,
      activityId: 'act-fan-1',
      remoteCalendarKey: 'primary',
      remoteEventId: 'g-ev-100',
      icalUid: 'uid-fanout-1',
      isOrigin: true,
      readOnly: false,
      syncState: 'synced',
    },
  ]

  // 3) 삼각(미러 UID) 수신: Naver에서도 같은 uid-fanout-1이 들어왔을 때 신규 복제 없이 기존 act-fan-1에 귀속
  const naverMirrorPull: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: '/caldav/u/cal/',
        complete: true,
        fullResync: false,
        nextCursor: { ctag: 'n-ctag-1' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: '/caldav/u/cal/',
            series: {
              uid: 'uid-fanout-1',
              remoteEventId: '/caldav/u/cal/uid-fanout-1.ics',
              remoteCalendarKey: '/caldav/u/cal/',
              readOnly: false,
              master: {
                title: '외부 생성 일정',
                description: '구글에서 만듦',
                startTime: '2026-09-12T02:00:00Z',
                endTime: '2026-09-12T03:00:00Z',
                isAllDay: false,
                rrule: null,
                reminders: [],
              },
              overrides: {},
              exdates: [],
              preservedRecurrence: [],
            },
          },
        ],
      },
    ],
  }

  const naverPlan = buildSyncApplyPlan({
    connectionId: connNaver.id,
    provider: 'naver_caldav',
    settings: connNaver.settings,
    includeReminders: true,
    batch: naverMirrorPull,
    pulledAllActiveCalendars: true,
    localSeriesMap: localMap,
    allUserLinks: allLinks,
    categories: [],
    newActivityIdFactory: () => 'SHOULD_NOT_CREATE_NEW_ID',
  })

  // 에코 0건, 신규 활동 생성 0건, 기존 act-fan-1 유지 (L=R 이므로 DB 내용 쓰기도 0건!)
  assert.equal(naverPlan.changedActivityIds.length, 0)
  const navOp = naverPlan.ops[0]
  assert.equal(navOp?.kind, 'upsert_series')
  const navActivity = navOp?.activity as { activity_id?: string; mode?: string } | undefined
  assert.equal(navActivity?.activity_id, 'act-fan-1')
  assert.equal(navActivity?.mode, 'none')
  assert.equal(navOp?.pushBack, false)
})

test('읽기 전용 유입(readOnly=true)은 link.read_only=true로 기록되고, events.move tombstone은 전체 pull을 요구한다', () => {
  const connGoogle = makeConn('google', 'conn-g')

  // events.move (tombstoneSeen=true & pulledAllActiveCalendars=false) 방어
  const partialWithTombstone = buildSyncApplyPlan({
    connectionId: connGoogle.id,
    provider: 'google',
    settings: connGoogle.settings,
    includeReminders: false,
    batch: {
      tombstoneSeen: true,
      calendars: [],
    },
    pulledAllActiveCalendars: false,
    localSeriesMap: new Map(),
    allUserLinks: [],
    categories: [],
  })
  assert.equal(partialWithTombstone.needFullConnectionPull, true)
  assert.equal(partialWithTombstone.ops.length, 0)

  // read_only=true 유입 기록 확인
  const roPlan = buildSyncApplyPlan({
    connectionId: connGoogle.id,
    provider: 'google',
    settings: connGoogle.settings,
    includeReminders: false,
    batch: {
      tombstoneSeen: false,
      calendars: [
        {
          calendarKey: 'holiday-cal',
          complete: true,
          fullResync: false,
          nextCursor: { syncToken: 'tok-ro' },
          changes: [
            {
              kind: 'upsert',
              calendarKey: 'holiday-cal',
              series: {
                uid: 'holiday-1',
                remoteEventId: 'hol-1',
                remoteCalendarKey: 'holiday-cal',
                readOnly: true,
                master: {
                  title: '공휴일',
                  description: '',
                  startTime: '2026-09-15T15:00:00Z',
                  endTime: '2026-09-16T14:59:59Z',
                  isAllDay: true,
                  rrule: null,
                  reminders: [],
                },
                overrides: {},
                exdates: [],
                preservedRecurrence: [],
              },
            },
          ],
        },
      ],
    },
    pulledAllActiveCalendars: true,
    localSeriesMap: new Map(),
    allUserLinks: [],
    categories: [],
    newActivityIdFactory: () => 'act-ro-1',
  })

  const roOp = roPlan.ops[0] as { link?: { read_only?: boolean } }
  assert.equal(roOp?.link?.read_only, true)
})

test('Google 증분 syncToken pull(incrementalDelta=true) 시 미수정 반복 예외와 EXDATE가 소실·부활하지 않는다', () => {
  const connGoogle = makeConn('google', 'conn-g')
  const occOverrideKey = '2026-09-14T02:00:00Z'
  const occExdateKey = '2026-09-21T02:00:00Z'

  const baseLocal: RichLocalSeries = {
    activityId: 'act-inc-1',
    userId: 'u-1',
    categoryIds: [],
    deletedAt: null,
    contentUpdatedAt: '2026-09-10T01:00:00Z',
    master: {
      title: '주간 회의',
      description: '초기 설명',
      startTime: '2026-09-07T02:00:00.000Z',
      endTime: '2026-09-07T03:00:00.000Z',
      isAllDay: false,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      reminders: [],
    },
    overrides: [
      {
        activityId: 'ov-inc-1',
        occKey: occOverrideKey,
        originalStartTime: occOverrideKey,
        component: {
          title: '특별 주간 회의',
          description: '안건 변경',
          startTime: '2026-09-14T04:00:00.000Z',
          endTime: '2026-09-14T05:00:00.000Z',
          isAllDay: false,
          rrule: null,
          reminders: [],
        },
      },
    ],
    exdates: [{ occKey: occExdateKey, originalStartTime: occExdateKey }],
  }

  const prevBaseSnapshot = projectLocalSeries(baseLocal, { includeReminders: true, isPrivate: false })
  baseLocal.linksByConn = {
    'conn-g': {
      baseSnapshot: prevBaseSnapshot,
      etag: '"etag-1"',
      remoteUpdatedAt: '2026-09-10T01:00:00Z',
      legacySyncedAt: null,
      remoteCalendarKey: 'primary',
      remoteEventId: 'g-inc-1',
      icalUid: 'uid-inc-1',
      componentHashes: { [occOverrideKey]: { hash: 'h-ov-1' } },
      preservedRecurrence: [],
      rawPayload: null,
      readOnly: false,
      syncState: 'synced',
      isOrigin: true,
    },
  }

  const incPull: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: 'primary',
        complete: true,
        fullResync: false,
        nextCursor: { syncToken: 'tok-2' },
        changes: [
          {
            kind: 'upsert',
            calendarKey: 'primary',
            series: {
              uid: 'uid-inc-1',
              remoteEventId: 'g-inc-1',
              remoteCalendarKey: 'primary',
              etag: '"etag-2"',
              remoteUpdatedAt: '2026-09-11T05:00:00Z',
              readOnly: false,
              incrementalDelta: true,
              master: {
                ...baseLocal.master,
                title: '수정된 주간 회의',
              },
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
    connectionId: connGoogle.id,
    provider: 'google',
    settings: connGoogle.settings,
    includeReminders: true,
    batch: incPull,
    pulledAllActiveCalendars: true,
    localSeriesMap: new Map([[baseLocal.activityId, baseLocal]]),
    allUserLinks: [
      {
        id: 'lnk-g',
        connectionId: connGoogle.id,
        provider: 'google',
        activityId: baseLocal.activityId,
        remoteCalendarKey: 'primary',
        remoteEventId: 'g-inc-1',
        icalUid: 'uid-inc-1',
        isOrigin: true,
        readOnly: false,
        syncState: 'synced',
      },
    ],
    categories: [],
    newActivityIdFactory: () => 'unused',
  })

  assert.equal(plan.ops.length, 1)
  const op = plan.ops[0] as {
    activity?: { fields?: { title?: string } }
    overrides?: Array<unknown>
    exdates?: { insert?: string[]; delete?: string[] }
    link?: { base_snapshot?: { exdates?: string[]; overrides?: Record<string, unknown> } }
  }
  assert.equal(op.activity?.fields?.title, '수정된 주간 회의')
  assert.equal(op.overrides?.length ?? 0, 0)
  assert.equal(op.exdates?.delete?.length ?? 0, 0)
  assert.deepEqual(op.link?.base_snapshot?.exdates, [occExdateKey])
  assert.ok(op.link?.base_snapshot?.overrides?.[occOverrideKey])
})
