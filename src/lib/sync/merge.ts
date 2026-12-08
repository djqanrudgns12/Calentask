import { fingerprintKey, fromGoogleEventId } from '@/lib/google/correlation'
import { canonicalStringify, type ProjectedComponent, type ProjectedSeries } from './projection'
import {
  canonicalizeCalDavHref,
  type CanonicalSeries,
  type ConflictStrategy,
  type ProviderId,
} from './types'

export interface MatchableLocalActivity {
  id: string
  title: string
  startTime: string
  deletedAt: string | null
  contentUpdatedAt: string
}

export interface MatchableLink {
  id: string
  connectionId: string
  provider: ProviderId
  activityId: string
  remoteCalendarKey: string | null
  remoteEventId: string
  icalUid: string | null
  isOrigin: boolean
  readOnly: boolean
  syncState: string
  writableCalendar?: boolean
  /** R4: 꺼진 캘린더로 옮겨져(또는 위치가 애매해) 우리가 자동으로 연동을 멈춘 링크. 다시 보이면 재연결한다. */
  movedOutOfScope?: boolean
}

export type SeriesMatchResult =
  | { kind: 'matched'; activityId: string; via: 'link' | 'ical_uid' | 'tag' | 'from_google_id' | 'fingerprint'; link?: MatchableLink }
  | { kind: 'duplicate'; activityId: string; reason: 'already_linked_uid' | 'secondary_copy' }
  | { kind: 'unmatched' }

export function buildMatchIndexes(
  activities: MatchableLocalActivity[],
  allUserLinks: MatchableLink[],
  currentConnectionId: string
) {
  const activityById = new Map<string, MatchableLocalActivity>()
  for (const act of activities) activityById.set(act.id, act)

  const currentLinkByRemoteId = new Map<string, MatchableLink>()
  const currentLinkByActivityId = new Map<string, MatchableLink>()
  const linksByUid = new Map<string, MatchableLink[]>()
  const activityIdsWithCurrentLink = new Set<string>()

  for (const link of allUserLinks) {
    if (link.connectionId === currentConnectionId) {
      const normalizedRemoteId =
        link.provider === 'naver_caldav'
          ? canonicalizeCalDavHref(link.remoteEventId)
          : link.remoteEventId
      currentLinkByRemoteId.set(normalizedRemoteId, link)
      currentLinkByActivityId.set(link.activityId, link)
      // 자동으로 멈춘 링크는 내용 지문으로도 다시 찾을 수 있게 지문 후보에 남긴다
      if (!(link.syncState === 'detached' && link.movedOutOfScope)) {
        activityIdsWithCurrentLink.add(link.activityId)
      }
    }
    if (link.icalUid) {
      const list = linksByUid.get(link.icalUid) ?? []
      list.push(link)
      linksByUid.set(link.icalUid, list)
    }
  }

  // 지문(제목 + 시작시각): 현재 연결 링크가 없는 활성 활동 중 유일하게 일치할 때만
  const fpBuckets = new Map<string, MatchableLocalActivity[]>()
  for (const act of activities) {
    if (act.deletedAt) continue
    if (activityIdsWithCurrentLink.has(act.id)) continue
    const fp = fingerprintKey(act.title, act.startTime)
    const list = fpBuckets.get(fp) ?? []
    list.push(act)
    fpBuckets.set(fp, list)
  }

  return {
    activityById,
    currentLinkByRemoteId,
    currentLinkByActivityId,
    linksByUid,
    fpBuckets,
  }
}

export function matchRemoteSeries(
  series: CanonicalSeries,
  indexes: ReturnType<typeof buildMatchIndexes>,
  ctx: {
    connectionId: string
    provider: ProviderId
    movedRemoteIdsWithTombstone?: Set<string>
    /** R4: 이번 pull에서 삭제 증거(404 등)가 나온 이 연결의 원격 ID. 같은 UID가 새 위치에 보이면 이동이다. */
    deletedRemoteIds?: Set<string>
    /** I-14: 이번 배치에서 이미 매칭된 활동 ID 집합 (동일 컬렉션 정준 href 자가 치유 시 진짜 중복과 구분) */
    alreadyMatchedActivityIds?: Set<string>
  }
): SeriesMatchResult {
  const remoteId =
    ctx.provider === 'naver_caldav'
      ? canonicalizeCalDavHref(series.remoteEventId)
      : series.remoteEventId

  // 1) (connection_id, remote_event_id) 링크
  const directLink = indexes.currentLinkByRemoteId.get(remoteId)
  if (directLink) {
    // Google 공유/구독 초대 사본 방어: 같은 event.id가 다른 캘린더에서 관측될 때
    if (
      ctx.provider === 'google' &&
      directLink.remoteCalendarKey &&
      series.remoteCalendarKey &&
      directLink.remoteCalendarKey !== series.remoteCalendarKey
    ) {
      const isConfirmedMove = ctx.movedRemoteIdsWithTombstone?.has(remoteId) ?? false
      if (!isConfirmedMove && (directLink.writableCalendar !== false || directLink.isOrigin)) {
        // 기존 쓰기/원본 링크를 우선 유지하고, 읽기 전용/구독 사본은 덮어쓰지 않음
        return { kind: 'duplicate', activityId: directLink.activityId, reason: 'secondary_copy' }
      }
    }
    return { kind: 'matched', activityId: directLink.activityId, via: 'link', link: directLink }
  }

  // 2) ical_uid 교차 매칭 (사용자의 모든 연결 대상)
  if (series.uid) {
    const uidLinks = indexes.linksByUid.get(series.uid) || []
    for (const candidate of uidLinks) {
      if (!indexes.activityById.has(candidate.activityId)) continue
      const alreadyOnCurrent = indexes.currentLinkByActivityId.get(candidate.activityId)
      if (alreadyOnCurrent?.syncState === 'detached' && alreadyOnCurrent.movedOutOfScope) {
        // R4: 자동으로 멈췄던 일정이 동기화 중인 캘린더에 다시 나타남 → 재연결
        return { kind: 'matched', activityId: candidate.activityId, via: 'ical_uid', link: alreadyOnCurrent }
      }
      if (alreadyOnCurrent) {
        // R4(I-6): 기존 링크의 원격 위치가 이번 pull에서 사라졌다면 중복이 아니라 캘린더 간 이동이다
        const prevRemoteId =
          ctx.provider === 'naver_caldav'
            ? canonicalizeCalDavHref(alreadyOnCurrent.remoteEventId)
            : alreadyOnCurrent.remoteEventId
        if (prevRemoteId !== remoteId && ctx.deletedRemoteIds?.has(prevRemoteId)) {
          return {
            kind: 'matched',
            activityId: candidate.activityId,
            via: 'ical_uid',
            link: alreadyOnCurrent,
          }
        }
        // I-14: 동일 CalDAV 컬렉션 내 동일 UID는 유일하므로(RFC 4791 §4.1),
        // 서버 정준 href가 달라진 경우 중복 수입으로 막지 않고 기존 링크를 새 href로 자가 치유한다.
        if (
          ctx.provider === 'naver_caldav' &&
          !ctx.alreadyMatchedActivityIds?.has(candidate.activityId) &&
          alreadyOnCurrent.remoteCalendarKey &&
          series.remoteCalendarKey &&
          canonicalizeCalDavHref(alreadyOnCurrent.remoteCalendarKey) ===
            canonicalizeCalDavHref(series.remoteCalendarKey)
        ) {
          return {
            kind: 'matched',
            activityId: candidate.activityId,
            via: 'ical_uid',
            link: alreadyOnCurrent,
          }
        }
        return {
          kind: 'duplicate',
          activityId: candidate.activityId,
          reason: 'already_linked_uid',
        }
      }
      return { kind: 'matched', activityId: candidate.activityId, via: 'ical_uid' }
    }
  }

  // 3) 태그 (calentask_id / X-CALENTASK-ID / Google eventId 역변환)
  const candidateTagIds = [
    series.calentaskTagId,
    ctx.provider === 'google' ? fromGoogleEventId(series.remoteEventId) : null,
  ].filter((id): id is string => Boolean(id))

  for (const tagId of candidateTagIds) {
    if (indexes.activityById.has(tagId)) {
      return {
        kind: 'matched',
        activityId: tagId,
        via: tagId === series.calentaskTagId ? 'tag' : 'from_google_id',
        link: indexes.currentLinkByActivityId.get(tagId),
      }
    }
  }

  // 4) 지문 (제목 + 시작시각, 현재 연결 미연결 활성 일정 중 유일 일치)
  const fp = fingerprintKey(series.master.title, series.master.startTime)
  const fpMatches = indexes.fpBuckets.get(fp) || []
  if (fpMatches.length === 1) {
    return { kind: 'matched', activityId: fpMatches[0].id, via: 'fingerprint' }
  }

  return { kind: 'unmatched' }
}

export type MergeFieldKey =
  | 'title'
  | 'description'
  | 'location'
  | 'timing'
  | 'rrule'
  | 'reminders'
  | 'exdates'
  | 'overrides'

export interface FieldMergeInput {
  base: ProjectedSeries | null
  local: ProjectedSeries
  remote: ProjectedSeries
  strategy: ConflictStrategy
  localUpdatedAt: string | null
  remoteUpdatedAt: string | null
  legacySyncedAt: string | null
  provider: ProviderId
  isPrivate: boolean
  includeLocation?: boolean
  preferLocalNonEmptyRemindersOnEmptyBase?: boolean
}

export interface FieldMergeOutput {
  merged: ProjectedSeries
  /** 원격을 DB에 적용해야 하는 필드 키 집합(빈 집합이면 DB 쓰기 안 함) */
  writeLocalFields: Set<MergeFieldKey>
  /** 병합 결과가 원격 투영(R)과 달라서 이 연결로 다시 push-back해야 하는지 */
  pushBackToRemote: boolean
  /** 충돌이 발생하여 sync_history에 CONFLICT를 남길지 */
  conflictDetected: boolean
  /** 다음 base_snapshot (항상 원격 기준 R 또는 L=R 수렴 값) */
  nextBase: ProjectedSeries
}

function eq(a: unknown, b: unknown): boolean {
  return canonicalStringify(a) === canonicalStringify(b)
}

function pickLocalOrRemote(
  strategy: ConflictStrategy,
  localMs: number,
  remoteMs: number
): 'local' | 'remote' {
  if (strategy === 'CALENTASK_WINS') return 'local'
  if (strategy === 'GOOGLE_WINS' || strategy === 'REMOTE_WINS') return 'remote'
  // LATEST_WINS
  if (Number.isFinite(localMs) && Number.isFinite(remoteMs)) {
    return remoteMs > localMs ? 'remote' : 'local'
  }
  if (Number.isFinite(remoteMs) && !Number.isFinite(localMs)) return 'remote'
  return 'local'
}

export function mergeFieldLevel3Way(input: FieldMergeInput): FieldMergeOutput {
  const { base, local, remote, strategy, provider, isPrivate } = input
  const localMs = input.localUpdatedAt ? Date.parse(input.localUpdatedAt) : NaN
  const remoteMs = input.remoteUpdatedAt ? Date.parse(input.remoteUpdatedAt) : NaN
  const legacyMs = input.legacySyncedAt ? Date.parse(input.legacySyncedAt) : NaN

  // 전체가 동일하면 0건 쓰기 (L = R)
  if (eq(local, remote)) {
    return {
      merged: local,
      writeLocalFields: new Set(),
      pushBackToRemote: false,
      conflictDetected: false,
      nextBase: remote,
    }
  }

  // privacyMapping('바쁨')일 때 원격 제목/설명이 마스킹값이면 변경 없음 취급 & 원격이 임의로 바꿨더라도 로컬 원본 보존
  const resolveSingleField = <T>(
    key: MergeFieldKey,
    lVal: T,
    rVal: T,
    bVal: T | undefined
  ): { value: T; winner: 'same' | 'local' | 'remote'; conflict: boolean } => {
    if (eq(lVal, rVal)) {
      return { value: lVal, winner: 'same', conflict: false }
    }

    if (isPrivate && (key === 'title' || key === 'description' || key === 'location')) {
      const isRemoteMasked =
        remote.master.title === '바쁨' &&
        remote.master.description === '' &&
        !remote.master.location
      if (isRemoteMasked) {
        return { value: lVal, winner: 'same', conflict: false }
      }
      // 원격에서 누군가 '바쁨'을 직접 수정했더라도 private 매핑에서는 로컬 원본을 보존하고 재마스킹 push
      return { value: lVal, winner: 'local', conflict: true }
    }

    // C3: Google 백필 연결에서 reminders 기능이 처음 켜지는 과도기에는 L=[10] / R=[30] 충돌 시 로컬 비공백 알림을 우선 보존
    if (
      key === 'reminders' &&
      provider === 'google' &&
      input.preferLocalNonEmptyRemindersOnEmptyBase &&
      (base === null || (Array.isArray(bVal) && bVal.length === 0) || bVal === undefined) &&
      Array.isArray(lVal) &&
      lVal.length > 0 &&
      Array.isArray(rVal) &&
      rVal.length > 0
    ) {
      return { value: lVal, winner: 'local', conflict: false }
    }

    // B = NULL (레거시 컷오버 / UID·지문 신규 귀속)
    if (base === null || bVal === undefined) {
      if (provider === 'google' && Number.isFinite(legacyMs) && Number.isFinite(remoteMs)) {
        return remoteMs > legacyMs
          ? { value: rVal, winner: 'remote', conflict: false }
          : { value: lVal, winner: 'local', conflict: false }
      }
      const winner = pickLocalOrRemote(strategy, localMs, remoteMs)
      return { value: winner === 'remote' ? rVal : lVal, winner, conflict: false }
    }

    const lChanged = !eq(lVal, bVal)
    const rChanged = !eq(rVal, bVal)

    if (!lChanged && rChanged) {
      return { value: rVal, winner: 'remote', conflict: false }
    }
    if (lChanged && !rChanged) {
      return { value: lVal, winner: 'local', conflict: false }
    }

    // L != B && R != B && L != R (양쪽 변경 충돌)
    const winner = pickLocalOrRemote(strategy, localMs, remoteMs)
    return {
      value: winner === 'remote' ? rVal : lVal,
      winner,
      conflict: true,
    }
  }

  const resolveLocationField = (): {
    value: string | undefined
    winner: 'same' | 'local' | 'remote'
    conflict: boolean
  } => {
    const lLoc = local.master.location ?? undefined
    const rLoc = remote.master.location ?? undefined
    if (!input.includeLocation) {
      return { value: lLoc, winner: 'same', conflict: false }
    }
    if ((lLoc ?? '') === (rLoc ?? '')) {
      return { value: lLoc, winner: 'same', conflict: false }
    }
    if (isPrivate) {
      if (!rLoc) {
        return { value: lLoc, winner: 'same', conflict: false }
      }
      return { value: lLoc, winner: 'local', conflict: true }
    }
    if (base === null) {
      return resolveSingleField('location', lLoc, rLoc, undefined)
    }

    const bHasLoc = base.master.location !== undefined
    if (!bHasLoc) {
      // Sparse key로 비었거나(Phase 3 이후) 미백필 레거시 스냅샷:
      // R에만 장소가 있으면(L='') 타임스탬프와 무관하게 R 승(원격 보존/백필),
      // L에만 있으면(R='') L 승, 양쪽 다 다른 값이면 L 우선(충돌 회피)
      if (!lLoc && rLoc) {
        return { value: rLoc, winner: 'remote', conflict: false }
      }
      return { value: lLoc, winner: 'local', conflict: false }
    }

    const bNorm = base.master.location ?? ''
    const lNorm = lLoc ?? ''
    const rNorm = rLoc ?? ''
    const lChanged = lNorm !== bNorm
    const rChanged = rNorm !== bNorm

    if (!lChanged && rChanged) {
      return { value: rLoc, winner: 'remote', conflict: false }
    }
    if (lChanged && !rChanged) {
      return { value: lLoc, winner: 'local', conflict: false }
    }
    const winner = pickLocalOrRemote(strategy, localMs, remoteMs)
    return {
      value: winner === 'remote' ? rLoc : lLoc,
      winner,
      conflict: true,
    }
  }

  const writeLocalFields = new Set<MergeFieldKey>()
  let pushBackToRemote = false
  let conflictDetected = false

  const titleRes = resolveSingleField('title', local.master.title, remote.master.title, base?.master.title)
  const descRes = resolveSingleField('description', local.master.description, remote.master.description, base?.master.description)
  const locRes = resolveLocationField()
  const timingRes = resolveSingleField('timing', local.master.timing, remote.master.timing, base?.master.timing)
  const rruleRes = resolveSingleField('rrule', local.master.rrule, remote.master.rrule, base?.master.rrule)
  const remRes = resolveSingleField('reminders', local.master.reminders, remote.master.reminders, base?.master.reminders)
  const exRes = resolveSingleField('exdates', local.exdates, remote.exdates, base?.exdates)
  const ovRes = resolveSingleField('overrides', local.overrides, remote.overrides, base?.overrides)

  const results: Array<[MergeFieldKey, { winner: 'same' | 'local' | 'remote'; conflict: boolean }]> = [
    ['title', titleRes],
    ['description', descRes],
    ...(input.includeLocation ? ([['location', locRes]] as Array<[MergeFieldKey, { winner: 'same' | 'local' | 'remote'; conflict: boolean }]>) : []),
    ['timing', timingRes],
    ['rrule', rruleRes],
    ['reminders', remRes],
    ['exdates', exRes],
    ['overrides', ovRes],
  ]

  for (const [key, r] of results) {
    if (r.winner === 'remote') writeLocalFields.add(key)
    if (r.winner === 'local') pushBackToRemote = true
    if (r.conflict) conflictDetected = true
  }

  const merged: ProjectedSeries = {
    master: {
      title: titleRes.value,
      description: descRes.value,
      ...(input.includeLocation && locRes.value ? { location: locRes.value } : {}),
      timing: timingRes.value,
      rrule: rruleRes.value,
      reminders: remRes.value,
    },
    exdates: exRes.value,
    overrides: ovRes.value,
  }

  if (!eq(merged, remote)) {
    pushBackToRemote = true
  }

  return {
    merged,
    writeLocalFields,
    pushBackToRemote,
    conflictDetected,
    // PRD 2.4: M != R이면 pushBack을 적재하고 base := R로 두어 다음 에코를 수습한다.
    nextBase: remote,
  }
}

export type DeleteRestoreAction =
  | { action: 'soft_delete_local' }
  | { action: 'keep_local_and_recreate_remote'; conflict: true }
  | { action: 'keep_trash_pending_delete' }
  | { action: 'restore_from_remote' }

/**
 * PRD 2.4 삭제·복구 표 (R-1 없음!=삭제, R-2 편집이 삭제를 이긴다)
 */
export function resolveDeleteOrRestore(params: {
  localExists: boolean
  localDeleted: boolean
  remoteDeleted: boolean
  localProjected?: ProjectedSeries | null
  remoteProjected?: ProjectedSeries | null
  baseSnapshot?: ProjectedSeries | null
}): DeleteRestoreAction {
  const {
    localExists,
    localDeleted,
    remoteDeleted,
    localProjected,
    remoteProjected,
    baseSnapshot,
  } = params

  if (remoteDeleted && localExists && !localDeleted) {
    // base가 없거나 L == B이면 원격 삭제 채택, L != B이면 편집 우선
    const localModifiedSinceBase =
      Boolean(baseSnapshot && localProjected) && !eq(localProjected, baseSnapshot)
    return localModifiedSinceBase
      ? { action: 'keep_local_and_recreate_remote', conflict: true }
      : { action: 'soft_delete_local' }
  }

  if (!remoteDeleted && localExists && localDeleted) {
    const remoteModifiedSinceBase =
      Boolean(baseSnapshot && remoteProjected) && !eq(remoteProjected, baseSnapshot)
    return remoteModifiedSinceBase
      ? { action: 'restore_from_remote' }
      : { action: 'keep_trash_pending_delete' }
  }

  return { action: 'keep_trash_pending_delete' }
}

const OSCILLATION_WINDOW_MS = 10 * 60 * 1000
const OSCILLATION_MAX_APPLIES = 5

/**
 * PRD 2.6 N21 진동 차단기: 10분 안에 원격 반영이 5회를 초과하면(6회째) 동결.
 */
export function evaluateOscillationBreaker(
  currentCount: number,
  windowStartedAtIso: string | null | undefined,
  nowMs = Date.now()
): { tripped: boolean; nextCount: number; nextWindowAtIso: string } {
  const windowMs = windowStartedAtIso ? Date.parse(windowStartedAtIso) : NaN
  const inWindow = Number.isFinite(windowMs) && nowMs - windowMs <= OSCILLATION_WINDOW_MS

  if (!inWindow) {
    return {
      tripped: false,
      nextCount: 1,
      nextWindowAtIso: new Date(nowMs).toISOString(),
    }
  }

  const nextCount = currentCount + 1
  return {
    tripped: nextCount > OSCILLATION_MAX_APPLIES,
    nextCount,
    nextWindowAtIso: windowStartedAtIso as string,
  }
}

export function isProjectedComponentEqual(a: ProjectedComponent, b: ProjectedComponent): boolean {
  return eq(a, b)
}
