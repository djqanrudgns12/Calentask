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
  type SyncRoute,
} from './types'

export interface LocalCategoryInfo {
  id: string
  name: string
}

export interface RichLocalSeries extends LocalSeries {
  deletedAt: string | null
  remoteApplyCountByConn?: Record<string, number>
  remoteApplyWindowAtByConn?: Record<string, string | null>
  linksByConn?: Record<
    string,
    {
      baseSnapshot: ProjectedSeries | null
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
    const titleLower = (series.master.title || '').toLowerCase()
    const matchedByName = matchingRoutes.filter((r) => {
      const cat = categories.find((c) => c.id === r.categoryId)
      return cat && cat.name && titleLower.includes(cat.name.toLowerCase())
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
  }>
  needFullConnectionPull: boolean
  changedActivityIds: string[]
}

export function buildSyncApplyPlan(params: {
  connectionId: string
  provider: ProviderId
  settings: ConnectionSettings
  includeReminders: boolean
  batch: PullBatch
  pulledAllActiveCalendars: boolean
  localSeriesMap: Map<string, RichLocalSeries>
  allUserLinks: MatchableLink[]
  categories: LocalCategoryInfo[]
  importWindowSinceIso?: string | null
  newActivityIdFactory?: () => string
  nowMs?: number
}): HubMergePlanResult {
  const {
    connectionId,
    provider,
    settings,
    includeReminders,
    batch,
    pulledAllActiveCalendars,
    localSeriesMap,
    allUserLinks,
    categories,
    importWindowSinceIso,
  } = params
  const nowMs = params.nowMs ?? Date.now()
  const newId = params.newActivityIdFactory ?? (() => crypto.randomUUID())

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

  // 먼저 삭제된(tombstone) 원격 ID 추적
  for (const cal of batch.calendars) {
    for (const ch of cal.changes) {
      if (ch.kind === 'delete' && ch.evidence === 'tombstone') {
        movedRemoteIdsWithTombstone.add(ch.remoteEventId)
      }
    }
  }

  const ops: SyncApplyOp[] = []
  const historyEntries: SyncHistoryEntryInput[] = []
  const changedActivityIds = new Set<string>()
  const deleteCandidates: Array<{ calendarKey: string; remoteEventId: string; activityId: string; local: RichLocalSeries }> = []

  for (const cal of batch.calendars) {
    for (const ch of cal.changes) {
      if (ch.kind === 'delete') {
        const directLink = indexes.currentLinkByRemoteId.get(ch.remoteEventId)
        if (!directLink) continue
        const local = localSeriesMap.get(directLink.activityId)
        if (!local) continue
        deleteCandidates.push({
          calendarKey: cal.calendarKey,
          remoteEventId: ch.remoteEventId,
          activityId: directLink.activityId,
          local,
        })
        continue
      }

      const series = ch.series
      const match = matchRemoteSeries(series, indexes, {
        connectionId,
        provider,
        movedRemoteIdsWithTombstone,
      })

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
        const projOpts: ProjectionOptions = { includeReminders, isPrivate }
        const remoteProj = projectRemoteSeries(series, projOpts)
        const actId = newId()
        upsertedActivityIds.add(actId)
        changedActivityIds.add(actId)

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
              start_time: series.master.startTime,
              end_time: series.master.endTime,
              is_all_day: series.master.isAllDay,
              recurrence_rule: series.master.rrule,
              reminders: includeReminders ? series.master.reminders : [],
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
      const isPrivate = isRoutePrivateForCategories(local.categoryIds, settings)
      const projOpts: ProjectionOptions = { includeReminders, isPrivate }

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
      })

      const patchFields: Record<string, unknown> = {}
      const wf = mergeOut.writeLocalFields

      if (wf.has('title')) patchFields.title = series.master.title || '제목 없음'
      if (wf.has('description')) patchFields.memo = series.master.description || ''
      if (wf.has('timing')) {
        patchFields.start_time = series.master.startTime
        patchFields.end_time = series.master.endTime
        patchFields.is_all_day = series.master.isAllDay
      }
      if (wf.has('rrule')) patchFields.recurrence_rule = series.master.rrule
      if (wf.has('reminders') && includeReminders) patchFields.reminders = series.master.reminders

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
                : { title: val.title || '제목 없음', memo: val.description || '' }),
              start_time: val.startTime,
              end_time: val.endTime,
              is_all_day: val.isAllDay,
              reminders: includeReminders ? val.reminders : [],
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

      const actMode = local.deletedAt ? 'restore' : hasLocalWrite ? 'patch' : 'none'

      const compHashes: Record<string, { hash: string; googleInstanceId?: string }> = {}
      if (isIncrementalRecurrence && existingLink?.componentHashes) {
        for (const [ok, prevMeta] of Object.entries(existingLink.componentHashes)) {
          if (effectiveRemoteProj.overrides[ok]) {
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
          read_only: series.readOnly,
          sync_state: 'synced',
          last_error: null,
          remote_apply_count: hasLocalWrite ? breaker.nextCount : prevCount,
          remote_apply_window_at: hasLocalWrite ? breaker.nextWindowAtIso : (prevWin ?? null),
        },
        pushBack: mergeOut.pushBackToRemote,
      })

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
  }

  // 삭제 확정 처리 (같은 pull에서 살아 돌아온 일정은 제외 + R-2 편집 우선)
  for (const del of deleteCandidates) {
    if (upsertedActivityIds.has(del.activityId)) continue
    if (del.local.deletedAt) continue

    const existingLink = del.local.linksByConn?.[connectionId]
    const isPrivate = isRoutePrivateForCategories(del.local.categoryIds, settings)
    const localProj = projectLocalSeries(del.local, { includeReminders, isPrivate })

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
      // R-2 편집 우선 → 로컬 유지, 원격 재생성 pushBack
      ops.push({
        kind: 'upsert_series',
        activity: { mode: 'none', activity_id: del.activityId, fields: {} },
        overrides: [],
        exdates: { insert: [], delete: [] },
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
    .filter((c) => c.complete && (c.nextCursor.syncToken || c.nextCursor.ctag))
    .map((c) => ({
      remote_key: c.calendarKey,
      sync_token: c.nextCursor.syncToken,
      ctag: c.nextCursor.ctag,
      complete: true,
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
