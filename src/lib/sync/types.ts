import { createHash } from 'node:crypto'
import { toZonedYmd, zonedYmdToUtcIso } from '@/lib/google/eventTime'

export type ProviderId = 'google' | 'naver_caldav'
export type ConnectionStatus = 'active' | 'paused' | 'needs_reauth'
export type SyncDirection = 'TWO_WAY' | 'IMPORT_ONLY' | 'EXPORT_ONLY'
export type ConflictStrategy = 'LATEST_WINS' | 'CALENTASK_WINS' | 'GOOGLE_WINS' | 'REMOTE_WINS'
export type SyncRole = 'write' | 'import' | 'ignore'
export type LinkSyncState = 'synced' | 'pending' | 'error' | 'conflict' | 'remote_deleted' | 'detached'

/** 시간 일정: 원래 시작 UTC ISO / 종일 일정: KST 날짜 'YYYY-MM-DD' */
export type OccKey = string

export interface SyncRoute {
  categoryId: string
  calendarKey: string
  privacy?: 'default' | 'private'
}

export interface InitialSyncPolicy {
  importScope: 'window' | 'from_now' | 'none'
  exportScope: 'window' | 'from_now' | 'none'
}

export interface ConnectionSettings {
  direction?: SyncDirection
  conflictStrategy?: ConflictStrategy
  routes?: SyncRoute[]
  importPolicy?: InitialSyncPolicy['importScope']
  exportPolicy?: InitialSyncPolicy['exportScope']
  mirrorGate?: {
    status: 'pending' | 'confirmed' | 'not_applicable'
    trigger?: 'google_then_naver' | 'naver_then_google'
    deferredExportPolicy?: 'from_now' | 'window' | 'all' | 'none'
    updatedAt?: string
    confirmedAt?: string
  }
  syncRange?: 'from_now' | 'all' | 'window'
  propagateImportedReadOnly?: boolean
  legacy_settings?: Record<string, unknown>
  legacy_write_calendar_id?: string | null
  legacy_write_calendar_name?: string | null
}

export interface ConnectionCapabilities {
  etag_reliable?: boolean
  conditional_write?: boolean
  reminders?: boolean
  supports_multiget?: boolean
  can_create_calendar?: boolean
  can_edit_calendar_meta?: boolean
}

export interface ConnectionRow {
  id: string
  user_id: string
  provider: ProviderId
  status: ConnectionStatus
  engine_version: 1 | 2
  account_ref_hash: string | null
  account_display: string | null
  settings: ConnectionSettings
  capabilities: ConnectionCapabilities
  generation: number
  consecutive_failures?: number
}

export type DecryptedCredentials =
  | { provider: 'google'; refresh_token: string }
  | { provider: 'naver_caldav'; username: string; password: string }

export interface SyncLogger {
  info(msg: string, meta?: Record<string, unknown>): void
  warn(msg: string, meta?: Record<string, unknown>): void
  error(msg: string, meta?: Record<string, unknown>): void
}

export interface SyncContext {
  userId: string
  connection: ConnectionRow
  credentials: DecryptedCredentials
  fence: { owner: string; generation: number }
  deadlineAt: number
  log: SyncLogger
  calendarCtags?: Record<string, string | null>
}

export interface RemoteCalendar {
  remoteKey: string
  displayName: string
  color?: string | null
  isWritable: boolean
  supportsVevent: boolean
  isPrimary: boolean
  mirrorSuspect: boolean
  ctag?: string | null
  syncToken?: string | null
}

export interface CalendarCursorState {
  remoteKey: string
  syncRole: SyncRole
  isDefaultWrite: boolean
  isWritable: boolean
  syncToken: string | null
  ctag: string | null
  fullResyncRequired: boolean
}

export interface CanonicalComponent {
  title: string
  description: string
  startTime: string // UTC ISO (종일이면 KST 00:00 UTC ISO)
  endTime: string   // UTC ISO (종일이면 KST 23:59:59 UTC ISO)
  isAllDay: boolean
  rrule: string | null
  reminders: Array<{ method?: string; minutes: number }>
}

export interface CanonicalSeries {
  uid: string
  remoteEventId: string
  remoteCalendarKey: string
  etag?: string | null
  remoteUpdatedAt?: string | null
  readOnly: boolean
  calentaskTagId?: string | null
  master: CanonicalComponent
  overrides: Record<OccKey, CanonicalComponent | 'cancelled'>
  exdates: OccKey[]
  preservedRecurrence: string[]
  rawPayload?: string | null
  unsupportedRangeFuture?: boolean
  incrementalDelta?: boolean
}

export type RemoteChange =
  | { kind: 'upsert'; calendarKey: string; series: CanonicalSeries }
  | {
      kind: 'delete'
      calendarKey: string
      remoteEventId: string
      evidence: 'tombstone' | 'sync-collection-404' | 'get-404'
    }

export interface PullBatch {
  calendars: Array<{
    calendarKey: string
    changes: RemoteChange[]
    nextCursor: { syncToken?: string; ctag?: string }
    complete: boolean
    fullResync: boolean
    tokenInvalidated?: boolean
    removed?: boolean
  }>
  tombstoneSeen: boolean
}

export interface LocalSeries {
  activityId: string
  userId: string
  categoryIds: string[]
  contentUpdatedAt: string
  master: CanonicalComponent
  overrides: Array<{
    activityId: string
    occKey: OccKey
    originalStartTime: string
    component: CanonicalComponent
  }>
  exdates: Array<{
    occKey: OccKey
    originalStartTime: string
  }>
}

export interface PushTarget {
  calendarKey: string
  isPrivate: boolean
}

export interface LinkState {
  id: string
  connectionId: string
  activityId: string
  remoteCalendarKey: string | null
  remoteEventId: string
  icalUid: string | null
  etag: string | null
  remoteUpdatedAt: string | null
  baseSnapshot: unknown
  baseHash: string | null
  componentHashes: Record<string, { hash: string; googleInstanceId?: string }>
  rawPayload: string | null
  preservedRecurrence: string[]
  isOrigin: boolean
  readOnly: boolean
  syncState: LinkSyncState
  legacySyncedAt: string | null
}

export type PushError =
  | { type: 'transient'; retryAfterMs?: number; message: string }
  | { type: 'stale'; message: string }
  | { type: 'permanent'; reason: 'read_only' | 'event_type' | 'invalid'; message: string }
  | { type: 'auth'; message: string }

export type PushResult =
  | {
      ok: true
      remoteCalendarKey: string
      remoteEventId: string
      icalUid: string | null
      etag: string | null
      remoteUpdatedAt: string | null
      componentHashes: Record<string, { hash: string; googleInstanceId?: string }>
      rawPayload?: string | null
      notBumped?: boolean
      dualWrite?: {
        google_event_id: string
        google_calendar_id: string
        google_ical_uid: string | null
      }
    }
  | { ok: false; error: PushError }

export interface DeleteResult {
  ok: boolean
  alreadyGone?: boolean
  error?: PushError
}

export interface LinkSnapshot {
  activityId: string
  remoteCalendarKey: string | null
  remoteEventId: string
  icalUid: string | null
}

export interface CalendarSyncAdapter {
  readonly provider: ProviderId
  listCalendars(ctx: SyncContext): Promise<RemoteCalendar[]>
  pullChanges(ctx: SyncContext, calendars: CalendarCursorState[]): Promise<PullBatch>
  pushActivity(
    ctx: SyncContext,
    series: LocalSeries,
    target: PushTarget,
    link: LinkState | null,
    opts: { force: boolean; nonce?: string }
  ): Promise<PushResult>
  deleteActivity(ctx: SyncContext, link: LinkSnapshot): Promise<DeleteResult>
  teardown(ctx: SyncContext): Promise<void>
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * CalDAV href 정규화: 항상 origin을 제거한 pathname 추출 + percent-encoding 통일.
 */
export function canonicalizeCalDavHref(hrefOrUrl: string): string {
  const raw = hrefOrUrl.trim()
  if (!raw) return ''
  let path = raw
  if (/^https?:\/\//i.test(raw)) {
    try {
      path = new URL(raw).pathname
    } catch {
      path = raw
    }
  }
  const qIdx = path.indexOf('?')
  if (qIdx >= 0) path = path.slice(0, qIdx)
  const hashIdx = path.indexOf('#')
  if (hashIdx >= 0) path = path.slice(0, hashIdx)

  const hasTrailing = path.endsWith('/') && path.length > 1
  const segments = path
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return encodeURI(decodeURIComponent(seg)).replace(/#/g, '%23').replace(/\?/g, '%3F')
      } catch {
        return seg
      }
    })
  let joined = `/${segments.join('/')}`
  if (hasTrailing && !joined.endsWith('/')) joined = `${joined}/`
  return joined
}

/**
 * Naver 사용자 ID가 포함된 href에서 ID 부분을 비식별 별칭으로 치환한다.
 */
export function redactHref(href: string | null | undefined): string {
  if (!href) return ''
  return canonicalizeCalDavHref(href)
    .replace(/(\/caldav\/(?:users\/)?|\/principals\/users\/|\/calendars\/)([^/]+)/gi, '$1<NAVER_ID>')
}

/**
 * UI/DB 표시용 Naver 아이디 마스킹 (`ab***` 형태).
 */
export function maskNaverId(rawId: string): string {
  const shortId = rawId.trim().replace(/@naver\.com$/i, '')
  if (shortId.length <= 2) return `${shortId[0] || '*'}***`
  return `${shortId.slice(0, 2)}***`
}

/**
 * 시간 일정: UTC 초 단위 ISO (`...Z`) / 종일 일정: KST 날짜 (`YYYY-MM-DD`).
 */
export function toOccKey(isoOrDate: string, isAllDay: boolean): OccKey {
  if (isAllDay) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate
    return toZonedYmd(isoOrDate, 'Asia/Seoul')
  }
  const parsed = Date.parse(isoOrDate)
  if (!Number.isFinite(parsed)) return isoOrDate
  return new Date(Math.floor(parsed / 1000) * 1000).toISOString().replace('.000Z', 'Z')
}

export function occKeyToUtcIso(occKey: OccKey, isAllDay: boolean): string {
  if (!isAllDay) return occKey
  const ymd = occKey.slice(0, 10)
  return zonedYmdToUtcIso(ymd, 'start', 'Asia/Seoul')
}

export function normalizeKstAllDayMidnight(iso: string): string {
  const ymd = toZonedYmd(iso, 'Asia/Seoul')
  return zonedYmdToUtcIso(ymd, 'start', 'Asia/Seoul')
}
