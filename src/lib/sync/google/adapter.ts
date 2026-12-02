import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { google, type calendar_v3 } from 'googleapis'
import pLimit from 'p-limit'
import {
  fromGoogleEventId,
  readCalentaskTag,
  toGoogleEventId,
} from '@/lib/google/correlation'
import {
  eventTimesToUtc,
  toGoogleAllDayRange,
  toZonedIso,
  zonedYmdToUtcIso,
} from '@/lib/google/eventTime'
import { buildSafeRedirect } from '@/lib/sync/oauthState'
import {
  hashComponentProjection,
  normalizeLocation,
  normalizeReminders,
  type ProjectedComponent,
  type ProjectedSeries,
  type ProjectionOptions,
} from '@/lib/sync/projection'
import { normalizeRRuleString } from '@/lib/sync/rrule'
import {
  occKeyToUtcIso,
  sha256Hex,
  toOccKey,
  type CalendarCursorState,
  type CalendarSyncAdapter,
  type CanonicalComponent,
  type CanonicalSeries,
  type DeleteResult,
  type LinkSnapshot,
  type LinkState,
  type LocalSeries,
  type OccKey,
  type PullBatch,
  type PushError,
  type PushResult,
  type PushTarget,
  type RemoteCalendar,
  type RelocationTarget,
  type RemoteChange,
  type SyncContext,
} from '@/lib/sync/types'

/** 웹훅 채널 조기 갱신 임계: 36시간 (N1) */
export const GOOGLE_WATCH_RENEW_THRESHOLD_MS = 36 * 60 * 60 * 1000
const SEED_PAST_MS = 365 * 24 * 60 * 60 * 1000

export function buildGoogleOAuthClient(refreshToken: string) {
  const oauth2Client = new google.auth.OAuth2(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    buildSafeRedirect('/api/auth/google/callback')
  )
  oauth2Client.setCredentials({ refresh_token: refreshToken })
  return oauth2Client
}

function classifyGoogleError(err: unknown): PushError {
  const e = err as {
    code?: number
    status?: number
    message?: string
    response?: { status?: number; headers?: Record<string, string>; data?: { error?: { message?: string; errors?: Array<{ reason?: string }> } } }
  }
  const status = e?.response?.status ?? e?.status ?? e?.code
  const msg = e?.response?.data?.error?.message || e?.message || 'Google Calendar 오류'
  const reason = e?.response?.data?.error?.errors?.[0]?.reason || ''

  if (
    status === 401 ||
    msg.includes('invalid_grant') ||
    msg.includes('invalid_credentials') ||
    reason === 'authError'
  ) {
    return { type: 'auth', message: msg }
  }
  if (status === 412 || reason === 'conditionNotMet') {
    return { type: 'stale', message: msg }
  }
  if (
    status === 403 &&
    (reason === 'forbidden' || reason === 'insufficientPermissions' || msg.includes('writer') || msg.includes('read-only'))
  ) {
    return { type: 'permanent', reason: 'read_only', message: msg }
  }
  if (msg.includes('Event type cannot be changed')) {
    return { type: 'permanent', reason: 'event_type', message: msg }
  }
  if (status === 400 && !msg.includes('syncToken')) {
    return { type: 'permanent', reason: 'invalid', message: msg }
  }
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
    const retryAfter = Number(e?.response?.headers?.['retry-after'])
    return {
      type: 'transient',
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      message: msg,
    }
  }
  return { type: 'transient', message: msg }
}

function parseGoogleEventComponent(ev: calendar_v3.Schema$Event): {
  comp: CanonicalComponent
  exdates: OccKey[]
  preservedRecurrence: string[]
} | null {
  const times = eventTimesToUtc(ev)
  if (!times) return null

  const exdates: OccKey[] = []
  const preservedRecurrence: string[] = []
  let rrule: string | null = null

  for (const line of ev.recurrence || []) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (/^RRULE:/i.test(trimmed)) {
      if (!rrule) rrule = normalizeRRuleString(trimmed, times.isAllDay)
      continue
    }
    if (/^EXDATE/i.test(trimmed)) {
      const colonIdx = trimmed.indexOf(':')
      if (colonIdx !== -1) {
        const valPart = trimmed.slice(colonIdx + 1)
        for (const token of valPart.split(',')) {
          const parsed = parseCompactIcalToOccKey(token.trim(), times.isAllDay)
          if (parsed) exdates.push(parsed)
        }
      }
      continue
    }
    preservedRecurrence.push(trimmed)
  }

  const reminders =
    ev.reminders?.useDefault === false && Array.isArray(ev.reminders.overrides)
      ? ev.reminders.overrides
          .filter((r) => typeof r.minutes === 'number')
          .map((r) => ({ method: r.method || 'popup', minutes: Number(r.minutes) }))
      : []

  return {
    comp: {
      title: ev.summary || '',
      description: ev.description || '',
      location: ev.location ? String(ev.location) : null,
      startTime: times.startTime,
      endTime: times.endTime,
      isAllDay: times.isAllDay,
      rrule,
      reminders,
    },
    exdates,
    preservedRecurrence,
  }
}

function parseCompactIcalToOccKey(raw: string, isAllDay: boolean): OccKey | null {
  if (!raw) return null
  const mDate = /^(\d{4})(\d{2})(\d{2})$/.exec(raw)
  if (mDate) {
    const ymd = `${mDate[1]}-${mDate[2]}-${mDate[3]}`
    return isAllDay ? ymd : zonedYmdToUtcIso(ymd, 'start', 'Asia/Seoul')
  }
  const mDt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(raw)
  if (!mDt) return null
  const iso = mDt[7]
    ? `${mDt[1]}-${mDt[2]}-${mDt[3]}T${mDt[4]}:${mDt[5]}:${mDt[6]}Z`
    : `${mDt[1]}-${mDt[2]}-${mDt[3]}T${mDt[4]}:${mDt[5]}:${mDt[6]}+09:00`
  return toOccKey(iso, isAllDay)
}

function formatGoogleOriginalStartParam(occKey: OccKey, isAllDay: boolean): string {
  if (isAllDay) return occKey.slice(0, 10)
  return occKeyToUtcIso(occKey, false)
}

function buildGoogleEventTimePayload(comp: CanonicalComponent): {
  start: calendar_v3.Schema$EventDateTime
  end: calendar_v3.Schema$EventDateTime
} {
  if (comp.isAllDay) {
    const range = toGoogleAllDayRange(comp.startTime, comp.endTime, 'Asia/Seoul')
    return {
      start: { date: range.start, dateTime: null, timeZone: null },
      end: { date: range.end, dateTime: null, timeZone: null },
    }
  }
  return {
    start: { date: null, dateTime: toZonedIso(comp.startTime, 'Asia/Seoul'), timeZone: 'Asia/Seoul' },
    end: { date: null, dateTime: toZonedIso(comp.endTime, 'Asia/Seoul'), timeZone: 'Asia/Seoul' },
  }
}

export class GoogleAdapter implements CalendarSyncAdapter {
  readonly provider = 'google' as const

  private calendarClient(ctx: SyncContext): { auth: ReturnType<typeof buildGoogleOAuthClient>; calendar: calendar_v3.Calendar } {
    if (ctx.credentials.provider !== 'google') {
      throw new Error('잘못된 자격 증명 타입입니다(google 필요).')
    }
    const auth = buildGoogleOAuthClient(ctx.credentials.refresh_token)
    return { auth, calendar: google.calendar({ version: 'v3', auth }) }
  }

  async listCalendars(ctx: SyncContext): Promise<RemoteCalendar[]> {
    const { calendar } = this.calendarClient(ctx)
    const res = await calendar.calendarList.list({ minAccessRole: 'reader', maxResults: 250 })
    const items = res.data.items || []
    return items
      .filter((c) => Boolean(c.id))
      .map((c) => {
        const remoteKey = String(c.id) // 실제 ID만 저장 ('primary' 금지)
        const isWritable = c.accessRole === 'owner' || c.accessRole === 'writer'
        const displayName = c.summaryOverride || c.summary || remoteKey
        const mirrorSuspect =
          remoteKey.includes('#holiday@group.v.calendar.google.com') ||
          (!isWritable && /naver|네이버|holiday|공휴일/i.test(displayName))
        return {
          remoteKey,
          displayName,
          color: c.backgroundColor || null,
          isWritable,
          supportsVevent: true,
          isPrimary: Boolean(c.primary),
          mirrorSuspect,
        }
      })
  }

  async pullChanges(ctx: SyncContext, calendars: CalendarCursorState[]): Promise<PullBatch> {
    const { calendar } = this.calendarClient(ctx)
    const limit = pLimit(3)
    let tombstoneSeen = false

    const calendarResults = await Promise.all(
      calendars
        .filter((cal) => cal.syncRole !== 'ignore')
        .map((cal) =>
          limit(async () => {
            if (Date.now() > ctx.deadlineAt) {
              return {
                calendarKey: cal.remoteKey,
                changes: [],
                nextCursor: {},
                complete: false,
                fullResync: false,
              }
            }

            const readOnly = !cal.isWritable || cal.syncRole === 'import'
            const items: calendar_v3.Schema$Event[] = []
            let nextSyncToken: string | undefined
            let fullResync = cal.fullResyncRequired || !cal.syncToken

            const fetchPages = async (useSyncToken: boolean) => {
              items.length = 0
              let pageToken: string | undefined
              const oneYearAgo = new Date(Date.now() - SEED_PAST_MS).toISOString()

              do {
                if (Date.now() > ctx.deadlineAt) return false
                const params: calendar_v3.Params$Resource$Events$List = {
                  calendarId: cal.remoteKey,
                  showDeleted: true,
                  singleEvents: false,
                  maxResults: 250,
                  pageToken,
                  ...(useSyncToken && cal.syncToken
                    ? { syncToken: cal.syncToken }
                    : { timeMin: oneYearAgo }),
                }
                const res = await calendar.events.list(params)
                if (res.data.items) items.push(...res.data.items)
                pageToken = res.data.nextPageToken || undefined
                if (res.data.nextSyncToken) nextSyncToken = res.data.nextSyncToken
              } while (pageToken)
              return true
            }

            let complete = false
            try {
              complete = await fetchPages(!fullResync)
            } catch (err) {
              const gErr = err as { code?: number; status?: number; response?: { status?: number } }
              const status = gErr?.response?.status ?? gErr?.status ?? gErr?.code
              if (status === 410) {
                // syncToken 만료 → 안전 재시드 (R-1)
                fullResync = true
                complete = await fetchPages(false)
              } else if (status === 404) {
                return {
                  calendarKey: cal.remoteKey,
                  changes: [],
                  nextCursor: {},
                  complete: true,
                  fullResync: false,
                  removed: true,
                }
              } else {
                const classified = classifyGoogleError(err)
                if (classified.type === 'auth') {
                  throw Object.assign(new Error(classified.message), { code: 'AUTH_FAILED' })
                }
                ctx.log.warn('Google pullChanges error', { calendarKey: cal.remoteKey, msg: classified.message })
                return {
                  calendarKey: cal.remoteKey,
                  changes: [],
                  nextCursor: {},
                  complete: false,
                  fullResync,
                }
              }
            }

            const usedSyncToken = !fullResync && Boolean(cal.syncToken)

            // 마스터와 예외 인스턴스를 마스터 ID 기준으로 그룹핑
            const mastersById = new Map<string, calendar_v3.Schema$Event>()
            const instancesByMasterId = new Map<string, calendar_v3.Schema$Event[]>()
            const deletes: RemoteChange[] = []

            for (const ev of items) {
              if (!ev.id) continue
              // default 외 특수 Google 이벤트 타입은 수입 차단 (4.5-7)
              if (ev.eventType && ev.eventType !== 'default') continue

              if (ev.recurringEventId) {
                const list = instancesByMasterId.get(ev.recurringEventId) ?? []
                list.push(ev)
                instancesByMasterId.set(ev.recurringEventId, list)
                continue
              }

              if (ev.status === 'cancelled') {
                tombstoneSeen = true
                deletes.push({
                  kind: 'delete',
                  calendarKey: cal.remoteKey,
                  remoteEventId: ev.id,
                  evidence: 'tombstone',
                })
                continue
              }

              mastersById.set(ev.id, ev)
            }

            const upserts: RemoteChange[] = []
            for (const [masterId, ev] of mastersById.entries()) {
              const parsedMaster = parseGoogleEventComponent(ev)
              if (!parsedMaster) continue

              const exSet = new Set<OccKey>(parsedMaster.exdates)
              const overrides: Record<OccKey, CanonicalComponent | 'cancelled'> = {}
              const restoredExdates: OccKey[] = []

              const relatedInstances = instancesByMasterId.get(masterId) || []
              for (const inst of relatedInstances) {
                const origTime = inst.originalStartTime
                const origIso = origTime?.dateTime || (origTime?.date ? zonedYmdToUtcIso(origTime.date, 'start', 'Asia/Seoul') : null)
                if (!origIso) continue
                const occKey = toOccKey(origIso, parsedMaster.comp.isAllDay)

                if (inst.status === 'cancelled') {
                  exSet.add(occKey)
                  delete overrides[occKey]
                  continue
                }

                if (usedSyncToken && !exSet.has(occKey)) {
                  restoredExdates.push(occKey)
                }
                const parsedInst = parseGoogleEventComponent(inst)
                if (parsedInst && !exSet.has(occKey)) {
                  overrides[occKey] = { ...parsedInst.comp, rrule: null }
                }
              }

              const series: CanonicalSeries = {
                uid: ev.iCalUID || masterId,
                remoteEventId: masterId,
                remoteCalendarKey: cal.remoteKey,
                etag: ev.etag || null,
                remoteUpdatedAt: ev.updated || null,
                readOnly,
                calentaskTagId: readCalentaskTag(ev),
                master: parsedMaster.comp,
                overrides,
                exdates: [...exSet].sort(),
                restoredExdates,
                preservedRecurrence: parsedMaster.preservedRecurrence,
                incrementalDelta: usedSyncToken,
              }
              upserts.push({ kind: 'upsert', calendarKey: cal.remoteKey, series })
            }

            // 마스터 없이 단독으로 내려온 증분 예외 인스턴스(기존 반복 시리즈 수정/삭제만 온 경우)
            for (const [masterId, instList] of instancesByMasterId.entries()) {
              if (mastersById.has(masterId)) continue
              try {
                const masterRes = await calendar.events.get({
                  calendarId: cal.remoteKey,
                  eventId: masterId,
                })
                const masterEv = masterRes.data
                if (!masterEv || masterEv.status === 'cancelled') continue
                const parsedMaster = parseGoogleEventComponent(masterEv)
                if (!parsedMaster) continue

                const exSet = new Set<OccKey>(parsedMaster.exdates)
                const overrides: Record<OccKey, CanonicalComponent | 'cancelled'> = {}
                const restoredExdates: OccKey[] = []

                for (const inst of instList) {
                  const origTime = inst.originalStartTime
                  const origIso = origTime?.dateTime || (origTime?.date ? zonedYmdToUtcIso(origTime.date, 'start', 'Asia/Seoul') : null)
                  if (!origIso) continue
                  const occKey = toOccKey(origIso, parsedMaster.comp.isAllDay)
                  if (inst.status === 'cancelled') {
                    exSet.add(occKey)
                  } else {
                    if (usedSyncToken && !exSet.has(occKey)) {
                      restoredExdates.push(occKey)
                    }
                    const parsedInst = parseGoogleEventComponent(inst)
                    if (parsedInst && !exSet.has(occKey)) {
                      overrides[occKey] = { ...parsedInst.comp, rrule: null }
                    }
                  }
                }

                upserts.push({
                  kind: 'upsert',
                  calendarKey: cal.remoteKey,
                  series: {
                    uid: masterEv.iCalUID || masterId,
                    remoteEventId: masterId,
                    remoteCalendarKey: cal.remoteKey,
                    etag: masterEv.etag || null,
                    remoteUpdatedAt: masterEv.updated || null,
                    readOnly,
                    calentaskTagId: readCalentaskTag(masterEv),
                    master: parsedMaster.comp,
                    overrides,
                    exdates: [...exSet].sort(),
                    restoredExdates,
                    preservedRecurrence: parsedMaster.preservedRecurrence,
                    incrementalDelta: usedSyncToken,
                  },
                })
              } catch {
                // 마스터를 못 읽으면 무시
              }
            }

            return {
              calendarKey: cal.remoteKey,
              changes: [...upserts, ...deletes],
              nextCursor: complete && nextSyncToken ? { syncToken: nextSyncToken } : {},
              complete,
              fullResync,
            }
          })
        )
    )

    return {
      calendars: calendarResults,
      tombstoneSeen,
    }
  }

  async pushActivity(
    ctx: SyncContext,
    series: LocalSeries,
    target: PushTarget,
    link: LinkState | null,
    opts: { force: boolean; nonce?: string }
  ): Promise<PushResult> {
    if (link?.readOnly) {
      return {
        ok: false,
        error: { type: 'permanent', reason: 'read_only', message: '읽기 전용 Google 일정입니다.' },
      }
    }

    const { calendar } = this.calendarClient(ctx)
    const projOpts: ProjectionOptions = {
      includeReminders: ctx.connection.capabilities?.reminders === true,
      isPrivate: target.isPrivate,
      provider: 'google',
      reminderMethodPolicy: 'preserve',
      includeLocation: ctx.includeLocation === true,
    }

    const timesPayload = buildGoogleEventTimePayload(series.master)
    const recurrenceLines: string[] = []
    if (series.master.rrule) {
      const normalized = normalizeRRuleString(series.master.rrule, series.master.isAllDay)
      if (normalized) recurrenceLines.push(`RRULE:${normalized}`)
    }
    // v2 Google push는 마스터 recurrence에 EXDATE를 넣지 않고 instance delete로 통일(N9/4.5-5)
    if (link?.preservedRecurrence?.length) {
      for (const line of link.preservedRecurrence) {
        if (!/^EXDATE/i.test(line) && !/^RRULE:/i.test(line)) {
          recurrenceLines.push(line)
        }
      }
    }

    const privateProps: Record<string, string> = {
      calentask_id: series.activityId,
    }
    if (opts.force) {
      privateProps.calentask_resend = opts.nonce || randomUUID()
    }

    const existingBase = (link?.baseSnapshot as ProjectedSeries | null | undefined) ?? null
    const existingBaseMasterRemCount = existingBase?.master?.reminders?.length ?? 0
    const normalizedMasterReminders = normalizeReminders(series.master.reminders, projOpts)

    // C2: useDefault=true 보호 — 기존 base에 알림이 있었고 이번에 지운 경우에만 overrides=[] 전송
    const masterRemindersPayload: Pick<calendar_v3.Schema$Event, 'reminders'> = ctx.connection
      .capabilities?.reminders
      ? normalizedMasterReminders.length > 0
        ? {
            reminders: {
              useDefault: false,
              overrides: normalizedMasterReminders.map((r) => ({
                method: r.method,
                minutes: r.minutes,
              })),
            },
          }
        : existingBaseMasterRemCount > 0
          ? {
              reminders: {
                useDefault: false,
                overrides: [],
              },
            }
          : {}
      : {}

    // F3: 이전 비공개 상태에서 해제될 때만 visibility: 'default' 명시
    const wasPrivate = Boolean(
      existingBase?.master &&
        existingBase.master.title === '바쁨' &&
        existingBase.master.description === ''
    )
    const visibilityValue = target.isPrivate ? 'private' : wasPrivate ? 'default' : undefined

    const colorEnabled = target.eventColorMode === 'category_and_activity'
    const colorPayload: Partial<calendar_v3.Schema$Event> = colorEnabled
      ? target.colorId
        ? { colorId: target.colorId }
        : link?.presentationHash
          ? { colorId: null as unknown as string }
          : {}
      : {}

    const masterLocalLocation = normalizeLocation(series.master.location)
    const masterBaseLocation = normalizeLocation(existingBase?.master?.location)

    const requestBody: calendar_v3.Schema$Event = {
      summary: target.isPrivate ? '바쁨' : series.master.title || '제목 없음',
      description: target.isPrivate ? '' : series.master.description || '',
      ...(target.isPrivate
        ? { location: '' }
        : ctx.includeLocation
          ? masterLocalLocation
            ? { location: masterLocalLocation }
            : masterBaseLocation
              ? { location: '' }
              : {}
          : {}),
      ...timesPayload,
      visibility: visibilityValue,
      ...colorPayload,
      extendedProperties: { private: privateProps },
      recurrence: recurrenceLines.length > 0 ? recurrenceLines : undefined,
      ...masterRemindersPayload,
    }

    let currentCalKey = link?.remoteCalendarKey
    if (currentCalKey === 'primary') {
      // 레거시 'primary' 정규화
      const calList = await this.listCalendars(ctx)
      const primaryCal = calList.find((c) => c.isPrimary)
      currentCalKey = primaryCal?.remoteKey || target.calendarKey
    }

    let remoteEventId = link?.remoteEventId || toGoogleEventId(series.activityId)
    let activeCalKey = currentCalKey || target.calendarKey
    let currentEtag = link?.etag || null
    let remoteUpdatedAt = link?.remoteUpdatedAt || null
    let icalUid = link?.icalUid || null
    let instanceCacheInvalidated = false
    let moveBlockedSignature: string | null = null

    const prevUpdatedAt = link?.remoteUpdatedAt || null

    const patchMasterWithColorFallback = async (
      calId: string,
      evId: string,
      body: calendar_v3.Schema$Event,
      headers?: Record<string, string>
    ) => {
      try {
        return await calendar.events.patch(
          { calendarId: calId, eventId: evId, requestBody: body },
          headers ? { headers } : undefined
        )
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status
        if (status === 400 && 'colorId' in body) {
          const withoutColor = { ...body }
          delete withoutColor.colorId
          return await calendar.events.patch(
            { calendarId: calId, eventId: evId, requestBody: withoutColor },
            headers ? { headers } : undefined
          )
        }
        throw err
      }
    }

    try {
      if (!link) {
        // 신규 insert (409 tombstone 시 patch status=confirmed 부활)
        const insertBody: calendar_v3.Schema$Event = {
          ...requestBody,
          id: remoteEventId,
          status: 'confirmed',
          ...(requestBody.colorId === null ? { colorId: undefined } : {}),
        }
        try {
          const insRes = await calendar.events.insert({
            calendarId: target.calendarKey,
            requestBody: insertBody,
          })
          remoteEventId = insRes.data.id || remoteEventId
          activeCalKey = target.calendarKey
          currentEtag = insRes.data.etag || null
          remoteUpdatedAt = insRes.data.updated || new Date().toISOString()
          icalUid = insRes.data.iCalUID || icalUid
        } catch (insErr) {
          const code =
            (insErr as { code?: number; status?: number; response?: { status?: number } })?.response
              ?.status ?? (insErr as { code?: number })?.code
          if (code === 409) {
            const patchRes = await patchMasterWithColorFallback(target.calendarKey, remoteEventId, {
              ...requestBody,
              status: 'confirmed',
            })
            currentEtag = patchRes.data.etag || null
            remoteUpdatedAt = patchRes.data.updated || new Date().toISOString()
            icalUid = patchRes.data.iCalUID || icalUid
            activeCalKey = target.calendarKey
          } else {
            throw insErr
          }
        }
      } else {
        // 위치 이동 필요 시 events.move (400/403 공유/권한 실패 시 제자리 patch + 반복 move 차단 BUG-09)
        if (currentCalKey && currentCalKey !== target.calendarKey) {
          const movePair = `${currentCalKey}=>${target.calendarKey}`
          const alreadyBlocked = !opts.force && link.componentHashes?.__move_blocked?.hash === movePair
          if (alreadyBlocked) {
            moveBlockedSignature = movePair
          } else {
            try {
              const moveRes = await calendar.events.move({
                calendarId: currentCalKey,
                eventId: remoteEventId,
                destination: target.calendarKey,
              })
              activeCalKey = target.calendarKey
              currentEtag = moveRes.data.etag || null
              instanceCacheInvalidated = true
            } catch (moveErr) {
              const moveStatus = (moveErr as { response?: { status?: number } })?.response?.status
              if (moveStatus === 400 || moveStatus === 403) {
                ctx.log.warn('Google events.move blocked; falling back to in-place patch', {
                  from: currentCalKey,
                  to: target.calendarKey,
                  status: moveStatus,
                })
                activeCalKey = currentCalKey
                moveBlockedSignature = movePair
              } else {
                throw moveErr
              }
            }
          }
        }

        const headers = currentEtag ? { 'If-Match': currentEtag } : undefined
        try {
          const patchRes = await patchMasterWithColorFallback(
            activeCalKey,
            remoteEventId,
            {
              ...requestBody,
              status: link.syncState === 'remote_deleted' ? 'confirmed' : undefined,
            },
            headers
          )
          currentEtag = patchRes.data.etag || currentEtag
          remoteUpdatedAt = patchRes.data.updated || remoteUpdatedAt
          icalUid = patchRes.data.iCalUID || icalUid
        } catch (patchErr) {
          const status = (patchErr as { response?: { status?: number } })?.response?.status
          if (status === 404 || status === 410) {
            // 원격이 완전히 없어진 경우 복구 (insert 409 시 patch status=confirmed 재부활 BUG-09)
            try {
              const insRes = await calendar.events.insert({
                calendarId: activeCalKey,
                requestBody: {
                  ...requestBody,
                  id: toGoogleEventId(series.activityId),
                  status: 'confirmed',
                  ...(requestBody.colorId === null ? { colorId: undefined } : {}),
                },
              })
              remoteEventId = insRes.data.id || remoteEventId
              currentEtag = insRes.data.etag || null
              remoteUpdatedAt = insRes.data.updated || new Date().toISOString()
              icalUid = insRes.data.iCalUID || icalUid
              instanceCacheInvalidated = true
            } catch (reviveInsErr) {
              const reviveStatus = (reviveInsErr as { response?: { status?: number } })?.response?.status
              if (reviveStatus === 409) {
                const patchRevived = await patchMasterWithColorFallback(
                  activeCalKey,
                  toGoogleEventId(series.activityId),
                  { ...requestBody, status: 'confirmed' }
                )
                remoteEventId = patchRevived.data.id || toGoogleEventId(series.activityId)
                currentEtag = patchRevived.data.etag || null
                remoteUpdatedAt = patchRevived.data.updated || new Date().toISOString()
                icalUid = patchRevived.data.iCalUID || icalUid
                instanceCacheInvalidated = true
              } else {
                throw reviveInsErr
              }
            }
          } else {
            throw patchErr
          }
        }
      }
    } catch (err) {
      return { ok: false, error: classifyGoogleError(err) }
    }

    const notBumped = Boolean(
      opts.force && prevUpdatedAt && remoteUpdatedAt && prevUpdatedAt === remoteUpdatedAt
    )

    // 회차(overrides + exdates) 처리 — 마스터 완료 후 실행 (4.5-4, R5①)
    const nextComponentHashes: Record<string, { hash: string; googleInstanceId?: string }> = {}
    if (moveBlockedSignature) {
      nextComponentHashes.__move_blocked = { hash: moveBlockedSignature }
    }
    const prevHashes = instanceCacheInvalidated ? {} : (link?.componentHashes || {})
    const isAllDayMaster = Boolean(series.master.isAllDay)

    const resolveInstanceId = async (occKey: OccKey): Promise<calendar_v3.Schema$Event | null> => {
      const cachedId = prevHashes[occKey]?.googleInstanceId
      if (cachedId) {
        try {
          const getRes = await calendar.events.get({ calendarId: activeCalKey, eventId: cachedId })
          if (getRes.data?.id) return getRes.data
        } catch {
          // 캐시 무효 시 originalStart로 재조회
        }
      }
      const listRes = await calendar.events.instances({
        calendarId: activeCalKey,
        eventId: remoteEventId,
        originalStart: formatGoogleOriginalStartParam(occKey, isAllDayMaster),
        showDeleted: true,
        maxResults: 5,
      })
      return (listRes.data.items || [])[0] || null
    }

    try {
      const exdateKeys = new Set<OccKey>(series.exdates.map((e) => e.occKey))

      // 1) EXDATE instance delete
      for (const ex of series.exdates) {
        const cached = prevHashes[ex.occKey]
        if (!opts.force && cached?.hash === 'EXDATE') {
          nextComponentHashes[ex.occKey] = cached
          continue
        }
        const inst = await resolveInstanceId(ex.occKey)
        if (inst?.id) {
          if (inst.status !== 'cancelled') {
            await calendar.events.delete({ calendarId: activeCalKey, eventId: inst.id })
          }
          nextComponentHashes[ex.occKey] = { hash: 'EXDATE', googleInstanceId: inst.id }
        } else {
          nextComponentHashes[ex.occKey] = { hash: 'EXDATE' }
        }
      }

      // 2) Active overrides patch
      const presentationUnchanged = Boolean(
        target.nextPresentationHash &&
          (target.prevPresentationHash ?? link?.presentationHash ?? null) ===
            target.nextPresentationHash
      )
      for (const ov of series.overrides) {
        if (exdateKeys.has(ov.occKey)) continue
        const ovHash = hashComponentProjection(ov.component, projOpts)
        const cached = prevHashes[ov.occKey]
        if (
          !opts.force &&
          (!colorEnabled || presentationUnchanged) &&
          cached &&
          cached.hash === ovHash &&
          cached.googleInstanceId
        ) {
          nextComponentHashes[ov.occKey] = cached
          continue
        }

        const inst = await resolveInstanceId(ov.occKey)
        if (!inst?.id) continue

        const ovTimes = buildGoogleEventTimePayload(ov.component)
        const prevOvSnap = existingBase?.overrides?.[ov.occKey]
        const prevOvRemCount =
          prevOvSnap && prevOvSnap !== 'cancelled'
            ? (prevOvSnap as ProjectedComponent).reminders.length
            : 0
        const ovBaseLocation =
          prevOvSnap && prevOvSnap !== 'cancelled'
            ? normalizeLocation((prevOvSnap as ProjectedComponent).location)
            : ''
        const ovLocalLocation = normalizeLocation(ov.component.location)
        const normOvRem = normalizeReminders(ov.component.reminders, projOpts)
        const ovRemindersPayload: Pick<calendar_v3.Schema$Event, 'reminders'> = ctx.connection
          .capabilities?.reminders
          ? normOvRem.length > 0
            ? {
                reminders: {
                  useDefault: false,
                  overrides: normOvRem.map((r) => ({ method: r.method, minutes: r.minutes })),
                },
              }
            : prevOvRemCount > 0
              ? { reminders: { useDefault: false, overrides: [] } }
              : {}
          : {}

        const patched = await patchMasterWithColorFallback(activeCalKey, inst.id, {
          status: 'confirmed',
          summary: target.isPrivate ? '바쁨' : ov.component.title || '제목 없음',
          description: target.isPrivate ? '' : ov.component.description || '',
          ...(target.isPrivate
            ? { location: '' }
            : ctx.includeLocation
              ? ovLocalLocation
                ? { location: ovLocalLocation }
                : ovBaseLocation
                  ? { location: '' }
                  : {}
              : {}),
          visibility: visibilityValue,
          ...colorPayload,
          ...ovTimes,
          ...ovRemindersPayload,
        })
        nextComponentHashes[ov.occKey] = {
          hash: ovHash,
          googleInstanceId: patched.data.id || inst.id,
        }
      }

      // 3) 기존 EXDATE였다가 복원된 회차(status=confirmed 복구)
      for (const [prevKey, prevVal] of Object.entries(prevHashes)) {
        if (prevKey.startsWith('__')) continue
        if (prevVal.hash === 'EXDATE' && !exdateKeys.has(prevKey) && !nextComponentHashes[prevKey]) {
          const inst = await resolveInstanceId(prevKey)
          if (inst?.id && inst.status === 'cancelled') {
            await calendar.events.patch({
              calendarId: activeCalKey,
              eventId: inst.id,
              requestBody: { status: 'confirmed' },
            })
          }
        }
      }
    } catch (instErr) {
      return { ok: false, error: classifyGoogleError(instErr) }
    }

    return {
      ok: true,
      remoteCalendarKey: activeCalKey,
      remoteEventId,
      icalUid,
      etag: currentEtag,
      remoteUpdatedAt,
      componentHashes: nextComponentHashes,
      notBumped,
      dualWrite: {
        google_event_id: remoteEventId,
        google_calendar_id: activeCalKey,
        google_ical_uid: icalUid,
      },
    }
  }

  async deleteActivity(ctx: SyncContext, link: LinkSnapshot): Promise<DeleteResult> {
    const { calendar } = this.calendarClient(ctx)
    let calendarId = link.remoteCalendarKey
    if (!calendarId || calendarId === 'primary') {
      const cals = await this.listCalendars(ctx).catch(() => [])
      calendarId = cals.find((c) => c.isPrimary)?.remoteKey || 'primary'
    }

    try {
      await calendar.events.delete({
        calendarId,
        eventId: link.remoteEventId,
      })
      return { ok: true }
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404 || status === 410) {
        return { ok: true, alreadyGone: true }
      }
      return { ok: false, error: classifyGoogleError(err) }
    }
  }

  /**
   * R4(I-6): 사라진 일정이 동기화하지 않는(ignore) 캘린더로 옮겨졌는지 찾는다.
   * Google은 캘린더 간 이동(events.move)에도 이벤트 ID·iCalUID가 유지되므로 iCalUID로 정확히 찾고,
   * 없으면 Calentask 태그(extendedProperties.private.calentask_id)로 찾는다. 같은 대상이 여러 캘린더에서
   * 나오면 확정하지 않는다(ambiguous).
   */
  async locateEvents(
    ctx: SyncContext,
    targets: RelocationTarget[],
    calendarKeys: string[]
  ): Promise<{
    found: Map<string, { calendarKey: string; remoteEventId: string }>
    ambiguous: Set<string>
    complete: boolean
  }> {
    const found = new Map<string, { calendarKey: string; remoteEventId: string }>()
    const ambiguous = new Set<string>()
    if (targets.length === 0 || calendarKeys.length === 0) return { found, ambiguous, complete: true }

    const { calendar } = this.calendarClient(ctx)
    let complete = true

    const listLive = async (
      params: calendar_v3.Params$Resource$Events$List
    ): Promise<calendar_v3.Schema$Event[] | null> => {
      try {
        const res = await calendar.events.list({ ...params, showDeleted: false, maxResults: 5 })
        return (res.data.items || []).filter((ev) => ev.status !== 'cancelled' && Boolean(ev.id))
      } catch (err) {
        const classified = classifyGoogleError(err)
        if (classified.type === 'auth') {
          throw Object.assign(new Error(classified.message), { code: 'AUTH_FAILED' })
        }
        const status = (err as { response?: { status?: number }; code?: number })?.response?.status
        if (status === 404 || status === 410) return []
        complete = false
        return null
      }
    }

    for (const t of targets) {
      if (Date.now() > ctx.deadlineAt) {
        complete = false
        break
      }
      const hits: Array<{ calendarKey: string; remoteEventId: string }> = []
      for (const calendarId of calendarKeys) {
        let items = t.uid ? await listLive({ calendarId, iCalUID: t.uid }) : []
        if (items && items.length === 0) {
          items = await listLive({ calendarId, privateExtendedProperty: [`calentask_id=${t.activityId}`] })
        }
        for (const ev of items || []) {
          hits.push({ calendarKey: calendarId, remoteEventId: String(ev.id) })
        }
      }
      if (hits.length === 1) found.set(t.key, hits[0])
      else if (hits.length > 1) ambiguous.add(t.key)
    }

    return { found, ambiguous, complete }
  }

  async teardown(ctx: SyncContext): Promise<void> {
    const { auth } = this.calendarClient(ctx)
    try {
      await auth.revokeToken(ctx.credentials.provider === 'google' ? ctx.credentials.refresh_token : '')
    } catch {
      // best-effort token revoke
    }
  }

  async stopWatchChannel(
    ctx: SyncContext,
    channelId: string,
    resourceId: string
  ): Promise<void> {
    const { calendar } = this.calendarClient(ctx)
    try {
      await calendar.channels.stop({
        requestBody: { id: channelId, resourceId },
      })
    } catch {
      // 이미 만료된 채널 무시
    }
  }

  async registerWatchChannel(
    ctx: SyncContext,
    calendarKey: string,
    webhookUrl: string
  ): Promise<{
    channelId: string
    resourceId: string | null
    tokenHash: string
    expiresAt: string
  }> {
    const { calendar } = this.calendarClient(ctx)
    const channelId = `sync-${randomUUID()}`
    const token = randomBytes(32).toString('base64url')
    const tokenHash = sha256Hex(token)

    const res = await calendar.events.watch({
      calendarId: calendarKey,
      requestBody: {
        id: channelId,
        type: 'web_hook',
        address: webhookUrl,
        token,
      },
    })

    const expMs = Number(res.data.expiration)
    const expiresAt = Number.isFinite(expMs) && expMs > 0
      ? new Date(expMs).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

    return {
      channelId,
      resourceId: res.data.resourceId || null,
      tokenHash,
      expiresAt,
    }
  }
}

export function resolveMatchedFromGoogleTagOrId(series: CanonicalSeries): string | null {
  return series.calentaskTagId || fromGoogleEventId(series.remoteEventId)
}
