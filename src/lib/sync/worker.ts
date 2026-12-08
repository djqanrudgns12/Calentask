import 'server-only'
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import pLimit from 'p-limit'
import { createAdminClient } from '@/lib/supabase/server'
import { NaverCalDavAdapter } from '@/lib/caldav/adapter'
import { resolveGoogleEventColorId } from './colors'
import { isNaverCalDavEnabledForUser, isSyncV2Enabled } from './flags'
import { GOOGLE_WATCH_RENEW_THRESHOLD_MS, GoogleAdapter } from './google/adapter'
import {
  applyPullBatchToHub,
  loadConnectionSyncSnapshot,
  loadSingleLocalSeriesForPush,
  pickDestinationForActivity,
  syncConnectionCalendarRegistry,
  writeSyncHistoryEntries,
  type SyncHistoryEntryInput,
} from './hub'
import { findInactiveRouteTarget } from './hubCore'
import { buildSafeRedirect } from './oauthState'
import {
  computePresentationHash,
  hashProjection,
  projectLocalSeries,
  type ProjectionOptions,
} from './projection'
import {
  hasActivitiesLocationColumn,
  hasPresentationHashColumn,
  hasSyncJobUnchangedColumn,
} from './schemaCompat'
import { loadOrMigrateConnectionCredentials } from './secrets'
import {
  isMissingRelationError,
} from './flags'
import {
  canonicalizeCalDavHref,
  type CalendarCursorState,
  type CalendarSyncAdapter,
  type ConnectionRow,
  type ConnectionSettings,
  type DecryptedCredentials,
  type LinkSnapshot,
  type PullBatch,
  type LinkState,
  type PushError,
  type PushTarget,
  type RelocationTarget,
  type SyncContext,
  type SyncLogger,
  type SyncRoute,
} from './types'

/** R4: 실행당 새 위치를 조회할 삭제 후보 상한(나머지는 삭제를 미루고 다음 실행에서 이어서 조회) */
const RELOCATION_PROBE_LIMIT = 20

/**
 * R4(I-6): 삭제 증거가 난 일정이 동기화하지 않는(ignore) 캘린더로 옮겨졌는지 원격에서 찾는다(Google·Naver 공통).
 * 같은 pull에 새 위치가 이미 보이는 일정(UID·태그 일치)은 허브가 이동으로 처리하므로 조회하지 않는다.
 * - 찾음 → relocated(연동만 멈추고 링크를 새 위치로)
 * - 같은 지문이 여럿 → hold(삭제하지 않고 연동만 멈춤)
 * - 조회 미완료·상한 초과 → defer(이번에는 삭제하지 않고 다음 실행에서 다시 판정)
 */
async function probeRelocatedDeletes(
  adapter: CalendarSyncAdapter,
  ctx: SyncContext,
  batch: PullBatch,
  calendars: CalendarCursorState[],
  allUserLinks: Array<{ connectionId: string; provider: string; activityId: string; remoteEventId: string; icalUid: string | null }>,
  localSeriesMap: Map<string, { master: { title: string; startTime: string; isAllDay: boolean } }>
): Promise<{
  relocatedRemoteIds?: Map<string, { calendarKey: string; remoteEventId: string }>
  holdRemoteIds?: Set<string>
  deferDeleteRemoteIds?: Set<string>
}> {
  if (!adapter.locateEvents) return {}
  const provider = ctx.connection.provider
  const norm = (id: string) => (provider === 'naver_caldav' ? canonicalizeCalDavHref(id) : id)

  // 동기화하지 않는 쓰기 가능 캘린더만 찾는다(사용자는 쓸 수 있는 캘린더로만 옮길 수 있음)
  const searchKeys = calendars.filter((c) => c.syncRole === 'ignore' && c.isWritable).map((c) => c.remoteKey)
  if (searchKeys.length === 0) return {}

  const upsertUids = new Set<string>()
  const upsertTags = new Set<string>()
  for (const cal of batch.calendars) {
    for (const ch of cal.changes) {
      if (ch.kind !== 'upsert') continue
      if (ch.series.uid) upsertUids.add(ch.series.uid)
      if (ch.series.calentaskTagId) upsertTags.add(ch.series.calentaskTagId)
    }
  }

  const linkByRemoteId = new Map<string, (typeof allUserLinks)[number]>()
  for (const l of allUserLinks) {
    if (l.connectionId !== ctx.connection.id) continue
    linkByRemoteId.set(norm(l.remoteEventId), l)
  }

  const pending: Array<{ remoteId: string; target: RelocationTarget }> = []
  for (const cal of batch.calendars) {
    for (const ch of cal.changes) {
      if (ch.kind !== 'delete') continue
      const remoteId = norm(ch.remoteEventId)
      const link = linkByRemoteId.get(remoteId)
      if (!link) continue
      if (link.icalUid && upsertUids.has(link.icalUid)) continue
      if (upsertTags.has(link.activityId)) continue
      const local = localSeriesMap.get(link.activityId)
      if (!local) continue
      pending.push({
        remoteId,
        target: {
          key: link.activityId,
          uid: link.icalUid,
          activityId: link.activityId,
          title: local.master.title,
          startTime: local.master.startTime,
          isAllDay: local.master.isAllDay,
        },
      })
    }
  }
  if (pending.length === 0) return {}

  const probing = pending.slice(0, RELOCATION_PROBE_LIMIT)
  const overflow = pending.slice(RELOCATION_PROBE_LIMIT)
  const res = await adapter.locateEvents(
    ctx,
    probing.map((p) => p.target),
    searchKeys
  )

  const relocated = new Map<string, { calendarKey: string; remoteEventId: string }>()
  const hold = new Set<string>()
  const defer = new Set<string>(overflow.map((p) => p.remoteId))
  for (const p of probing) {
    const hit = res.found.get(p.target.key)
    if (hit) relocated.set(p.remoteId, hit)
    else if (res.ambiguous.has(p.target.key)) hold.add(p.remoteId)
    else if (!res.complete) defer.add(p.remoteId)
  }

  if (relocated.size > 0) ctx.log.info('원격 캘린더 간 이동 감지(동기화하지 않는 캘린더)', { count: relocated.size })
  if (hold.size > 0) ctx.log.warn('같은 내용의 일정이 여럿이라 삭제하지 않고 연동만 멈춤', { count: hold.size })
  if (defer.size > 0) ctx.log.warn('이동 여부를 확인하지 못해 삭제 확정을 미룸', { count: defer.size })
  return {
    relocatedRemoteIds: relocated,
    holdRemoteIds: hold.size > 0 ? hold : undefined,
    deferDeleteRemoteIds: defer.size > 0 ? defer : undefined,
  }
}

/** R5(I-7): 실행당 정리할 이동 잔여 사본 상한 */
const PENDING_CLEANUP_SWEEP_LIMIT = 10

/**
 * R5(I-7): 캘린더 이동 뒤 지우지 못한 원래 위치 사본(`component_hashes.__pending_cleanup`)을 다시 정리한다.
 * 그 일정이 다시 push되지 않아도 유령 사본이 남지 않게 하는 안전망. 실패하면 표식을 남겨 다음 실행에 맡긴다.
 */
async function sweepPendingCleanups(
  admin: SupabaseClient,
  adapter: CalendarSyncAdapter,
  ctx: SyncContext
): Promise<void> {
  if (!adapter.cleanupStaleCopy) return
  const { data, error } = await admin
    .from('calendar_event_links')
    .select('id, activity_id, remote_event_id, ical_uid, component_hashes')
    .eq('connection_id', ctx.connection.id)
    .not('component_hashes->__pending_cleanup', 'is', null)
    .limit(PENDING_CLEANUP_SWEEP_LIMIT)
  if (error) {
    ctx.log.warn('이동 잔여 사본 조회 실패(다음 실행에서 재시도)', { msg: error.message })
    return
  }

  for (const row of data || []) {
    if (Date.now() > ctx.deadlineAt) return
    const hashes = (row.component_hashes || {}) as Record<string, { hash?: string }>
    const href = hashes.__pending_cleanup?.hash
    if (!href) continue
    const outcome = await adapter.cleanupStaleCopy(ctx, {
      href,
      icalUid: row.ical_uid ?? null,
      activityId: row.activity_id,
      currentHref: row.remote_event_id ?? null,
    })
    if (outcome !== 'done') continue
    const next = { ...hashes }
    delete next.__pending_cleanup
    // 그 사이 다른 실행이 표식을 바꿨으면 덮어쓰지 않는다
    await admin
      .from('calendar_event_links')
      .update({ component_hashes: next })
      .eq('id', row.id)
      .eq('component_hashes->__pending_cleanup->>hash', href)
  }
}

const LEASE_TTL_SECONDS = 90
const LEASE_RENEW_INTERVAL_MS = 30_000
const CLAIM_BATCH_SIZE = 20
const MAX_RERUNS = 3
const MAX_BACKOFF_SECONDS = 30 * 60

export type SyncKickReason = 'write' | 'focus' | 'refresh' | 'webhook' | 'cron' | 'job'

function createSyncLogger(connectionId: string, provider: string): SyncLogger {
  return {
    info: (msg, meta) => console.log(`[sync:${provider}:${connectionId.slice(0, 8)}] ${msg}`, meta || ''),
    warn: (msg, meta) => console.warn(`[sync:${provider}:${connectionId.slice(0, 8)}] ${msg}`, meta || ''),
    error: (msg, meta) => console.error(`[sync:${provider}:${connectionId.slice(0, 8)}] ${msg}`, meta || ''),
  }
}

function adapterFor(provider: ConnectionRow['provider']): CalendarSyncAdapter {
  return provider === 'google' ? new GoogleAdapter() : new NaverCalDavAdapter()
}

function nextRetryIso(attempts: number, retryAfterMs?: number): string {
  const jitterMs = Math.floor(Math.random() * 4000)
  const expMs = Math.min(Math.pow(2, Math.max(0, attempts)) * 15_000, MAX_BACKOFF_SECONDS * 1000)
  const delay = Math.max(expMs, retryAfterMs ?? 0) + jitterMs
  return new Date(Date.now() + delay).toISOString()
}

function isPermanentError(err: PushError): err is Extract<PushError, { type: 'permanent' }> {
  return err.type === 'permanent'
}

/**
 * 레거시 Google 컷오버 1회 초기화(C9, 3.7):
 * calendar_calendars 행이 0개이거나 legacy_settings -> routes 변환 전이면 안전하게 채운다.
 */
async function ensureV2GoogleBootstrap(
  admin: SupabaseClient,
  ctx: SyncContext,
  adapter: CalendarSyncAdapter
): Promise<void> {
  if (ctx.connection.provider !== 'google') return

  const { data: existingCals, error: calErr } = await admin
    .from('calendar_calendars')
    .select('id, remote_key, sync_role, is_default_write')
    .eq('connection_id', ctx.connection.id)

  if (calErr) return

  const legacy = (ctx.connection.settings.legacy_settings || {}) as Record<string, unknown>
  const legacyWriteCalId = ctx.connection.settings.legacy_write_calendar_id || null
  const legacyGroupMapping = (legacy.groupMapping || {}) as Record<string, string>
  const legacyPrivacyMapping = (legacy.privacyMapping || {}) as Record<string, boolean>
  const legacyImportList = Array.isArray(legacy.importCalendarIds) ? (legacy.importCalendarIds as string[]) : []
  const legacyReadList = Array.isArray(legacy.readCalendarIds) ? (legacy.readCalendarIds as string[]) : []

  if (!existingCals || existingCals.length === 0) {
    const remoteCals = await adapter.listCalendars(ctx)
    const primaryCal = remoteCals.find((c) => c.isPrimary) || remoteCals[0]
    const resolvedWriteKey =
      legacyWriteCalId && legacyWriteCalId !== 'primary'
        ? legacyWriteCalId
        : primaryCal?.remoteKey || null

    const writeTargets = new Set<string>(resolvedWriteKey ? [resolvedWriteKey] : [])
    for (const calId of Object.values(legacyGroupMapping)) {
      writeTargets.add(calId === 'primary' && primaryCal ? primaryCal.remoteKey : calId)
    }

    const importTargets = new Set<string>([
      ...legacyImportList.map((id) => (id === 'primary' && primaryCal ? primaryCal.remoteKey : id)),
      ...legacyReadList.map((id) => (id === 'primary' && primaryCal ? primaryCal.remoteKey : id)),
    ])

    let defaultAssigned = false
    const rowsToInsert = remoteCals.map((c) => {
      const isTargetWrite = c.isWritable && writeTargets.has(c.remoteKey)
      const isTargetImport = !isTargetWrite && importTargets.has(c.remoteKey)
      const syncRole = isTargetWrite ? 'write' : isTargetImport ? 'import' : 'ignore'
      const isDefault =
        !defaultAssigned &&
        syncRole === 'write' &&
        (c.remoteKey === resolvedWriteKey || c.isPrimary)
      if (isDefault) defaultAssigned = true

      return {
        user_id: ctx.userId,
        connection_id: ctx.connection.id,
        remote_key: c.remoteKey,
        display_name: c.displayName,
        color: c.color ?? null,
        is_writable: c.isWritable,
        supports_vevent: true,
        is_primary: c.isPrimary,
        mirror_suspect: c.mirrorSuspect,
        sync_role: syncRole,
        is_default_write: isDefault,
        full_resync_required: true, // C9: 컷오버 1회 재동기화
      }
    })

    if (!defaultAssigned) {
      const fallback = rowsToInsert.find((r) => r.sync_role === 'write') || rowsToInsert.find((r) => r.is_writable)
      if (fallback) {
        fallback.sync_role = 'write'
        fallback.is_default_write = true
      }
    }

    if (rowsToInsert.length > 0) {
      await admin
        .from('calendar_calendars')
        .upsert(rowsToInsert, { onConflict: 'connection_id,remote_key' })
    }

    // legacy_settings -> settings.routes 1회 변환 (routes가 비어 있을 때만)
    if (!ctx.connection.settings.routes && Object.keys(legacyGroupMapping).length > 0) {
      const routes: SyncRoute[] = Object.entries(legacyGroupMapping).map(([catId, calId]) => ({
        categoryId: catId,
        calendarKey: calId === 'primary' && primaryCal ? primaryCal.remoteKey : calId,
        privacy: legacyPrivacyMapping[catId] ? 'private' : 'default',
      }))
      const nextSettings: ConnectionSettings = {
        ...ctx.connection.settings,
        direction:
          (legacy.direction as ConnectionSettings['direction']) ||
          ctx.connection.settings.direction ||
          'TWO_WAY',
        conflictStrategy:
          (legacy.conflictStrategy as ConnectionSettings['conflictStrategy']) ||
          ctx.connection.settings.conflictStrategy ||
          'LATEST_WINS',
        routes,
      }
      ctx.connection.settings = nextSettings
      await admin
        .from('calendar_connections')
        .update({ settings: nextSettings })
        .eq('id', ctx.connection.id)
    }

    // 레거시 'primary' 링크 정규화 (B2 후속)
    if (primaryCal?.remoteKey) {
      await admin
        .from('calendar_event_links')
        .update({ remote_calendar_key: primaryCal.remoteKey })
        .eq('connection_id', ctx.connection.id)
        .eq('remote_calendar_key', 'primary')
    }
  }
}

export async function ensureGoogleWatchChannelsForConnection(
  admin: SupabaseClient,
  connection: ConnectionRow,
  credentials: DecryptedCredentials,
  options?: { force?: boolean; calendarKeys?: string[] }
): Promise<{ renewed: number }> {
  if (connection.provider !== 'google' || credentials.provider !== 'google') return { renewed: 0 }

  const adapter = new GoogleAdapter()
  const ctx: SyncContext = {
    userId: connection.user_id,
    connection,
    credentials,
    fence: { owner: connection.id, generation: connection.generation },
    deadlineAt: Date.now() + 30_000,
    log: createSyncLogger(connection.id, 'google'),
  }

  let query = admin
    .from('calendar_calendars')
    .select('id, remote_key, sync_role, watch_channel_id, watch_resource_id, watch_expires_at')
    .eq('connection_id', connection.id)
    .neq('sync_role', 'ignore')
    .is('removed_at', null)

  if (options?.calendarKeys?.length) {
    query = query.in('remote_key', options.calendarKeys)
  }

  const { data: cals, error } = await query
  if (error || !cals) return { renewed: 0 }

  const webhookUrl = buildSafeRedirect('/api/webhooks/google')
  const cutoff = Date.now() + GOOGLE_WATCH_RENEW_THRESHOLD_MS
  let renewed = 0

  for (const cal of cals) {
    const expMs = cal.watch_expires_at ? Date.parse(cal.watch_expires_at) : 0
    const isValid = Boolean(cal.watch_channel_id && Number.isFinite(expMs) && expMs > cutoff)
    if (!options?.force && isValid) continue

    try {
      // 선등록 → 기존 채널 중지 순서 강제(공백 방지)
      const nextWatch = await adapter.registerWatchChannel(ctx, cal.remote_key, webhookUrl)
      await admin
        .from('calendar_calendars')
        .update({
          watch_channel_id: nextWatch.channelId,
          watch_resource_id: nextWatch.resourceId,
          watch_token_hash: nextWatch.tokenHash,
          watch_expires_at: nextWatch.expiresAt,
        })
        .eq('id', cal.id)

      if (cal.watch_channel_id && cal.watch_resource_id) {
        await adapter.stopWatchChannel(ctx, cal.watch_channel_id, cal.watch_resource_id)
      }
      renewed++
    } catch (err) {
      ctx.log.warn('Watch channel renew failed', {
        calendarKey: cal.remote_key,
        err: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return { renewed }
}

export interface RunSyncResult {
  ran: boolean
  fenced?: boolean
  appliedCount: number
  pushedCount: number
  authFailed: boolean
  pausedByDeadline: boolean
}

export async function runConnectionSync(
  connId: string,
  reason: SyncKickReason,
  opts?: {
    deadlineMs?: number
    targetCalendarKeys?: string[]
    jobId?: string
  }
): Promise<RunSyncResult> {
  if (!isSyncV2Enabled()) {
    return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
  }

  const admin = createAdminClient()
  const { data: connData, error: connErr } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('id', connId)
    .maybeSingle()

  if (connErr) {
    if (isMissingRelationError(connErr)) {
      return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
    }
    throw new Error(connErr.message)
  }
  if (!connData) {
    return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
  }

  const connection = connData as unknown as ConnectionRow
  if (connection.engine_version !== 2 || connection.status !== 'active') {
    return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
  }
  if (connection.provider === 'naver_caldav' && !isNaverCalDavEnabledForUser(connection.user_id)) {
    return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
  }

  const credentials = await loadOrMigrateConnectionCredentials(admin, connection)
  const owner = randomUUID()
  const deadlineAt = Date.now() + (opts?.deadlineMs ?? 45_000)

  const { data: acquiredGen, error: leaseErr } = await admin.rpc('sync_acquire_lease', {
    p_conn: connId,
    p_owner: owner,
    p_ttl_s: LEASE_TTL_SECONDS,
  })
  if (leaseErr) {
    throw new Error(`리스 획득 실패: ${leaseErr.message}`)
  }
  if (acquiredGen === null || acquiredGen === undefined) {
    return { ran: false, appliedCount: 0, pushedCount: 0, authFailed: false, pausedByDeadline: false }
  }

  let generation = Number(acquiredGen)
  const log = createSyncLogger(connId, connection.provider)
  const adapter = adapterFor(connection.provider)

  const renewTimer = setInterval(() => {
    void admin
      .rpc('sync_renew_lease', { p_conn: connId, p_owner: owner, p_ttl_s: LEASE_TTL_SECONDS })
      .then(({ error }) => {
        if (error) log.warn('리스 연장 실패', { msg: error.message })
      })
  }, LEASE_RENEW_INTERVAL_MS)

  let appliedTotal = 0
  let pushedTotal = 0
  let authFailed = false
  let pausedByDeadline = false
  let pendingCleanupSwept = false
  // R2: 비활성 캘린더를 가리켜 건너뛴 라우트 집계 (실행당 캘린더별 1건만 이력 기록)
  const inactiveRouteHits = new Map<string, { count: number; reason: string; categoryId: string }>()

  try {
    const [includeLocation, hasPresentationHash, hasUnchangedRpc] = await Promise.all([
      hasActivitiesLocationColumn(admin),
      hasPresentationHashColumn(admin),
      hasSyncJobUnchangedColumn(admin),
    ])

    const ctx: SyncContext = {
      userId: connection.user_id,
      connection: { ...connection, generation },
      credentials,
      fence: { owner, generation },
      deadlineAt,
      log,
      includeLocation,
      hasPresentationHash,
    }

    await ensureV2GoogleBootstrap(admin, ctx, adapter)

    // R20: 네이버는 변경 알림(웹훅)이 없으므로, 쓰기 직후 킥이 아닌 실행에서 캘린더 목록을 다시 읽어
    // 네이버 앱에서 새로 만들거나 지운 캘린더를 반영한다. 실패해도 동기화는 계속한다.
    // Google은 웹훅이 이벤트 변경만 알려 주므로, 웹훅·쓰기 직후 킥을 뺀 실행(새로고침·포커스·크론·잡)에서 목록을 확인한다
    if (reason !== 'write' && (connection.provider === 'naver_caldav' || reason !== 'webhook')) {
      try {
        const remoteCals = (await adapter.listCalendars(ctx)).filter((c) => c.supportsVevent)
        if (remoteCals.length > 0) {
          const reg = await syncConnectionCalendarRegistry(admin, ctx.connection, remoteCals)
          if (reg.added.length > 0 || reg.removed.length > 0) {
            log.info('캘린더 목록 변경 반영', {
              added: reg.added.length,
              removed: reg.removed.length,
            })
          }
        }
      } catch (err) {
        log.warn('캘린더 목록 확인 실패(다음 실행에서 재시도)', {
          msg: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const direction = ctx.connection.settings.direction || 'TWO_WAY'
    const mirrorGatePending = ctx.connection.settings.mirrorGate?.status === 'pending'

    for (let pass = 0; pass < MAX_RERUNS; pass++) {
      if (Date.now() > deadlineAt) {
        pausedByDeadline = true
        break
      }

      const doPull = async (targetKeys?: string[]) => {
        if (direction === 'EXPORT_ONLY') return
        const snapshot = await loadConnectionSyncSnapshot(admin, ctx.connection)
        ctx.calendarCtags = Object.fromEntries(snapshot.calendars.map((c) => [c.remoteKey, c.ctag]))
        ctx.includeLocation = snapshot.includeLocation
        ctx.hasPresentationHash = snapshot.hasPresentationHash

        const targetCals = targetKeys?.length
          ? snapshot.calendars.filter((c) => targetKeys.includes(c.remoteKey))
          : snapshot.calendars
        const activeCount = snapshot.calendars.filter((c) => c.syncRole !== 'ignore').length
        const pulledAllActiveCalendars =
          !targetKeys?.length || targetCals.filter((c) => c.syncRole !== 'ignore').length >= activeCount

        let batch = await adapter.pullChanges(ctx, targetCals)
        let relocation = await probeRelocatedDeletes(
          adapter,
          ctx,
          batch,
          snapshot.calendars,
          snapshot.allUserLinks,
          snapshot.localSeriesMap
        )
        let planRes = await applyPullBatchToHub({
          admin,
          connection: ctx.connection,
          owner,
          generation,
          batch,
          pulledAllActiveCalendars,
          localSeriesMap: snapshot.localSeriesMap,
          allUserLinks: snapshot.allUserLinks,
          categories: snapshot.categories,
          includeLocation: snapshot.includeLocation,
          ...relocation,
        })

        // N10: 일부 캘린더 pull 중 tombstone(또는 R4 삭제 후보) 발견 시 연결 전체 pull 승격
        if (planRes.needFullConnectionPull) {
          batch = await adapter.pullChanges(ctx, snapshot.calendars)
          relocation = await probeRelocatedDeletes(
            adapter,
            ctx,
            batch,
            snapshot.calendars,
            snapshot.allUserLinks,
            snapshot.localSeriesMap
          )
          planRes = await applyPullBatchToHub({
            admin,
            connection: ctx.connection,
            owner,
            generation,
            batch,
            pulledAllActiveCalendars: true,
            localSeriesMap: snapshot.localSeriesMap,
            allUserLinks: snapshot.allUserLinks,
            categories: snapshot.categories,
            includeLocation: snapshot.includeLocation,
            ...relocation,
          })
        }

        appliedTotal += planRes.appliedCount
      }

      const doPush = async (ignoreCoalesce: boolean): Promise<boolean> => {
        if (direction === 'IMPORT_ONLY' || mirrorGatePending) return false
        let needStalePull = false

        const { data: calRows } = await admin
          .from('calendar_calendars')
          .select('remote_key, sync_role, is_default_write, is_writable, sync_token, ctag, full_resync_required')
          .eq('connection_id', connId)
          .is('removed_at', null)

        const calendars: CalendarCursorState[] = (calRows || []).map((c) => ({
          remoteKey: c.remote_key,
          syncRole: c.sync_role as CalendarCursorState['syncRole'],
          isDefaultWrite: c.is_default_write,
          isWritable: c.is_writable,
          syncToken: c.sync_token,
          ctag: c.ctag,
          fullResyncRequired: c.full_resync_required,
        }))
        ctx.calendarCtags = Object.fromEntries(calendars.map((c) => [c.remoteKey, c.ctag]))
        const normCalKey = (key: string) =>
          ctx.connection.provider === 'naver_caldav' ? canonicalizeCalDavHref(key) : key
        const calMap = new Map(calendars.map((c) => [normCalKey(c.remoteKey), c]))

        if (!pendingCleanupSwept) {
          pendingCleanupSwept = true
          await sweepPendingCleanups(admin, adapter, ctx).catch((err) => {
            ctx.log.warn('이동 잔여 사본 정리 중 오류', {
              msg: err instanceof Error ? err.message : String(err),
            })
          })
        }

        const pushLimit = pLimit(3)

        while (Date.now() <= deadlineAt) {
          const { data: claimed, error: claimErr } = await admin.rpc('sync_claim_outbox', {
            p_conn: connId,
            p_owner: owner,
            p_gen: generation,
            p_limit: CLAIM_BATCH_SIZE,
            p_ignore_coalesce: ignoreCoalesce,
          })

          if (claimErr) throw new Error(`sync_claim_outbox 실패: ${claimErr.message}`)
          const rows = (claimed || []) as Array<Record<string, unknown>>
          if (rows.length === 0) break

          const unstartedRows: Array<{
            outboxId: number
            activityId: string
            jobId: string | null
            force: boolean
          }> = []

          const itemOutcomes = await Promise.all(
            rows.map((row) =>
              pushLimit(async (): Promise<{
                result: Record<string, unknown> | null
                history: SyncHistoryEntryInput | null
                pushed?: boolean
              }> => {
                const outboxId = Number(row.id)
                const activityId = String(row.activity_id)
                const jobId = (row.job_id as string | null) ?? null
                const force = Boolean(row.force)
                const attempts = Number(row.attempts ?? 0)
                const remoteSnapshot = (row.remote_snapshot as LinkSnapshot | null) ?? null

                // 이미 중단 조건이 섰으면 API를 부르지 않고 release 분기로 복구한다 (BUG-18)
                if (authFailed || needStalePull || Date.now() > deadlineAt) {
                  unstartedRows.push({ outboxId, activityId, jobId, force })
                  return {
                    result: hasUnchangedRpc
                      ? { outbox_id: outboxId, activity_id: activityId, job_id: jobId, outcome: 'release' }
                      : null,
                    history: null,
                  }
                }

                const { series, link, includeLocation: rowHasLoc, hasPresentationHash: rowHasPres } =
                  await loadSingleLocalSeriesForPush(
                    admin,
                    connId,
                    connection.user_id,
                    activityId
                  )
                ctx.includeLocation = rowHasLoc
                ctx.hasPresentationHash = rowHasPres

                // 현재 DB 상태 기준으로 판정(op 힌트를 맹신하지 않음)
                if (!series) {
                  // 삭제 또는 TASK 전환
                  if (link?.syncState === 'detached' || link?.syncState === 'remote_deleted' || link?.readOnly) {
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'skipped',
                        reason: '연동 분리 또는 읽기 전용으로 원격 삭제를 건너뛰었습니다.',
                      },
                      history: null,
                    }
                  }

                  const targetToDelete: LinkSnapshot | null = link
                    ? {
                        activityId,
                        remoteCalendarKey: link.remoteCalendarKey,
                        remoteEventId: link.remoteEventId,
                        icalUid: link.icalUid,
                      }
                    : remoteSnapshot
                    ? {
                        activityId,
                        remoteCalendarKey: remoteSnapshot.remoteCalendarKey ?? null,
                        remoteEventId: remoteSnapshot.remoteEventId,
                        icalUid: remoteSnapshot.icalUid ?? null,
                      }
                    : null

                  if (!targetToDelete?.remoteEventId) {
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'synced',
                        deleted_remote: true,
                      },
                      history: null,
                    }
                  }

                  const delRes = await adapter.deleteActivity(ctx, targetToDelete)
                  if (delRes.ok) {
                    return {
                      pushed: true,
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'synced',
                        deleted_remote: true,
                      },
                      history: {
                        action: 'DELETED',
                        status: 'SUCCESS',
                        activityId,
                        calendarId: targetToDelete.remoteCalendarKey || 'ALL',
                      },
                    }
                  }
                  if (delRes.error?.type === 'auth') {
                    authFailed = true
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'auth',
                        error: delRes.error.message,
                      },
                      history: null,
                    }
                  }
                  if (delRes.error && isPermanentError(delRes.error)) {
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'failed_permanent',
                        error: delRes.error.message,
                      },
                      history: null,
                    }
                  }
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'failed_retry',
                      next_available_at: nextRetryIso(
                        attempts + 1,
                        delRes.error?.type === 'transient' ? delRes.error.retryAfterMs : undefined
                      ),
                      error: delRes.error?.message || '원격 삭제 실패',
                    },
                    history: null,
                  }
                }

                if (link?.syncState === 'detached') {
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'skipped',
                      reason: '단건 연동이 해제(detached)된 일정입니다.',
                    },
                    history: null,
                  }
                }

                // I-9: 읽기 전용 링크 또는 읽기 전용/import 캘린더 소속 링크는 오류를 내지 않고 정상 스킵 + 기존 error 자가 치유
                const linkCal = link?.remoteCalendarKey ? calMap.get(normCalKey(link.remoteCalendarKey)) : undefined
                const isReadOnlyLink = Boolean(
                  link?.readOnly || (linkCal && (!linkCal.isWritable || linkCal.syncRole === 'import'))
                )
                if (isReadOnlyLink) {
                  if (link && (link.syncState === 'error' || !link.readOnly)) {
                    await admin
                      .from('calendar_event_links')
                      .update({
                        read_only: true,
                        ...(link.syncState === 'error'
                          ? { sync_state: 'synced', last_error: null, last_error_at: null }
                          : {}),
                        updated_at: new Date().toISOString(),
                      })
                      .eq('connection_id', connId)
                      .eq('activity_id', activityId)
                  }
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'skipped',
                      title: series.master.title,
                      reason: '읽기 전용 일정입니다.',
                    },
                    history: null,
                  }
                }

                const dest = pickDestinationForActivity(
                  series.categoryIds,
                  calendars,
                  link?.remoteCalendarKey,
                  ctx.connection.settings
                )
                const skippedRoute = findInactiveRouteTarget(
                  series.categoryIds,
                  calendars,
                  ctx.connection.settings
                )
                if (skippedRoute) {
                  const prevHit = inactiveRouteHits.get(skippedRoute.calendarKey)
                  inactiveRouteHits.set(skippedRoute.calendarKey, {
                    count: (prevHit?.count ?? 0) + 1,
                    reason: skippedRoute.reason,
                    categoryId: skippedRoute.categoryId,
                  })
                }
                if (!dest) {
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'skipped',
                      reason: '쓰기 가능한 대상 캘린더가 없습니다.',
                    },
                    history: null,
                  }
                }

                const projOpts: ProjectionOptions = {
                  includeReminders: ctx.connection.capabilities?.reminders === true,
                  isPrivate: dest.isPrivate,
                  provider: ctx.connection.provider,
                  reminderMethodPolicy:
                    ctx.connection.provider === 'naver_caldav' ? 'caldav_display' : 'preserve',
                  includeLocation: rowHasLoc,
                }
                const nextProj = projectLocalSeries(series, projOpts)
                const nextHash = hashProjection(nextProj)

                const eventColorMode = ctx.connection.settings.eventColorMode || 'off'
                const resolvedColorId =
                  ctx.connection.provider === 'google'
                    ? resolveGoogleEventColorId({
                        eventColorMode,
                        activityHexColor: series.activityHexColor,
                        categoryIds: series.categoryIds,
                        categoryColors: series.categoryColors,
                        colorMapping: ctx.connection.settings.colorMapping,
                      })
                    : undefined
                const nextPresHash = computePresentationHash({
                  provider: ctx.connection.provider,
                  eventColorMode,
                  colorId: resolvedColorId ?? null,
                })

                const enrichedDest: PushTarget = {
                  ...dest,
                  eventColorMode,
                  colorId: resolvedColorId ?? null,
                  prevPresentationHash: link?.presentationHash ?? null,
                  nextPresentationHash: nextPresHash,
                }

                const samePresentation =
                  !rowHasPres || (link?.presentationHash ?? '') === nextPresHash

                // R-4 + F1: baseHash와 presentationHash가 모두 같고 force=false면 변경 없음 스킵
                if (
                  !force &&
                  link &&
                  link.baseHash &&
                  link.baseHash === nextHash &&
                  link.remoteCalendarKey === dest.calendarKey &&
                  link.syncState === 'synced' &&
                  samePresentation
                ) {
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'skipped',
                      unchanged: true,
                      title: series.master.title,
                      reason: '변경 사항 없음',
                    },
                    history: null,
                  }
                }

                const pushRes = await adapter.pushActivity(ctx, series, enrichedDest, link, { force })

                if (pushRes.ok) {
                  return {
                    pushed: true,
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'synced',
                      title: series.master.title,
                      not_bumped: Boolean(pushRes.notBumped),
                      dual_write: pushRes.dualWrite,
                      link: {
                        remote_calendar_key: pushRes.remoteCalendarKey,
                        remote_event_id: pushRes.remoteEventId,
                        ical_uid: pushRes.icalUid,
                        etag: pushRes.etag,
                        remote_updated_at: pushRes.remoteUpdatedAt,
                        base_snapshot: nextProj,
                        base_hash: nextHash,
                        ...(rowHasPres ? { presentation_hash: nextPresHash } : {}),
                        component_hashes: pushRes.componentHashes,
                        raw_payload: pushRes.rawPayload ?? null,
                        preserved_recurrence: link?.preservedRecurrence ?? [],
                        is_origin: link?.isOrigin ?? false,
                        read_only: false,
                        sync_state: 'synced',
                      },
                    },
                    history: {
                      action: link ? 'UPDATED' : 'CREATED',
                      status: 'SUCCESS',
                      activityId,
                      activityTitle: series.master.title,
                      activityStartTime: series.master.startTime,
                      calendarId: pushRes.remoteCalendarKey,
                    },
                  }
                }

                if (pushRes.error.type === 'auth') {
                  authFailed = true
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'auth',
                      title: series.master.title,
                      error: pushRes.error.message,
                    },
                    history: null,
                  }
                }

                if (pushRes.error.type === 'stale') {
                  if (attempts >= 3) {
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'failed_retry',
                        title: series.master.title,
                        next_available_at: nextRetryIso(attempts + 1),
                        error: pushRes.error.message,
                      },
                      history: {
                        action: 'ERROR',
                        status: 'FAILED',
                        activityId,
                        activityTitle: series.master.title,
                        calendarId: dest.calendarKey,
                        errorMessage: pushRes.error.message,
                      },
                    }
                  }
                  needStalePull = true
                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'stale_requeue',
                      title: series.master.title,
                      next_available_at: new Date().toISOString(),
                      error: pushRes.error.message,
                    },
                    history: null,
                  }
                }

                if (isPermanentError(pushRes.error)) {
                  const quarantineReasons = new Set([
                    'read_only',
                    'event_type',
                    'immutable_remote',
                    'calendar_read_only',
                  ])
                  if (quarantineReasons.has(pushRes.error.reason)) {
                    const nowIso = new Date().toISOString()
                    if (pushRes.error.reason === 'calendar_read_only' && pushRes.error.calendarKey) {
                      await admin
                        .from('calendar_calendars')
                        .update({ is_writable: false, sync_role: 'import', updated_at: nowIso })
                        .eq('connection_id', connId)
                        .eq('remote_key', pushRes.error.calendarKey)
                      await admin
                        .from('calendar_event_links')
                        .update({ read_only: true, updated_at: nowIso })
                        .eq('connection_id', connId)
                        .eq('remote_calendar_key', pushRes.error.calendarKey)
                      await admin
                        .from('calendar_event_links')
                        .update({ sync_state: 'synced', last_error: null, last_error_at: null, updated_at: nowIso })
                        .eq('connection_id', connId)
                        .eq('remote_calendar_key', pushRes.error.calendarKey)
                        .eq('sync_state', 'error')
                    }
                    if (link) {
                      await admin
                        .from('calendar_event_links')
                        .update({
                          read_only: true,
                          sync_state: 'synced',
                          last_error: pushRes.error.message,
                          last_error_at: nowIso,
                          component_hashes: {
                            ...(link.componentHashes ?? {}),
                            __immutable_remote: { hash: pushRes.error.reason },
                          },
                          updated_at: nowIso,
                        })
                        .eq('connection_id', connId)
                        .eq('activity_id', activityId)
                    }
                    return {
                      result: {
                        outbox_id: outboxId,
                        activity_id: activityId,
                        job_id: jobId,
                        outcome: 'skipped',
                        title: series.master.title,
                        reason: pushRes.error.message,
                      },
                      history: {
                        action: 'CONFLICT',
                        status: 'SKIPPED',
                        activityId,
                        activityTitle: series.master.title,
                        calendarId: dest.calendarKey,
                        errorMessage: pushRes.error.message,
                        metadata: {
                          kind: 'auto_quarantined_readonly',
                          reason: pushRes.error.reason,
                        },
                      },
                    }
                  }

                  return {
                    result: {
                      outbox_id: outboxId,
                      activity_id: activityId,
                      job_id: jobId,
                      outcome: 'failed_permanent',
                      title: series.master.title,
                      error: pushRes.error.message,
                    },
                    history: {
                      action: 'ERROR',
                      status: 'SKIPPED',
                      activityId,
                      activityTitle: series.master.title,
                      calendarId: dest.calendarKey,
                      errorMessage: pushRes.error.message,
                    },
                  }
                }

                const retryAfterMs =
                  pushRes.error.type === 'transient' ? pushRes.error.retryAfterMs : undefined
                return {
                  result: {
                    outbox_id: outboxId,
                    activity_id: activityId,
                    job_id: jobId,
                    outcome: 'failed_retry',
                    title: series.master.title,
                    next_available_at: nextRetryIso(attempts + 1, retryAfterMs),
                    error: pushRes.error.message,
                  },
                  history: {
                    action: 'ERROR',
                    status: 'FAILED',
                    activityId,
                    activityTitle: series.master.title,
                    calendarId: dest.calendarKey,
                    errorMessage: pushRes.error.message,
                  },
                }
              })
            )
          )

          const batchResults: Array<Record<string, unknown>> = []
          const historyEntries: SyncHistoryEntryInput[] = []
          for (const item of itemOutcomes) {
            if (item.pushed) pushedTotal++
            if (item.result) batchResults.push(item.result)
            if (item.history) historyEntries.push(item.history)
          }

          if (batchResults.length > 0) {
            const { error: recErr } = await admin.rpc('sync_record_push', {
              p_conn: connId,
              p_owner: owner,
              p_gen: generation,
              p_results: batchResults,
            })
            if (recErr) throw new Error(`sync_record_push 실패: ${recErr.message}`)
          }

          // 구 SQL 마이그레이션 미적용 시 미시작 claimed 항목 직접 PENDING 안전 복구
          if (!hasUnchangedRpc && unstartedRows.length > 0) {
            for (const u of unstartedRows) {
              const { error: relErr } = await admin
                .from('calendar_sync_outbox')
                .update({ status: 'PENDING', locked_by: null, locked_at: null })
                .eq('id', u.outboxId)
                .eq('connection_id', connId)
                .eq('status', 'RUNNING')
              if (relErr) {
                const isUniqueConflict =
                  relErr.code === '23505' || /duplicate key|unique/i.test(relErr.message)
                if (isUniqueConflict) {
                  // 이미 같은 (connection_id, activity_id) PENDING 행이 있을 때만 병합 후 중복 행 제거
                  const { data: existingPending, error: findErr } = await admin
                    .from('calendar_sync_outbox')
                    .select('id, job_id, force')
                    .eq('connection_id', connId)
                    .eq('activity_id', u.activityId)
                    .eq('status', 'PENDING')
                    .neq('id', u.outboxId)
                    .maybeSingle()

                  if (!findErr && existingPending) {
                    const { error: mergeErr } = await admin
                      .from('calendar_sync_outbox')
                      .update({
                        job_id: existingPending.job_id ?? u.jobId,
                        force: Boolean(existingPending.force || u.force),
                        updated_at: new Date().toISOString(),
                      })
                      .eq('id', existingPending.id)
                      .eq('connection_id', connId)

                    if (!mergeErr) {
                      await admin
                        .from('calendar_sync_outbox')
                        .delete()
                        .eq('id', u.outboxId)
                        .eq('connection_id', connId)
                    }
                  }
                }
              }
            }
          }

          await writeSyncHistoryEntries(admin, ctx.connection, historyEntries)

          if (authFailed || needStalePull) break
        }

        return needStalePull
      }

      if (reason === 'write') {
        if (!mirrorGatePending) {
          // 쓰기 직후 킥은 push 우선 (Google 전체 pull 생략)
          const needStale = await doPush(true)
          if (!authFailed && needStale && Date.now() <= deadlineAt) {
            await doPull()
            await doPush(true)
          }
        }
      } else {
        await doPull(pass === 0 ? opts?.targetCalendarKeys : undefined)
        if (!authFailed && !mirrorGatePending && Date.now() <= deadlineAt) {
          const needStale = await doPush(false)
          if (!authFailed && needStale && Date.now() <= deadlineAt) {
            await doPull()
            await doPush(false)
          }
        }
      }

      if (authFailed) break
      if (Date.now() > deadlineAt) {
        pausedByDeadline = true
        break
      }

      // BUG-18: rerun_requested 플래그 원자 소비
      const { data: consumed, error: consumeErr } = await admin.rpc('sync_consume_rerun', {
        p_conn: connId,
        p_owner: owner,
        p_gen: generation,
      })
      if (!consumeErr) {
        if (!consumed) break
      } else if (isMissingRelationError(consumeErr)) {
        const { data: connCheck } = await admin
          .from('calendar_connections')
          .select('rerun_requested, generation')
          .eq('id', connId)
          .maybeSingle()

        if (!connCheck?.rerun_requested) break
        generation = Number(connCheck.generation)
        await admin
          .from('calendar_connections')
          .update({ rerun_requested: false })
          .eq('id', connId)
          .eq('lock_owner', owner)
      } else {
        break
      }
    }

    if (inactiveRouteHits.size > 0) {
      const reasonLabel: Record<string, string> = {
        target_not_active: '동기화가 꺼진 캘린더',
        target_readonly: '쓰기 권한이 없는 캘린더',
        target_missing: '목록에서 사라진 캘린더',
      }
      await writeSyncHistoryEntries(
        admin,
        ctx.connection,
        [...inactiveRouteHits.entries()].map(([calendarKey, hit]) => ({
          action: 'ERROR' as const,
          status: 'SKIPPED' as const,
          calendarId: calendarKey,
          errorMessage: `카테고리 라우트가 ${reasonLabel[hit.reason] || '비활성 캘린더'}를 가리켜 일정 ${hit.count}건을 다른 캘린더로 보냈습니다. 고급 설정 → 그룹 및 라우팅에서 이 캘린더를 켜 주세요.`,
          metadata: { kind: 'route_target_inactive', reason: hit.reason, categoryId: hit.categoryId, count: hit.count },
        }))
      )
    }

    if (pausedByDeadline) {
      let pauseQ = admin
        .from('calendar_sync_jobs')
        .update({ status: 'PAUSED', heartbeat_at: new Date().toISOString() })
        .eq('connection_id', connId)
        .eq('status', 'RUNNING')
      if (opts?.jobId) {
        pauseQ = pauseQ.eq('id', opts.jobId)
      }
      await pauseQ
    } else if (authFailed && opts?.jobId) {
      await admin
        .from('calendar_sync_outbox')
        .update({ job_id: null, locked_by: null, locked_at: null })
        .eq('job_id', opts.jobId)
        .in('status', ['PENDING', 'RUNNING'])
      await admin
        .from('calendar_sync_jobs')
        .update({
          status: 'FAILED',
          error_message: '인증이 만료되었거나 거부되었습니다.',
          finished_at: new Date().toISOString(),
          heartbeat_at: new Date().toISOString(),
        })
        .eq('id', opts.jobId)
        .in('status', ['RUNNING', 'PAUSED'])
    } else if (!authFailed && opts?.jobId) {
      // SEED_PULL 등 Outbox 0건인 잡 마감 + mirrorGatePending 시 push 잡은 완료 위장 금지 (BUG-07 / S3)
      const { data: openJob } = await admin
        .from('calendar_sync_jobs')
        .select('id, kind, status, total')
        .eq('id', opts.jobId)
        .maybeSingle()

      if (openJob && openJob.status === 'RUNNING') {
        if (mirrorGatePending && openJob.kind !== 'SEED_PULL') {
          await admin
            .from('calendar_sync_outbox')
            .update({ job_id: null, locked_by: null, locked_at: null })
            .eq('job_id', opts.jobId)
            .in('status', ['PENDING', 'RUNNING'])
          await admin
            .from('calendar_sync_jobs')
            .update({
              status: 'CANCELLED',
              error_message: '네이버 중복 방지 확인이 끝나야 내보내기를 진행할 수 있습니다.',
              finished_at: new Date().toISOString(),
              heartbeat_at: new Date().toISOString(),
            })
            .eq('id', opts.jobId)
            .eq('status', 'RUNNING')
        } else {
          const { count: remainingOutbox } = await admin
            .from('calendar_sync_outbox')
            .select('id', { count: 'exact', head: true })
            .eq('job_id', opts.jobId)
            .in('status', ['PENDING', 'RUNNING'])

          if (!remainingOutbox || remainingOutbox === 0) {
            const patch: Record<string, unknown> = {
              status: 'SUCCEEDED',
              finished_at: new Date().toISOString(),
              heartbeat_at: new Date().toISOString(),
            }
            if (openJob.kind === 'SEED_PULL' && (openJob.total ?? 0) === 0) {
              patch.total = appliedTotal
              patch.processed = appliedTotal
              patch.synced = appliedTotal
            }
            await admin.from('calendar_sync_jobs').update(patch).eq('id', opts.jobId).eq('status', 'RUNNING')
          }
        }
      }
    }

    return {
      ran: true,
      appliedCount: appliedTotal,
      pushedCount: pushedTotal,
      authFailed,
      pausedByDeadline,
    }
  } catch (err) {
    const code = (err as { code?: string })?.code
    const msg = err instanceof Error ? err.message : String(err)
    if (code === 'AUTH_FAILED' || msg.includes('401') || msg.includes('invalid_grant')) {
      authFailed = true
      await admin
        .from('calendar_connections')
        .update({ status: 'needs_reauth', last_error: msg })
        .eq('id', connId)
      if (opts?.jobId) {
        await admin
          .from('calendar_sync_outbox')
          .update({ job_id: null, locked_by: null, locked_at: null })
          .eq('job_id', opts.jobId)
          .in('status', ['PENDING', 'RUNNING'])
        await admin
          .from('calendar_sync_jobs')
          .update({ status: 'FAILED', error_message: msg, finished_at: new Date().toISOString() })
          .eq('id', opts.jobId)
          .in('status', ['RUNNING', 'PAUSED'])
      }
      return { ran: true, appliedCount: appliedTotal, pushedCount: pushedTotal, authFailed: true, pausedByDeadline }
    }
    if (msg.includes('FENCED')) {
      return { ran: true, fenced: true, appliedCount: appliedTotal, pushedCount: pushedTotal, authFailed, pausedByDeadline }
    }

    // 500 등 연속 10회 실패 시 일시중지 + 배너 (5.3)
    const nextFail = (connection.consecutive_failures || 0) + 1
    await admin
      .from('calendar_connections')
      .update({
        consecutive_failures: nextFail,
        last_error: msg,
        status: nextFail >= 10 ? 'paused' : connection.status,
      })
      .eq('id', connId)
    log.error('Worker sync exception', { err: msg })
    throw err
  } finally {
    clearInterval(renewTimer)
    await admin.rpc('sync_release_lease', { p_conn: connId, p_owner: owner })
  }
}

export async function kickUserConnections(
  userId: string,
  reason: SyncKickReason,
  opts?: { deadlineMs?: number; onlyActiveFocusCooldown?: boolean }
): Promise<{ totalChanged: number; connectionIds: string[] }> {
  if (!isSyncV2Enabled()) {
    return { totalChanged: 0, connectionIds: [] }
  }

  const admin = createAdminClient()
  let connections: Array<{ id: string; provider: ConnectionRow['provider'] }> = []

  if (opts?.onlyActiveFocusCooldown) {
    const nowIso = new Date().toISOString()
    const nextPollIso = new Date(Date.now() + 90_000).toISOString()
    const { data, error } = await admin
      .from('calendar_connections')
      .update({ next_poll_at: nextPollIso })
      .eq('user_id', userId)
      .eq('engine_version', 2)
      .eq('status', 'active')
      .lte('next_poll_at', nowIso)
      .select('id, provider')
    if (error) {
      if (isMissingRelationError(error)) return { totalChanged: 0, connectionIds: [] }
      throw new Error(error.message)
    }
    connections = (data || []) as Array<{ id: string; provider: ConnectionRow['provider'] }>
  } else {
    const { data, error } = await admin
      .from('calendar_connections')
      .select('id, provider')
      .eq('user_id', userId)
      .eq('engine_version', 2)
      .eq('status', 'active')
    if (error) {
      if (isMissingRelationError(error)) return { totalChanged: 0, connectionIds: [] }
      throw new Error(error.message)
    }
    connections = (data || []) as Array<{ id: string; provider: ConnectionRow['provider'] }>
  }

  const eligible = connections.filter(
    (c) => c.provider !== 'naver_caldav' || isNaverCalDavEnabledForUser(userId)
  )

  let totalChanged = 0
  const connectionIds: string[] = []

  const results = await Promise.allSettled(
    eligible.map(async (c) => {
      const res = await runConnectionSync(c.id, reason, { deadlineMs: opts?.deadlineMs ?? 45_000 })
      return { id: c.id, res }
    })
  )

  for (const r of results) {
    if (r.status === 'fulfilled') {
      connectionIds.push(r.value.id)
      totalChanged += r.value.res.appliedCount + r.value.res.pushedCount
    }
  }

  return { totalChanged, connectionIds }
}

/**
 * D3/D4 연결 해제 (원격 유지 또는 원격 일정 삭제 + 채널/토큰 폐기).
 * N18: 로그인 신원(supabase.auth.unlinkIdentity)은 절대 건드리지 않는다.
 */
export async function disconnectV2Connection(
  admin: SupabaseClient,
  userId: string,
  provider: ConnectionRow['provider'],
  opts?: { deleteRemote?: boolean }
): Promise<void> {
  const { data: conn, error } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle()

  if (error && !isMissingRelationError(error)) {
    throw new Error(error.message)
  }

  let v2Creds: DecryptedCredentials | null = null
  if (!error && conn) {
    const connection = conn as unknown as ConnectionRow
    await admin.rpc('sync_reset_connection', { p_conn: connection.id })

    try {
      v2Creds = await loadOrMigrateConnectionCredentials(admin, connection)
    } catch {
      v2Creds = null
    }

    if (v2Creds) {
      const adapter = adapterFor(provider)
      const ctx: SyncContext = {
        userId,
        connection,
        credentials: v2Creds,
        fence: { owner: connection.id, generation: connection.generation + 1 },
        deadlineAt: Date.now() + 30_000,
        log: createSyncLogger(connection.id, provider),
      }

      if (opts?.deleteRemote) {
        const { data: links } = await admin
          .from('calendar_event_links')
          .select('activity_id, remote_calendar_key, remote_event_id, ical_uid, read_only')
          .eq('connection_id', connection.id)
          .neq('sync_state', 'detached')
          .neq('sync_state', 'remote_deleted')

        const delLimit = pLimit(5)
        await Promise.allSettled(
          (links || [])
            .filter((l) => !l.read_only)
            .map((l) =>
              delLimit(() =>
                adapter
                  .deleteActivity(ctx, {
                    activityId: l.activity_id,
                    remoteCalendarKey: l.remote_calendar_key,
                    remoteEventId: l.remote_event_id,
                    icalUid: l.ical_uid,
                  })
                  .catch(() => {})
              )
            )
        )
      }

      if (provider === 'google' && adapter instanceof GoogleAdapter) {
        const { data: cals } = await admin
          .from('calendar_calendars')
          .select('watch_channel_id, watch_resource_id')
          .eq('connection_id', connection.id)
          .not('watch_channel_id', 'is', null)

        for (const c of cals || []) {
          if (c.watch_channel_id && c.watch_resource_id) {
            await adapter.stopWatchChannel(ctx, c.watch_channel_id, c.watch_resource_id)
          }
        }
      }

      await adapter.teardown(ctx).catch(() => {})
    }

    await admin.from('calendar_connections').delete().eq('id', connection.id)
  }

  // P2~P4 dual-write 및 v1 DB 호환: Google 해제 시 레거시 Watch 채널 중지 및 users/activities 초기화
  if (provider === 'google') {
    const { data: legacyUser } = await admin
      .from('users')
      .select('google_refresh_token, google_channel_id, google_resource_id, google_channels')
      .eq('id', userId)
      .maybeSingle()

    const legacyCreds: DecryptedCredentials | null =
      v2Creds && v2Creds.provider === 'google'
        ? v2Creds
        : legacyUser?.google_refresh_token
          ? { provider: 'google', refresh_token: String(legacyUser.google_refresh_token) }
          : null

    if (legacyCreds) {
      const googleAdapter = new GoogleAdapter()
      const legacyCtx: SyncContext = {
        userId,
        connection: {
          id: 'legacy-google',
          user_id: userId,
          provider: 'google',
          status: 'active',
          engine_version: 1,
          account_ref_hash: null,
          account_display: null,
          settings: {},
          capabilities: {},
          generation: 0,
        },
        credentials: legacyCreds,
        fence: { owner: userId, generation: 0 },
        deadlineAt: Date.now() + 15_000,
        log: createSyncLogger(userId, 'google'),
      }

      const channelsMap =
        legacyUser?.google_channels && typeof legacyUser.google_channels === 'object'
          ? (legacyUser.google_channels as Record<string, { channelId?: string; resourceId?: string }>)
          : {}
      const stoppedIds = new Set<string>()
      for (const ch of Object.values(channelsMap)) {
        if (ch?.channelId && ch?.resourceId) {
          stoppedIds.add(ch.channelId)
          await googleAdapter.stopWatchChannel(legacyCtx, ch.channelId, ch.resourceId)
        }
      }
      if (
        legacyUser?.google_channel_id &&
        legacyUser?.google_resource_id &&
        !stoppedIds.has(String(legacyUser.google_channel_id))
      ) {
        await googleAdapter.stopWatchChannel(
          legacyCtx,
          String(legacyUser.google_channel_id),
          String(legacyUser.google_resource_id)
        )
      }

      if (!conn) {
        await googleAdapter.teardown(legacyCtx).catch(() => {})
      }
    }

    await admin
      .from('users')
      .update({
        google_email: null,
        google_name: null,
        google_avatar_url: null,
        is_google_linked: false,
        google_refresh_token: null,
        google_channel_id: null,
        google_resource_id: null,
        google_channel_expiration: null,
        google_channels: {},
        google_sync_token: null,
        google_sync_calendar_id: null,
        google_sync_calendar_name: null,
        google_sync_settings: {},
      })
      .eq('id', userId)

    await admin
      .from('activities')
      .update({
        google_event_id: null,
        google_calendar_id: null,
        google_ical_uid: null,
        google_synced_at: null,
        google_content_hash: null,
      })
      .eq('user_id', userId)
      .not('google_event_id', 'is', null)
  }
}

/**
 * D4 회원 탈퇴 선행 정리:
 * admin.deleteUser() CASCADE 전 연결 초기화 -> teardown -> calendar_connections 선삭제.
 */
export async function teardownAllConnectionsBeforeAccountDelete(
  admin: SupabaseClient,
  userId: string
): Promise<void> {
  const { data: conns, error } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('user_id', userId)

  if (error) {
    if (isMissingRelationError(error)) return
    throw new Error(error.message)
  }

  for (const row of (conns || []) as unknown as ConnectionRow[]) {
    await admin.rpc('sync_reset_connection', { p_conn: row.id })
    try {
      const creds = await loadOrMigrateConnectionCredentials(admin, row)
      const adapter = adapterFor(row.provider)
      const ctx: SyncContext = {
        userId,
        connection: row,
        credentials: creds,
        fence: { owner: row.id, generation: row.generation + 1 },
        deadlineAt: Date.now() + 15_000,
        log: createSyncLogger(row.id, row.provider),
      }
      if (row.provider === 'google' && adapter instanceof GoogleAdapter) {
        const { data: cals } = await admin
          .from('calendar_calendars')
          .select('watch_channel_id, watch_resource_id')
          .eq('connection_id', row.id)
          .not('watch_channel_id', 'is', null)
        for (const c of cals || []) {
          if (c.watch_channel_id && c.watch_resource_id) {
            await adapter.stopWatchChannel(ctx, c.watch_channel_id, c.watch_resource_id)
          }
        }
      }
      await adapter.teardown(ctx).catch(() => {})
    } catch {
      // 인증이 이미 만료된 경우에도 연결 삭제는 진행한다
    }
  }

  // activities BEFORE DELETE 트리거와 CASCADE FK 충돌을 막기 위해 먼저 삭제
  await admin.from('calendar_connections').delete().eq('user_id', userId)
}

export async function getUserSyncEngineInfo(
  admin: SupabaseClient,
  userId: string
): Promise<{
  v2Enabled: boolean
  hasGoogleV2: boolean
  hasAnyActiveV2: boolean
}> {
  if (!isSyncV2Enabled()) {
    return { v2Enabled: false, hasGoogleV2: false, hasAnyActiveV2: false }
  }
  const { data, error } = await admin
    .from('calendar_connections')
    .select('provider, status, engine_version')
    .eq('user_id', userId)

  if (error) {
    if (isMissingRelationError(error)) {
      return { v2Enabled: false, hasGoogleV2: false, hasAnyActiveV2: false }
    }
    throw new Error(error.message)
  }

  let hasGoogleV2 = false
  let hasAnyActiveV2 = false
  for (const row of data || []) {
    if (row.engine_version === 2 && row.status === 'active') {
      if (row.provider !== 'naver_caldav' || isNaverCalDavEnabledForUser(userId)) {
        hasAnyActiveV2 = true
      }
      if (row.provider === 'google') {
        hasGoogleV2 = true
      }
    }
  }
  return { v2Enabled: true, hasGoogleV2, hasAnyActiveV2 }
}

export async function previewRouteMigrationForConnection(
  admin: SupabaseClient,
  userId: string,
  connectionId: string,
  categoryId: string,
  oldCalendarKey: string,
  newCalendarKey: string
): Promise<{ count: number; activityIds: string[]; oldName: string; newName: string }> {
  const [connRes, calRes] = await Promise.all([
    admin
      .from('calendar_connections')
      .select('settings')
      .eq('id', connectionId)
      .eq('user_id', userId)
      .maybeSingle(),
    admin
      .from('calendar_calendars')
      .select('remote_key, display_name, sync_role, is_default_write, is_writable, supports_vevent, sync_token, ctag, full_resync_required')
      .eq('connection_id', connectionId)
      .is('removed_at', null),
  ])

  const calNameMap = new Map<string, string>()
  const calCursors: CalendarCursorState[] = []
  for (const c of calRes.data || []) {
    calNameMap.set(canonicalizeCalDavHref(c.remote_key), c.display_name || c.remote_key)
    calNameMap.set(c.remote_key, c.display_name || c.remote_key)
    // R1: 라우트 저장 시 대상 캘린더가 write로 승격되므로 미리보기도 승격된 상태로 계산한다
    const willPromote =
      c.remote_key === newCalendarKey && c.is_writable && c.supports_vevent !== false
    calCursors.push({
      remoteKey: c.remote_key,
      syncRole: willPromote ? 'write' : (c.sync_role as CalendarCursorState['syncRole']),
      isDefaultWrite: c.is_default_write,
      isWritable: c.is_writable,
      syncToken: c.sync_token,
      ctag: c.ctag,
      fullResyncRequired: c.full_resync_required,
    })
  }

  const baseSettings = ((connRes.data as { settings?: ConnectionSettings } | null)?.settings || {}) as ConnectionSettings
  const baseRoutes = baseSettings.routes || []

  // 같은 캘린더로 배정된 다른 카테고리 일정 중 아직 그 캘린더에 없는 것(꺼져 있던 캘린더에 묶여 있던
  // 예전 라우트 등)도 함께 센다. 이미 그 캘린더에 있는 일정은 아래 필터에서 빠지므로 중복 이동은 없다.
  const categoryIdsToScan = [
    categoryId,
    ...(newCalendarKey === '__UNASSIGNED__'
      ? []
      : baseRoutes
          .filter((r) => r.calendarKey === newCalendarKey && r.categoryId !== categoryId)
          .map((r) => r.categoryId)),
  ]

  const actRes = await admin
    .from('activity_category_map')
    .select('activity_id, activities!inner(id, user_id, parent_activity_id, deleted_at, type)')
    .in('category_id', [...new Set(categoryIdsToScan)])

  const candidateSet = new Set<string>()
  const candidateIds: string[] = []
  for (const row of (actRes.data || []) as Array<Record<string, unknown>>) {
    const act = row.activities as {
      id: string
      user_id: string
      parent_activity_id: string | null
      deleted_at: string | null
      type: string | null
    } | null
    if (!act || act.user_id !== userId || act.parent_activity_id || act.deleted_at) continue
    if (act.type && act.type !== 'EVENT') continue
    if (candidateSet.has(act.id)) continue
    candidateSet.add(act.id)
    candidateIds.push(act.id)
  }

  if (candidateIds.length === 0) {
    return {
      count: 0,
      activityIds: [],
      oldName: calNameMap.get(oldCalendarKey) || oldCalendarKey,
      newName: calNameMap.get(newCalendarKey) || newCalendarKey,
    }
  }

  // 이미 새 캘린더에 있거나 detached/readOnly인 링크 제외 + R7 다중 카테고리 우선순위 고려
  const [linksRes, allCatsRes] = await Promise.all([
    admin
      .from('calendar_event_links')
      .select('activity_id, remote_calendar_key, read_only, sync_state')
      .eq('connection_id', connectionId)
      .in('activity_id', candidateIds),
    admin
      .from('activity_category_map')
      .select('activity_id, category_id')
      .in('activity_id', candidateIds),
  ])

  const catIdsByActivity = new Map<string, string[]>()
  for (const row of allCatsRes.data || []) {
    const list = catIdsByActivity.get(row.activity_id) ?? []
    list.push(row.category_id)
    catIdsByActivity.set(row.activity_id, list)
  }

  const nextRoutes: SyncRoute[] = newCalendarKey === '__UNASSIGNED__'
    ? baseRoutes.filter((r) => r.categoryId !== categoryId)
    : (() => {
        const exists = baseRoutes.some((r) => r.categoryId === categoryId)
        return exists
          ? baseRoutes.map((r) => (r.categoryId === categoryId ? { ...r, calendarKey: newCalendarKey } : r))
          : [...baseRoutes, { categoryId, calendarKey: newCalendarKey, privacy: 'default' }]
      })()
  const nextSettings: ConnectionSettings = { ...baseSettings, routes: nextRoutes }

  const linkMap = new Map((linksRes.data || []).map((l) => [l.activity_id, l]))
  const movableIds = candidateIds.filter((id) => {
    const l = linkMap.get(id)
    if (l && (l.read_only || l.sync_state === 'detached')) return false
    const actCats = catIdsByActivity.get(id) ?? [categoryId]
    // R7: 다중 카테고리 우선순위에 따라 새 라우팅으로 실제로 이동하는 항목만 계산
    const projectedTarget = pickDestinationForActivity(
      actCats,
      calCursors,
      newCalendarKey === '__UNASSIGNED__' ? null : l?.remote_calendar_key,
      nextSettings
    )
    if (!projectedTarget) return false
    const currentKey = l?.remote_calendar_key || oldCalendarKey
    if (l && currentKey === projectedTarget.calendarKey) return false
    return projectedTarget.calendarKey !== oldCalendarKey || !l
  })

  const defaultWrite = calCursors.find((c) => c.isDefaultWrite)?.remoteKey || oldCalendarKey
  const resolvedNewName =
    newCalendarKey === '__UNASSIGNED__'
      ? `${calNameMap.get(defaultWrite) || '기본 캘린더'} (기본)`
      : calNameMap.get(newCalendarKey) || newCalendarKey

  return {
    count: movableIds.length,
    activityIds: movableIds,
    oldName: calNameMap.get(oldCalendarKey) || oldCalendarKey,
    newName: resolvedNewName,
  }
}
