'use server'

import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import pLimit from 'p-limit'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { getRequestAuthUser } from '@/lib/supabase/auth'
import { syncConnectionCalendarRegistry, writeSyncHistoryEntries } from '@/lib/sync/hub'
import { diffNewRouteAssignments, planRouteTargetPromotions } from '@/lib/sync/hubCore'
import { CalDavClient } from '@/lib/caldav/client'
import { discoverNaverCalendars } from '@/lib/caldav/discovery'
import { NaverCalDavAdapter } from '@/lib/caldav/adapter'
import {
  clearSyncedActivitiesFromGoogle,
  createGoogleCalendar,
  deleteActivityFromGoogle,
  deleteGoogleCalendar,
  reconcileGoogleDuplicates,
  syncActivityToGoogle,
  updateGoogleCalendarMeta,
} from '@/lib/google-calendar'
import {
  getJobSoftDeadlineMs,
  getNaverCalDavMode,
  isMissingRelationError,
  isNaverCalDavEnabledForUser,
  isSyncV2Enabled,
} from '@/lib/sync/flags'
import { GoogleAdapter } from '@/lib/sync/google/adapter'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import { hasActivitiesLocationColumn, hasPresentationHashColumn } from '@/lib/sync/schemaCompat'
import { loadOrMigrateConnectionCredentials } from '@/lib/sync/secrets'
import {
  todayKstMidnightIso,
  type ConflictStrategy,
  type ConnectionCapabilities,
  type ConnectionRow,
  type ConnectionSettings,
  type ConnectionStatus,
  type LinkSyncState,
  type ProviderId,
  type SyncContext,
  type SyncDirection,
  type SyncRole,
  type SyncRoute,
} from '@/lib/sync/types'
import {
  disconnectV2Connection,
  ensureGoogleWatchChannelsForConnection,
  kickUserConnections,
  previewRouteMigrationForConnection,
  runConnectionSync,
} from '@/lib/sync/worker'

export type SyncMode = 'none' | 'google_only' | 'naver_direct' | 'both'

export interface IntegrationCalendarDTO {
  id: string
  connectionId: string
  remoteKey: string
  displayName: string
  color: string | null
  isWritable: boolean
  supportsVevent: boolean
  isPrimary: boolean
  mirrorSuspect: boolean
  syncRole: SyncRole
  isDefaultWrite: boolean
  lastSyncedAt: string | null
  removedAt: string | null
  /** R20: 최근 7일 안에 원격에서 새로 감지됐고 아직 동기화가 꺼진 캘린더 */
  detectedRecently: boolean
}

/** R20: "새로 감지됨" 표시 기간 */
const DETECTED_RECENTLY_MS = 7 * 24 * 60 * 60 * 1000

export interface IntegrationConnectionDTO {
  id: string
  provider: ProviderId
  status: ConnectionStatus
  engineVersion: 1 | 2
  accountDisplay: string | null
  settings: ConnectionSettings
  capabilities: ConnectionCapabilities
  lastPullAt: string | null
  lastPushAt: string | null
  lastError: string | null
  consecutiveFailures: number
  calendars: IntegrationCalendarDTO[]
  errorCount: number
  pendingOutboxCount: number
}

export interface IntegrationsHubState {
  syncV2Enabled: boolean
  naverFeatureMode: 'off' | 'beta' | 'on'
  naverEnabledForUser: boolean
  isGooglePrimaryLogin: boolean
  locationSupported: boolean
  presentationColorSupported: boolean
  syncMode: SyncMode
  mirrorGatePending: boolean
  mirrorGateTrigger: 'google_then_naver' | 'naver_then_google' | null
  connections: IntegrationConnectionDTO[]
  hasAnyActiveConnection: boolean
  legacyGoogle: {
    isLinked: boolean
    hasToken: boolean
    hasChannel: boolean
    email: string | null
    name: string | null
    avatarUrl: string | null
    writeCalendarId: string | null
    writeCalendarName: string | null
    settings: Record<string, unknown>
  }
}

export interface ActivitySyncLinkDTO {
  connectionId: string
  provider: ProviderId
  accountDisplay: string | null
  connectionStatus: ConnectionStatus
  calendarKey: string | null
  calendarName: string
  syncState: LinkSyncState | 'unlinked'
  outboxPending: boolean
  readOnly: boolean
  isOrigin: boolean
  lastSyncedAt: string | null
  lastError: string | null
  remoteEventId: string | null
}

function normalizeMirrorGate(connections: IntegrationConnectionDTO[]): {
  pending: boolean
  trigger: 'google_then_naver' | 'naver_then_google' | null
} {
  for (const c of connections) {
    if (c.status === 'active' && c.settings?.mirrorGate?.status === 'pending') {
      return {
        pending: true,
        trigger: c.settings.mirrorGate.trigger || null,
      }
    }
  }
  return { pending: false, trigger: null }
}

function computeSyncMode(connections: IntegrationConnectionDTO[], legacyActive: boolean): SyncMode {
  const gActive =
    connections.some((c) => c.provider === 'google' && c.status !== 'paused') || legacyActive
  const nActive = connections.some((c) => c.provider === 'naver_caldav' && c.status !== 'paused')
  if (gActive && nActive) return 'both'
  if (nActive) return 'naver_direct'
  if (gActive) return 'google_only'
  return 'none'
}

export async function getIntegrationsHubStateAction(): Promise<IntegrationsHubState | null> {
  // R7(I-8): 일시적 인증 실패를 null(=미연결)로 돌려주면 화면이 "연결되지 않았습니다"로 바뀐다.
  // 요청 단위 로컬 검증(getClaims)을 쓰고, 실패는 예외로 올려 클라이언트가 직전 상태를 유지하게 한다.
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('Not authenticated')

  const admin = createAdminClient()
  const syncV2 = isSyncV2Enabled()
  const naverMode = getNaverCalDavMode()
  const naverEnabledForUser = syncV2 && isNaverCalDavEnabledForUser(user.id)
  const isGooglePrimaryLogin = Boolean(
    user.appMetadata?.provider === 'google' ||
      user.appMetadata?.providers?.includes('google')
  )

  const { data: uRow } = await admin
    .from('users')
    .select(
      'is_google_linked, google_email, google_name, google_avatar_url, google_sync_calendar_id, google_sync_calendar_name, google_sync_settings, google_refresh_token, google_channel_id, google_channels'
    )
    .eq('id', user.id)
    .maybeSingle()

  const channelsObj =
    uRow?.google_channels && typeof uRow.google_channels === 'object'
      ? (uRow.google_channels as Record<string, unknown>)
      : {}
  const legacyGoogle = {
    isLinked: Boolean(uRow?.is_google_linked),
    hasToken: Boolean(uRow?.google_refresh_token),
    hasChannel: Boolean(uRow?.google_channel_id) || Object.keys(channelsObj).length > 0,
    email: uRow?.google_email ?? null,
    name: uRow?.google_name ?? null,
    avatarUrl: uRow?.google_avatar_url ?? null,
    writeCalendarId: uRow?.google_sync_calendar_id ?? null,
    writeCalendarName: uRow?.google_sync_calendar_name ?? null,
    settings: ((uRow?.google_sync_settings as Record<string, unknown> | null) || {}) as Record<
      string,
      unknown
    >,
  }

  let connections: IntegrationConnectionDTO[] = []

  if (syncV2) {
    const { data: connRows, error: connErr } = await admin
      .from('calendar_connections')
      .select(
        'id, provider, status, engine_version, account_display, settings, capabilities, last_pull_at, last_push_at, last_error, consecutive_failures'
      )
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })

    if (connErr) {
      if (!isMissingRelationError(connErr)) {
        throw new Error(connErr.message)
      }
    } else if (connRows && connRows.length > 0) {
      const connIds = connRows.map((c) => c.id)
      const [calsRes, errLinksRes, pendingOutboxRes] = await Promise.all([
        admin
          .from('calendar_calendars')
          .select('*')
          .in('connection_id', connIds)
          .order('is_primary', { ascending: false })
          .order('display_name', { ascending: true }),
        admin
          .from('calendar_event_links')
          .select('connection_id, activities!inner(id)')
          .in('connection_id', connIds)
          .eq('read_only', false)
          .in('sync_state', ['error', 'conflict'])
          .is('activities.deleted_at', null)
          .is('activities.parent_activity_id', null),
        admin
          .from('calendar_sync_outbox')
          .select('connection_id')
          .in('connection_id', connIds)
          .in('status', ['PENDING', 'RUNNING']),
      ])

      const calMap = new Map<string, IntegrationCalendarDTO[]>()
      for (const c of calsRes.data || []) {
        const list = calMap.get(c.connection_id) ?? []
        list.push({
          id: c.id,
          connectionId: c.connection_id,
          remoteKey: c.remote_key,
          displayName: c.display_name || c.remote_key,
          color: c.color ?? null,
          isWritable: Boolean(c.is_writable),
          supportsVevent: Boolean(c.supports_vevent),
          isPrimary: Boolean(c.is_primary),
          mirrorSuspect: Boolean(c.mirror_suspect),
          syncRole: c.sync_role as SyncRole,
          isDefaultWrite: Boolean(c.is_default_write),
          lastSyncedAt: c.last_synced_at ?? null,
          removedAt: c.removed_at ?? null,
          detectedRecently: Boolean(
            !c.removed_at &&
              c.sync_role !== 'write' &&
              c.created_at &&
              Date.now() - Date.parse(c.created_at) < DETECTED_RECENTLY_MS
          ),
        })
        calMap.set(c.connection_id, list)
      }

      const errCountMap = new Map<string, number>()
      for (const l of errLinksRes.data || []) {
        errCountMap.set(l.connection_id, (errCountMap.get(l.connection_id) ?? 0) + 1)
      }

      const pendingCountMap = new Map<string, number>()
      for (const o of pendingOutboxRes.data || []) {
        pendingCountMap.set(o.connection_id, (pendingCountMap.get(o.connection_id) ?? 0) + 1)
      }

      connections = connRows
        .filter((c) => c.provider !== 'naver_caldav' || naverEnabledForUser)
        .map((c) => ({
          id: c.id,
          provider: c.provider as ProviderId,
          status: c.status as ConnectionStatus,
          engineVersion: c.engine_version as 1 | 2,
          accountDisplay: c.account_display ?? null,
          settings: (c.settings as ConnectionSettings | null) || {},
          capabilities: (c.capabilities as ConnectionCapabilities | null) || {},
          lastPullAt: c.last_pull_at ?? null,
          lastPushAt: c.last_push_at ?? null,
          lastError: c.last_error ?? null,
          consecutiveFailures: c.consecutive_failures ?? 0,
          calendars: calMap.get(c.id) ?? [],
          errorCount: errCountMap.get(c.id) ?? 0,
          pendingOutboxCount: pendingCountMap.get(c.id) ?? 0,
        }))
    }
  }

  const legacyActive = legacyGoogle.isLinked && legacyGoogle.hasToken && (legacyGoogle.hasChannel || Boolean(legacyGoogle.writeCalendarName))
  const gate = normalizeMirrorGate(connections)
  const syncMode = computeSyncMode(connections, legacyActive)
  const [locationSupported, presentationColorSupported] = await Promise.all([
    hasActivitiesLocationColumn(admin),
    hasPresentationHashColumn(admin),
  ])

  return {
    syncV2Enabled: syncV2,
    naverFeatureMode: naverMode,
    naverEnabledForUser,
    isGooglePrimaryLogin,
    locationSupported,
    presentationColorSupported,
    syncMode,
    mirrorGatePending: gate.pending,
    mirrorGateTrigger: gate.trigger,
    connections,
    hasAnyActiveConnection: syncMode !== 'none',
    legacyGoogle,
  }
}

export async function getActivitySyncLinksAction(
  rawActivityId: string
): Promise<ActivitySyncLinkDTO[]> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return []

  const rootId = parseMasterActivityId(rawActivityId)
  const admin = createAdminClient()

  // 자식 행이면 실제 마스터 ID 확보
  const { data: actRow } = await admin
    .from('activities')
    .select('id, parent_activity_id, google_event_id, google_calendar_id, google_synced_at')
    .eq('id', rootId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!actRow) return []
  const masterId = actRow.parent_activity_id || actRow.id

  if (isSyncV2Enabled()) {
    const [connsRes, linksRes, outboxRes, calsRes] = await Promise.all([
      admin
        .from('calendar_connections')
        .select('id, provider, status, account_display, engine_version')
        .eq('user_id', user.id),
      admin
        .from('calendar_event_links')
        .select('*')
        .eq('user_id', user.id)
        .eq('activity_id', masterId),
      admin
        .from('calendar_sync_outbox')
        .select('connection_id, status')
        .eq('user_id', user.id)
        .eq('activity_id', masterId)
        .in('status', ['PENDING', 'RUNNING']),
      admin
        .from('calendar_calendars')
        .select('connection_id, remote_key, display_name, is_default_write')
        .eq('user_id', user.id)
        .is('removed_at', null),
    ])

    if (!connsRes.error && connsRes.data && connsRes.data.length > 0) {
      const linkByConn = new Map((linksRes.data || []).map((l) => [l.connection_id, l]))
      const pendingSet = new Set((outboxRes.data || []).map((o) => o.connection_id))
      const calNameMap = new Map<string, string>()
      const defaultCalMap = new Map<string, string>()
      for (const c of calsRes.data || []) {
        calNameMap.set(`${c.connection_id}:${c.remote_key}`, c.display_name || c.remote_key)
        if (c.is_default_write) {
          defaultCalMap.set(c.connection_id, c.display_name || c.remote_key)
        }
      }

      return connsRes.data
        .filter((c) => c.provider !== 'naver_caldav' || isNaverCalDavEnabledForUser(user.id))
        .map((c) => {
          const link = linkByConn.get(c.id)
          const calKey = link?.remote_calendar_key ?? null
          const calName = calKey
            ? calNameMap.get(`${c.id}:${calKey}`) || calKey
            : defaultCalMap.get(c.id) || (c.provider === 'google' ? 'Google 기본 캘린더' : '네이버 캘린더')
          return {
            connectionId: c.id,
            provider: c.provider as ProviderId,
            accountDisplay: c.account_display ?? null,
            connectionStatus: c.status as ConnectionStatus,
            calendarKey: calKey,
            calendarName: calName,
            syncState: (link?.sync_state as LinkSyncState) || 'unlinked',
            outboxPending: pendingSet.has(c.id),
            readOnly: Boolean(link?.read_only),
            isOrigin: Boolean(link?.is_origin),
            lastSyncedAt: link?.updated_at ?? link?.legacy_synced_at ?? null,
            lastError: link?.last_error ?? null,
            remoteEventId: link?.remote_event_id ?? null,
          }
        })
    }
  }

  // Legacy v1 호환 1행 반환
  const { data: uRow } = await admin
    .from('users')
    .select('is_google_linked, google_email, google_sync_calendar_name, google_refresh_token')
    .eq('id', user.id)
    .maybeSingle()

  if (!uRow?.is_google_linked) return []
  return [
    {
      connectionId: 'legacy-google',
      provider: 'google',
      accountDisplay: uRow.google_email ?? null,
      connectionStatus: uRow.google_refresh_token ? 'active' : 'needs_reauth',
      calendarKey: actRow.google_calendar_id ?? null,
      calendarName: uRow.google_sync_calendar_name || 'Google 기본 캘린더',
      syncState: actRow.google_event_id ? 'synced' : 'unlinked',
      outboxPending: false,
      readOnly: false,
      isOrigin: false,
      lastSyncedAt: actRow.google_synced_at ?? null,
      lastError: null,
      remoteEventId: actRow.google_event_id ?? null,
    },
  ]
}

export async function forceSyncActivityV2Action(
  rawActivityId: string,
  connectionId?: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: '로그인이 필요합니다.' }

  const admin = createAdminClient()
  const parsedId = parseMasterActivityId(rawActivityId)
  const { data: act } = await admin
    .from('activities')
    .select('*, activity_category_map(categories(id, name, hex_color))')
    .eq('id', parsedId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!act) return { ok: false, error: '일정을 찾을 수 없습니다.' }
  const masterId = act.parent_activity_id || act.id

  if (isSyncV2Enabled() && connectionId && connectionId !== 'legacy-google') {
    const { data: conn } = await admin
      .from('calendar_connections')
      .select('id, engine_version, status')
      .eq('id', connectionId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (!conn) return { ok: false, error: '연결 정보를 찾을 수 없습니다.' }
    if (conn.engine_version === 2) {
      const { data: linkRow } = await admin
        .from('calendar_event_links')
        .select('read_only, remote_calendar_key')
        .eq('connection_id', connectionId)
        .eq('activity_id', masterId)
        .maybeSingle()

      let isCalendarReadOnly = false
      if (linkRow?.remote_calendar_key) {
        const { data: calRow } = await admin
          .from('calendar_calendars')
          .select('is_writable, sync_role')
          .eq('connection_id', connectionId)
          .eq('remote_key', linkRow.remote_calendar_key)
          .maybeSingle()
        isCalendarReadOnly = Boolean(calRow && (!calRow.is_writable || calRow.sync_role === 'import'))
      }

      if (linkRow?.read_only || isCalendarReadOnly) {
        return { ok: false, error: '읽기 전용 일정은 외부 캘린더로 다시 보낼 수 없습니다.' }
      }

      const { error: enqErr } = await admin.rpc('sync_enqueue_outbox_items', {
        p_conn: connectionId,
        p_activity_ids: [masterId],
        p_op: 'UPSERT',
        p_force: true,
      })
      if (enqErr) throw new Error(enqErr.message)
      await runConnectionSync(connectionId, 'refresh')
      revalidatePath('/')
      return { ok: true }
    }
  }

  // v1 또는 미지정 폴백
  const masterAct =
    masterId === act.id
      ? act
      : (
          await admin
            .from('activities')
            .select('*, activity_category_map(categories(id, name, hex_color))')
            .eq('id', masterId)
            .maybeSingle()
        ).data || act

  const cats = (masterAct.activity_category_map || [])
    .map((m: { categories?: unknown }) => m.categories)
    .filter(Boolean)

  await syncActivityToGoogle(user.id, masterAct, cats, { force: true })
  if (isSyncV2Enabled() && !connectionId) {
    await kickUserConnections(user.id, 'refresh')
  }
  revalidatePath('/')
  return { ok: true }
}

export async function detachActivityLinkAction(connectionId: string, rawActivityId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.' )

  const masterId = parseMasterActivityId(rawActivityId)
  const admin = createAdminClient()

  if (connectionId === 'legacy-google') {
    await admin
      .from('activities')
      .update({ google_event_id: null, google_calendar_id: null, google_ical_uid: null })
      .eq('id', masterId)
      .eq('user_id', user.id)
    revalidatePath('/')
    return { ok: true }
  }

  await admin
    .from('calendar_event_links')
    .update({ sync_state: 'detached', last_error: null })
    .eq('connection_id', connectionId)
    .eq('activity_id', masterId)
    .eq('user_id', user.id)

  await admin
    .from('calendar_sync_outbox')
    .update({ status: 'CANCELLED', locked_by: null, locked_at: null })
    .eq('connection_id', connectionId)
    .eq('activity_id', masterId)
    .eq('status', 'PENDING')

  revalidatePath('/')
  return { ok: true }
}

export async function reattachActivityLinkAction(connectionId: string, rawActivityId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const masterId = parseMasterActivityId(rawActivityId)
  const admin = createAdminClient()

  const { data: connOwner } = await admin
    .from('calendar_connections')
    .select('id')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!connOwner) throw new Error('연결 권한이 없습니다.')

  await admin
    .from('calendar_event_links')
    .update({ sync_state: 'pending', last_error: null, last_error_at: null })
    .eq('connection_id', connectionId)
    .eq('activity_id', masterId)
    .eq('user_id', user.id)

  const { error: enqErr } = await admin.rpc('sync_enqueue_outbox_items', {
    p_conn: connectionId,
    p_activity_ids: [masterId],
    p_op: 'UPSERT',
    p_force: true,
  })
  if (enqErr) throw new Error(enqErr.message)

  after(async () => {
    await runConnectionSync(connectionId, 'write').catch(() => {})
  })

  revalidatePath('/')
  return { ok: true }
}

/**
 * R1(I-5): 라우트가 가리키는 쓰기 가능 캘린더를 `sync_role='write'`로 승격한다.
 * 승격된 캘린더는 `full_resync_required=true`로 두어 다음 pull에서 처음부터 읽고(기존 일정 링크·매칭),
 * 이전 역할은 이력 metadata.prevRole에 남긴다. 쓸 수 없거나 사라진 대상은 건드리지 않는다.
 */
async function promoteRouteTargetCalendars(
  admin: ReturnType<typeof createAdminClient>,
  connection: { id: string; user_id: string; provider: ProviderId },
  routes: SyncRoute[]
): Promise<string[]> {
  if (routes.length === 0) return []
  const { data: cals, error } = await admin
    .from('calendar_calendars')
    .select('id, remote_key, display_name, sync_role, is_writable, supports_vevent, removed_at')
    .eq('connection_id', connection.id)
  if (error) throw new Error(`캘린더 목록 조회 실패: ${error.message}`)

  const rows = cals || []
  const { promote } = planRouteTargetPromotions(
    routes,
    rows.map((c) => ({
      remoteKey: c.remote_key,
      syncRole: c.sync_role as SyncRole,
      isWritable: Boolean(c.is_writable),
      supportsVevent: c.supports_vevent !== false,
      removed: Boolean(c.removed_at),
    }))
  )
  if (promote.length === 0) return []

  const byKey = new Map(rows.map((c) => [c.remote_key, c]))
  for (const key of promote) {
    const row = byKey.get(key)
    if (!row) continue
    const { error: updErr } = await admin
      .from('calendar_calendars')
      .update({ sync_role: 'write', full_resync_required: true })
      .eq('id', row.id)
      .eq('connection_id', connection.id)
    if (updErr) throw new Error(`캘린더 동기화 활성화 실패: ${updErr.message}`)
  }

  await writeSyncHistoryEntries(
    admin,
    connection,
    promote.map((key) => {
      const row = byKey.get(key)
      return {
        action: 'UPDATED' as const,
        status: 'SUCCESS' as const,
        calendarId: key,
        calendarName: row?.display_name ?? null,
        errorMessage: null,
        metadata: { kind: 'route_target_promoted', prevRole: row?.sync_role ?? null },
      }
    })
  )

  return promote
}

export async function updateConnectionSettingsV2Action(
  connectionId: string,
  patch: {
    direction?: SyncDirection
    conflictStrategy?: ConflictStrategy
    routes?: SyncRoute[]
    syncRange?: 'from_now' | 'all' | 'window'
    propagateImportedReadOnly?: boolean
    eventColorMode?: 'off' | 'category_and_activity'
    colorMapping?: Record<string, string>
    calendarOrderKeys?: string[]
    triggerColorPush?: boolean
    calendarRoles?: Record<string, { syncRole?: SyncRole; isDefaultWrite?: boolean }>
  }
) {
  // R10: 요청 단위 로컬 인증(getClaims)으로 네트워크 왕복을 줄인다
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: conn, error: connErr } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .single()

  if (connErr || !conn) throw new Error('동기화 연결을 찾을 수 없습니다.')

  const curSettings = (conn.settings as ConnectionSettings | null) || {}
  const nextSettings: ConnectionSettings = {
    ...curSettings,
    ...(patch.direction !== undefined ? { direction: patch.direction } : {}),
    ...(patch.conflictStrategy !== undefined ? { conflictStrategy: patch.conflictStrategy } : {}),
    ...(patch.routes !== undefined ? { routes: patch.routes } : {}),
    ...(patch.syncRange !== undefined ? { syncRange: patch.syncRange } : {}),
    ...(patch.propagateImportedReadOnly !== undefined
      ? { propagateImportedReadOnly: patch.propagateImportedReadOnly }
      : {}),
    ...(patch.eventColorMode !== undefined ? { eventColorMode: patch.eventColorMode } : {}),
    ...(patch.colorMapping !== undefined ? { colorMapping: patch.colorMapping } : {}),
    ...(patch.calendarOrderKeys !== undefined ? { calendarOrderKeys: patch.calendarOrderKeys } : {}),
  }

  const { error: saveErr } = await admin
    .from('calendar_connections')
    .update({ settings: nextSettings })
    .eq('id', connectionId)
    .eq('user_id', user.id)
  if (saveErr) throw new Error(`동기화 설정 저장 실패: ${saveErr.message}`)

  // R1: 이번 저장에서 새로 배정된 라우트의 대상만 켠다(예전 라우트는 R2 "켜고 일정 옮기기"로 처리)
  const promotedCalendarKeys =
    patch.routes !== undefined
      ? await promoteRouteTargetCalendars(
          admin,
          { id: connectionId, user_id: user.id, provider: conn.provider as ProviderId },
          diffNewRouteAssignments(curSettings.routes || [], patch.routes)
        )
      : []
  const activatedCalendarKeys = new Set<string>(promotedCalendarKeys)

  if (patch.calendarRoles) {
    const { data: cals } = await admin
      .from('calendar_calendars')
      .select('id, remote_key, is_writable, sync_role, is_default_write')
      .eq('connection_id', connectionId)

    let chosenDefaultKey: string | null = null
    for (const [k, v] of Object.entries(patch.calendarRoles)) {
      if (v.isDefaultWrite) chosenDefaultKey = k
    }

    for (const cal of cals || []) {
      const upd = patch.calendarRoles[cal.remote_key]
      if (!upd && chosenDefaultKey === null) continue
      let nextRole = upd?.syncRole ?? (cal.sync_role as SyncRole)
      if (!cal.is_writable && nextRole === 'write') nextRole = 'import'
      const nextDefault =
        chosenDefaultKey !== null
          ? cal.remote_key === chosenDefaultKey && cal.is_writable
          : cal.is_default_write
      if (nextDefault) nextRole = 'write'

      await admin
        .from('calendar_calendars')
        .update({
          sync_role: nextRole,
          is_default_write: nextDefault,
          ...(nextRole !== cal.sync_role && nextRole !== 'ignore' ? { full_resync_required: true } : {}),
        })
        .eq('id', cal.id)
      if (nextRole !== cal.sync_role) {
        const nowIso = new Date().toISOString()
        if (nextRole === 'import') {
          await admin
            .from('calendar_event_links')
            .update({ read_only: true, updated_at: nowIso })
            .eq('connection_id', connectionId)
            .eq('remote_calendar_key', cal.remote_key)
          await admin
            .from('calendar_event_links')
            .update({ sync_state: 'synced', last_error: null, last_error_at: null, updated_at: nowIso })
            .eq('connection_id', connectionId)
            .eq('remote_calendar_key', cal.remote_key)
            .eq('sync_state', 'error')

          const { data: importLinks } = await admin
            .from('calendar_event_links')
            .select('activity_id')
            .eq('connection_id', connectionId)
            .eq('remote_calendar_key', cal.remote_key)
          const actIds = (importLinks || []).map((l) => l.activity_id)
          if (actIds.length > 0) {
            await admin
              .from('calendar_sync_outbox')
              .update({ status: 'CANCELLED', locked_by: null, locked_at: null, updated_at: nowIso })
              .eq('connection_id', connectionId)
              .eq('status', 'PENDING')
              .in('activity_id', actIds)
          }
        } else if (nextRole === 'write' && cal.is_writable) {
          await admin
            .from('calendar_event_links')
            .update({ read_only: false, updated_at: nowIso })
            .eq('connection_id', connectionId)
            .eq('remote_calendar_key', cal.remote_key)
            .eq('read_only', true)
            .is('component_hashes->__immutable_remote', null)
        }
      }
      if (nextRole !== cal.sync_role && nextRole !== 'ignore') activatedCalendarKeys.add(cal.remote_key)
    }
  }

  if (patch.triggerColorPush && conn.provider === 'google' && conn.status === 'active') {
    const { data: jobId } = await admin.rpc('sync_enqueue_job', {
      p_conn: connectionId,
      p_kind: 'SEED_PUSH',
      p_force: true,
      p_activity_ids: null,
      p_since: null,
    })
    const deadlineMs = getJobSoftDeadlineMs()
    after(async () => {
      await runConnectionSync(connectionId, 'job', {
        jobId: (jobId as string | null) ?? undefined,
        deadlineMs,
      }).catch(() => {})
    })
  } else if (conn.provider === 'google' && conn.status === 'active') {
    // Google v2면 새로 켠 캘린더의 watch 채널을 먼저 만들고 다시 읽는다
    const activatedKeys = [...activatedCalendarKeys]
    after(async () => {
      await ensureWatchForActivatedGoogleCalendars(admin, connectionId, activatedKeys)
      await runConnectionSync(connectionId, 'refresh').catch(() => {})
    })
  } else if (conn.status === 'active' && activatedCalendarKeys.size > 0) {
    // Naver: 새로 켜진 캘린더만 먼저 읽어 기존 일정을 링크한 뒤 대기 중 push를 처리
    const targetCalendarKeys = [...activatedCalendarKeys]
    after(async () => {
      await runConnectionSync(connectionId, 'refresh', { targetCalendarKeys }).catch(() => {})
    })
  }

  return { ok: true, settings: nextSettings, promotedCalendarKeys }
}

export async function refreshConnectionCalendarsAction(connectionId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: connRow } = await admin
    .from('calendar_connections')
    .select('*')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .single()

  if (!connRow) throw new Error('연결 정보를 찾을 수 없습니다.')
  const connection = connRow as unknown as ConnectionRow
  const creds = await loadOrMigrateConnectionCredentials(admin, connection)

  const ctx: SyncContext = {
    userId: user.id,
    connection,
    credentials: creds,
    fence: { owner: connection.id, generation: connection.generation },
    deadlineAt: Date.now() + 25_000,
    log: {
      info: () => {},
      warn: () => {},
      error: () => {},
    },
  }

  const remoteCals =
    connection.provider === 'google'
      ? await new GoogleAdapter().listCalendars(ctx)
      : creds.provider === 'naver_caldav'
        ? (
            await discoverNaverCalendars(
              new CalDavClient({ username: creds.username, password: creds.password }),
              creds.username
            )
          ).calendars.filter((c) => c.supportsVevent)
        : await new NaverCalDavAdapter().listCalendars(ctx)

  // R20: 새 캘린더는 ignore로 등록, 사라진 캘린더는 removed_at만 기록(동기화 워커와 같은 규칙)
  const res = await syncConnectionCalendarRegistry(
    admin,
    { id: connectionId, user_id: user.id, provider: connection.provider },
    remoteCals
  )

  revalidatePath('/')
  return { ok: true, count: remoteCals.length, added: res.added.length, removed: res.removed.length }
}

export async function previewRouteMigrationAction(
  connectionId: string,
  categoryId: string,
  oldCalendarKey: string,
  newCalendarKey: string
) {
  // R10: 요청 단위 로컬 인증(getClaims)으로 네트워크 왕복을 줄인다
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  return await previewRouteMigrationForConnection(
    admin,
    user.id,
    connectionId,
    categoryId,
    oldCalendarKey,
    newCalendarKey
  )
}

/**
 * Google: 새로 켠 캘린더의 웹훅(watch) 채널을 바로 만든다. 없으면 다음 포커스 킥·일 1회 크론까지
 * 그 캘린더의 변경 알림이 오지 않는다. 실패해도 동기화는 계속하고 다음 킥·크론에서 다시 보장한다.
 */
async function ensureWatchForActivatedGoogleCalendars(
  admin: ReturnType<typeof createAdminClient>,
  connectionId: string,
  calendarKeys: string[]
): Promise<void> {
  if (calendarKeys.length === 0) return
  try {
    const { data: row } = await admin
      .from('calendar_connections')
      .select('*')
      .eq('id', connectionId)
      .maybeSingle()
    if (!row || row.provider !== 'google' || row.status !== 'active') return
    const connection = row as unknown as ConnectionRow
    const creds = await loadOrMigrateConnectionCredentials(admin, connection)
    await ensureGoogleWatchChannelsForConnection(admin, connection, creds, { calendarKeys })
  } catch {
    // 다음 킥·크론에서 다시 보장
  }
}

/** R8: 이 건수 이하면 잡을 만들지 않고 Outbox에 바로 적재해 응답 후 실행한다(Google·Naver 공통). */
const ROUTE_MOVE_INLINE_LIMIT = 10

/**
 * 이동 대상 활동을 Outbox(소량) 또는 ROUTE_MIGRATE 잡(대량)으로 넘기고 응답 뒤 워커를 깨운다.
 * 서버 액션이 원격 왕복을 기다리지 않으므로 다음 드래그 저장이 줄 서지 않는다.
 */
async function enqueueRouteMove(
  admin: ReturnType<typeof createAdminClient>,
  connectionId: string,
  activityIds: string[],
  activatedCalendarKeys: string[]
): Promise<{ handedOffToJob: boolean; jobId: string | null }> {
  if (activityIds.length > ROUTE_MOVE_INLINE_LIMIT) {
    const { data: jobId, error: jobErr } = await admin.rpc('sync_enqueue_job', {
      p_conn: connectionId,
      p_kind: 'ROUTE_MIGRATE',
      p_force: true,
      p_activity_ids: activityIds,
      p_since: null,
    })
    if (jobErr) throw new Error(jobErr.message)
    const deadlineMs = getJobSoftDeadlineMs()
    after(async () => {
      await runConnectionSync(connectionId, 'job', {
        jobId: (jobId as string | null) ?? undefined,
        deadlineMs,
      }).catch(() => {})
    })
    return { handedOffToJob: true, jobId: (jobId as string | null) ?? null }
  }

  const { error: enqErr } = await admin.rpc('sync_enqueue_outbox_items', {
    p_conn: connectionId,
    p_activity_ids: activityIds,
    p_op: 'UPSERT',
    p_force: true,
  })
  if (enqErr) throw new Error(enqErr.message)

  after(async () => {
    // 새로 켜진 캘린더가 있으면 먼저 그 캘린더만 읽어(시드) 기존 사본과 링크한 뒤 push한다
    if (activatedCalendarKeys.length > 0) {
      await ensureWatchForActivatedGoogleCalendars(admin, connectionId, activatedCalendarKeys)
      await runConnectionSync(connectionId, 'refresh', {
        targetCalendarKeys: activatedCalendarKeys,
      }).catch(() => {})
    } else {
      await runConnectionSync(connectionId, 'write').catch(() => {})
    }
  })
  return { handedOffToJob: false, jobId: null }
}

export async function applyRouteMigrationAction(
  connectionId: string,
  categoryId: string,
  oldCalendarKey: string,
  newCalendarKey: string,
  applyExisting: boolean,
  nextRoutes: SyncRoute[]
): Promise<{
  ok: boolean
  movedCount: number
  handedOffToJob: boolean
  jobId: string | null
  promotedCalendarKeys: string[]
}> {
  // R10: 요청 단위 로컬 인증(getClaims)으로 네트워크 왕복을 줄인다
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id, provider, status, settings')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .single()

  if (!conn) throw new Error('연결을 찾을 수 없습니다.')

  const curSettings = (conn.settings as ConnectionSettings | null) || {}
  const { error: saveErr } = await admin
    .from('calendar_connections')
    .update({ settings: { ...curSettings, routes: nextRoutes } })
    .eq('id', connectionId)
    .eq('user_id', user.id)
  if (saveErr) throw new Error(`동기화 설정 저장 실패: ${saveErr.message}`)

  // 이동 대상은 승격 전에 계산한다: 대상이 꺼져 있던 캘린더면 그 캘린더에 예전부터 배정된
  // 다른 카테고리 일정까지 함께 옮겨야 하기 때문이다(미리보기가 승격을 가정해 계산).
  const preview = applyExisting
    ? await previewRouteMigrationForConnection(
        admin,
        user.id,
        connectionId,
        categoryId,
        oldCalendarKey,
        newCalendarKey
      )
    : null

  // R1: 드롭한 대상 캘린더만 write로 켠다(다른 캘린더의 예전 라우트는 R2 안내로 처리)
  const promotedCalendarKeys =
    newCalendarKey === '__UNASSIGNED__'
      ? []
      : await promoteRouteTargetCalendars(
          admin,
          { id: connectionId, user_id: user.id, provider: conn.provider as ProviderId },
          [{ categoryId, calendarKey: newCalendarKey }]
        )
  const isActive = conn.status === 'active'

  if (!preview) {
    if (isActive && promotedCalendarKeys.length > 0) {
      after(async () => {
        await ensureWatchForActivatedGoogleCalendars(admin, connectionId, promotedCalendarKeys)
        await runConnectionSync(connectionId, 'refresh', {
          targetCalendarKeys: promotedCalendarKeys,
        }).catch(() => {})
      })
    }
    return { ok: true, movedCount: 0, handedOffToJob: false, jobId: null, promotedCalendarKeys }
  }

  if (preview.activityIds.length === 0) {
    if (isActive && promotedCalendarKeys.length > 0) {
      after(async () => {
        await ensureWatchForActivatedGoogleCalendars(admin, connectionId, promotedCalendarKeys)
        await runConnectionSync(connectionId, 'refresh', {
          targetCalendarKeys: promotedCalendarKeys,
        }).catch(() => {})
      })
    }
    return { ok: true, movedCount: 0, handedOffToJob: false, jobId: null, promotedCalendarKeys }
  }

  const { handedOffToJob, jobId } = await enqueueRouteMove(
    admin,
    connectionId,
    preview.activityIds,
    promotedCalendarKeys
  )
  return {
    ok: true,
    movedCount: preview.activityIds.length,
    handedOffToJob,
    jobId,
    promotedCalendarKeys,
  }
}

/**
 * R10: 카테고리 라우트 변경을 한 번의 왕복으로 처리한다.
 * 대상 검증 → routes 저장 → 새로 배정된 대상 캘린더 활성화(R1) → 옮겨야 할 기존 일정 건수 계산.
 * 실제 이동은 사용자가 고른 뒤 `activateRouteTargetCalendarAction`으로 한다(R11 비차단 안내).
 */
export async function applyRouteChangeV2Action(
  connectionId: string,
  change: { categoryId: string; toCalendarKey: string | null; routes: SyncRoute[] }
): Promise<{
  ok: boolean
  promotedCalendarKeys: string[]
  movableCount: number
}> {
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id, provider, status, settings')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .single()
  if (!conn) throw new Error('연결을 찾을 수 없습니다.')

  if (change.toCalendarKey) {
    const { data: cal } = await admin
      .from('calendar_calendars')
      .select('remote_key, is_writable, supports_vevent, removed_at')
      .eq('connection_id', connectionId)
      .eq('remote_key', change.toCalendarKey)
      .maybeSingle()
    if (!cal || cal.removed_at) {
      throw new Error('캘린더를 찾을 수 없습니다. 캘린더 목록을 새로고침해 주세요.')
    }
    if (!cal.is_writable || cal.supports_vevent === false) {
      throw new Error('쓰기 권한이 없는 캘린더에는 카테고리를 배정할 수 없습니다.')
    }
  }

  const curSettings = (conn.settings as ConnectionSettings | null) || {}
  const { error: saveErr } = await admin
    .from('calendar_connections')
    .update({ settings: { ...curSettings, routes: change.routes } })
    .eq('id', connectionId)
    .eq('user_id', user.id)
  if (saveErr) throw new Error(`동기화 설정 저장 실패: ${saveErr.message}`)

  const promotedCalendarKeys = await promoteRouteTargetCalendars(
    admin,
    { id: connectionId, user_id: user.id, provider: conn.provider as ProviderId },
    diffNewRouteAssignments(curSettings.routes || [], change.routes)
  )

  let movableCount = 0
  if (change.toCalendarKey) {
    const prevKey =
      (curSettings.routes || []).find((r) => r.categoryId === change.categoryId)?.calendarKey || ''
    const preview = await previewRouteMigrationForConnection(
      admin,
      user.id,
      connectionId,
      change.categoryId,
      prevKey,
      change.toCalendarKey
    )
    movableCount = preview.activityIds.length
  }

  if (conn.status === 'active' && promotedCalendarKeys.length > 0) {
    // 새로 켜진 캘린더만 먼저 읽어 기존 사본과 링크한다(Google은 watch 채널도 갱신)
    const targetCalendarKeys = promotedCalendarKeys
    after(async () => {
      await ensureWatchForActivatedGoogleCalendars(admin, connectionId, targetCalendarKeys)
      await runConnectionSync(connectionId, 'refresh', { targetCalendarKeys }).catch(() => {})
    })
  }

  return { ok: true, promotedCalendarKeys, movableCount }
}

/**
 * R2: 라우트가 가리키지만 동기화가 꺼져 있던 캘린더를 켜고, 그 캘린더로 가야 하는 기존 일정을 옮긴다.
 * (R1 이전에 저장된 라우트를 사용자가 한 번에 바로잡는 경로)
 */
export async function activateRouteTargetCalendarAction(
  connectionId: string,
  calendarKey: string
): Promise<{
  ok: boolean
  movedCount: number
  handedOffToJob: boolean
  jobId: string | null
}> {
  const { user } = await getRequestAuthUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: conn } = await admin
    .from('calendar_connections')
    .select('id, provider, status, settings')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .single()
  if (!conn) throw new Error('연결을 찾을 수 없습니다.')

  const settings = (conn.settings as ConnectionSettings | null) || {}
  const routes = (settings.routes || []).filter((r) => r.calendarKey === calendarKey)

  const { data: calRow } = await admin
    .from('calendar_calendars')
    .select('id, remote_key, sync_role, is_writable, supports_vevent, removed_at')
    .eq('connection_id', connectionId)
    .eq('remote_key', calendarKey)
    .maybeSingle()
  if (!calRow || calRow.removed_at) throw new Error('캘린더를 찾을 수 없습니다. 캘린더 목록을 새로고침해 주세요.')
  if (!calRow.is_writable || calRow.supports_vevent === false) {
    throw new Error('쓰기 권한이 없는 캘린더는 동기화 대상으로 켤 수 없습니다.')
  }

  const promotedCalendarKeys =
    calRow.sync_role === 'write'
      ? []
      : await promoteRouteTargetCalendars(
          admin,
          { id: connectionId, user_id: user.id, provider: conn.provider as ProviderId },
          [{ categoryId: routes[0]?.categoryId ?? '', calendarKey }]
        )

  // 미리보기는 대상 캘린더로 배정된 모든 카테고리 일정을 함께 세므로 한 번이면 된다.
  // 기준 키 ''는 "이미 대상 캘린더에 있는 것만 빼고 전부"라는 뜻이다.
  const movable = new Set<string>()
  if (routes.length > 0) {
    const preview = await previewRouteMigrationForConnection(
      admin,
      user.id,
      connectionId,
      routes[0].categoryId,
      '',
      calendarKey
    )
    for (const id of preview.activityIds) movable.add(id)
  }

  if (conn.status !== 'active') {
    return { ok: true, movedCount: 0, handedOffToJob: false, jobId: null }
  }

  if (movable.size === 0) {
    after(async () => {
      await ensureWatchForActivatedGoogleCalendars(admin, connectionId, [calendarKey])
      await runConnectionSync(connectionId, 'refresh', { targetCalendarKeys: [calendarKey] }).catch(
        () => {}
      )
    })
    return { ok: true, movedCount: 0, handedOffToJob: false, jobId: null }
  }

  const { handedOffToJob, jobId } = await enqueueRouteMove(
    admin,
    connectionId,
    [...movable],
    promotedCalendarKeys.length > 0 ? promotedCalendarKeys : [calendarKey]
  )
  return { ok: true, movedCount: movable.size, handedOffToJob, jobId }
}

function mirrorGateSinceForPolicy(policy?: 'from_now' | 'window' | 'all' | 'none'): string | null {
  if (policy === 'window') return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
  if (policy === 'from_now') return todayKstMidnightIso()
  return null
}

export async function confirmMirrorGateAction() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  if (!isSyncV2Enabled()) return { ok: true }
  const admin = createAdminClient()
  const { data: conns, error } = await admin
    .from('calendar_connections')
    .select('id, status, engine_version, settings')
    .eq('user_id', user.id)

  if (error) {
    if (isMissingRelationError(error)) return { ok: true }
    throw new Error(error.message)
  }

  const nowIso = new Date().toISOString()
  const jobsToRun: Array<{ connId: string; jobId?: string }> = []

  for (const c of conns || []) {
    const settings = (c.settings as ConnectionSettings | null) || {}
    const deferredPolicy = settings.mirrorGate?.deferredExportPolicy

    if (settings.mirrorGate?.status === 'pending') {
      await admin
        .from('calendar_connections')
        .update({
          settings: {
            ...settings,
            mirrorGate: {
              status: 'confirmed',
              trigger: settings.mirrorGate.trigger,
              confirmedAt: nowIso,
            },
          },
        })
        .eq('id', c.id)
    }

    if (deferredPolicy && deferredPolicy !== 'none' && c.engine_version === 2 && c.status === 'active') {
      const since = mirrorGateSinceForPolicy(deferredPolicy)
      const { data: enqId } = await admin.rpc('sync_enqueue_job', {
        p_conn: c.id,
        p_kind: 'SEED_PUSH',
        p_force: false,
        p_activity_ids: null,
        p_since: since,
      })
      jobsToRun.push({ connId: c.id, jobId: (enqId as string | null) ?? undefined })
    } else if (c.engine_version === 2 && c.status === 'active') {
      jobsToRun.push({ connId: c.id })
    }
  }

  if (jobsToRun.length > 0) {
    const deadlineMs = getJobSoftDeadlineMs()
    after(async () => {
      for (const item of jobsToRun) {
        await runConnectionSync(item.connId, item.jobId ? 'job' : 'write', {
          jobId: item.jobId,
          deadlineMs,
        }).catch(() => {})
      }
    })
  }

  revalidatePath('/')
  return { ok: true }
}

export async function disconnectProviderAction(provider: ProviderId, deleteRemote = false) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  await disconnectV2Connection(admin, user.id, provider, { deleteRemote })
  revalidatePath('/')
  return { ok: true }
}

/**
 * D2 "모든 일정 삭제" 2갈래 처리:
 * - local_and_disconnect(권장): 원격 일정은 건드리지 않고 연결 해제 + 로컬 DB만 초기화
 * - remote_too: 연결된 외부 캘린더(Google/Naver)의 비-읽기전용 일정도 먼저 삭제 후 초기화
 */
export async function resetAllActivitiesV2Action(
  mode: 'local_and_disconnect' | 'remote_too'
): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: '로그인이 필요합니다.' }

  const admin = createAdminClient()

  try {
    if (mode === 'remote_too') {
      if (isSyncV2Enabled()) {
        const { data: conns, error: connErr } = await admin
          .from('calendar_connections')
          .select('*')
          .eq('user_id', user.id)

        if (!connErr && conns && conns.length > 0) {
          for (const row of conns) {
            const conn = row as unknown as ConnectionRow
            try {
              const creds = await loadOrMigrateConnectionCredentials(admin, conn)
              const adapter =
                conn.provider === 'google' ? new GoogleAdapter() : new NaverCalDavAdapter()
              const ctx: SyncContext = {
                userId: user.id,
                connection: conn,
                credentials: creds,
                fence: { owner: conn.id, generation: conn.generation + 1 },
                deadlineAt: Date.now() + 30_000,
                log: { info: () => {}, warn: () => {}, error: () => {} },
              }

              const { data: links } = await admin
                .from('calendar_event_links')
                .select('activity_id, remote_calendar_key, remote_event_id, ical_uid, read_only')
                .eq('connection_id', conn.id)
                .neq('sync_state', 'detached')
                .neq('sync_state', 'remote_deleted')

              const limit = pLimit(5)
              await Promise.all(
                (links || [])
                  .filter((l) => !l.read_only)
                  .map((l) =>
                    limit(() =>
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
            } catch (e) {
              console.warn('[resetAllActivitiesV2] remote delete warning:', e)
            }
          }
        }
      }

      // Google v1 잔여 연동분도 정리
      const { data: uRow } = await admin
        .from('users')
        .select('google_refresh_token')
        .eq('id', user.id)
        .maybeSingle()

      if (uRow?.google_refresh_token) {
        const { data: v1Acts } = await admin
          .from('activities')
          .select('id, google_event_id, google_calendar_id, google_ical_uid')
          .eq('user_id', user.id)
          .is('parent_activity_id', null)
          .not('google_event_id', 'is', null)

        const v1Limit = pLimit(5)
        await Promise.all(
          (v1Acts || []).map((a) =>
            v1Limit(() =>
              deleteActivityFromGoogle(user.id, a.id, {
                googleEventId: a.google_event_id,
                googleCalendarId: a.google_calendar_id,
                googleICalUid: a.google_ical_uid,
              }).catch(() => {})
            )
          )
        )
        await clearSyncedActivitiesFromGoogle(user.id).catch(() => {})
      }
    }

    // Google 웹훅 중지 및 양쪽 연결 해제
    await disconnectV2Connection(admin, user.id, 'google', { deleteRemote: false }).catch(() => {})
    await disconnectV2Connection(admin, user.id, 'naver_caldav', { deleteRemote: false }).catch(() => {})

    // P2 RPC reset_all_activities 우선 호출, 미적용 시 레거시 hard delete
    const { error: rpcErr } = await supabase.rpc('reset_all_activities', { p_mode: mode })
    if (rpcErr) {
      if (!isMissingRelationError(rpcErr)) {
        throw new Error(rpcErr.message)
      }
      await admin.from('activities').delete().eq('user_id', user.id)
      await admin.from('upload_history').delete().eq('user_id', user.id)
    }

    revalidatePath('/')
    return { ok: true }
  } catch (err) {
    console.error('[resetAllActivitiesV2] failed:', err)
    return { ok: false, error: err instanceof Error ? err.message : '초기화 실패' }
  }
}

export async function getSyncHistoryV2Action(filters?: {
  provider?: 'ALL' | ProviderId
  linkState?: 'all' | 'synced' | 'attention' | 'pending' | 'detached'
}) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Unauthorized')

  const admin = createAdminClient()

  let histQuery = admin
    .from('sync_history')
    .select('*')
    .eq('user_id', user.id)
    .order('synced_at', { ascending: false })
    .limit(500)

  if (filters?.provider && filters.provider !== 'ALL' && isSyncV2Enabled()) {
    histQuery = histQuery.eq('provider', filters.provider)
  }

  let { data: history, error: histErr } = await histQuery
  if (histErr && isMissingRelationError(histErr)) {
    const fallback = await admin
      .from('sync_history')
      .select('*')
      .eq('user_id', user.id)
      .order('synced_at', { ascending: false })
      .limit(500)
    history = fallback.data
    histErr = fallback.error
  }
  if (histErr) throw new Error(histErr.message)

  // 링크 트리 및 실제 sync_state 데이터 (v2 우선, 미적용 시 v1 폴백)
  const tree: Record<
    string,
    {
      connectionId: string
      provider: ProviderId
      calendarName: string
      calendarColor: string
      categories: Record<
        string,
        {
          categoryName: string
          activities: Array<{
            key: string
            connectionId: string
            provider: ProviderId
            id: string
            title: string
            startTime: string
            remoteEventId: string | null
            syncState: LinkSyncState | 'unlinked'
            readOnly: boolean
            lastError: string | null
          }>
        }
      >
    }
  > = {}

  if (isSyncV2Enabled()) {
    const [linksRes, calsRes, catsRes] = await Promise.all([
      admin
        .from('calendar_event_links')
        .select(
          `connection_id, activity_id, remote_calendar_key, remote_event_id, sync_state, read_only, last_error,
           calendar_connections!inner(provider),
           activities!inner(id, title, start_time, deleted_at, parent_activity_id, activity_category_map(category_id))`
        )
        .eq('user_id', user.id),
      admin.from('calendar_calendars').select('connection_id, remote_key, display_name, color').eq('user_id', user.id),
      admin.from('categories').select('id, name, hex_color').eq('user_id', user.id),
    ])

    if (!linksRes.error && linksRes.data) {
      const calMetaMap = new Map<string, { name: string; color: string }>()
      for (const c of calsRes.data || []) {
        calMetaMap.set(`${c.connection_id}:${c.remote_key}`, {
          name: c.display_name || c.remote_key,
          color: c.color || (c.remote_key.includes('naver') ? '#03C75A' : '#3B82F6'),
        })
      }
      const catNameMap = new Map((catsRes.data || []).map((c) => [c.id, c.name]))

      for (const row of linksRes.data as unknown as Array<{
        activity_id: string
        connection_id: string
        remote_calendar_key: string | null
        remote_event_id: string
        sync_state: string
        read_only: boolean
        last_error: string | null
        calendar_connections?: { provider?: ProviderId } | Array<{ provider?: ProviderId }> | null
        activities?:
          | {
              id: string
              title: string
              start_time: string
              deleted_at: string | null
              parent_activity_id: string | null
              activity_category_map?: Array<{ category_id: string }> | null
            }
          | Array<{
              id: string
              title: string
              start_time: string
              deleted_at: string | null
              parent_activity_id: string | null
              activity_category_map?: Array<{ category_id: string }> | null
            }>
          | null
      }>) {
        const connMeta = Array.isArray(row.calendar_connections)
          ? row.calendar_connections[0]
          : row.calendar_connections
        const provider = connMeta?.provider as ProviderId
        if (!provider) continue
        if (filters?.provider && filters.provider !== 'ALL' && provider !== filters.provider) continue
        const act = Array.isArray(row.activities) ? row.activities[0] : row.activities
        if (!act || act.deleted_at || act.parent_activity_id) continue

        const state = row.sync_state as LinkSyncState
        if (filters?.linkState === 'synced' && state !== 'synced') continue
        if (
          filters?.linkState === 'attention' &&
          (row.read_only || (state !== 'error' && state !== 'conflict' && state !== 'remote_deleted'))
        ) {
          continue
        }
        if (filters?.linkState === 'pending' && state !== 'pending') continue
        if (filters?.linkState === 'detached' && state !== 'detached') continue

        const calKey = `${row.connection_id}:${row.remote_calendar_key || 'default'}`
        const calMeta = calMetaMap.get(calKey) || {
          name: row.remote_calendar_key || (provider === 'google' ? 'Google 기본 캘린더' : '네이버 캘린더'),
          color: provider === 'naver_caldav' ? '#03C75A' : '#3B82F6',
        }

        if (!tree[calKey]) {
          tree[calKey] = {
            connectionId: row.connection_id,
            provider,
            calendarName: calMeta.name,
            calendarColor: calMeta.color,
            categories: {},
          }
        }

        const firstCatId = act.activity_category_map?.[0]?.category_id || 'uncategorized'
        if (!tree[calKey].categories[firstCatId]) {
          tree[calKey].categories[firstCatId] = {
            categoryName: catNameMap.get(firstCatId) || '미분류',
            activities: [],
          }
        }

        tree[calKey].categories[firstCatId].activities.push({
          key: `${row.connection_id}:${act.id}`,
          connectionId: row.connection_id,
          provider,
          id: act.id,
          title: act.title,
          startTime: act.start_time,
          remoteEventId: row.remote_event_id,
          syncState: state,
          readOnly: Boolean(row.read_only),
          lastError: row.last_error ?? null,
        })
      }

      return { history: history || [], tree, isV2: true }
    }
  }

  return { history: history || [], tree: null, isV2: false }
}

export async function bulkLinkActionV2(
  items: Array<{ connectionId: string; activityId: string }>,
  action: 'resend' | 'detach' | 'delete_remote'
): Promise<{ ok: boolean; processed: number; skippedReadOnly: number }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  let processed = 0
  let skippedReadOnly = 0

  if (action === 'resend') {
    for (const item of items) {
      const res = await forceSyncActivityV2Action(
        item.activityId,
        item.connectionId === 'legacy-google' ? undefined : item.connectionId
      )
      if (!res.ok && res.error?.includes('읽기 전용')) {
        skippedReadOnly++
      } else if (res.ok) {
        processed++
      }
    }
    return { ok: true, processed, skippedReadOnly }
  }

  if (action === 'detach') {
    for (const item of items) {
      await detachActivityLinkAction(item.connectionId, item.activityId)
      processed++
    }
    return { ok: true, processed, skippedReadOnly }
  }

  // delete_remote: read_only 링크 자동 제외
  const byConn = new Map<string, string[]>()
  for (const item of items) {
    const arr = byConn.get(item.connectionId) ?? []
    arr.push(item.activityId)
    byConn.set(item.connectionId, arr)
  }

  for (const [connId, actIds] of byConn.entries()) {
    if (connId === 'legacy-google') {
      for (const actId of actIds) {
        await deleteActivityFromGoogle(user.id, actId)
        processed++
      }
      continue
    }

    const { data: connRow } = await admin
      .from('calendar_connections')
      .select('*')
      .eq('id', connId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (!connRow) continue

    const conn = connRow as unknown as ConnectionRow
    const creds = await loadOrMigrateConnectionCredentials(admin, conn)
    const adapter = conn.provider === 'google' ? new GoogleAdapter() : new NaverCalDavAdapter()
    const ctx: SyncContext = {
      userId: user.id,
      connection: conn,
      credentials: creds,
      fence: { owner: conn.id, generation: conn.generation },
      deadlineAt: Date.now() + 25_000,
      log: { info: () => {}, warn: () => {}, error: () => {} },
    }

    const { data: links } = await admin
      .from('calendar_event_links')
      .select('activity_id, remote_calendar_key, remote_event_id, ical_uid, read_only')
      .eq('connection_id', connId)
      .in('activity_id', actIds)

    for (const l of links || []) {
      if (l.read_only) {
        skippedReadOnly++
        continue
      }
      await adapter.deleteActivity(ctx, {
        activityId: l.activity_id,
        remoteCalendarKey: l.remote_calendar_key,
        remoteEventId: l.remote_event_id,
        icalUid: l.ical_uid,
      })
      await admin
        .from('calendar_event_links')
        .update({ sync_state: 'remote_deleted' })
        .eq('connection_id', connId)
        .eq('activity_id', l.activity_id)
      processed++
    }
  }

  revalidatePath('/')
  return { ok: true, processed, skippedReadOnly }
}

export async function createGoogleCalendarV2Action(connectionId: string | null, name: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const created = await createGoogleCalendar(user.id, name)
  if (!created) throw new Error('Google 캘린더 생성에 실패했습니다.')

  if (connectionId && isSyncV2Enabled()) {
    await refreshConnectionCalendarsAction(connectionId).catch(() => {})
  }
  revalidatePath('/')
  return created
}

export async function updateGoogleCalendarMetaV2Action(
  connectionId: string | null,
  calendarId: string,
  summary?: string,
  backgroundColor?: string
) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  if (connectionId && isSyncV2Enabled()) {
    const { data: ownedConn } = await admin
      .from('calendar_connections')
      .select('id')
      .eq('id', connectionId)
      .eq('user_id', user.id)
      .eq('provider', 'google')
      .maybeSingle()
    if (!ownedConn) throw new Error('연결 권한이 없습니다.')
  }

  const ok = await updateGoogleCalendarMeta(user.id, calendarId, summary, backgroundColor)
  if (!ok) throw new Error('Google 캘린더 정보 수정에 실패했습니다.')

  if (connectionId && isSyncV2Enabled()) {
    await admin
      .from('calendar_calendars')
      .update({
        ...(summary !== undefined ? { display_name: summary } : {}),
        ...(backgroundColor !== undefined ? { color: backgroundColor } : {}),
      })
      .eq('connection_id', connectionId)
      .eq('user_id', user.id)
      .eq('remote_key', calendarId)
  }
  revalidatePath('/')
  return { ok: true }
}

export async function deleteGoogleCalendarV2Action(connectionId: string | null, calendarId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  if (connectionId && isSyncV2Enabled()) {
    const { data: ownedConn } = await admin
      .from('calendar_connections')
      .select('id')
      .eq('id', connectionId)
      .eq('user_id', user.id)
      .eq('provider', 'google')
      .maybeSingle()
    if (!ownedConn) throw new Error('연결 권한이 없습니다.')
  }

  const ok = await deleteGoogleCalendar(user.id, calendarId)
  if (!ok) throw new Error('Google 캘린더 삭제에 실패했습니다.')

  if (connectionId && isSyncV2Enabled()) {
    await admin
      .from('calendar_calendars')
      .update({ removed_at: new Date().toISOString(), sync_role: 'ignore', is_default_write: false })
      .eq('connection_id', connectionId)
      .eq('user_id', user.id)
      .eq('remote_key', calendarId)
  }
  revalidatePath('/')
  return { ok: true }
}

export async function reconcileGoogleDuplicatesV2Action() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')
  const res = await reconcileGoogleDuplicates(user.id, { allowDelete: true })
  revalidatePath('/')
  return res
}

export async function resumePausedConnectionAction(connectionId: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  const { data: conn, error } = await admin
    .from('calendar_connections')
    .select('id, status')
    .eq('id', connectionId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!conn) throw new Error('동기화 연결을 찾을 수 없습니다.')
  if (conn.status === 'needs_reauth') {
    throw new Error('재인증이 필요한 연결입니다. 계정을 다시 연결해주세요.')
  }

  const { error: updErr } = await admin
    .from('calendar_connections')
    .update({
      status: 'active',
      consecutive_failures: 0,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', connectionId)
    .eq('user_id', user.id)

  if (updErr) throw new Error(updErr.message)

  const { data: jobId } = await admin.rpc('sync_enqueue_job', {
    p_conn: connectionId,
    p_kind: 'FULL',
    p_force: false,
    p_activity_ids: null,
    p_since: null,
  })

  const deadlineMs = getJobSoftDeadlineMs()
  after(async () => {
    await runConnectionSync(connectionId, 'job', {
      jobId: (jobId as string | null) ?? undefined,
      deadlineMs,
    }).catch(() => {})
  })

  revalidatePath('/')
  return { ok: true, jobId: (jobId as string | null) ?? null }
}

export async function clearGoogleSyncDataV2Action(connectionId?: string | null) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('로그인이 필요합니다.')

  const admin = createAdminClient()
  let deletedCount = 0

  if (isSyncV2Enabled()) {
    const query = admin
      .from('calendar_connections')
      .select('*')
      .eq('user_id', user.id)
      .eq('provider', 'google')

    const { data: row } = connectionId
      ? await query.eq('id', connectionId).maybeSingle()
      : await query.order('created_at', { ascending: true }).limit(1).maybeSingle()

    if (row) {
      const conn = row as unknown as ConnectionRow
      const creds = await loadOrMigrateConnectionCredentials(admin, conn)
      const adapter = new GoogleAdapter()
      const ctx: SyncContext = {
        userId: user.id,
        connection: conn,
        credentials: creds,
        fence: { owner: conn.id, generation: conn.generation + 1 },
        deadlineAt: Date.now() + 45_000,
        log: { info: () => {}, warn: () => {}, error: () => {} },
      }

      const { data: links, error: linkErr } = await admin
        .from('calendar_event_links')
        .select('id, activity_id, remote_calendar_key, remote_event_id, ical_uid, read_only, is_origin')
        .eq('connection_id', conn.id)
        .eq('user_id', user.id)
        .eq('read_only', false)
        .eq('is_origin', false)
        .neq('sync_state', 'detached')
        .neq('sync_state', 'remote_deleted')

      if (linkErr && !isMissingRelationError(linkErr)) {
        throw new Error(linkErr.message)
      }

      const targetLinks = links || []
      const limit = pLimit(5)
      const deletedLinkIds: string[] = []
      const clearedActivityIds: string[] = []

      await Promise.all(
        targetLinks.map((l) =>
          limit(async () => {
            try {
              await adapter.deleteActivity(ctx, {
                activityId: l.activity_id,
                remoteCalendarKey: l.remote_calendar_key,
                remoteEventId: l.remote_event_id,
                icalUid: l.ical_uid,
              })
              deletedLinkIds.push(l.id)
              clearedActivityIds.push(l.activity_id)
              deletedCount += 1
            } catch (e) {
              console.warn('[clearGoogleSyncDataV2] link delete warn:', e)
            }
          })
        )
      )

      if (deletedLinkIds.length > 0) {
        await admin
          .from('calendar_event_links')
          .update({ sync_state: 'remote_deleted', etag: null })
          .in('id', deletedLinkIds)
      }
      if (clearedActivityIds.length > 0) {
        await admin
          .from('activities')
          .update({ google_event_id: null, google_calendar_id: null, google_ical_uid: null })
          .eq('user_id', user.id)
          .in('id', clearedActivityIds)
      }

      // v1 잔여 google_refresh_token이 있으면 잔여 구동기분도 정리
      const { data: uRow } = await admin
        .from('users')
        .select('google_refresh_token')
        .eq('id', user.id)
        .maybeSingle()
      if (uRow?.google_refresh_token) {
        const legacyRes = await clearSyncedActivitiesFromGoogle(user.id).catch(() => null)
        if (legacyRes && typeof (legacyRes as { deletedCount?: number }).deletedCount === 'number') {
          deletedCount += (legacyRes as { deletedCount: number }).deletedCount
        }
      }

      revalidatePath('/')
      return { success: true, deletedCount }
    }
  }

  const res = await clearSyncedActivitiesFromGoogle(user.id)
  if (!res?.success) {
    throw new Error(res?.error || 'Google 동기화 데이터 초기화에 실패했습니다.')
  }
  revalidatePath('/')
  return res
}
