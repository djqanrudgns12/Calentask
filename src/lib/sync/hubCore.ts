import { fingerprintKey } from '@/lib/google/correlation'
import {
  buildMatchIndexes,
  evaluateOscillationBreaker,
  matchRemoteSeries,
  mergeFieldLevel3Way,
  resolveDeleteOrRestore,
  type MatchableLink,
  type MatchableLocalActivity,
} from './merge'
import {
  hashComponentProjection,
  hashProjection,
  projectLocalSeries,
  projectRemoteSeries,
  type ProjectedSeries,
  type ProjectionOptions,
} from './projection'
import {
  canonicalizeCalDavHref,
  normalizeKstAllDayMidnight,
  occKeyToUtcIso,
  toOccKey,
  type CalendarCursorState,
  type CanonicalSeries,
  type ConnectionSettings,
  type LocalSeries,
  type OccKey,
  type ProviderId,
  type PullBatch,
  type PushTarget,
  type RemoteCalendar,
  type SyncRoute,
} from './types'

export interface LocalCategoryInfo {
  id: string
  name: string
  hexColor?: string | null
}

export interface RichLocalSeries extends LocalSeries {
  deletedAt: string | null
  remoteApplyCountByConn?: Record<string, number>
  remoteApplyWindowAtByConn?: Record<string, string | null>
  linksByConn?: Record<
    string,
    {
      baseSnapshot: ProjectedSeries | null
      baseHash?: string | null
      presentationHash?: string | null
      etag: string | null
      remoteUpdatedAt: string | null
      legacySyncedAt: string | null
      remoteCalendarKey: string | null
      remoteEventId: string
      icalUid: string | null
      componentHashes: Record<string, { hash: string; googleInstanceId?: string }>
      preservedRecurrence: string[]
      rawPayload: string | null
      readOnly: boolean
      syncState: string
      isOrigin: boolean
    }
  >
}

export function pickDestinationForActivity(
  categoryIds: string[],
  calendars: CalendarCursorState[],
  currentRemoteCalendarKey: string | null | undefined,
  settings: ConnectionSettings
): PushTarget | null {
  const writableKeys = new Set(
    calendars.filter((c) => c.syncRole === 'write' && c.isWritable).map((c) => c.remoteKey)
  )
  const defaultCal =
    calendars.find((c) => c.isDefaultWrite && c.syncRole === 'write' && c.isWritable) ||
    calendars.find((c) => c.syncRole === 'write' && c.isWritable) ||
    null

  const categorySet = new Set(categoryIds)
  for (const route of settings.routes || []) {
    if (categorySet.has(route.categoryId) && writableKeys.has(route.calendarKey)) {
      return {
        calendarKey: route.calendarKey,
        isPrivate: route.privacy === 'private',
      }
    }
  }

  // route 매칭이 없으면: 현재 쓰기 캘린더에 있다면 자리 유지, 아니면 기본 쓰기 캘린더(RC-3/RC-5)
  if (currentRemoteCalendarKey && writableKeys.has(currentRemoteCalendarKey)) {
    return { calendarKey: currentRemoteCalendarKey, isPrivate: false }
  }
  if (defaultCal) {
    return { calendarKey: defaultCal.remoteKey, isPrivate: false }
  }
  return null
}

/** 라우트 대상 판정에 필요한 캘린더 최소 정보 (`calendar_calendars` 행 요약) */
export interface RouteCalendarInfo {
  remoteKey: string
  syncRole: CalendarCursorState['syncRole']
  isWritable: boolean
  supportsVevent?: boolean
  removed?: boolean
}

export type RouteSkipReason = 'target_not_active' | 'target_readonly' | 'target_missing'

/**
 * I-5: 라우트가 가리키는 캘린더는 반드시 `sync_role='write'`여야 푸시 목적지로 인정된다.
 * 쓰기 가능한데 아직 `ignore`/`import`인 대상은 승격 목록으로, 쓸 수 없거나 사라진 대상은 무효 목록으로 나눈다.
 */
export function planRouteTargetPromotions(
  routes: SyncRoute[],
  calendars: RouteCalendarInfo[]
): {
  promote: string[]
  invalid: Array<{ calendarKey: string; reason: RouteSkipReason }>
} {
  const byKey = new Map(calendars.map((c) => [c.remoteKey, c]))
  const promote: string[] = []
  const invalid: Array<{ calendarKey: string; reason: RouteSkipReason }> = []
  const seen = new Set<string>()

  for (const route of routes) {
    const key = route.calendarKey
    if (!key || seen.has(key)) continue
    seen.add(key)

    const cal = byKey.get(key)
    if (!cal || cal.removed) {
      invalid.push({ calendarKey: key, reason: 'target_missing' })
      continue
    }
    if (!cal.isWritable || cal.supportsVevent === false) {
      invalid.push({ calendarKey: key, reason: 'target_readonly' })
      continue
    }
    if (cal.syncRole !== 'write') {
      promote.push(key)
    }
  }

  return { promote, invalid }
}

/**
 * R1: 이번 저장에서 새로 생기거나 대상이 바뀐 라우트만 돌려준다.
 * 방향·우선순위 같은 다른 설정 저장이 예전 라우트 대상을 조용히 켜서
 * (기존 일정은 옮기지 않은 채) "켜고 일정 옮기기" 안내를 없애는 일을 막는다.
 */
export function diffNewRouteAssignments(prev: SyncRoute[], next: SyncRoute[]): SyncRoute[] {
  const prevPairs = new Set(prev.map((r) => `${r.categoryId}\u0000${r.calendarKey}`))
  return next.filter((r) => !prevPairs.has(`${r.categoryId}\u0000${r.calendarKey}`))
}

/**
 * R2: 이 활동에 가장 먼저 걸리는 라우트가 비활성 캘린더라 건너뛰어졌다면 그 라우트와 이유를 돌려준다.
 * 더 앞선 라우트가 유효하면(실제 목적지로 쓰이면) null.
 */
export function findInactiveRouteTarget(
  categoryIds: string[],
  calendars: CalendarCursorState[],
  settings: ConnectionSettings
): { categoryId: string; calendarKey: string; reason: RouteSkipReason } | null {
  const categorySet = new Set(categoryIds)
  const byKey = new Map(calendars.map((c) => [c.remoteKey, c]))

  for (const route of settings.routes || []) {
    if (!categorySet.has(route.categoryId)) continue
    const cal = byKey.get(route.calendarKey)
    if (cal && cal.syncRole === 'write' && cal.isWritable) return null
    const reason: RouteSkipReason = !cal
      ? 'target_missing'
      : !cal.isWritable
        ? 'target_readonly'
        : 'target_not_active'
    return { categoryId: route.categoryId, calendarKey: route.calendarKey, reason }
  }
  return null
}

/**
 * R4: 원격에서 일정이 다른 캘린더로 옮겨졌을 때, 라우팅 모델이 그 위치를 유지하도록 카테고리를 다시 정한다.
 * - 현재 카테고리의 실효 라우트(우선순위 첫 번째)가 이미 새 캘린더면 변경 없음(null)
 * - 다른 캘린더로 보내는 카테고리는 빼고(라우트 없는 카테고리는 목적지에 영향이 없어 유지)
 * - 새 캘린더로 오는 라우트가 있으면 그 카테고리를 넣는다(이름 단서가 유일하면 그것, 아니면 우선순위 첫 번째)
 * 이렇게 하지 않으면 다음 push가 일정을 원래 캘린더로 되돌린다.
 */
export function categoriesAfterRemoteMove(params: {
  categoryIds: string[]
  routes: SyncRoute[]
  newCalendarKey: string
  series: CanonicalSeries
  categories: LocalCategoryInfo[]
  normalizeKey?: (key: string) => string
}): string[] | null {
  const norm = params.normalizeKey ?? ((k: string) => k)
  const newKey = norm(params.newCalendarKey)
  const routes = params.routes.map((r) => ({ ...r, calendarKey: norm(r.calendarKey) }))
  const current = params.categoryIds

  for (const r of routes) {
    if (!current.includes(r.categoryId)) continue
    if (r.calendarKey === newKey) return null
    break
  }

  const routeByCat = new Map<string, (typeof routes)[number]>()
  for (const r of routes) if (!routeByCat.has(r.categoryId)) routeByCat.set(r.categoryId, r)

  const next = current.filter((id) => {
    const r = routeByCat.get(id)
    return !r || r.calendarKey === newKey
  })

  const toNew = routes.filter((r) => r.calendarKey === newKey)
  if (toNew.length > 0 && !next.some((id) => routeByCat.get(id)?.calendarKey === newKey)) {
    const byName = reverseMapCategoryIds(
      { ...params.series, remoteCalendarKey: newKey },
      toNew,
      params.categories
    )
    next.push(byName[0] ?? toNew[0].categoryId)
  }

  const same = next.length === current.length && next.every((id) => current.includes(id))
  return same ? null : next
}

/** `calendar_calendars` 행 요약(목록 동기화 판정용) */
export interface CalendarRegistryRow {
  id: string
  remote_key: string
  display_name: string | null
  color: string | null
  is_writable: boolean
  supports_vevent: boolean
  is_primary: boolean
  mirror_suspect: boolean
  sync_role: string
  is_default_write: boolean
  removed_at: string | null
}

/**
 * R20: 원격 캘린더 목록과 DB를 비교해 추가·변경·제거를 계획한다(새로고침 버튼과 동기화 워커가 함께 쓴다).
 * - 새 캘린더: `ignore`로 등록(카테고리를 배정하는 순간 R1로 write 승격)
 * - 이름·색·권한 변경 반영, 쓸 수 없게 된 write 캘린더는 import로 낮추고 기본 쓰기 해제
 * - 원격에서 사라진 캘린더: `removed_at` 기록(라우트·일정은 자동으로 지우지 않음), 다시 나타나면 복원
 * - 원격 목록이 비어 있으면 일시 오류로 보고 제거하지 않는다
 */
export function planCalendarRegistrySync(
  existing: CalendarRegistryRow[],
  remote: RemoteCalendar[],
  provider: ProviderId
): {
  inserts: Array<{
    remote_key: string
    display_name: string
    color: string | null
    is_writable: boolean
    supports_vevent: boolean
    is_primary: boolean
    mirror_suspect: boolean
    sync_role: 'ignore'
    is_default_write: false
    removed_at: null
  }>
  updates: Array<{ id: string; patch: Record<string, unknown> }>
  removals: Array<{ id: string; remoteKey: string; displayName: string | null }>
} {
  // 캘린더(컬렉션) 주소는 인코딩·끝 슬래시 차이와 무관하게 같은 캘린더로 본다(비교 전용, 저장 값은 그대로)
  const norm = (k: string) =>
    provider === 'naver_caldav' ? canonicalizeCalDavHref(k).replace(/\/+$/, '') : k
  const existingByKey = new Map(existing.map((row) => [norm(row.remote_key), row]))
  const remoteKeys = new Set(remote.map((c) => norm(c.remoteKey)))

  const inserts: ReturnType<typeof planCalendarRegistrySync>['inserts'] = []
  const updates: ReturnType<typeof planCalendarRegistrySync>['updates'] = []
  const removals: ReturnType<typeof planCalendarRegistrySync>['removals'] = []

  for (const cal of remote) {
    const prev = existingByKey.get(norm(cal.remoteKey))
    if (!prev) {
      inserts.push({
        remote_key: cal.remoteKey,
        display_name: cal.displayName,
        color: cal.color ?? null,
        is_writable: cal.isWritable,
        supports_vevent: cal.supportsVevent,
        is_primary: cal.isPrimary,
        mirror_suspect: cal.mirrorSuspect,
        sync_role: 'ignore',
        is_default_write: false,
        removed_at: null,
      })
      continue
    }

    const patch: Record<string, unknown> = {}
    if (cal.displayName && cal.displayName !== prev.display_name) patch.display_name = cal.displayName
    if (cal.color && cal.color !== prev.color) patch.color = cal.color
    if (cal.isWritable !== prev.is_writable) patch.is_writable = cal.isWritable
    if (cal.supportsVevent !== prev.supports_vevent) patch.supports_vevent = cal.supportsVevent
    if (cal.isPrimary !== prev.is_primary) patch.is_primary = cal.isPrimary
    if (cal.mirrorSuspect !== prev.mirror_suspect) patch.mirror_suspect = cal.mirrorSuspect
    if (!cal.isWritable && prev.sync_role === 'write') patch.sync_role = 'import'
    if (!cal.isWritable && prev.is_default_write) patch.is_default_write = false
    if (prev.removed_at) patch.removed_at = null
    if (Object.keys(patch).length > 0) updates.push({ id: prev.id, patch })
  }

  if (remote.length > 0) {
    for (const row of existing) {
      if (row.removed_at) continue
      if (!remoteKeys.has(norm(row.remote_key))) {
        removals.push({ id: row.id, remoteKey: row.remote_key, displayName: row.display_name })
      }
    }
  }

  return { inserts, updates, removals }
}

export function isRoutePrivateForCategories(
  categoryIds: string[],
  settings: ConnectionSettings
): boolean {
  const categorySet = new Set(categoryIds)
  for (const route of settings.routes || []) {
    if (categorySet.has(route.categoryId)) {
      return route.privacy === 'private'
    }
  }
  return false
}

export function reverseMapCategoryIds(
  series: CanonicalSeries,
  routes: SyncRoute[],
  categories: LocalCategoryInfo[]
): string[] {
  const matchingRoutes = routes.filter((r) => r.calendarKey === series.remoteCalendarKey)
  if (matchingRoutes.length === 1) {
    return [matchingRoutes[0].categoryId]
  }
  if (matchingRoutes.length > 1) {
    const haystack = `${series.master.title || ''}\n${series.master.description || ''}`.toLowerCase()
    const matchedByName = matchingRoutes.filter((r) => {
      const cat = categories.find((c) => c.id === r.categoryId)
      return cat && cat.name && haystack.includes(cat.name.toLowerCase())
    })
    if (matchedByName.length === 1) {
      return [matchedByName[0].categoryId]
    }
  }
  return []
}

export interface SyncApplyOp {
  kind: 'upsert_series' | 'soft_delete_series' | 'record_diagnostic'
  [key: string]: unknown
}

export interface SyncHistoryEntryInput {
  action: 'CREATED' | 'UPDATED' | 'DELETED' | 'CONFLICT' | 'ERROR'
  status: 'SUCCESS' | 'FAILED' | 'SKIPPED'
  activityId?: string | null
  activityTitle?: string | null
  activityStartTime?: string | null
  calendarId: string
  calendarName?: string | null
  errorMessage?: string | null
  metadata?: Record<string, unknown>
}

export interface HubMergePlanResult {
  ops: SyncApplyOp[]
  historyEntries: SyncHistoryEntryInput[]
  cursorsToCommit: Array<{
    remote_key: string
    sync_token?: string
    ctag?: string
    complete: boolean
    removed?: boolean
  }>
  needFullConnectionPull: boolean
  changedActivityIds: string[]
}

export function buildSyncApplyPlan(params: {
  connectionId: string
  provider: ProviderId
  settings: ConnectionSettings
  includeReminders: boolean
  includeLocation?: boolean
  preferLocalNonEmptyRemindersOnEmptyBase?: boolean
  batch: PullBatch
  pulledAllActiveCalendars: boolean
  localSeriesMap: Map<string, RichLocalSeries>
  allUserLinks: MatchableLink[]
  categories: LocalCategoryInfo[]
  importWindowSinceIso?: string | null
  newActivityIdFactory?: () => string
  nowMs?: number
  /** R4: 삭제 증거가 난 원격 ID(정규화) → 동기화하지 않는 캘린더에서 찾은 새 위치 */
  relocatedRemoteIds?: Map<string, { calendarKey: string; remoteEventId: string }>
  /** R4: 같은 내용의 일정이 여럿이라 위치를 확정할 수 없는 삭제 후보(삭제하지 않고 연동만 멈춤) */
  holdRemoteIds?: Set<string>
  /** R4: 새 위치 조회를 끝내지 못한 삭제 후보(이번 실행에서는 삭제를 확정하지 않고 커서도 올리지 않음) */
  deferDeleteRemoteIds?: Set<string>
}): HubMergePlanResult {
  const {
    connectionId,
    provider,
    settings,
    includeReminders,
    includeLocation = false,
    preferLocalNonEmptyRemindersOnEmptyBase = false,
    batch,
    pulledAllActiveCalendars,
    localSeriesMap,
    allUserLinks,
    categories,
    importWindowSinceIso,
    relocatedRemoteIds,
    holdRemoteIds,
    deferDeleteRemoteIds,
  } = params
  const nowMs = params.nowMs ?? Date.now()
  const newId = params.newActivityIdFactory ?? (() => crypto.randomUUID())
  const reminderMethodPolicy = provider === 'naver_caldav' ? 'caldav_display' : 'preserve'

  if (batch.tombstoneSeen && !pulledAllActiveCalendars) {
    return {
      ops: [],
      historyEntries: [],
      cursorsToCommit: [],
      needFullConnectionPull: true,
      changedActivityIds: [],
    }
  }

  const localList: MatchableLocalActivity[] = [...localSeriesMap.values()].map((s) => ({
    id: s.activityId,
    title: s.master.title,
    startTime: s.master.startTime,
    deletedAt: s.deletedAt,
    contentUpdatedAt: s.contentUpdatedAt,
  }))

  const indexes = buildMatchIndexes(localList, allUserLinks, connectionId)
  const strategy = settings.conflictStrategy || 'LATEST_WINS'
  const importPolicy = settings.importPolicy || 'from_now'

  // 이번 전체 pull에서 살아있는(upsert로 관측된) 활동 ID 집합 (events.move tombstone 방어)
  const upsertedActivityIds = new Set<string>()
  const movedRemoteIdsWithTombstone = new Set<string>()
  // R4: 이번 pull에서 삭제 증거가 난 원격 ID (캘린더 간 이동 판정용)
  const deletedRemoteIds = new Set<string>()
  const deferredCalendarKeys = new Set<string>()
  const normCalKey = (k: string) => (provider === 'naver_caldav' ? canonicalizeCalDavHref(k) : k)

  const ops: SyncApplyOp[] = []
  const historyEntries: SyncHistoryEntryInput[] = []
  const changedActivityIds = new Set<string>()
  const deleteCandidates: Array<{ calendarKey: string; remoteEventId: string; activityId: string; local: RichLocalSeries }> = []
  const upsertItems: Array<{
    calendarKey: string
    cal: PullBatch['calendars'][number]
    series: CanonicalSeries
  }> = []

  // 먼저 모든 삭제 후보 & tombstone 추적, upsert 항목 수집
  for (const cal of batch.calendars) {
    for (const ch of cal.changes) {
      if (ch.kind === 'delete') {
        const normRemoteId =
          provider === 'naver_caldav'
            ? canonicalizeCalDavHref(ch.remoteEventId)
            : ch.remoteEventId
        if (ch.evidence === 'tombstone') {
          movedRemoteIdsWithTombstone.add(normRemoteId)
        }
        deletedRemoteIds.add(normRemoteId)
        const directLink = indexes.currentLinkByRemoteId.get(normRemoteId)
        if (!directLink) continue
        const local = localSeriesMap.get(directLink.activityId)
        if (!local) continue
        deleteCandidates.push({
          calendarKey: cal.calendarKey,
          remoteEventId: normRemoteId,
          activityId: directLink.activityId,
          local,
        })
        continue
      }
      upsertItems.push({ calendarKey: cal.calendarKey, cal, series: ch.series })
    }
  }

  // R4: 일부 캘린더만 읽은 실행에서 삭제 후보가 나오면, 옮겨 간 위치가 안 읽은 캘린더일 수 있으므로
  // 연결의 활성 캘린더 전체를 읽은 뒤에 판정한다(N10의 tombstone 승격과 같은 원칙).
  if (deleteCandidates.length > 0 && !pulledAllActiveCalendars) {
    return {
      ops: [],
      historyEntries: [],
      cursorsToCommit: [],
      needFullConnectionPull: true,
      changedActivityIds: [],
    }
  }

  // 쓰기 가능 캘린더(!series.readOnly)를 읽기 전용 사본보다 먼저 처리 (BUG-05)
  upsertItems.sort((a, b) => Number(a.series.readOnly) - Number(b.series.readOnly))

  // R4: UID·태그를 모두 잃은 이동 대비 — 이번 pull의 삭제 후보를 내용 지문(제목+시작 시각)으로 색인한다.
  // 새 위치 일정이 UID·태그로 안 맞아도 지문이 정확히 한 후보와 맞으면 이동으로 보고, 여럿과 맞으면 삭제를 보류한다.
  const deleteFpIndex = new Map<string, string[]>()
  for (const del of deleteCandidates) {
    const fp = fingerprintKey(del.local.master.title, del.local.master.startTime)
    const list = deleteFpIndex.get(fp) ?? []
    if (!list.includes(del.activityId)) list.push(del.activityId)
    deleteFpIndex.set(fp, list)
  }
  const fpMovedActivityIds = new Set<string>()
  const ambiguousMoveFps = new Set<string>()

  const registerDynamicLink = (
    actId: string,
    series: CanonicalSeries,
    isOrigin: boolean
  ) => {
    const normRemoteId =
      provider === 'naver_caldav'
        ? canonicalizeCalDavHref(series.remoteEventId)
        : series.remoteEventId
    const dynLink: MatchableLink = {
      id: `dyn-${actId}`,
      connectionId,
      provider,
      activityId: actId,
      remoteCalendarKey: series.remoteCalendarKey,
      remoteEventId: normRemoteId,
      icalUid: series.uid || null,
      isOrigin,
      readOnly: series.readOnly,
      syncState: 'synced',
      writableCalendar: !series.readOnly,
    }
    if (!indexes.activityById.has(actId)) {
      indexes.activityById.set(actId, {
        id: actId,
        title: series.master.title,
        startTime: series.master.startTime,
        deletedAt: null,
        contentUpdatedAt: new Date(nowMs).toISOString(),
      })
    }
    if (!indexes.currentLinkByRemoteId.has(normRemoteId)) {
      indexes.currentLinkByRemoteId.set(normRemoteId, dynLink)
    }
    if (!indexes.currentLinkByActivityId.has(actId)) {
      indexes.currentLinkByActivityId.set(actId, dynLink)
    }
    if (series.uid) {
      const list = indexes.linksByUid.get(series.uid) ?? []
      if (!list.some((l) => l.connectionId === connectionId && l.activityId === actId)) {
        list.push(dynLink)
        indexes.linksByUid.set(series.uid, list)
      }
    }
  }

  for (const { cal, series } of upsertItems) {
    let match = matchRemoteSeries(series, indexes, {
      connectionId,
      provider,
      movedRemoteIdsWithTombstone,
      deletedRemoteIds,
      alreadyMatchedActivityIds: upsertedActivityIds,
    })
    if (match.kind === 'unmatched' && deleteFpIndex.size > 0 && !series.readOnly) {
      const fp = fingerprintKey(series.master.title, series.master.startTime)
      const cands = (deleteFpIndex.get(fp) || []).filter(
        (id) => !fpMovedActivityIds.has(id) && !upsertedActivityIds.has(id)
      )
      if (cands.length === 1) {
        match = { kind: 'matched', activityId: cands[0], via: 'fingerprint' }
        fpMovedActivityIds.add(cands[0])
      } else if (cands.length > 1) {
        ambiguousMoveFps.add(fp)
      }
    }

    if (match.kind === 'duplicate') {
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SKIPPED',
        activityId: match.activityId,
        activityTitle: series.master.title,
        calendarId: cal.calendarKey,
        errorMessage:
          match.reason === 'already_linked_uid'
            ? '동일 UID 일정이 이미 연결되어 중복 수입을 차단했습니다.'
            : '공유/구독 사본 중복이 감지되어 기존 링크를 유지했습니다.',
        metadata: { reason: match.reason },
      })
      continue
    }

    if (match.kind === 'unmatched') {
      if (importPolicy === 'none') continue
      if (
        cal.fullResync &&
        importPolicy === 'from_now' &&
        !series.master.rrule &&
        importWindowSinceIso &&
        series.master.endTime < importWindowSinceIso
      ) {
        continue
      }

      const targetCatIds = reverseMapCategoryIds(series, settings.routes || [], categories)
      const isPrivate = isRoutePrivateForCategories(targetCatIds, settings)
      const projOpts: ProjectionOptions = {
        includeReminders,
        isPrivate,
        provider,
        reminderMethodPolicy,
        includeLocation,
      }
      const remoteProj = projectRemoteSeries(series, projOpts)
      const actId = newId()
      upsertedActivityIds.add(actId)
      changedActivityIds.add(actId)
      registerDynamicLink(actId, series, true)

      const compHashes: Record<string, { hash: string }> = {}
      for (const [ok, ov] of Object.entries(series.overrides)) {
        if (ov !== 'cancelled') {
          compHashes[ok] = { hash: hashComponentProjection(ov, projOpts) }
        }
      }

      ops.push({
        kind: 'upsert_series',
        activity: {
          mode: 'create',
          activity_id: actId,
          category_ids: targetCatIds,
          fields: {
            title: series.master.title || '제목 없음',
            memo: series.master.description || '',
            ...(includeLocation ? { location: series.master.location ?? null } : {}),
            start_time: series.master.startTime,
            end_time: series.master.endTime,
            is_all_day: series.master.isAllDay,
            recurrence_rule: series.master.rrule,
            reminders: includeReminders ? remoteProj.master.reminders : [],
          },
        },
        overrides: Object.entries(series.overrides)
          .filter(([, v]) => v !== 'cancelled')
          .map(([ok, v]) => {
            const comp = v as Exclude<typeof v, 'cancelled'>
            return {
              mode: 'upsert',
              original_start_time: occKeyToUtcIso(ok, series.master.isAllDay),
              fields: {
                title: comp.title || '제목 없음',
                memo: comp.description || '',
                ...(includeLocation ? { location: comp.location ?? null } : {}),
                start_time: comp.startTime,
                end_time: comp.endTime,
                is_all_day: comp.isAllDay,
                reminders: includeReminders ? comp.reminders : [],
              },
            }
          }),
        exdates: {
          insert: series.exdates.map((ok) => occKeyToUtcIso(ok, series.master.isAllDay)),
          delete: [],
        },
        link: {
          remote_calendar_key: series.remoteCalendarKey,
          remote_event_id: series.remoteEventId,
          ical_uid: series.uid,
          etag: series.etag ?? null,
          remote_updated_at: series.remoteUpdatedAt ?? null,
          base_snapshot: remoteProj,
          base_hash: hashProjection(remoteProj),
          component_hashes: compHashes,
          raw_payload: series.rawPayload ?? null,
          preserved_recurrence: series.preservedRecurrence,
          is_origin: true,
          read_only: series.readOnly,
          sync_state: series.unsupportedRangeFuture ? 'conflict' : 'synced',
          last_error: series.unsupportedRangeFuture
            ? 'RANGE=THISANDFUTURE 반복 수정은 보호 모드로 유지됩니다.'
            : null,
        },
        pushBack: false,
      })

      historyEntries.push({
        action: 'CREATED',
        status: 'SUCCESS',
        activityId: actId,
        activityTitle: series.master.title,
        activityStartTime: series.master.startTime,
        calendarId: cal.calendarKey,
      })
      continue
    }

    // Matched existing activity
    const local = localSeriesMap.get(match.activityId)
    if (!local) continue
    upsertedActivityIds.add(local.activityId)

    const existingLink = local.linksByConn?.[connectionId]
    if (!existingLink) {
      registerDynamicLink(local.activityId, series, false)
    }

    // 연동 분리: 사용자가 끊은 일정은 원격 변경을 반영하지 않는다(문구: "이 일정만 해당 캘린더와 연동을 끊었습니다").
    // 우리가 '꺼진 캘린더로 이동·위치 불명'으로 자동으로 멈춘 일정은 동기화 중인 캘린더에 다시 보이면 재연결한다.
    const autoDetachedMarker =
      existingLink?.syncState === 'detached' ? existingLink.componentHashes?.__moved_out_of_scope : undefined
    if (existingLink?.syncState === 'detached' && !autoDetachedMarker) continue
    const reattaching = Boolean(autoDetachedMarker)

    const isPrivate = isRoutePrivateForCategories(local.categoryIds, settings)
    const projOpts: ProjectionOptions = {
      includeReminders,
      isPrivate,
      provider,
      reminderMethodPolicy,
      includeLocation,
    }

    // Google 에코 빠른 경로 (Naver는 ETag 신뢰 미확정으로 N7에 따라 생략 금지)
    if (
      provider === 'google' &&
      existingLink?.etag &&
      series.etag &&
      existingLink.etag === series.etag &&
      existingLink.remoteCalendarKey === series.remoteCalendarKey &&
      !local.deletedAt
    ) {
      continue
    }

    if (series.unsupportedRangeFuture) {
      ops.push({
        kind: 'record_diagnostic',
        activity_id: local.activityId,
        sync_state: 'conflict',
        last_error: '원격 RANGE=THISANDFUTURE 반복은 덮어쓰기 방지를 위해 보호됩니다.',
      })
      continue
    }

    const localProj = projectLocalSeries(local, projOpts)
    const rawRemoteProj = projectRemoteSeries(series, projOpts)
    const isIncrementalRecurrence = Boolean(
      series.incrementalDelta && series.master.rrule && existingLink?.baseSnapshot
    )
    const effectiveRemoteProj: ProjectedSeries = (() => {
      if (!isIncrementalRecurrence) return rawRemoteProj
      const prevBase = existingLink!.baseSnapshot!
      const deltaExSet = new Set(rawRemoteProj.exdates)
      const mergedExSet = new Set(prevBase.exdates)
      for (const ok of Object.keys(rawRemoteProj.overrides)) {
        if (!deltaExSet.has(ok)) mergedExSet.delete(ok)
      }
      for (const ok of series.restoredExdates || []) {
        if (!deltaExSet.has(ok)) mergedExSet.delete(ok)
      }
      for (const ok of deltaExSet) {
        mergedExSet.add(ok)
      }
      const mergedOverrides: ProjectedSeries['overrides'] = { ...prevBase.overrides }
      for (const [ok, ov] of Object.entries(rawRemoteProj.overrides)) {
        mergedOverrides[ok] = ov
      }
      for (const ok of mergedExSet) {
        delete mergedOverrides[ok]
      }
      return {
        master: rawRemoteProj.master,
        exdates: [...mergedExSet].sort(),
        overrides: mergedOverrides,
      }
    })()

    // 휴지통 항목에 원격 변경이 온 경우: R-2 복구 여부 판단
    if (local.deletedAt) {
      const dr = resolveDeleteOrRestore({
        localExists: true,
        localDeleted: true,
        remoteDeleted: false,
        localProjected: localProj,
        remoteProjected: effectiveRemoteProj,
        baseSnapshot: existingLink?.baseSnapshot ?? null,
      })
      if (dr.action !== 'restore_from_remote') {
        continue
      }
    }

    // 진동 차단기 체크
    const prevCount = existingLink ? (local.remoteApplyCountByConn?.[connectionId] ?? 0) : 0
    const prevWin = existingLink ? local.remoteApplyWindowAtByConn?.[connectionId] : null
    const breaker = evaluateOscillationBreaker(prevCount, prevWin, nowMs)
    if (breaker.tripped) {
      ops.push({
        kind: 'record_diagnostic',
        activity_id: local.activityId,
        sync_state: 'conflict',
        last_error: '10분 내 반복 변경이 5회를 초과하여 진동 차단기로 일시 동결했습니다.',
        remote_apply_count: breaker.nextCount,
        remote_apply_window_at: breaker.nextWindowAtIso,
      })
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SKIPPED',
        activityId: local.activityId,
        activityTitle: local.master.title,
        calendarId: cal.calendarKey,
        errorMessage: '진동 차단기 발동(10분 5회 초과)',
      })
      continue
    }

    const mergeOut = mergeFieldLevel3Way({
      base: existingLink?.baseSnapshot ?? null,
      local: localProj,
      remote: effectiveRemoteProj,
      strategy,
      localUpdatedAt: local.contentUpdatedAt,
      remoteUpdatedAt: series.remoteUpdatedAt ?? null,
      legacySyncedAt: existingLink?.legacySyncedAt ?? null,
      provider,
      isPrivate,
      includeLocation,
      preferLocalNonEmptyRemindersOnEmptyBase,
    })

    const patchFields: Record<string, unknown> = {}
    const wf = mergeOut.writeLocalFields

    if (wf.has('title')) patchFields.title = series.master.title || '제목 없음'
    if (wf.has('description')) patchFields.memo = series.master.description || ''
    if (includeLocation && wf.has('location')) patchFields.location = series.master.location ?? null
    if (wf.has('timing')) {
      patchFields.start_time = series.master.startTime
      patchFields.end_time = series.master.endTime
      patchFields.is_all_day = series.master.isAllDay
    }
    if (wf.has('rrule')) patchFields.recurrence_rule = series.master.rrule
    if (wf.has('reminders') && includeReminders) patchFields.reminders = effectiveRemoteProj.master.reminders

    const overridesOps: Array<Record<string, unknown>> = []
    const exInsert: string[] = []
    const exDelete: string[] = []

    if (wf.has('exdates')) {
      const localExSet = new Set(local.exdates.map((e) => toOccKey(e.occKey, local.master.isAllDay)))
      const remoteExSet = new Set(effectiveRemoteProj.exdates)
      for (const ok of remoteExSet) {
        if (!localExSet.has(ok)) {
          exInsert.push(occKeyToUtcIso(ok, series.master.isAllDay))
        }
      }
      for (const ok of localExSet) {
        if (!remoteExSet.has(ok)) {
          exDelete.push(occKeyToUtcIso(ok, series.master.isAllDay))
        }
      }
    }

    if (wf.has('overrides')) {
      const localOvByKey = new Map(local.overrides.map((ov) => [ov.occKey, ov]))
      for (const [ok, val] of Object.entries(series.overrides)) {
        if (val === 'cancelled') continue
        overridesOps.push({
          mode: 'upsert',
          original_start_time: occKeyToUtcIso(ok, series.master.isAllDay),
          fields: {
            ...(isPrivate
              ? {}
              : {
                  title: val.title || '제목 없음',
                  memo: val.description || '',
                  ...(includeLocation ? { location: val.location ?? null } : {}),
                }),
            start_time: val.startTime,
            end_time: val.endTime,
            is_all_day: val.isAllDay,
            ...(includeReminders ? { reminders: val.reminders } : {}),
          },
        })
      }
      const effectiveExSet = new Set(effectiveRemoteProj.exdates)
      for (const [ok] of localOvByKey.entries()) {
        if (!effectiveRemoteProj.overrides[ok] && !effectiveExSet.has(ok)) {
          overridesOps.push({
            mode: 'soft_delete',
            original_start_time: occKeyToUtcIso(ok, local.master.isAllDay),
          })
        } else if (effectiveExSet.has(ok)) {
          overridesOps.push({
            mode: 'soft_delete',
            original_start_time: occKeyToUtcIso(ok, local.master.isAllDay),
          })
        }
      }
    }

    const hasLocalWrite =
      Boolean(local.deletedAt) ||
      Object.keys(patchFields).length > 0 ||
      overridesOps.length > 0 ||
      exInsert.length > 0 ||
      exDelete.length > 0

    if (hasLocalWrite) {
      changedActivityIds.add(local.activityId)
    }

    // R4: 원격 앱에서 다른 캘린더로 옮겨졌으면 카테고리를 그 캘린더의 라우트에 맞춘다
    // 재연결이면 같은 캘린더에서 다시 보였더라도 그 캘린더의 라우트에 카테고리를 맞춘다(안 하면 다음 push가 되돌림)
    const movedFromCalendarKey = reattaching
      ? autoDetachedMarker?.hash || existingLink?.remoteCalendarKey || series.remoteCalendarKey
      : existingLink?.remoteCalendarKey &&
          series.remoteCalendarKey &&
          normCalKey(existingLink.remoteCalendarKey) !== normCalKey(series.remoteCalendarKey)
        ? existingLink.remoteCalendarKey
        : null
    const movedCategoryIds =
      movedFromCalendarKey && !series.readOnly
        ? categoriesAfterRemoteMove({
            categoryIds: local.categoryIds,
            routes: settings.routes || [],
            newCalendarKey: series.remoteCalendarKey,
            series,
            categories,
            normalizeKey: normCalKey,
          })
        : null
    if (movedCategoryIds) {
      changedActivityIds.add(local.activityId)
    }

    const actMode = local.deletedAt
      ? 'restore'
      : hasLocalWrite || movedCategoryIds
        ? 'patch'
        : 'none'

    const effectiveExSetForHashes = new Set(effectiveRemoteProj.exdates)
    const compHashes: Record<string, { hash: string; googleInstanceId?: string }> = {}
    if (existingLink?.componentHashes?.__move_blocked) {
      compHashes.__move_blocked = { ...existingLink.componentHashes.__move_blocked }
    }
    if (existingLink?.componentHashes?.__immutable_remote) {
      compHashes.__immutable_remote = { ...existingLink.componentHashes.__immutable_remote }
    }
    // R5: 이동 뒤 남은 원래 위치 정리 표식은 pull로 지우지 않는다(그 자리가 지금 위치가 됐으면 버린다)
    const pendingCleanup = existingLink?.componentHashes?.__pending_cleanup
    if (
      pendingCleanup?.hash &&
      normCalKey(pendingCleanup.hash) !==
        (provider === 'naver_caldav' ? canonicalizeCalDavHref(series.remoteEventId) : series.remoteEventId)
    ) {
      compHashes.__pending_cleanup = { ...pendingCleanup }
    }
    if (isIncrementalRecurrence && existingLink?.componentHashes) {
      for (const [ok, prevMeta] of Object.entries(existingLink.componentHashes)) {
        if (
          effectiveRemoteProj.overrides[ok] ||
          (prevMeta.hash === 'EXDATE' && effectiveExSetForHashes.has(ok))
        ) {
          compHashes[ok] = { ...prevMeta }
        }
      }
    }
    for (const [ok, ov] of Object.entries(series.overrides)) {
      if (ov !== 'cancelled') {
        compHashes[ok] = {
          hash: hashComponentProjection(ov, projOpts),
          googleInstanceId: existingLink?.componentHashes?.[ok]?.googleInstanceId,
        }
      }
    }

    ops.push({
      kind: 'upsert_series',
      activity: {
        mode: actMode,
        activity_id: local.activityId,
        fields: patchFields,
        ...(movedCategoryIds ? { category_ids: movedCategoryIds } : {}),
      },
      overrides: overridesOps,
      exdates: {
        insert: exInsert,
        delete: exDelete,
      },
      link: {
        remote_calendar_key: series.remoteCalendarKey,
        remote_event_id: series.remoteEventId,
        ical_uid: series.uid,
        etag: series.etag ?? null,
        remote_updated_at: series.remoteUpdatedAt ?? null,
        base_snapshot: mergeOut.nextBase,
        base_hash: hashProjection(mergeOut.nextBase),
        component_hashes: compHashes,
        raw_payload: series.rawPayload ?? null,
        preserved_recurrence: series.preservedRecurrence,
        is_origin: existingLink?.isOrigin ?? false,
        read_only: series.readOnly || Boolean(existingLink?.componentHashes?.__immutable_remote),
        sync_state: 'synced',
        last_error: null,
        remote_apply_count: hasLocalWrite ? breaker.nextCount : prevCount,
        remote_apply_window_at: hasLocalWrite ? breaker.nextWindowAtIso : (prevWin ?? null),
      },
      pushBack: mergeOut.pushBackToRemote,
    })

    if (movedFromCalendarKey) {
      const nameOf = (id: string) => categories.find((c) => c.id === id)?.name || '카테고리'
      const added = (movedCategoryIds || []).filter((id) => !local.categoryIds.includes(id))
      const removed = movedCategoryIds
        ? local.categoryIds.filter((id) => !movedCategoryIds.includes(id))
        : []
      const catNote =
        added.length || removed.length
          ? ` 라우팅에 맞춰 카테고리를 바꿨습니다(${[
              ...added.map((id) => `+${nameOf(id)}`),
              ...removed.map((id) => `-${nameOf(id)}`),
            ].join(', ')}).`
          : ''
      historyEntries.push({
        action: 'UPDATED',
        status: 'SUCCESS',
        activityId: local.activityId,
        activityTitle: series.master.title || local.master.title,
        activityStartTime: series.master.startTime,
        calendarId: cal.calendarKey,
        errorMessage: reattaching
          ? `연동이 멈췄던 일정이 동기화 중인 캘린더에 다시 보여 재연결했습니다.${catNote}`
          : `원격 앱에서 다른 캘린더로 옮겨진 일정을 따라갔습니다(삭제하지 않음).${catNote}`,
        metadata: {
          kind: reattaching ? 'remote_reattached' : 'remote_calendar_move',
          fromCalendarKey: movedFromCalendarKey,
          addedCategoryIds: added,
          removedCategoryIds: removed,
        },
      })
    }

    if (mergeOut.conflictDetected) {
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SUCCESS',
        activityId: local.activityId,
        activityTitle: local.master.title,
        calendarId: cal.calendarKey,
        errorMessage: `충돌 정책(${strategy})으로 병합되었습니다.`,
      })
    } else if (hasLocalWrite) {
      historyEntries.push({
        action: 'UPDATED',
        status: 'SUCCESS',
        activityId: local.activityId,
        activityTitle: series.master.title || local.master.title,
        activityStartTime: series.master.startTime,
        calendarId: cal.calendarKey,
      })
    }
  }

  // 삭제 확정 처리 (같은 pull에서 살아 돌아온 일정은 제외 + R-2 편집 우선)
  for (const del of deleteCandidates) {
    if (upsertedActivityIds.has(del.activityId)) continue
    if (del.local.deletedAt) continue

    const existingLink = del.local.linksByConn?.[connectionId]

    // 연동 분리된 일정은 원격 삭제도 반영하지 않는다
    if (existingLink?.syncState === 'detached') continue

    // R4: 동기화하지 않는 캘린더로 옮겨졌으면 삭제하지 않고 연동만 멈춘다(링크는 새 위치로 갱신)
    const relocated = relocatedRemoteIds?.get(del.remoteEventId)
    if (relocated && existingLink) {
      ops.push({
        kind: 'upsert_series',
        activity: { mode: 'none', activity_id: del.activityId, fields: {} },
        overrides: [],
        exdates: { insert: [], delete: [] },
        link: {
          remote_calendar_key: relocated.calendarKey,
          remote_event_id: relocated.remoteEventId,
          ical_uid: existingLink.icalUid,
          etag: null,
          remote_updated_at: existingLink.remoteUpdatedAt,
          base_snapshot: existingLink.baseSnapshot,
          base_hash:
            existingLink.baseHash ??
            (existingLink.baseSnapshot ? hashProjection(existingLink.baseSnapshot) : null),
          // 다시 보이면 재연결하도록 자동 정지 표식(원래 캘린더)을 남긴다
          component_hashes: {
            ...existingLink.componentHashes,
            __moved_out_of_scope: { hash: del.calendarKey },
          },
          raw_payload: existingLink.rawPayload,
          preserved_recurrence: existingLink.preservedRecurrence,
          is_origin: existingLink.isOrigin,
          read_only: existingLink.readOnly,
          sync_state: 'detached',
          last_error:
            '원격 앱에서 동기화하지 않는 캘린더로 옮겨져 이 연동을 멈췄습니다. 그 캘린더를 켜면 자동으로 다시 연결합니다.',
          remote_apply_count: del.local.remoteApplyCountByConn?.[connectionId] ?? 0,
          remote_apply_window_at: del.local.remoteApplyWindowAtByConn?.[connectionId] ?? null,
        },
        pushBack: false,
      })
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SKIPPED',
        activityId: del.activityId,
        activityTitle: del.local.master.title,
        calendarId: relocated.calendarKey,
        errorMessage:
          '원격 앱에서 동기화하지 않는 캘린더로 옮겨진 일정입니다. 삭제하지 않고 연동만 멈췄습니다.',
        metadata: { kind: 'remote_moved_out_of_scope', fromCalendarKey: del.calendarKey },
      })
      continue
    }

    // R4: 같은 내용의 일정이 여럿이라 이동인지 확정할 수 없으면 삭제하지 않고 그 자리에서 연동만 멈춘다
    const delFp = fingerprintKey(del.local.master.title, del.local.master.startTime)
    if (existingLink && (holdRemoteIds?.has(del.remoteEventId) || ambiguousMoveFps.has(delFp))) {
      ops.push({
        kind: 'upsert_series',
        activity: { mode: 'none', activity_id: del.activityId, fields: {} },
        overrides: [],
        exdates: { insert: [], delete: [] },
        link: {
          remote_calendar_key: existingLink.remoteCalendarKey,
          remote_event_id: existingLink.remoteEventId,
          ical_uid: existingLink.icalUid,
          etag: null,
          remote_updated_at: existingLink.remoteUpdatedAt,
          base_snapshot: existingLink.baseSnapshot,
          base_hash:
            existingLink.baseHash ??
            (existingLink.baseSnapshot ? hashProjection(existingLink.baseSnapshot) : null),
          component_hashes: {
            ...existingLink.componentHashes,
            __moved_out_of_scope: { hash: del.calendarKey },
          },
          raw_payload: existingLink.rawPayload,
          preserved_recurrence: existingLink.preservedRecurrence,
          is_origin: existingLink.isOrigin,
          read_only: existingLink.readOnly,
          sync_state: 'detached',
          last_error:
            '원격에서 사라졌지만 같은 제목·시간의 일정이 다른 곳에 여럿 있어 삭제하지 않고 연동만 멈췄습니다. 확인 후 다시 연결하세요.',
          remote_apply_count: del.local.remoteApplyCountByConn?.[connectionId] ?? 0,
          remote_apply_window_at: del.local.remoteApplyWindowAtByConn?.[connectionId] ?? null,
        },
        pushBack: false,
      })
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SKIPPED',
        activityId: del.activityId,
        activityTitle: del.local.master.title,
        calendarId: del.calendarKey,
        errorMessage:
          '원격에서 사라졌지만 같은 내용의 일정이 여럿이라 이동인지 확정할 수 없어, 삭제하지 않고 연동만 멈췄습니다.',
        metadata: { kind: 'remote_missing_ambiguous' },
      })
      continue
    }

    // R4: 새 위치 조회를 끝내지 못했으면 이번에는 삭제하지 않고, 다음 실행에서 같은 증거로 다시 판정한다
    if (deferDeleteRemoteIds?.has(del.remoteEventId)) {
      deferredCalendarKeys.add(normCalKey(del.calendarKey))
      continue
    }
    const isPrivate = isRoutePrivateForCategories(del.local.categoryIds, settings)
    const localProj = projectLocalSeries(del.local, {
      includeReminders,
      isPrivate,
      provider,
      reminderMethodPolicy,
      includeLocation,
    })

    const action = resolveDeleteOrRestore({
      localExists: true,
      localDeleted: false,
      remoteDeleted: true,
      localProjected: localProj,
      baseSnapshot: existingLink?.baseSnapshot ?? null,
    })

    if (action.action === 'soft_delete_local') {
      changedActivityIds.add(del.activityId)
      ops.push({
        kind: 'soft_delete_series',
        activity_id: del.activityId,
      })
      historyEntries.push({
        action: 'DELETED',
        status: 'SUCCESS',
        activityId: del.activityId,
        activityTitle: del.local.master.title,
        calendarId: del.calendarKey,
      })
    } else if (action.action === 'keep_local_and_recreate_remote') {
      // R-2 편집 우선 → 로컬 유지, sync_state = 'remote_deleted' + etag: null 기록 후 재생성 pushBack (BUG-13)
      ops.push({
        kind: 'upsert_series',
        activity: { mode: 'none', activity_id: del.activityId, fields: {} },
        overrides: [],
        exdates: { insert: [], delete: [] },
        ...(existingLink
          ? {
              link: {
                remote_calendar_key: existingLink.remoteCalendarKey,
                remote_event_id: existingLink.remoteEventId,
                ical_uid: existingLink.icalUid,
                etag: null,
                remote_updated_at: existingLink.remoteUpdatedAt,
                base_snapshot: existingLink.baseSnapshot,
                base_hash: existingLink.baseHash ?? (existingLink.baseSnapshot ? hashProjection(existingLink.baseSnapshot) : null),
                component_hashes: {
                  ...existingLink.componentHashes,
                  __needs_recreate: { hash: existingLink.remoteCalendarKey || del.calendarKey },
                },
                raw_payload: existingLink.rawPayload,
                preserved_recurrence: existingLink.preservedRecurrence,
                is_origin: existingLink.isOrigin,
                read_only: existingLink.readOnly,
                sync_state: 'remote_deleted',
                last_error: '원격 삭제와 로컬 수정 충돌로 원격 재생성 대기 중',
                remote_apply_count: del.local.remoteApplyCountByConn?.[connectionId] ?? 0,
                remote_apply_window_at: del.local.remoteApplyWindowAtByConn?.[connectionId] ?? null,
              },
            }
          : {}),
        pushBack: true,
      })
      historyEntries.push({
        action: 'CONFLICT',
        status: 'SUCCESS',
        activityId: del.activityId,
        activityTitle: del.local.master.title,
        calendarId: del.calendarKey,
        errorMessage: '원격 삭제와 로컬 수정이 충돌하여 로컬 수정을 살렸습니다(원격 재생성 예약).',
      })
    }
  }

  const cursorsToCommit = batch.calendars
    .filter((c) => !deferredCalendarKeys.has(normCalKey(c.calendarKey)))
    .filter((c) => c.complete && (c.removed || c.nextCursor.syncToken || c.nextCursor.ctag))
    .map((c) => ({
      remote_key: c.calendarKey,
      sync_token: c.nextCursor.syncToken,
      ctag: c.nextCursor.ctag,
      complete: true,
      ...(c.removed ? { removed: true } : {}),
    }))

  return {
    ops,
    historyEntries,
    cursorsToCommit,
    needFullConnectionPull: false,
    changedActivityIds: [...changedActivityIds],
  }
}

export function normalizeExdateForStorage(iso: string, isAllDay: boolean): string {
  return isAllDay ? normalizeKstAllDayMidnight(iso) : iso
}
