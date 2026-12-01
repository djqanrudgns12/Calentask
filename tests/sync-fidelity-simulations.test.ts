import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'

import { patchOrBuildIcsBundle, parseIcsBundle } from '../src/lib/caldav/icsCore'
import { resolveGoogleEventColorId } from '../src/lib/sync/colors'
import { buildSyncApplyPlan } from '../src/lib/sync/hubCore'
import { mergeFieldLevel3Way } from '../src/lib/sync/merge'
import {
  computePresentationHash,
  hashProjection,
  normalizeReminders,
  projectLocalSeries,
  projectRemoteSeries,
  reprojectSnapshot,
  type ProjectionOptions,
} from '../src/lib/sync/projection'
import type { CanonicalSeries, ConnectionSettings, LocalSeries, PullBatch } from '../src/lib/sync/types'

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8')
}

function makeBaseLocalSeries(overrides?: Partial<LocalSeries>): LocalSeries {
  return {
    activityId: '11111111-1111-1111-1111-111111111111',
    userId: 'user-1',
    contentUpdatedAt: '2026-12-01T00:00:00.000Z',
    categoryIds: ['cat-work'],
    categoryColors: { 'cat-work': '#3b82f6' },
    activityHexColor: null,
    master: {
      title: '팀 주간 회의',
      description: '안건 정리',
      location: '강남역 10번 출구',
      startTime: '2026-12-03T01:00:00.000Z',
      endTime: '2026-12-03T02:00:00.000Z',
      isAllDay: false,
      rrule: 'FREQ=WEEKLY;INTERVAL=1',
      reminders: [
        { method: 'email', minutes: 10 },
        { method: 'popup', minutes: 10 },
        { method: 'popup', minutes: 30 },
      ],
    },
    overrides: [],
    exdates: [],
    ...overrides,
  }
}

test('S1: Naver 알림 Push->Pull 왕복 및 email->popup 정규화, Google 5개/40320분 클램핑', () => {
  const local = makeBaseLocalSeries({
    master: {
      title: '치과 예약',
      description: '오전 방문',
      location: '',
      startTime: '2026-12-03T01:00:00.000Z',
      endTime: '2026-12-03T02:00:00.000Z',
      isAllDay: false,
      rrule: null,
      reminders: [
        { method: 'email', minutes: 10 },
        { method: 'popup', minutes: 10 },
        { method: 'popup', minutes: 30 },
      ],
    },
  })

  const naverOpts: ProjectionOptions = {
    isPrivate: false,
    includeReminders: true,
    includeLocation: false,
    reminderMethodPolicy: 'caldav_display',
  }

  const localProj = projectLocalSeries(local, naverOpts)
  assert.deepEqual(localProj.master.reminders, [
    { method: 'popup', minutes: 10 },
    { method: 'popup', minutes: 30 },
  ])
  const hLocal = hashProjection(localProj)

  const ics = patchOrBuildIcsBundle({
    series: local,
    uid: 'calentask-s1',
    isPrivate: false,
    includeReminders: true,
    includeLocation: false,
  })
  assert.match(ics, /BEGIN:VALARM/)
  assert.match(ics, /TRIGGER:-PT10M/)
  assert.match(ics, /TRIGGER:-PT30M/)

  const parsedRemote = parseIcsBundle(ics, {
    remoteEventId: '/calendars/test/s1.ics',
    remoteCalendarKey: '/calendars/test/',
    etag: 'etag-1',
    readOnly: false,
  })
  assert.ok(parsedRemote)
  const remoteProj = projectRemoteSeries(parsedRemote, naverOpts)
  assert.equal(hashProjection(remoteProj), hLocal)

  // Google 5개 및 [0, 40320] 분 클램핑 검증
  const googleRems = normalizeReminders(
    [
      { method: 'popup', minutes: -5 },
      { method: 'popup', minutes: 0 },
      { method: 'popup', minutes: 10 },
      { method: 'popup', minutes: 20 },
      { method: 'email', minutes: 30 },
      { method: 'popup', minutes: 60 },
      { method: 'popup', minutes: 50000 },
    ],
    { includeReminders: true, reminderMethodPolicy: 'preserve', provider: 'google' }
  )
  assert.equal(googleRems.length, 5)
  assert.deepEqual(googleRems, [
    { method: 'popup', minutes: 0 },
    { method: 'popup', minutes: 10 },
    { method: 'popup', minutes: 20 },
    { method: 'email', minutes: 30 },
    { method: 'popup', minutes: 60 },
  ])
})

test('S2: Naver 다건 수정 C6 항목별 GET 해시 보호 및 컬렉션 ctag 맹목 차단 미사용 확인', () => {
  const caldavAdapterSrc = readRepoFile('src/lib/caldav/adapter.ts')
  // 컬렉션 ctag 비교 대신 대상 href GET 후 link.baseHash 대조를 사용하는지 확인
  assert.match(caldavAdapterSrc, /baseHash/)
  assert.doesNotMatch(caldavAdapterSrc, /ctag\s*!==\s*prevCtag/)

  const baseSeries = makeBaseLocalSeries()
  const opts: ProjectionOptions = {
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
    reminderMethodPolicy: 'caldav_display',
  }
  const icsItem3 = patchOrBuildIcsBundle({
    series: baseSeries,
    uid: 'item-3',
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
  })
  const parsedOrig = parseIcsBundle(icsItem3, {
    remoteEventId: '/cal/3.ics',
    remoteCalendarKey: '/cal/',
    etag: 'e3',
    readOnly: false,
  })!
  const storedBaseHash = hashProjection(projectRemoteSeries(parsedOrig, opts))

  // 모바일 네이버 앱이 item-3만 제목을 고쳤을 때 해시가 달라져 stale 탐지됨
  const modifiedIcs = icsItem3.replace('팀 주간 회의', '모바일 수정 회의')
  const parsedModified = parseIcsBundle(modifiedIcs, {
    remoteEventId: '/cal/3.ics',
    remoteCalendarKey: '/cal/',
    etag: 'e3-new',
    readOnly: false,
  })!
  const remoteCurrentHash = hashProjection(projectRemoteSeries(parsedModified, opts))
  assert.notEqual(remoteCurrentHash, storedBaseHash)

  // 다른 항목(미수정)은 컬렉션 ctag가 바뀌었더라도 항목 해시는 동일하게 통과
  const parsedUnchanged = parseIcsBundle(icsItem3, {
    remoteEventId: '/cal/1.ics',
    remoteCalendarKey: '/cal/',
    etag: 'e1',
    readOnly: false,
  })!
  assert.equal(hashProjection(projectRemoteSeries(parsedUnchanged, opts)), storedBaseHash)
})

test('S3 & S14: mirrorGatePending / IMPORT_ONLY 시 push 잡 차단 및 대기자 분리 계약', () => {
  const mig03 = readRepoFile('supabase/migrations/20261203000000_hybrid_sync_p0_p1_fixes.sql')
  const workerSrc = readRepoFile('src/lib/sync/worker.ts')

  assert.match(mig03, /direction',\s*'TWO_WAY'\)\s*=\s*'IMPORT_ONLY'/)
  assert.match(mig03, /mirrorGatePending|v_mirror_pending/)
  assert.match(mig03, /p_kind <> 'SEED_PULL'[\s\S]*return null/)
  assert.match(workerSrc, /mirrorGatePending[\s\S]*status:\s*'CANCELLED'/)
  assert.match(workerSrc, /hasUnchangedRpc[\s\S]*outcome:\s*'release'/)
})

test('S4: presentation_hash 분리, Google 11색 우선순위, Pull 시 presentation_hash 보존', () => {
  const pOpts: ProjectionOptions = {
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
    reminderMethodPolicy: 'preserve',
  }
  const baseSeries = makeBaseLocalSeries()
  const contentHashBefore = hashProjection(projectLocalSeries(baseSeries, pOpts))

  // off 모드이면 undefined
  assert.equal(
    resolveGoogleEventColorId({
      eventColorMode: 'off',
      activityHexColor: '#d50000',
      categoryIds: ['cat-work'],
      colorMapping: { 'cat-work': '2' },
      categoryColors: { 'cat-work': '#3b82f6' },
    }),
    undefined
  )

  // 1순위: activityHexColor -> 2순위: colorMapping[catId] -> 3순위: category.hex_color -> undefined
  const color1 = resolveGoogleEventColorId({
    eventColorMode: 'category_and_activity',
    activityHexColor: '#d50000',
    categoryIds: ['cat-work'],
    colorMapping: { 'cat-work': '2' },
    categoryColors: { 'cat-work': '#3b82f6' },
  })
  assert.equal(color1, '11') // #d50000 (Tomato)

  const color2 = resolveGoogleEventColorId({
    eventColorMode: 'category_and_activity',
    activityHexColor: null,
    categoryIds: ['cat-work'],
    colorMapping: { 'cat-work': '2' },
    categoryColors: { 'cat-work': '#3b82f6' },
  })
  assert.equal(color2, '2')

  const color3 = resolveGoogleEventColorId({
    eventColorMode: 'category_and_activity',
    activityHexColor: null,
    categoryIds: ['cat-work'],
    colorMapping: undefined,
    categoryColors: { 'cat-work': '#0b8043' },
  })
  assert.equal(color3, '10')

  const colorNone = resolveGoogleEventColorId({
    eventColorMode: 'category_and_activity',
    activityHexColor: null,
    categoryIds: [],
    colorMapping: undefined,
    categoryColors: {},
  })
  assert.equal(colorNone, undefined)

  // 색상 모드 off -> 빈 문자열, category_and_activity -> 색상 해시 산출 (본문 해시 불변)
  assert.equal(computePresentationHash({ provider: 'google', eventColorMode: 'off', colorId: '11' }), '')
  const pres1 = computePresentationHash({ provider: 'google', eventColorMode: 'category_and_activity', colorId: color1 })
  const pres2 = computePresentationHash({ provider: 'google', eventColorMode: 'category_and_activity', colorId: color2 })
  assert.notEqual(pres1, pres2)

  const colorChangedSeries = makeBaseLocalSeries({ activityHexColor: '#0b8043' })
  assert.equal(hashProjection(projectLocalSeries(colorChangedSeries, pOpts)), contentHashBefore)

  const mig04 = readRepoFile('supabase/migrations/20261204000000_presentation_color.sql')
  assert.doesNotMatch(mig04, /create or replace function public\.calentask_activity_content_changed/i)
  assert.match(
    mig04,
    /when v_link \? 'presentation_hash' then excluded\.presentation_hash[\s\S]*else public\.calendar_event_links\.presentation_hash/
  )
})

test('S5 & S13: 비표준 VALARM/X-* 보존, LOCATION 변경 시에만 GEO 제거, 비공개 VALARM DESCRIPTION 마스킹', () => {
  const existingExternalIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naver//Calendar//KO',
    'BEGIN:VEVENT',
    'UID:ext-s5',
    'DTSTART;TZID=Asia/Seoul:20261203T100000',
    'DTEND;TZID=Asia/Seoul:20261203T110000',
    'SUMMARY:원격 일정',
    'LOCATION:강남역',
    'GEO:37.498095;127.02761',
    'X-NAVER-STICKER:sticker-42',
    'BEGIN:VALARM',
    'ACTION:AUDIO',
    'TRIGGER:-PT5M',
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:End Alarm',
    'TRIGGER;RELATED=END:-PT10M',
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Old Start Alarm',
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  const sameLocSeries = makeBaseLocalSeries({
    master: {
      title: '제목만 수정',
      description: '메모',
      location: '강남역',
      startTime: '2026-12-03T01:00:00.000Z',
      endTime: '2026-12-03T02:00:00.000Z',
      isAllDay: false,
      rrule: null,
      reminders: [{ method: 'popup', minutes: 15 }],
    },
  })

  const preservedIcs = patchOrBuildIcsBundle({
    series: sameLocSeries,
    uid: 'ext-s5',
    existingRaw: existingExternalIcs,
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
  })
  assert.match(preservedIcs, /ACTION:AUDIO/)
  assert.match(preservedIcs, /RELATED=END:-PT10M/)
  assert.match(preservedIcs, /X-NAVER-STICKER:sticker-42/)
  assert.match(preservedIcs, /GEO:37\.498095;127\.02761/)
  assert.match(preservedIcs, /TRIGGER:-PT15M/)
  assert.doesNotMatch(preservedIcs, /TRIGGER:-PT30M/)

  // 장소 변경 시 GEO만 제거되고 나머지 비표준 속성 보존
  const movedLocSeries = makeBaseLocalSeries({
    master: {
      ...sameLocSeries.master,
      location: '판교역',
    },
  })
  const movedIcs = patchOrBuildIcsBundle({
    series: movedLocSeries,
    uid: 'ext-s5',
    existingRaw: existingExternalIcs,
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
  })
  assert.match(movedIcs, /LOCATION:판교역/)
  assert.doesNotMatch(movedIcs, /^GEO:/m)
  assert.match(movedIcs, /ACTION:AUDIO/)

  // S13: 비공개 일정 Push 시 VALARM DESCRIPTION에서도 원문 제목 유출 금지
  const privateSeries = makeBaseLocalSeries({
    master: {
      title: '병원 진료',
      description: '특수 클리닉 방문',
      location: '비밀 병원',
      startTime: '2026-12-03T01:00:00.000Z',
      endTime: '2026-12-03T02:00:00.000Z',
      isAllDay: false,
      rrule: null,
      reminders: [{ method: 'popup', minutes: 10 }],
    },
  })
  const privateIcs = patchOrBuildIcsBundle({
    series: privateSeries,
    uid: 'priv-s13',
    isPrivate: true,
    includeReminders: true,
    includeLocation: true,
  })
  assert.match(privateIcs, /SUMMARY:바쁨/)
  assert.match(privateIcs, /CLASS:PRIVATE/)
  assert.match(privateIcs, /DESCRIPTION:바쁨/)
  assert.doesNotMatch(privateIcs, /병원 진료/)
  assert.doesNotMatch(privateIcs, /비밀 병원/)
})

test('S6: 배치 내 읽기 전용 사본이 쓰기 캘린더보다 먼저 도착해도 쓰기 캘린더 우선 귀속 (BUG-05)', () => {
  const settings: ConnectionSettings = {
    direction: 'TWO_WAY',
    conflictStrategy: 'LATEST_WINS',
    routes: [],
  }
  const makeRemote = (calKey: string, readOnly: boolean): CanonicalSeries => ({
    uid: 'shared-uid-1@google.com',
    remoteCalendarKey: calKey,
    remoteEventId: 'shared-ev-1',
    etag: 'et-1',
    remoteUpdatedAt: '2026-12-01T01:00:00.000Z',
    readOnly,
    preservedRecurrence: [],
    master: {
      title: '공유 회의',
      description: '',
      startTime: '2026-12-04T01:00:00.000Z',
      endTime: '2026-12-04T02:00:00.000Z',
      isAllDay: false,
      rrule: null,
      reminders: [],
    },
    overrides: {},
    exdates: [],
  })

  const batch: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: 'cal-ro',
        changes: [{ kind: 'upsert', calendarKey: 'cal-ro', series: makeRemote('cal-ro', true) }],
        nextCursor: { syncToken: 'tok-ro' },
        complete: true,
        fullResync: false,
      },
      {
        calendarKey: 'cal-write',
        changes: [{ kind: 'upsert', calendarKey: 'cal-write', series: makeRemote('cal-write', false) }],
        nextCursor: { syncToken: 'tok-w' },
        complete: true,
        fullResync: false,
      },
    ],
  }

  const plan = buildSyncApplyPlan({
    connectionId: 'conn-g',
    provider: 'google',
    settings,
    includeReminders: true,
    includeLocation: false,
    batch,
    pulledAllActiveCalendars: true,
    localSeriesMap: new Map(),
    allUserLinks: [],
    categories: [],
    importWindowSinceIso: '2026-12-01T00:00:00.000Z',
  })

  const createOps = plan.ops.filter(
    (op) =>
      op.kind === 'upsert_series' &&
      (op.activity as { mode?: string } | undefined)?.mode === 'create'
  )
  assert.equal(createOps.length, 1)
  const createdLink = createOps[0].link as { remote_calendar_key?: string; read_only?: boolean } | undefined
  assert.equal(createdLink?.remote_calendar_key, 'cal-write')
  assert.equal(createdLink?.read_only, false)
})

test('S7 & S10: Google move 403 차단 마커, 409 tombstone 부활, useDefault 보호 계약 확인', () => {
  const googleAdapterSrc = readRepoFile('src/lib/sync/google/adapter.ts')
  assert.match(googleAdapterSrc, /__move_blocked/)
  assert.match(googleAdapterSrc, /status:\s*'confirmed'/)
  assert.match(googleAdapterSrc, /existingBaseMasterRemCount\s*>\s*0/)
})

test('S8 & S12: location Sparse Key 해시 불변, 미백필 R 승(C4), Google 알림 활성화 로컬 비공백 우선(C3)', () => {
  // Sparse Key: location 빈 문자열이면 includeLocation 여부에 무관하게 동일 해시
  const noLocLocal = makeBaseLocalSeries({
    master: {
      ...makeBaseLocalSeries().master,
      location: '',
    },
  })
  const hNoLocFalse = hashProjection(
    projectLocalSeries(noLocLocal, { isPrivate: false, includeReminders: false, includeLocation: false })
  )
  const hNoLocTrue = hashProjection(
    projectLocalSeries(noLocLocal, { isPrivate: false, includeReminders: false, includeLocation: true })
  )
  assert.equal(hNoLocFalse, hNoLocTrue)

  // S8 C4: base.master.location === undefined 인 상태에서 R.location='여의도', L.location='' (L이 최신) -> R 승
  const mergeLoc = mergeFieldLevel3Way({
    base: {
      master: {
        title: '미팅',
        description: '',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [],
      },
      overrides: {},
      exdates: [],
    },
    local: {
      master: {
        title: '미팅',
        description: '',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [],
      },
      overrides: {},
      exdates: [],
    },
    remote: {
      master: {
        title: '미팅',
        description: '',
        location: '여의도',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [],
      },
      overrides: {},
      exdates: [],
    },
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-12-02T05:00:00.000Z',
    remoteUpdatedAt: '2026-12-01T05:00:00.000Z',
    legacySyncedAt: null,
    provider: 'google',
    includeLocation: true,
    isPrivate: false,
  })
  assert.equal(mergeLoc.writeLocalFields.has('location'), true)
  assert.equal(mergeLoc.merged.master.location, '여의도')

  // S12 C3: B=[], L=[10], R=[30], remoteUpdatedAt > localUpdatedAt -> preferLocalNonEmptyRemindersOnEmptyBase로 L 승
  const mergeRem = mergeFieldLevel3Way({
    base: {
      master: {
        title: '보고',
        description: '',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [],
      },
      overrides: {},
      exdates: [],
    },
    local: {
      master: {
        title: '보고',
        description: '',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [{ method: 'popup', minutes: 10 }],
      },
      overrides: {},
      exdates: [],
    },
    remote: {
      master: {
        title: '보고',
        description: '',
        timing: { isAllDay: false, startTime: '2026-12-03T01:00:00.000Z', endTime: '2026-12-03T02:00:00.000Z' },
        rrule: null,
        reminders: [{ method: 'popup', minutes: 30 }],
      },
      overrides: {},
      exdates: [],
    },
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-12-01T00:00:00.000Z',
    remoteUpdatedAt: '2026-12-02T00:00:00.000Z',
    legacySyncedAt: null,
    provider: 'google',
    preferLocalNonEmptyRemindersOnEmptyBase: true,
    isPrivate: false,
  })
  assert.equal(mergeRem.writeLocalFields.has('reminders'), false)
  assert.deepEqual(mergeRem.merged.master.reminders, [{ method: 'popup', minutes: 10 }])
  assert.equal(mergeRem.pushBackToRemote, true)
})

test('S9 & S11: hubCore override 알림 무손실(includeReminders=false) & 런북·마이그레이션 계약', () => {
  // hubCore.ts override 분기가 includeReminders=false일 때 빈 reminders로 덮어쓰지 않고 기존 override reminders를 유지하는지 확인
  const hubCoreSrc = readRepoFile('src/lib/sync/hubCore.ts')
  assert.match(hubCoreSrc, /\.\.\.\(includeReminders \? \{ reminders: val\.reminders \} : \{\}\)/)

  // S11: Runbook Phase 0B 4단계 스크립트 & 마이그레이션 3종 무결성 검증
  const runbook = readRepoFile('scripts/runbook-phase0b-recovery.sql')
  assert.match(runbook, /Step 1/)
  assert.match(runbook, /Step 3/)
  assert.match(runbook, /Step 4/)
  assert.match(runbook, /BEGIN:VALARM/)
  assert.match(runbook, /sync_enqueue_outbox_items/)

  const mig03 = readRepoFile('supabase/migrations/20261203000000_hybrid_sync_p0_p1_fixes.sql')
  assert.match(mig03, /create or replace function public\.sync_consume_rerun/)
  assert.match(mig03, /distinct|row_number\(\) over \(partition by l\.activity_id/)
  assert.match(mig03, /elsif v_outcome = 'release' then/)
  assert.match(mig03, /exception when unique_violation then/)

  const mig04 = readRepoFile('supabase/migrations/20261204000000_presentation_color.sql')
  assert.match(mig04, /add column if not exists presentation_hash text/)
  assert.match(mig04, /calentask_categories_color_sync/)

  const mig05 = readRepoFile('supabase/migrations/20261205000000_activities_location.sql')
  assert.match(mig05, /add column if not exists location text/)
  assert.match(mig05, /recurrence_edit_occurrence/)
  assert.match(mig05, /recurrence_split_series/)
})

test('리뷰 결함 B1: reprojectSnapshot 옵션 변경 오탐 방지 · stale_requeue attempts 증가 및 failed_retry 전환', () => {
  const local = makeBaseLocalSeries()
  const fullSnap = projectLocalSeries(local, {
    includeReminders: true,
    includeLocation: true,
    provider: 'naver_caldav',
    reminderMethodPolicy: 'caldav_display',
    isPrivate: false,
  })
  const strippedOpts: ProjectionOptions = {
    includeReminders: false,
    includeLocation: false,
    provider: 'naver_caldav',
    reminderMethodPolicy: 'caldav_display',
    isPrivate: false,
  }
  const reprojected = reprojectSnapshot(fullSnap, strippedOpts)
  assert.equal(reprojected.master.location, undefined)
  assert.deepEqual(reprojected.master.reminders, [])
  assert.equal(hashProjection(reprojected), hashProjection(projectLocalSeries(local, strippedOpts)))

  const caldavSrc = readRepoFile('src/lib/caldav/adapter.ts')
  assert.match(caldavSrc, /normEtag/)
  assert.match(caldavSrc, /etagMatched/)
  assert.match(caldavSrc, /reprojectSnapshot\(existingBase, projOpts\)/)

  const workerSrc = readRepoFile('src/lib/sync/worker.ts')
  assert.match(workerSrc, /if \(pushRes\.error\.type === 'stale'\)[\s\S]*if \(attempts >= 3\)[\s\S]*outcome: 'failed_retry'/)

  const mig03 = readRepoFile('supabase/migrations/20261203000000_hybrid_sync_p0_p1_fixes.sql')
  const mig04 = readRepoFile('supabase/migrations/20261204000000_presentation_color.sql')
  for (const sql of [mig03, mig04]) {
    assert.match(sql, /elsif v_outcome = 'stale_requeue' then\s+select coalesce\(attempts, 0\) \+ 1/)
    assert.match(sql, /attempts = greatest\(p\.attempts, coalesce\(v_attempts, 1\)\)/)
  }
})

test('리뷰 결함 B2: icsCore 미백필 LOCATION 보존 · 명시 삭제 반영 · 비공개 보존 VALARM 마스킹 · Google 계약', () => {
  const existingIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naver//Calendar//KO',
    'BEGIN:VEVENT',
    'UID:uid-loc-test',
    'SUMMARY:기존 회의',
    'DESCRIPTION:메모',
    'LOCATION:기존 강남역',
    'GEO:37.497900;127.027600',
    'DTSTART;TZID=Asia/Seoul:20261203T100000',
    'DTEND;TZID=Asia/Seoul:20261203T110000',
    'BEGIN:VALARM',
    'ACTION:EMAIL',
    'SUMMARY:비밀 알람 제목',
    'DESCRIPTION:비밀 알람 내용',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  const emptyLocSeries = makeBaseLocalSeries({
    master: {
      ...makeBaseLocalSeries().master,
      location: '',
    },
  })

  // 1) 미백필 상태(baseSnapshot 없음)에서 로컬 location이 비어 있으면 원격 LOCATION/GEO 보존
  const preservedIcs = patchOrBuildIcsBundle({
    series: emptyLocSeries,
    uid: 'uid-loc-test',
    existingRaw: existingIcs,
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
    baseSnapshot: null,
  })
  assert.match(preservedIcs, /LOCATION:기존 강남역/)
  assert.match(preservedIcs, /GEO:37\.4979;127\.0276/)

  // 2) baseSnapshot에 기존 location이 있었는데 로컬에서 지웠다면 LOCATION/GEO 제거
  const hadBaseSnap = projectLocalSeries(
    makeBaseLocalSeries({
      master: { ...makeBaseLocalSeries().master, location: '기존 강남역' },
    }),
    { includeReminders: true, includeLocation: true, provider: 'naver_caldav', isPrivate: false }
  )
  const clearedIcs = patchOrBuildIcsBundle({
    series: emptyLocSeries,
    uid: 'uid-loc-test',
    existingRaw: existingIcs,
    isPrivate: false,
    includeReminders: true,
    includeLocation: true,
    baseSnapshot: hadBaseSnap,
  })
  assert.doesNotMatch(clearedIcs, /LOCATION:/)
  assert.doesNotMatch(clearedIcs, /GEO:/)

  // 3) isPrivate=true일 때 includeLocation=false여도 LOCATION/GEO 제거 + EMAIL VALARM 마스킹
  const privateIcs = patchOrBuildIcsBundle({
    series: makeBaseLocalSeries(),
    uid: 'uid-loc-test',
    existingRaw: existingIcs,
    isPrivate: true,
    includeReminders: true,
    includeLocation: false,
  })
  assert.doesNotMatch(privateIcs, /LOCATION:/)
  assert.doesNotMatch(privateIcs, /GEO:/)
  assert.doesNotMatch(privateIcs, /비밀 알람/)
  assert.match(privateIcs, /ACTION:EMAIL[\s\S]*DESCRIPTION:바쁨/)
  assert.match(privateIcs, /ACTION:EMAIL[\s\S]*SUMMARY:바쁨/)

  // 4) Google 어댑터 3-way location 및 override presentationHash 캐시 계약
  const googleSrc = readRepoFile('src/lib/sync/google/adapter.ts')
  assert.match(googleSrc, /masterLocalLocation[\s\S]*masterBaseLocation/)
  assert.match(googleSrc, /ovLocalLocation[\s\S]*ovBaseLocation/)
  assert.match(googleSrc, /presentationUnchanged/)
})

test('리뷰 결함 B3 · I1-I4 · __move_blocked 풀 보존 계약 검증', () => {
  // B3: worker fallback 23505 병합 후 삭제 + 일시 오류 미삭제
  const workerSrc = readRepoFile('src/lib/sync/worker.ts')
  assert.match(workerSrc, /isUniqueConflict[\s\S]*select\('id, job_id, force'\)[\s\S]*existingPending\.force \|\| u\.force/)

  // I1: schemaCompat 비missing 오류 예외 전파
  const schemaSrc = readRepoFile('src/lib/sync/schemaCompat.ts')
  assert.match(schemaSrc, /throw new Error\(`스키마 확인 오류\(\$\{table\}\.\$\{column\}\)/)
  assert.doesNotMatch(schemaSrc, /catch\s*\{\s*return false\s*\}/)

  // I3: hub loadSingleLocalSeriesForPush 에러 검사
  const hubSrc = readRepoFile('src/lib/sync/hub.ts')
  assert.match(hubSrc, /if \(masterRes\.error\) throw new Error/)
  assert.match(hubSrc, /if \(childRes\.error\) throw new Error/)
  assert.match(hubSrc, /if \(linkRes\.error\) throw new Error/)
  assert.match(hubSrc, /if \(exRes\.error && !isMissingRelationError\(exRes\.error\)\) throw new Error/)

  // I2: sync_apply_remote upsert_series 전체 subtransaction 롤백 (고아 activities 방지)
  for (const migPath of [
    'supabase/migrations/20261203000000_hybrid_sync_p0_p1_fixes.sql',
    'supabase/migrations/20261204000000_presentation_color.sql',
    'supabase/migrations/20261205000000_activities_location.sql',
  ]) {
    const sql = readRepoFile(migPath)
    assert.match(sql, /begin\s+if v_act_mode = 'create' then/)
    assert.match(sql, /if v_act_mode <> 'create' and v_act_id is not null then/)
  }

  // I4: backfill-location 페이지네이션
  const backfillSrc = readRepoFile('scripts/backfill-location.ts')
  assert.match(backfillSrc, /\.order\('id', \{ ascending: true \}\)\s*\.range\(offset, offset \+ pageSize - 1\)/)

  // __move_blocked pull 보존 검증
  const projOpts: ProjectionOptions = {
    includeReminders: true,
    includeLocation: true,
    provider: 'google',
    reminderMethodPolicy: 'preserve',
    isPrivate: false,
  }
  const local = makeBaseLocalSeries()
  const baseProj = projectLocalSeries(local, projOpts)
  const remoteSeries: CanonicalSeries = {
    uid: 'uid-1',
    remoteCalendarKey: 'primary',
    remoteEventId: 'g-evt-1',
    etag: 'etag-2',
    remoteUpdatedAt: '2026-12-02T01:00:00.000Z',
    preservedRecurrence: [],
    readOnly: false,
    master: { ...local.master, title: '원격 수정 제목' },
    overrides: {},
    exdates: [],
  }
  const batch: PullBatch = {
    tombstoneSeen: false,
    calendars: [
      {
        calendarKey: 'primary',
        changes: [{ kind: 'upsert', calendarKey: 'primary', series: remoteSeries }],
        nextCursor: { syncToken: 'tok-p' },
        complete: true,
        fullResync: false,
      },
    ],
  }
  const existingLinkObj = {
    id: 'link-1',
    connectionId: 'conn-g',
    provider: 'google' as const,
    activityId: local.activityId,
    remoteCalendarKey: 'primary',
    remoteEventId: 'g-evt-1',
    icalUid: 'uid-1',
    etag: 'etag-1',
    remoteUpdatedAt: '2026-12-01T00:00:00.000Z',
    baseSnapshot: baseProj,
    baseHash: hashProjection(baseProj),
    componentHashes: { __move_blocked: { hash: 'primary->work' } },
    preservedRecurrence: [],
    rawPayload: null,
    isOrigin: false,
    readOnly: false,
    syncState: 'synced' as const,
    legacySyncedAt: null,
  }
  const plan = buildSyncApplyPlan({
    connectionId: 'conn-g',
    provider: 'google',
    settings: {
      direction: 'TWO_WAY',
      conflictStrategy: 'LATEST_WINS',
      routes: [],
    },
    includeReminders: true,
    includeLocation: true,
    batch,
    pulledAllActiveCalendars: true,
    localSeriesMap: new Map([
      [
        local.activityId,
        {
          ...local,
          updatedAt: local.contentUpdatedAt,
          deletedAt: null,
          linksByConn: { 'conn-g': existingLinkObj },
        },
      ],
    ]),
    allUserLinks: [existingLinkObj],
    categories: [{ id: 'cat-work', name: '업무' }],
    importWindowSinceIso: '2026-12-01T00:00:00.000Z',
  })
  const upsertOp = plan.ops.find((o) => o.kind === 'upsert_series')
  assert.ok(upsertOp && upsertOp.kind === 'upsert_series')
  const upsertLink = upsertOp.link as { component_hashes?: Record<string, unknown> } | undefined
  assert.deepEqual(upsertLink?.component_hashes?.__move_blocked, { hash: 'primary->work' })
})
