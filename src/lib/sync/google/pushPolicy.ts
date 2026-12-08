import type { calendar_v3 } from 'googleapis'
import { toGoogleEventId } from '@/lib/google/correlation'
import type { LinkState, PushError, SyncLogger } from '@/lib/sync/types'

export function extractGoogleHttpStatus(err: unknown): number | undefined {
  const e = err as {
    code?: number
    status?: number
    response?: { status?: number }
  }
  return e?.response?.status ?? e?.status ?? e?.code
}

export function extractGoogleErrorMessage(err: unknown): string {
  const e = err as {
    message?: string
    response?: { data?: { error?: { message?: string } } }
  }
  return e?.response?.data?.error?.message || e?.message || 'Google Calendar 오류'
}

export function isGoogleEventTypeErrorMessage(msg: string): boolean {
  return /event type cannot be changed|cannot change the event type|event type must not have|'birthday' event type/i.test(
    msg
  )
}

export function isImmutableGoogleEvent(
  ev: Pick<calendar_v3.Schema$Event, 'eventType' | 'locked' | 'organizer' | 'guestsCanModify'> | null | undefined
): 'event_type' | 'immutable_remote' | null {
  if (!ev) return null
  if (ev.eventType && ev.eventType !== 'default') {
    return 'event_type'
  }
  if (ev.locked === true || (ev.organizer?.self === false && ev.guestsCanModify === false)) {
    return 'immutable_remote'
  }
  return null
}

export function classifyGoogleError(err: unknown): PushError {
  const e = err as {
    code?: number
    status?: number
    message?: string
    response?: {
      status?: number
      headers?: Record<string, string>
      data?: { error?: { message?: string; errors?: Array<{ reason?: string }> } }
    }
  }
  const status = extractGoogleHttpStatus(err)
  const msg = extractGoogleErrorMessage(err)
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
  if (isGoogleEventTypeErrorMessage(msg)) {
    return { type: 'permanent', reason: 'event_type', message: msg }
  }
  if (status === 400 && !msg.includes('syncToken')) {
    return { type: 'permanent', reason: 'invalid', message: msg }
  }
  if (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    reason === 'rateLimitExceeded' ||
    reason === 'userRateLimitExceeded'
  ) {
    const retryAfter = Number(e?.response?.headers?.['retry-after'])
    return {
      type: 'transient',
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      message: msg,
    }
  }
  return { type: 'transient', message: msg }
}

export interface GoogleCalendarPushApi {
  events: {
    insert: (params: {
      calendarId: string
      requestBody: calendar_v3.Schema$Event
    }) => Promise<{ data: calendar_v3.Schema$Event }>
    patch: (
      params: {
        calendarId: string
        eventId: string
        requestBody: calendar_v3.Schema$Event
      },
      options?: { headers?: Record<string, string> }
    ) => Promise<{ data: calendar_v3.Schema$Event }>
    move: (params: {
      calendarId: string
      eventId: string
      destination: string
    }) => Promise<{ data: calendar_v3.Schema$Event }>
    get: (params: {
      calendarId: string
      eventId: string
    }) => Promise<{ data: calendar_v3.Schema$Event }>
  }
  calendarList: {
    get: (params: { calendarId: string }) => Promise<{ data: calendar_v3.Schema$CalendarListEntry }>
  }
}

export type GoogleMasterPushOutcome =
  | {
      ok: true
      remoteEventId: string
      activeCalKey: string
      currentEtag: string | null
      remoteUpdatedAt: string | null
      icalUid: string | null
      instanceCacheInvalidated: boolean
      moveBlockedSignature: string | null
    }
  | {
      ok: false
      error: PushError
    }

export async function patchGoogleEventWithColorFallback(
  calendar: Pick<GoogleCalendarPushApi, 'events'>,
  calId: string,
  evId: string,
  body: calendar_v3.Schema$Event,
  headers?: Record<string, string>
): Promise<{ data: calendar_v3.Schema$Event }> {
  try {
    return await calendar.events.patch(
      { calendarId: calId, eventId: evId, requestBody: body },
      headers ? { headers } : undefined
    )
  } catch (err) {
    const status = extractGoogleHttpStatus(err)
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

export async function executeGoogleMasterPush(params: {
  calendar: GoogleCalendarPushApi
  activityId: string
  requestBody: calendar_v3.Schema$Event
  targetCalendarKey: string
  currentCalKey: string | null | undefined
  link: LinkState | null
  force: boolean
  log: Pick<SyncLogger, 'warn'>
}): Promise<GoogleMasterPushOutcome> {
  const { calendar, activityId, requestBody, targetCalendarKey, currentCalKey, link, force, log } = params
  const deterministicId = toGoogleEventId(activityId)
  let remoteEventId = link?.remoteEventId || deterministicId
  let activeCalKey = currentCalKey || targetCalendarKey
  let currentEtag = link?.etag || null
  let remoteUpdatedAt = link?.remoteUpdatedAt || null
  let icalUid = link?.icalUid || null
  let instanceCacheInvalidated = false
  let moveBlockedSignature: string | null = null

  const needsRecreate = Boolean(
    link && (link.syncState === 'remote_deleted' || link.componentHashes?.__needs_recreate)
  )

  const buildInsertBody = (withId?: string): calendar_v3.Schema$Event => ({
    ...requestBody,
    ...(withId ? { id: withId } : {}),
    status: 'confirmed',
    ...(requestBody.colorId === null ? { colorId: undefined } : {}),
  })

  const applyEventResponse = (data: calendar_v3.Schema$Event, calKey: string, invalidateCache: boolean) => {
    remoteEventId = data.id || remoteEventId
    activeCalKey = calKey
    currentEtag = data.etag || null
    remoteUpdatedAt = data.updated || new Date().toISOString()
    icalUid = data.iCalUID || icalUid
    if (invalidateCache) instanceCacheInvalidated = true
  }

  const insertOrRevive = async (destCalKey: string, allowFreshId: boolean) => {
    try {
      const insRes = await calendar.events.insert({
        calendarId: destCalKey,
        requestBody: buildInsertBody(deterministicId),
      })
      applyEventResponse(insRes.data, destCalKey, true)
      return
    } catch (insErr) {
      const insStatus = extractGoogleHttpStatus(insErr)
      if (insStatus !== 409) {
        throw insErr
      }
      try {
        const patchRevived = await patchGoogleEventWithColorFallback(
          calendar,
          destCalKey,
          deterministicId,
          { ...requestBody, status: 'confirmed' }
        )
        applyEventResponse(patchRevived.data, destCalKey, true)
        return
      } catch (revivePatchErr) {
        const revivePatchStatus = extractGoogleHttpStatus(revivePatchErr)
        if (allowFreshId && (revivePatchStatus === 403 || revivePatchStatus === 404 || revivePatchStatus === 410)) {
          // 결정적 ID가 Google 측에서 영구 소진(tombstone/권한 차단)된 경우 서버 발급 신규 ID로 생성 (calentask_id 태그로 매칭 유지)
          const freshRes = await calendar.events.insert({
            calendarId: destCalKey,
            requestBody: buildInsertBody(undefined),
          })
          applyEventResponse(freshRes.data, destCalKey, true)
          return
        }
        throw revivePatchErr
      }
    }
  }

  const diagnoseRemoteEvent = async (
    calKey: string,
    evId: string
  ): Promise<'gone' | 'event_type' | 'immutable_remote' | 'live' | 'unknown'> => {
    try {
      const res = await calendar.events.get({ calendarId: calKey, eventId: evId })
      if (!res.data || res.data.status === 'cancelled') {
        return 'gone'
      }
      const imm = isImmutableGoogleEvent(res.data)
      if (imm) return imm
      return 'live'
    } catch (err) {
      const status = extractGoogleHttpStatus(err)
      if (status === 404 || status === 410) return 'gone'
      return 'unknown'
    }
  }

  const diagnoseCalendarAccess = async (calKey: string): Promise<'read_only' | 'writable' | 'unknown'> => {
    try {
      const res = await calendar.calendarList.get({ calendarId: calKey })
      const role = res.data?.accessRole
      if (role === 'reader' || role === 'freeBusyReader') return 'read_only'
      if (role === 'owner' || role === 'writer') return 'writable'
      return 'unknown'
    } catch {
      return 'unknown'
    }
  }

  try {
    if (!link) {
      try {
        const insRes = await calendar.events.insert({
          calendarId: targetCalendarKey,
          requestBody: buildInsertBody(remoteEventId),
        })
        applyEventResponse(insRes.data, targetCalendarKey, false)
      } catch (insErr) {
        if (extractGoogleHttpStatus(insErr) === 409) {
          const patchRes = await patchGoogleEventWithColorFallback(
            calendar,
            targetCalendarKey,
            remoteEventId,
            { ...requestBody, status: 'confirmed' }
          )
          applyEventResponse(patchRes.data, targetCalendarKey, false)
        } else {
          throw insErr
        }
      }
    } else {
      let handledByRecreate = false

      if (needsRecreate && currentCalKey && currentCalKey !== targetCalendarKey) {
        await insertOrRevive(targetCalendarKey, true)
        handledByRecreate = true
      }

      if (!handledByRecreate && currentCalKey && currentCalKey !== targetCalendarKey) {
        const movePair = `${currentCalKey}=>${targetCalendarKey}`
        const alreadyBlocked = !force && link.componentHashes?.__move_blocked?.hash === movePair
        if (alreadyBlocked) {
          moveBlockedSignature = movePair
        } else {
          try {
            const moveRes = await calendar.events.move({
              calendarId: currentCalKey,
              eventId: remoteEventId,
              destination: targetCalendarKey,
            })
            activeCalKey = targetCalendarKey
            currentEtag = moveRes.data.etag || null
            instanceCacheInvalidated = true
          } catch (moveErr) {
            const moveStatus = extractGoogleHttpStatus(moveErr)
            if (moveStatus === 404 || moveStatus === 410) {
              await insertOrRevive(targetCalendarKey, true)
              handledByRecreate = true
            } else if (moveStatus === 400 || moveStatus === 403) {
              const diag = await diagnoseRemoteEvent(currentCalKey, remoteEventId)
              if (diag === 'gone') {
                await insertOrRevive(targetCalendarKey, true)
                handledByRecreate = true
              } else if (diag === 'event_type') {
                return {
                  ok: false,
                  error: {
                    type: 'permanent',
                    reason: 'event_type',
                    message: 'Google 특수 일정(생일 등)은 수정할 수 없어 읽기 전용으로 보호됩니다.',
                  },
                }
              } else if (diag === 'immutable_remote') {
                return {
                  ok: false,
                  error: {
                    type: 'permanent',
                    reason: 'immutable_remote',
                    message: '주최자 권한이 없거나 잠긴 Google 일정이라 읽기 전용으로 보호됩니다.',
                  },
                }
              } else {
                log.warn('Google events.move blocked; falling back to in-place patch', {
                  from: currentCalKey,
                  to: targetCalendarKey,
                  status: moveStatus,
                })
                activeCalKey = currentCalKey
                moveBlockedSignature = movePair
              }
            } else {
              throw moveErr
            }
          }
        }
      }

      if (!handledByRecreate) {
        const headers = currentEtag ? { 'If-Match': currentEtag } : undefined
        try {
          const patchRes = await patchGoogleEventWithColorFallback(
            calendar,
            activeCalKey,
            remoteEventId,
            {
              ...requestBody,
              status: needsRecreate ? 'confirmed' : undefined,
            },
            headers
          )
          currentEtag = patchRes.data.etag || currentEtag
          remoteUpdatedAt = patchRes.data.updated || remoteUpdatedAt
          icalUid = patchRes.data.iCalUID || icalUid
        } catch (patchErr) {
          const status = extractGoogleHttpStatus(patchErr)
          const errMsg = extractGoogleErrorMessage(patchErr)

          if (status === 404 || status === 410) {
            await insertOrRevive(targetCalendarKey, true)
          } else if (status === 400 && isGoogleEventTypeErrorMessage(errMsg)) {
            return {
              ok: false,
              error: {
                type: 'permanent',
                reason: 'event_type',
                message: 'Google 특수 일정(생일 등)은 수정할 수 없어 읽기 전용으로 보호됩니다.',
              },
            }
          } else if (status === 403) {
            const diag = await diagnoseRemoteEvent(activeCalKey, remoteEventId)
            if (diag === 'gone') {
              await insertOrRevive(targetCalendarKey, true)
            } else if (diag === 'event_type') {
              return {
                ok: false,
                error: {
                  type: 'permanent',
                  reason: 'event_type',
                  message: 'Google 특수 일정(생일 등)은 수정할 수 없어 읽기 전용으로 보호됩니다.',
                },
              }
            } else if (diag === 'immutable_remote') {
              return {
                ok: false,
                error: {
                  type: 'permanent',
                  reason: 'immutable_remote',
                  message: '주최자 권한이 없거나 잠긴 Google 일정이라 읽기 전용으로 보호됩니다.',
                },
              }
            } else {
              const calAccess = await diagnoseCalendarAccess(activeCalKey)
              if (calAccess === 'read_only') {
                return {
                  ok: false,
                  error: {
                    type: 'permanent',
                    reason: 'calendar_read_only',
                    calendarKey: activeCalKey,
                    message: '이 Google 캘린더의 쓰기 권한이 없어 읽기 전용으로 전환합니다.',
                  },
                }
              }
              throw patchErr
            }
          } else {
            throw patchErr
          }
        }
      }
    }
  } catch (err) {
    return { ok: false, error: classifyGoogleError(err) }
  }

  return {
    ok: true,
    remoteEventId,
    activeCalKey,
    currentEtag,
    remoteUpdatedAt,
    icalUid,
    instanceCacheInvalidated,
    moveBlockedSignature,
  }
}
