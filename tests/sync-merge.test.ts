import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildMatchIndexes,
  matchRemoteSeries,
  mergeFieldLevel3Way,
  resolveDeleteOrRestore,
  evaluateOscillationBreaker,
  type MatchableLink,
  type MatchableLocalActivity,
} from '@/lib/sync/merge'
import { projectComponent, type ProjectedSeries } from '@/lib/sync/projection'
import type { CanonicalComponent, CanonicalSeries } from '@/lib/sync/types'

function makeCanonicalMaster(
  title: string,
  description = '메모',
  startTime = '2026-09-10T01:00:00Z'
): CanonicalComponent {
  return {
    title,
    description,
    startTime,
    endTime: '2026-09-11T02:00:00Z',
    isAllDay: false,
    rrule: null,
    reminders: [],
  }
}

function makeSeries(title: string, description = '메모', startTime = '2026-09-10T01:00:00Z'): ProjectedSeries {
  return {
    master: projectComponent(
      {
        title,
        description,
        startTime,
        endTime: '2026-09-10T02:00:00Z',
        isAllDay: false,
        rrule: null,
        reminders: [],
      },
      { includeReminders: false, isPrivate: false }
    ),
    exdates: [],
    overrides: {},
  }
}

test('3-way 필드 병합: L=R, L만 변경, R만 변경, 양쪽 충돌 3전략을 정확히 처리한다', () => {
  const B = makeSeries('원본 제목', '원본 메모')
  const L_same = makeSeries('원본 제목', '원본 메모')
  const R_same = makeSeries('원본 제목', '원본 메모')

  // 1) L = R → 0쓰기, 재푸시 없음
  const eqOut = mergeFieldLevel3Way({
    base: B,
    local: L_same,
    remote: R_same,
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-09-10T00:00:00Z',
    remoteUpdatedAt: '2026-09-10T00:00:00Z',
    legacySyncedAt: null,
    provider: 'naver_caldav',
    isPrivate: false,
  })
  assert.equal(eqOut.writeLocalFields.size, 0)
  assert.equal(eqOut.pushBackToRemote, false)
  assert.equal(eqOut.conflictDetected, false)

  // 2) 서로 다른 필드를 각각 수정 → 둘 다 보존 + pushBack=true
  const L_titleOnly = makeSeries('로컬 제목 변경', '원본 메모')
  const R_descOnly = makeSeries('원본 제목', '원격 메모 변경')
  const splitMerge = mergeFieldLevel3Way({
    base: B,
    local: L_titleOnly,
    remote: R_descOnly,
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-09-10T01:00:00Z',
    remoteUpdatedAt: '2026-09-10T01:00:00Z',
    legacySyncedAt: null,
    provider: 'google',
    isPrivate: false,
  })
  assert.equal(splitMerge.merged.master.title, '로컬 제목 변경')
  assert.equal(splitMerge.merged.master.description, '원격 메모 변경')
  assert.equal(splitMerge.writeLocalFields.has('description'), true)
  assert.equal(splitMerge.writeLocalFields.has('title'), false)
  assert.equal(splitMerge.pushBackToRemote, true)
  assert.equal(splitMerge.conflictDetected, false)

  // 3) 같은 필드(제목) 충돌: LATEST_WINS / CALENTASK_WINS / REMOTE_WINS
  const L_conf = makeSeries('로컬 충돌', '원본 메모')
  const R_conf = makeSeries('원격 충돌', '원본 메모')

  const latestRemote = mergeFieldLevel3Way({
    base: B,
    local: L_conf,
    remote: R_conf,
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-09-10T01:00:00Z',
    remoteUpdatedAt: '2026-09-10T02:00:00Z',
    legacySyncedAt: null,
    provider: 'naver_caldav',
    isPrivate: false,
  })
  assert.equal(latestRemote.merged.master.title, '원격 충돌')
  assert.equal(latestRemote.conflictDetected, true)
  assert.equal(latestRemote.pushBackToRemote, false)

  const calentaskWins = mergeFieldLevel3Way({
    base: B,
    local: L_conf,
    remote: R_conf,
    strategy: 'CALENTASK_WINS',
    localUpdatedAt: '2026-09-10T01:00:00Z',
    remoteUpdatedAt: '2026-09-10T05:00:00Z',
    legacySyncedAt: null,
    provider: 'google',
    isPrivate: false,
  })
  assert.equal(calentaskWins.merged.master.title, '로컬 충돌')
  assert.equal(calentaskWins.pushBackToRemote, true)
  assert.equal(calentaskWins.conflictDetected, true)

  const remoteWins = mergeFieldLevel3Way({
    base: B,
    local: L_conf,
    remote: R_conf,
    strategy: 'REMOTE_WINS',
    localUpdatedAt: '2026-09-10T05:00:00Z',
    remoteUpdatedAt: '2026-09-10T01:00:00Z',
    legacySyncedAt: null,
    provider: 'google',
    isPrivate: false,
  })
  assert.equal(remoteWins.merged.master.title, '원격 충돌')
  assert.equal(remoteWins.writeLocalFields.has('title'), true)
})

test('레거시 Google 컷오버(B=null)에서는 legacySyncedAt vs remoteUpdatedAt를 비교한다', () => {
  const L = makeSeries('로컬 제목')
  const R = makeSeries('구글 제목')

  const remoteNewer = mergeFieldLevel3Way({
    base: null,
    local: L,
    remote: R,
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-09-10T05:00:00Z',
    remoteUpdatedAt: '2026-09-10T04:00:00Z',
    legacySyncedAt: '2026-09-10T03:00:00Z',
    provider: 'google',
    isPrivate: false,
  })
  assert.equal(remoteNewer.merged.master.title, '구글 제목')

  const remoteOlder = mergeFieldLevel3Way({
    base: null,
    local: L,
    remote: R,
    strategy: 'LATEST_WINS',
    localUpdatedAt: '2026-09-10T05:00:00Z',
    remoteUpdatedAt: '2026-09-10T02:00:00Z',
    legacySyncedAt: '2026-09-10T03:00:00Z',
    provider: 'google',
    isPrivate: false,
  })
  assert.equal(remoteOlder.merged.master.title, '로컬 제목')
  assert.equal(remoteOlder.pushBackToRemote, true)
})

test('비공개(isPrivate=true) 원격 마스킹 시 로컬 원본 제목·메모를 보존한다', () => {
  const B = makeSeries('비밀 일정', '비밀 메모')
  const L = makeSeries('비밀 일정', '비밀 메모')
  const R_masked = makeSeries('바쁨', '')

  const out = mergeFieldLevel3Way({
    base: B,
    local: L,
    remote: R_masked,
    strategy: 'REMOTE_WINS',
    localUpdatedAt: '2026-09-10T01:00:00Z',
    remoteUpdatedAt: '2026-09-10T02:00:00Z',
    legacySyncedAt: null,
    provider: 'google',
    isPrivate: true,
  })
  assert.equal(out.merged.master.title, '비밀 일정')
  assert.equal(out.writeLocalFields.has('title'), false)
})

test('원격 시리즈 매칭 4단계 우선순위와 Google 공유/UID 중복 사본을 방어한다', () => {
  const activities: MatchableLocalActivity[] = [
    {
      id: 'act-linked',
      title: '연결됨',
      startTime: '2026-09-10T01:00:00.000Z',
      deletedAt: null,
      contentUpdatedAt: '2026-09-10T00:00:00.000Z',
    },
    {
      id: 'act-fp',
      title: '지문 매칭 일정',
      startTime: '2026-09-11T01:00:00.000Z',
      deletedAt: null,
      contentUpdatedAt: '2026-09-11T00:00:00.000Z',
    },
  ]

  const links: MatchableLink[] = [
    {
      id: 'l-1',
      connectionId: 'conn-google',
      provider: 'google',
      activityId: 'act-linked',
      remoteCalendarKey: 'cal-write',
      remoteEventId: 'g-ev-1',
      icalUid: 'uid-shared-99',
      isOrigin: true,
      readOnly: false,
      syncState: 'synced',
      writableCalendar: true,
    },
  ]

  const idxGoogle = buildMatchIndexes(activities, links, 'conn-google')

  // Google 다른 캘린더에서 동일 eventId가 관측되면 tombstone 이동이 아닌 한 secondary_copy 차단
  const dupCopy: CanonicalSeries = {
    uid: 'uid-shared-99',
    remoteEventId: 'g-ev-1',
    remoteCalendarKey: 'cal-shared-ro',
    readOnly: true,
    master: makeCanonicalMaster('연결됨'),
    overrides: {},
    exdates: [],
    preservedRecurrence: [],
  }
  const dupRes = matchRemoteSeries(dupCopy, idxGoogle, {
    connectionId: 'conn-google',
    provider: 'google',
  })
  assert.deepEqual(dupRes, {
    kind: 'duplicate',
    activityId: 'act-linked',
    reason: 'secondary_copy',
  })

  // Naver에서 동일 UID로 들어오면 ical_uid로 교차 귀속
  const idxNaver = buildMatchIndexes(activities, links, 'conn-naver')
  const crossUidRes = matchRemoteSeries(
    {
      ...dupCopy,
      remoteEventId: '/caldav/u/c/other.ics',
      remoteCalendarKey: '/caldav/u/c/',
      readOnly: false,
    },
    idxNaver,
    { connectionId: 'conn-naver', provider: 'naver_caldav' }
  )
  assert.deepEqual(crossUidRes, {
    kind: 'matched',
    activityId: 'act-linked',
    via: 'ical_uid',
  })

  // 지문 유일 일치 매칭
  const fpRes = matchRemoteSeries(
    {
      uid: 'uid-unknown',
      remoteEventId: '/caldav/u/c/new.ics',
      remoteCalendarKey: '/caldav/u/c/',
      readOnly: false,
      master: makeCanonicalMaster('지문 매칭 일정', '', '2026-09-11T01:00:00.000Z'),
      overrides: {},
      exdates: [],
      preservedRecurrence: [],
    },
    idxNaver,
    { connectionId: 'conn-naver', provider: 'naver_caldav' }
  )
  assert.equal(fpRes.kind, 'matched')
  if (fpRes.kind === 'matched') {
    assert.equal(fpRes.via, 'fingerprint')
    assert.equal(fpRes.activityId, 'act-fp')
  }
})

test('삭제·복구 표(R-2 편집이 삭제를 이긴다)와 진동 차단기(N21)를 검증한다', () => {
  const B = makeSeries('기준')
  const L_edited = makeSeries('로컬에서 방금 고침')

  assert.deepEqual(
    resolveDeleteOrRestore({
      localExists: true,
      localDeleted: false,
      remoteDeleted: true,
      localProjected: B,
      baseSnapshot: B,
    }),
    { action: 'soft_delete_local' }
  )

  assert.deepEqual(
    resolveDeleteOrRestore({
      localExists: true,
      localDeleted: false,
      remoteDeleted: true,
      localProjected: L_edited,
      baseSnapshot: B,
    }),
    { action: 'keep_local_and_recreate_remote', conflict: true }
  )

  assert.deepEqual(
    resolveDeleteOrRestore({
      localExists: true,
      localDeleted: true,
      remoteDeleted: false,
      remoteProjected: makeSeries('원격에서 수정됨'),
      baseSnapshot: B,
    }),
    { action: 'restore_from_remote' }
  )

  // N21 진동 차단기: 10분 창 내 5회까지 허용, 6회 차단, 10분 경과 후 리셋
  const t0 = Date.parse('2026-09-10T00:00:00Z')
  const fifth = evaluateOscillationBreaker(4, new Date(t0).toISOString(), t0 + 60_000)
  assert.equal(fifth.tripped, false)
  assert.equal(fifth.nextCount, 5)

  const sixth = evaluateOscillationBreaker(5, new Date(t0).toISOString(), t0 + 120_000)
  assert.equal(sixth.tripped, true)

  const afterWindow = evaluateOscillationBreaker(6, new Date(t0).toISOString(), t0 + 11 * 60_000)
  assert.equal(afterWindow.tripped, false)
  assert.equal(afterWindow.nextCount, 1)
})
