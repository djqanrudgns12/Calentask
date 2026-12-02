import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ProjectedSeries } from './projection'
import {
  buildSyncApplyPlan,
  planCalendarRegistrySync,
  type CalendarRegistryRow,
  type LocalCategoryInfo,
  type RichLocalSeries,
  type SyncHistoryEntryInput,
} from './hubCore'
import type { MatchableLink } from './merge'
import {
  hasActivitiesLocationColumn,
  hasPresentationHashColumn,
} from './schemaCompat'
import { isMissingRelationError } from './flags'
import {
  redactHref,
  todayKstMidnightIso,
  toOccKey,
  type CalendarCursorState,
  type ConnectionRow,
  type LinkState,
  type ProviderId,
  type PullBatch,
  type RemoteCalendar,
} from './types'

export {
  buildSyncApplyPlan,
  isRoutePrivateForCategories,
  pickDestinationForActivity,
  reverseMapCategoryIds,
  type HubMergePlanResult,
  type LocalCategoryInfo,
  type RichLocalSeries,
  type SyncApplyOp,
  type SyncHistoryEntryInput,
} from './hubCore'

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

export async function loadConnectionSyncSnapshot(
  admin: SupabaseClient,
  connection: ConnectionRow
): Promise<{
  calendars: CalendarCursorState[]
  localSeriesMap: Map<string, RichLocalSeries>
  allUserLinks: MatchableLink[]
  categories: LocalCategoryInfo[]
  includeLocation: boolean
  hasPresentationHash: boolean
}> {
  const [includeLocation, hasPresentationHash] = await Promise.all([
    hasActivitiesLocationColumn(admin),
    hasPresentationHashColumn(admin),
  ])

  const [calRes, actRes, exRes, linkRes, catRes] = await Promise.all([
    admin
      .from('calendar_calendars')
      .select('remote_key, sync_role, is_default_write, is_writable, sync_token, ctag, full_resync_required')
      .eq('connection_id', connection.id)
      .is('removed_at', null),
    includeLocation
      ? admin
          .from('activities')
          .select(
            'id, user_id, title, memo, location, start_time, end_time, is_all_day, recurrence_rule, reminders, hex_color, type, deleted_at, parent_activity_id, original_start_time, content_updated_at, updated_at, activity_category_map(category_id)'
          )
          .eq('user_id', connection.user_id)
      : admin
          .from('activities')
          .select(
            'id, user_id, title, memo, start_time, end_time, is_all_day, recurrence_rule, reminders, hex_color, type, deleted_at, parent_activity_id, original_start_time, content_updated_at, updated_at, activity_category_map(category_id)'
          )
          .eq('user_id', connection.user_id),
    admin
      .from('activity_exdates')
      .select('activity_id, original_start_time')
      .eq('user_id', connection.user_id),
    hasPresentationHash
      ? admin
          .from('calendar_event_links')
          .select(
            'id, connection_id, activity_id, remote_calendar_key, remote_event_id, ical_uid, etag, remote_updated_at, base_snapshot, base_hash, presentation_hash, component_hashes, preserved_recurrence, raw_payload, is_origin, read_only, sync_state, legacy_synced_at, remote_apply_count, remote_apply_window_at, calendar_connections!inner(provider)'
          )
          .eq('user_id', connection.user_id)
      : admin
          .from('calendar_event_links')
          .select(
            'id, connection_id, activity_id, remote_calendar_key, remote_event_id, ical_uid, etag, remote_updated_at, base_snapshot, base_hash, component_hashes, preserved_recurrence, raw_payload, is_origin, read_only, sync_state, legacy_synced_at, remote_apply_count, remote_apply_window_at, calendar_connections!inner(provider)'
          )
          .eq('user_id', connection.user_id),
    admin.from('categories').select('id, name, hex_color').eq('user_id', connection.user_id),
  ])

  if (calRes.error) throw new Error(calRes.error.message)
  if (actRes.error) throw new Error(actRes.error.message)
  if (linkRes.error) throw new Error(linkRes.error.message)

  const calendars: CalendarCursorState[] = (calRes.data || []).map((c) => ({
    remoteKey: c.remote_key,
    syncRole: c.sync_role as CalendarCursorState['syncRole'],
    isDefaultWrite: c.is_default_write,
    isWritable: c.is_writable,
    syncToken: c.sync_token,
    ctag: c.ctag,
    fullResyncRequired: c.full_resync_required,
  }))

  const calWritableMap = new Map(calendars.map((c) => [c.remoteKey, c.isWritable]))

  const linksByActivity = new Map<string, RichLocalSeries['linksByConn']>()
  const applyCountByAct = new Map<string, Record<string, number>>()
  const applyWindowByAct = new Map<string, Record<string, string | null>>()
  const allUserLinks: MatchableLink[] = []

  for (const l of (linkRes.data || []) as unknown as Array<Record<string, unknown>>) {
    const connJoin = l.calendar_connections as { provider?: ProviderId } | undefined
    const lProvider = connJoin?.provider || connection.provider
    const actId = String(l.activity_id)
    const connId = String(l.connection_id)
    const rCalKey = (l.remote_calendar_key as string | null) ?? null

    allUserLinks.push({
      id: String(l.id),
      connectionId: connId,
      provider: lProvider,
      activityId: actId,
      remoteCalendarKey: rCalKey,
      remoteEventId: String(l.remote_event_id),
      icalUid: (l.ical_uid as string | null) ?? null,
      isOrigin: Boolean(l.is_origin),
      readOnly: Boolean(l.read_only),
      syncState: String(l.sync_state),
      writableCalendar: connId === connection.id && rCalKey ? calWritableMap.get(rCalKey) : undefined,
      movedOutOfScope:
        String(l.sync_state) === 'detached' &&
        Boolean((l.component_hashes as Record<string, unknown> | null)?.__moved_out_of_scope),
    })

    const mapForAct = linksByActivity.get(actId) ?? {}
    mapForAct[connId] = {
      baseSnapshot: (l.base_snapshot as ProjectedSeries | null) ?? null,
      baseHash: (l.base_hash as string | null) ?? null,
      presentationHash: hasPresentationHash ? ((l.presentation_hash as string | null) ?? null) : null,
      etag: (l.etag as string | null) ?? null,
      remoteUpdatedAt: (l.remote_updated_at as string | null) ?? null,
      legacySyncedAt: (l.legacy_synced_at as string | null) ?? null,
      remoteCalendarKey: rCalKey,
      remoteEventId: String(l.remote_event_id),
      icalUid: (l.ical_uid as string | null) ?? null,
      componentHashes: (l.component_hashes as Record<string, { hash: string; googleInstanceId?: string }>) ?? {},
      preservedRecurrence: (l.preserved_recurrence as string[]) ?? [],
      rawPayload: (l.raw_payload as string | null) ?? null,
      readOnly: Boolean(l.read_only),
      syncState: String(l.sync_state),
      isOrigin: Boolean(l.is_origin),
    }
    linksByActivity.set(actId, mapForAct)

    const cntMap = applyCountByAct.get(actId) ?? {}
    cntMap[connId] = Number(l.remote_apply_count ?? 0)
    applyCountByAct.set(actId, cntMap)

    const winMap = applyWindowByAct.get(actId) ?? {}
    winMap[connId] = (l.remote_apply_window_at as string | null) ?? null
    applyWindowByAct.set(actId, winMap)
  }

  const categoryColorMap: Record<string, string | null> = {}
  const categories: LocalCategoryInfo[] = ((catRes.data || []) as Array<{ id: string; name: string; hex_color?: string | null }>).map((c) => {
    categoryColorMap[c.id] = c.hex_color ?? null
    return { id: c.id, name: c.name, hexColor: c.hex_color ?? null }
  })

  const localSeriesMap = new Map<string, RichLocalSeries>()
  const childRows: Array<Record<string, unknown>> = []

  for (const row of (actRes.data || []) as unknown as Array<Record<string, unknown>>) {
    if (row.type && row.type !== 'EVENT') continue
    if (row.parent_activity_id) {
      childRows.push(row)
      continue
    }

    const catMaps = (row.activity_category_map as Array<{ category_id: string }> | undefined) || []
    const actId = String(row.id)
    localSeriesMap.set(actId, {
      activityId: actId,
      userId: String(row.user_id),
      categoryIds: catMaps.map((m) => m.category_id),
      contentUpdatedAt: String(row.content_updated_at || row.updated_at),
      activityHexColor: (row.hex_color as string | null) ?? null,
      categoryColors: categoryColorMap,
      deletedAt: (row.deleted_at as string | null) ?? null,
      master: {
        title: String(row.title || ''),
        description: String(row.memo || ''),
        ...(includeLocation ? { location: (row.location as string | null) ?? null } : {}),
        startTime: String(row.start_time),
        endTime: String(row.end_time),
        isAllDay: Boolean(row.is_all_day),
        rrule: (row.recurrence_rule as string | null) ?? null,
        reminders: Array.isArray(row.reminders) ? row.reminders : [],
      },
      overrides: [],
      exdates: [],
      linksByConn: linksByActivity.get(actId),
      remoteApplyCountByConn: applyCountByAct.get(actId),
      remoteApplyWindowAtByConn: applyWindowByAct.get(actId),
    })
  }

  // EXDATE 테이블 적재
  for (const ex of (exRes.data || []) as Array<{ activity_id: string; original_start_time: string }>) {
    const master = localSeriesMap.get(ex.activity_id)
    if (!master) continue
    master.exdates.push({
      occKey: toOccKey(ex.original_start_time, master.master.isAllDay),
      originalStartTime: ex.original_start_time,
    })
  }

  // 자식 override 및 레거시 삭제 마커(합집합) 적재
  for (const ch of childRows) {
    const masterId = String(ch.parent_activity_id)
    const master = localSeriesMap.get(masterId)
    if (!master || !ch.original_start_time) continue
    const occIso = String(ch.original_start_time)
    const occKey = toOccKey(occIso, master.master.isAllDay)

    if (ch.deleted_at) {
      if (!master.exdates.some((e) => e.occKey === occKey)) {
        master.exdates.push({ occKey, originalStartTime: occIso })
      }
      continue
    }

    master.overrides.push({
      activityId: String(ch.id),
      occKey,
      originalStartTime: occIso,
      component: {
        title: String(ch.title || ''),
        description: String(ch.memo || ''),
        ...(includeLocation ? { location: (ch.location as string | null) ?? null } : {}),
        startTime: String(ch.start_time),
        endTime: String(ch.end_time),
        isAllDay: Boolean(ch.is_all_day),
        rrule: null,
        reminders: Array.isArray(ch.reminders) ? ch.reminders : [],
      },
    })
  }

  return {
    calendars,
    localSeriesMap,
    allUserLinks,
    categories,
    includeLocation,
    hasPresentationHash,
  }
}

export async function loadSingleLocalSeriesForPush(
  admin: SupabaseClient,
  connectionId: string,
  userId: string,
  activityId: string
): Promise<{
  series: RichLocalSeries | null
  link: LinkState | null
  includeLocation: boolean
  hasPresentationHash: boolean
}> {
  const [includeLocation, hasPresentationHash] = await Promise.all([
    hasActivitiesLocationColumn(admin),
    hasPresentationHashColumn(admin),
  ])

  const [masterRes, childRes, exRes, linkRes, siblingUidRes] = await Promise.all([
    includeLocation
      ? admin
          .from('activities')
          .select(
            'id, user_id, title, memo, location, start_time, end_time, is_all_day, recurrence_rule, reminders, hex_color, type, deleted_at, content_updated_at, updated_at, activity_category_map(category_id, categories(id, hex_color))'
          )
          .eq('id', activityId)
          .eq('user_id', userId)
          .maybeSingle()
      : admin
          .from('activities')
          .select(
            'id, user_id, title, memo, start_time, end_time, is_all_day, recurrence_rule, reminders, hex_color, type, deleted_at, content_updated_at, updated_at, activity_category_map(category_id, categories(id, hex_color))'
          )
          .eq('id', activityId)
          .eq('user_id', userId)
          .maybeSingle(),
    includeLocation
      ? admin
          .from('activities')
          .select('id, title, memo, location, start_time, end_time, is_all_day, reminders, deleted_at, original_start_time')
          .eq('parent_activity_id', activityId)
          .eq('user_id', userId)
      : admin
          .from('activities')
          .select('id, title, memo, start_time, end_time, is_all_day, reminders, deleted_at, original_start_time')
          .eq('parent_activity_id', activityId)
          .eq('user_id', userId),
    admin
      .from('activity_exdates')
      .select('original_start_time')
      .eq('activity_id', activityId)
      .eq('user_id', userId),
    admin
      .from('calendar_event_links')
      .select('*')
      .eq('connection_id', connectionId)
      .eq('activity_id', activityId)
      .maybeSingle(),
    admin
      .from('calendar_event_links')
      .select('ical_uid')
      .eq('user_id', userId)
      .eq('activity_id', activityId)
      .neq('connection_id', connectionId)
      .not('ical_uid', 'is', null)
      .limit(1)
      .maybeSingle(),
  ])

  if (masterRes.error) throw new Error(masterRes.error.message)
  if (childRes.error) throw new Error(childRes.error.message)
  if (linkRes.error) throw new Error(linkRes.error.message)
  if (exRes.error && !isMissingRelationError(exRes.error)) throw new Error(exRes.error.message)

  const lRow = linkRes.data
  const link: LinkState | null = lRow
    ? {
        id: lRow.id,
        connectionId: lRow.connection_id,
        activityId: lRow.activity_id,
        remoteCalendarKey: lRow.remote_calendar_key,
        remoteEventId: lRow.remote_event_id,
        icalUid: lRow.ical_uid,
        etag: lRow.etag,
        remoteUpdatedAt: lRow.remote_updated_at,
        baseSnapshot: lRow.base_snapshot,
        baseHash: lRow.base_hash,
        presentationHash: hasPresentationHash ? (lRow.presentation_hash ?? null) : null,
        componentHashes: lRow.component_hashes || {},
        rawPayload: lRow.raw_payload,
        preservedRecurrence: lRow.preserved_recurrence || [],
        isOrigin: lRow.is_origin,
        readOnly: lRow.read_only,
        syncState: lRow.sync_state as LinkState['syncState'],
        lastError: lRow.last_error ?? null,
        legacySyncedAt: lRow.legacy_synced_at,
      }
    : null

  const m = masterRes.data as unknown as Record<string, unknown> | null
  if (!m || m.deleted_at || (m.type && m.type !== 'EVENT')) {
    return { series: null, link, includeLocation, hasPresentationHash }
  }

  const isAllDay = Boolean(m.is_all_day)
  const exdates = ((exRes.data || []) as Array<{ original_start_time: string }>).map((e) => ({
    occKey: toOccKey(e.original_start_time, isAllDay),
    originalStartTime: e.original_start_time,
  }))

  const overrides: RichLocalSeries['overrides'] = []
  for (const ch of (childRes.data || []) as unknown as Array<Record<string, unknown>>) {
    if (!ch.original_start_time) continue
    const occIso = String(ch.original_start_time)
    const occKey = toOccKey(occIso, isAllDay)
    if (ch.deleted_at) {
      if (!exdates.some((e) => e.occKey === occKey)) {
        exdates.push({ occKey, originalStartTime: occIso })
      }
      continue
    }
    overrides.push({
      activityId: String(ch.id),
      occKey,
      originalStartTime: occIso,
      component: {
        title: String(ch.title || ''),
        description: String(ch.memo || ''),
        ...(includeLocation ? { location: (ch.location as string | null) ?? null } : {}),
        startTime: String(ch.start_time),
        endTime: String(ch.end_time),
        isAllDay: Boolean(ch.is_all_day),
        rrule: null,
        reminders: Array.isArray(ch.reminders) ? ch.reminders : [],
      },
    })
  }

  const catMaps =
    (m.activity_category_map as
      | Array<{ category_id: string; categories?: { id: string; hex_color?: string | null } | null }>
      | undefined) || []
  const categoryColors: Record<string, string | null> = {}
  for (const cm of catMaps) {
    if (cm.categories?.id) {
      categoryColors[cm.categories.id] = cm.categories.hex_color ?? null
    }
  }

  const series: RichLocalSeries = {
    activityId: String(m.id),
    userId: String(m.user_id),
    categoryIds: catMaps.map((c) => c.category_id),
    contentUpdatedAt: String(m.content_updated_at || m.updated_at),
    activityHexColor: (m.hex_color as string | null) ?? null,
    categoryColors,
    siblingIcalUid: (siblingUidRes.data?.ical_uid as string | null) ?? null,
    deletedAt: null,
    master: {
      title: String(m.title || ''),
      description: String(m.memo || ''),
      ...(includeLocation ? { location: (m.location as string | null) ?? null } : {}),
      startTime: String(m.start_time),
      endTime: String(m.end_time),
      isAllDay,
      rrule: (m.recurrence_rule as string | null) ?? null,
      reminders: Array.isArray(m.reminders) ? m.reminders : [],
    },
    overrides,
    exdates,
  }

  return { series, link, includeLocation, hasPresentationHash }
}

export async function applyPullBatchToHub(params: {
  admin: SupabaseClient
  connection: ConnectionRow
  owner: string
  generation: number
  batch: PullBatch
  pulledAllActiveCalendars: boolean
  localSeriesMap: Map<string, RichLocalSeries>
  allUserLinks: MatchableLink[]
  categories: LocalCategoryInfo[]
  includeLocation?: boolean
  relocatedRemoteIds?: Map<string, { calendarKey: string; remoteEventId: string }>
  holdRemoteIds?: Set<string>
  deferDeleteRemoteIds?: Set<string>
}): Promise<{ needFullConnectionPull: boolean; appliedCount: number; changedActivityIds: string[] }> {
  const { admin, connection, owner, generation, batch } = params

  const plan = buildSyncApplyPlan({
    connectionId: connection.id,
    provider: connection.provider,
    settings: connection.settings,
    includeReminders: connection.capabilities?.reminders === true,
    includeLocation: params.includeLocation,
    preferLocalNonEmptyRemindersOnEmptyBase: Boolean(
      connection.provider === 'google' && connection.capabilities?.reminders === true
    ),
    batch,
    pulledAllActiveCalendars: params.pulledAllActiveCalendars,
    localSeriesMap: params.localSeriesMap,
    allUserLinks: params.allUserLinks,
    categories: params.categories,
    importWindowSinceIso: todayKstMidnightIso(),
    relocatedRemoteIds: params.relocatedRemoteIds,
    holdRemoteIds: params.holdRemoteIds,
    deferDeleteRemoteIds: params.deferDeleteRemoteIds,
  })

  if (plan.needFullConnectionPull) {
    return { needFullConnectionPull: true, appliedCount: 0, changedActivityIds: [] }
  }

  let appliedCount = 0
  for (const part of chunk(plan.ops, 50)) {
    const { data, error } = await admin.rpc('sync_apply_remote', {
      p_conn: connection.id,
      p_owner: owner,
      p_gen: generation,
      p_ops: part,
    })
    if (error) throw new Error(`sync_apply_remote 실패: ${error.message}`)
    appliedCount += Number((data as { applied?: number } | null)?.applied || 0)
  }

  if (plan.cursorsToCommit.length > 0) {
    const { error: curErr } = await admin.rpc('sync_commit_cursors', {
      p_conn: connection.id,
      p_owner: owner,
      p_gen: generation,
      p_cursors: plan.cursorsToCommit,
    })
    if (curErr) throw new Error(`sync_commit_cursors 실패: ${curErr.message}`)

    // BUG-11: removed: true 캘린더는 구 RPC 호환을 위해 직접 removed_at 확정
    const removedKeys = plan.cursorsToCommit.filter((c) => c.removed).map((c) => c.remote_key)
    if (removedKeys.length > 0) {
      await admin
        .from('calendar_calendars')
        .update({
          removed_at: new Date().toISOString(),
          sync_role: 'ignore',
          is_default_write: false,
          watch_channel_id: null,
          watch_resource_id: null,
          watch_token_hash: null,
          watch_expires_at: null,
        })
        .eq('connection_id', connection.id)
        .in('remote_key', removedKeys)
    }
  }

  await writeSyncHistoryEntries(admin, connection, plan.historyEntries)

  return {
    needFullConnectionPull: false,
    appliedCount,
    changedActivityIds: plan.changedActivityIds,
  }
}

/**
 * R20: 원격 캘린더 목록을 DB(`calendar_calendars`)에 반영한다. 새 캘린더는 `ignore`로 등록하고,
 * 사라진 캘린더는 `removed_at`만 기록한다(일정·라우트는 지우지 않음). 추가·제거는 동기화 기록에 남긴다.
 */
export async function syncConnectionCalendarRegistry(
  admin: SupabaseClient,
  connection: Pick<ConnectionRow, 'id' | 'user_id' | 'provider'>,
  remote: RemoteCalendar[]
): Promise<{ added: string[]; removed: string[]; updated: number }> {
  const { data, error } = await admin
    .from('calendar_calendars')
    .select(
      'id, remote_key, display_name, color, is_writable, supports_vevent, is_primary, mirror_suspect, sync_role, is_default_write, removed_at'
    )
    .eq('connection_id', connection.id)
  if (error) throw new Error(`캘린더 목록 조회 실패: ${error.message}`)

  const plan = planCalendarRegistrySync((data || []) as CalendarRegistryRow[], remote, connection.provider)

  if (plan.inserts.length > 0) {
    const { error: insErr } = await admin.from('calendar_calendars').upsert(
      plan.inserts.map((row) => ({ ...row, user_id: connection.user_id, connection_id: connection.id })),
      { onConflict: 'connection_id,remote_key', ignoreDuplicates: true }
    )
    if (insErr) throw new Error(`새 캘린더 등록 실패: ${insErr.message}`)
  }
  for (const u of plan.updates) {
    const { error: updErr } = await admin
      .from('calendar_calendars')
      .update(u.patch)
      .eq('id', u.id)
      .eq('connection_id', connection.id)
    if (updErr) throw new Error(`캘린더 정보 갱신 실패: ${updErr.message}`)
  }
  if (plan.removals.length > 0) {
    const { error: remErr } = await admin
      .from('calendar_calendars')
      .update({ removed_at: new Date().toISOString() })
      .in(
        'id',
        plan.removals.map((r) => r.id)
      )
      .eq('connection_id', connection.id)
    if (remErr) throw new Error(`사라진 캘린더 표시 실패: ${remErr.message}`)
  }

  const history: SyncHistoryEntryInput[] = [
    ...plan.inserts.map((row) => ({
      action: 'UPDATED' as const,
      status: 'SUCCESS' as const,
      calendarId: row.remote_key,
      calendarName: row.display_name,
      errorMessage: `새 캘린더 '${row.display_name}' 감지 — 카테고리를 배정하면 동기화가 켜집니다.`,
      metadata: { kind: 'calendar_detected' },
    })),
    ...plan.removals.map((row) => ({
      action: 'UPDATED' as const,
      status: 'SKIPPED' as const,
      calendarId: row.remoteKey,
      calendarName: row.displayName,
      errorMessage: `캘린더 '${row.displayName || '이름 없음'}'이 원격에서 사라져 동기화 목록에서 뺐습니다. 이 캘린더로 가던 카테고리는 다른 캘린더로 다시 배정해 주세요.`,
      metadata: { kind: 'calendar_removed' },
    })),
  ]
  await writeSyncHistoryEntries(admin, connection, history)

  return {
    added: plan.inserts.map((r) => r.remote_key),
    removed: plan.removals.map((r) => r.remoteKey),
    updated: plan.updates.length,
  }
}

export async function writeSyncHistoryEntries(
  admin: SupabaseClient,
  connection: Pick<ConnectionRow, 'id' | 'user_id' | 'provider'>,
  entries: SyncHistoryEntryInput[]
): Promise<void> {
  if (entries.length === 0) return
  const rows = entries.map((e) => ({
    user_id: connection.user_id,
    connection_id: connection.id,
    provider: connection.provider,
    activity_id: e.activityId ?? null,
    calendar_id:
      connection.provider === 'naver_caldav'
        ? redactHref(e.calendarId) || 'ALL'
        : e.calendarId || 'ALL',
    calendar_name: e.calendarName ?? null,
    action: e.action,
    status: e.status,
    activity_title: e.activityTitle ?? null,
    activity_start_time: e.activityStartTime ?? null,
    error_message: e.errorMessage ?? null,
    metadata: e.metadata ?? {},
  }))

  for (const part of chunk(rows, 100)) {
    const { error } = await admin.from('sync_history').insert(part)
    if (error) {
      console.warn('[sync_history] insert skipped:', error.message)
    }
  }
}
