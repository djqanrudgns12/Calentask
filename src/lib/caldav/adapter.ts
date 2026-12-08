import 'server-only'
import pLimit from 'p-limit'
import {
  hashComponentProjection,
  hashProjection,
  projectRemoteSeries,
  reprojectSnapshot,
  type ProjectedSeries,
  type ProjectionOptions,
} from '@/lib/sync/projection'
import {
  canonicalizeCalDavHref,
  type CalendarCursorState,
  type CalendarSyncAdapter,
  type CanonicalSeries,
  type DeleteResult,
  type LinkSnapshot,
  type LinkState,
  type LocalSeries,
  type PullBatch,
  type PushResult,
  type PushTarget,
  type RemoteCalendar,
  type RelocationTarget,
  type RemoteChange,
  type SyncContext,
} from '@/lib/sync/types'
import { fingerprintKey } from '@/lib/google/correlation'
import { CalDavClient } from './client'
import { classifyCalDavHttpError } from './clientErrors'
import { discoverNaverCalendars } from './discovery'
import { buildCalDavEventFilename, resolveCalDavPutLocationHref } from './hrefPolicy'
import { extractIcsCalentaskTag, extractIcsUid, parseIcsBundle, patchOrBuildIcsBundle } from './ics'
import { parseMultistatusXml } from './xml'

const MULTIGET_BATCH_SIZE = 50
/** R5: 캘린더 이동 뒤 지우지 못한 원래 위치(href)를 링크 component_hashes에 남기는 키 */
export const PENDING_CLEANUP_KEY = '__pending_cleanup'

function formatCompactUtcIso(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function ensureTrailingSlash(href: string): string {
  const c = canonicalizeCalDavHref(href)
  return c.endsWith('/') ? c : `${c}/`
}

export class NaverCalDavAdapter implements CalendarSyncAdapter {
  readonly provider = 'naver_caldav' as const

  private clientFor(ctx: SyncContext): CalDavClient {
    if (ctx.credentials.provider !== 'naver_caldav') {
      throw new Error('잘못된 자격 증명 타입입니다(naver_caldav 필요).')
    }
    return new CalDavClient({
      username: ctx.credentials.username,
      password: ctx.credentials.password,
    })
  }

  async listCalendars(ctx: SyncContext): Promise<RemoteCalendar[]> {
    if (ctx.credentials.provider !== 'naver_caldav') return []
    const client = this.clientFor(ctx)
    const { calendars } = await discoverNaverCalendars(client, ctx.credentials.username)
    return calendars
  }

  private async fetchCollectionMeta(
    client: CalDavClient,
    calendarHref: string
  ): Promise<{ ctag: string | null; syncToken: string | null; status: number }> {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:CS="http://calendarserver.org/ns/">
  <D:prop>
    <CS:getctag/>
    <D:sync-token/>
  </D:prop>
</D:propfind>`
    const res = await client.request('PROPFIND', calendarHref, {
      headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: xml,
    })
    if (res.status !== 207 && res.status !== 200) {
      return { ctag: null, syncToken: null, status: res.status }
    }
    const parsed = parseMultistatusXml(res.body)
    const first = parsed.responses[0]
    return {
      ctag: first?.ctag ?? null,
      syncToken: first?.syncToken ?? parsed.topLevelSyncToken ?? null,
      status: res.status,
    }
  }

  private async fetchResourcesData(
    client: CalDavClient,
    calendarHref: string,
    hrefs: string[],
    supportsMultiget: boolean,
    deadlineAt: number
  ): Promise<{ items: Array<{ href: string; etag: string | null; ics: string }>; complete: boolean }> {
    const items: Array<{ href: string; etag: string | null; ics: string }> = []
    if (hrefs.length === 0) return { items, complete: true }

    const fetchedHrefs = new Set<string>()
    const goneHrefs = new Set<string>()

    if (supportsMultiget) {
      for (let i = 0; i < hrefs.length; i += MULTIGET_BATCH_SIZE) {
        if (Date.now() > deadlineAt) {
          return { items, complete: false }
        }
        const slice = hrefs.slice(i, i + MULTIGET_BATCH_SIZE)
        const hrefElements = slice.map((h) => `<D:href>${escapeXml(h)}</D:href>`).join('')
        const xml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  ${hrefElements}
</C:calendar-multiget>`
        const res = await client.request('REPORT', calendarHref, {
          headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
          body: xml,
        })
        if (res.status === 207) {
          const parsed = parseMultistatusXml(res.body)
          for (const r of parsed.responses) {
            const norm = canonicalizeCalDavHref(r.href)
            if (r.isNotFound) {
              if (norm) goneHrefs.add(norm)
              continue
            }
            if (r.calendarData && norm) {
              fetchedHrefs.add(norm)
              items.push({ href: norm, etag: r.etag, ics: r.calendarData })
            }
          }
          continue
        }
        supportsMultiget = false
        break
      }
    }

    // multiget 미지원 또는 일부 href 응답 결손 시 pLimit(3) 단건 GET으로 fail-closed 보충 (BUG-14)
    const remaining = hrefs.filter((h) => {
      const norm = canonicalizeCalDavHref(h)
      return norm && !fetchedHrefs.has(norm) && !goneHrefs.has(norm)
    })

    if (remaining.length === 0) {
      return { items, complete: true }
    }

    const limit = pLimit(3)
    let hadFailure = false

    await Promise.all(
      remaining.map((href) =>
        limit(async () => {
          if (Date.now() > deadlineAt) {
            hadFailure = true
            return
          }
          try {
            const getRes = await client.request('GET', href)
            if (getRes.status === 200 && getRes.body) {
              const norm = canonicalizeCalDavHref(href)
              fetchedHrefs.add(norm)
              items.push({
                href: norm,
                etag: getRes.etag,
                ics: getRes.body,
              })
            } else if (getRes.status === 404 || getRes.status === 410) {
              goneHrefs.add(canonicalizeCalDavHref(href))
            } else {
              hadFailure = true
            }
          } catch {
            hadFailure = true
          }
        })
      )
    )

    return { items, complete: !hadFailure }
  }

  async pullChanges(ctx: SyncContext, calendars: CalendarCursorState[]): Promise<PullBatch> {
    const client = this.clientFor(ctx)
    const results: PullBatch['calendars'] = []
    const supportsMultiget = ctx.connection.capabilities?.supports_multiget !== false

    for (const cal of calendars) {
      if (cal.syncRole === 'ignore') continue
      if (Date.now() > ctx.deadlineAt) {
        results.push({
          calendarKey: cal.remoteKey,
          changes: [],
          nextCursor: {},
          complete: false,
          fullResync: false,
        })
        continue
      }

      const calHref = canonicalizeCalDavHref(cal.remoteKey)
      const readOnly = !cal.isWritable || cal.syncRole === 'import'

      // 1) ctag 선행 확인 (증분 모드이고 ctag가 같으면 즉시 0건 스킵)
      const meta = await this.fetchCollectionMeta(client, calHref)
      if (meta.status === 401) {
        throw Object.assign(new Error('네이버 인증 실패 (401)'), { code: 'AUTH_FAILED' })
      }
      if (meta.status === 404 || meta.status === 410) {
        results.push({
          calendarKey: calHref,
          changes: [],
          nextCursor: {},
          complete: true,
          fullResync: false,
          removed: true,
        })
        continue
      }

      if (!cal.fullResyncRequired && cal.syncToken && cal.ctag && meta.ctag && cal.ctag === meta.ctag) {
        results.push({
          calendarKey: calHref,
          changes: [],
          nextCursor: { syncToken: cal.syncToken, ctag: cal.ctag },
          complete: true,
          fullResync: false,
        })
        continue
      }

      const needsSeed = cal.fullResyncRequired || !cal.syncToken

      if (!needsSeed && cal.syncToken) {
        // 증분 REPORT sync-collection
        const syncXml = `<?xml version="1.0" encoding="utf-8"?>
<D:sync-collection xmlns:D="DAV:">
  <D:sync-token>${escapeXml(cal.syncToken)}</D:sync-token>
  <D:sync-level>1</D:sync-level>
  <D:prop>
    <D:getetag/>
  </D:prop>
</D:sync-collection>`

        const syncRes = await client.request('REPORT', calHref, {
          headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
          body: syncXml,
        })

        if (syncRes.status === 207) {
          const parsed = parseMultistatusXml(syncRes.body)
          const nextSyncToken = parsed.topLevelSyncToken || meta.syncToken || cal.syncToken
          const nextCtag = meta.ctag || cal.ctag || undefined

          const deletedHrefs: string[] = []
          const changedHrefs: string[] = []
          for (const r of parsed.responses) {
            const norm = canonicalizeCalDavHref(r.href)
            if (!norm || norm === ensureTrailingSlash(calHref)) continue
            // RFC 6578 sync-collection 삭제는 <D:response> 직하 <D:status> 404/410만 증거로 인정 (BUG-14)
            if (r.responseStatus === 404 || r.responseStatus === 410) {
              deletedHrefs.push(norm)
            } else {
              changedHrefs.push(norm)
            }
          }

          const fetched = await this.fetchResourcesData(
            client,
            calHref,
            changedHrefs,
            supportsMultiget,
            ctx.deadlineAt
          )
          const changes: RemoteChange[] = []

          for (const href of deletedHrefs) {
            changes.push({
              kind: 'delete',
              calendarKey: calHref,
              remoteEventId: href,
              evidence: 'sync-collection-404',
            })
          }

          for (const item of fetched.items) {
            try {
              const bundle: CanonicalSeries | null = parseIcsBundle(item.ics, {
                remoteEventId: item.href,
                remoteCalendarKey: calHref,
                etag: item.etag,
                readOnly,
              })
              if (bundle) {
                changes.push({ kind: 'upsert', calendarKey: calHref, series: bundle })
              }
            } catch (parseErr) {
              ctx.log.warn('CalDAV ICS parse error on pull', {
                err: parseErr instanceof Error ? parseErr.message : String(parseErr),
              })
            }
          }

          results.push({
            calendarKey: calHref,
            changes,
            nextCursor: fetched.complete
              ? { syncToken: nextSyncToken ?? undefined, ctag: nextCtag }
              : {},
            complete: fetched.complete,
            fullResync: false,
          })
          continue
        }

        if (syncRes.status === 403 || syncRes.status === 409 || syncRes.status === 410) {
          // sync-token 만료 → 재시드 (R-1: 안 보이는 항목 삭제 금지)
          ctx.log.warn('Naver sync-token invalidated, falling back to full seed')
        } else {
          results.push({
            calendarKey: calHref,
            changes: [],
            nextCursor: {},
            complete: false,
            fullResync: false,
          })
          continue
        }
      }

      // 초기 시드 / 재시드: 토큰을 메모리에 먼저 확보해 둔 뒤 calendar-query 완료 시에만 커밋!
      const tokenInMemory = meta.syncToken
      const ctagInMemory = meta.ctag

      const now = Date.now()
      const oneYearAgo = new Date(now - 365 * 24 * 60 * 60 * 1000)
      const twoYearsLater = new Date(now + 2 * 365 * 24 * 60 * 60 * 1000)

      const seedXml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${formatCompactUtcIso(oneYearAgo)}" end="${formatCompactUtcIso(twoYearsLater)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`

      const seedRes = await client.request('REPORT', calHref, {
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: seedXml,
        timeoutMs: 20_000,
      })

      if (seedRes.status !== 207) {
        results.push({
          calendarKey: calHref,
          changes: [],
          nextCursor: {},
          complete: false,
          fullResync: true,
        })
        continue
      }

      const parsedSeed = parseMultistatusXml(seedRes.body)
      const directItems: Array<{ href: string; etag: string | null; ics: string }> = []
      const missingBodyHrefs: string[] = []

      for (const r of parsedSeed.responses) {
        const normHref = canonicalizeCalDavHref(r.href)
        if (!normHref || normHref === ensureTrailingSlash(calHref) || r.isNotFound) continue
        if (r.calendarData) {
          directItems.push({ href: normHref, etag: r.etag, ics: r.calendarData })
        } else {
          missingBodyHrefs.push(normHref)
        }
      }

      const extraFetched = await this.fetchResourcesData(
        client,
        calHref,
        missingBodyHrefs,
        supportsMultiget,
        ctx.deadlineAt
      )

      const allItems = [...directItems, ...extraFetched.items]
      const changes: RemoteChange[] = []
      for (const item of allItems) {
        try {
          const bundle = parseIcsBundle(item.ics, {
            remoteEventId: item.href,
            remoteCalendarKey: calHref,
            etag: item.etag,
            readOnly,
          })
          if (bundle) {
            changes.push({ kind: 'upsert', calendarKey: calHref, series: bundle })
          }
        } catch (parseErr) {
          ctx.log.warn('CalDAV ICS parse error during seed', {
            err: parseErr instanceof Error ? parseErr.message : String(parseErr),
          })
        }
      }

      // 시드가 complete=true로 끝났을 때만 메모리 선확보 토큰·ctag 커밋
      results.push({
        calendarKey: calHref,
        changes,
        nextCursor: extraFetched.complete
          ? {
              syncToken: tokenInMemory ?? meta.syncToken ?? undefined,
              ctag: ctagInMemory ?? meta.ctag ?? cal.ctag ?? undefined,
            }
          : {},
        complete: extraFetched.complete,
        fullResync: true,
      })
    }

    return {
      calendars: results,
      tombstoneSeen: false,
    }
  }

  async pushActivity(
    ctx: SyncContext,
    series: LocalSeries,
    target: PushTarget,
    link: LinkState | null,
    opts: { force: boolean }
  ): Promise<PushResult> {
    if (link?.readOnly) {
      return {
        ok: false,
        error: { type: 'permanent', reason: 'read_only', message: '읽기 전용 CalDAV 일정입니다.' },
      }
    }

    const client = this.clientFor(ctx)
    const targetCollection = ensureTrailingSlash(target.calendarKey)

    // R5: 예전 이동에서 남은 원래 위치 사본이 있으면 먼저 정리를 시도한다(실패하면 표식을 계속 들고 간다)
    let carryCleanupHref: string | null = null
    const pendingCleanupHref = link?.componentHashes?.[PENDING_CLEANUP_KEY]?.hash
    if (link && pendingCleanupHref) {
      const outcome = await this.cleanupStaleCopyWithClient(client, {
        href: pendingCleanupHref,
        icalUid: link.icalUid,
        activityId: series.activityId,
        currentHref: link.remoteEventId,
      })
      if (outcome === 'retry') carryCleanupHref = pendingCleanupHref
    }

    const isNeedsRecreate = Boolean(
      link && (link.syncState === 'remote_deleted' || link.componentHashes?.__needs_recreate)
    )
    const isMovingCalendar = Boolean(
      !isNeedsRecreate &&
        link?.remoteCalendarKey &&
        canonicalizeCalDavHref(link.remoteCalendarKey) !== canonicalizeCalDavHref(targetCollection)
    )

    const projOpts: ProjectionOptions = {
      includeReminders: ctx.connection.capabilities?.reminders === true,
      isPrivate: target.isPrivate,
      provider: 'naver_caldav',
      reminderMethodPolicy: 'caldav_display',
      includeLocation: ctx.includeLocation === true,
    }

    const uid = link?.icalUid || series.siblingIcalUid || `calentask-${series.activityId}@calentask`
    let targetHref =
      link && !isMovingCalendar && !isNeedsRecreate && link.remoteEventId
        ? canonicalizeCalDavHref(link.remoteEventId)
        : canonicalizeCalDavHref(`${targetCollection}${buildCalDavEventFilename(uid, series.activityId)}`)

    // C6 / BUG-03: 컬렉션 ctag 대신 대상 리소스(href) 경량 GET 해시 대조로 동시 수정 보호 + 처리량 붕괴 제거
    const existingBase = (link?.baseSnapshot as ProjectedSeries | null | undefined) ?? null
    let effectiveExistingRaw = isNeedsRecreate ? null : (link?.rawPayload ?? null)
    if (link && !isMovingCalendar && !isNeedsRecreate && link.remoteEventId) {
      const preGet = await client.request('GET', targetHref)
      if (preGet.status === 401) {
        return { ok: false, error: classifyCalDavHttpError(401) }
      }
      if (preGet.status === 200 && preGet.body) {
        try {
          const parsedRemote = parseIcsBundle(preGet.body, {
            remoteEventId: targetHref,
            remoteCalendarKey: canonicalizeCalDavHref(targetCollection),
            etag: preGet.etag,
            readOnly: false,
          })
          const normEtag = (v: string | null | undefined) =>
            v ? v.trim().replace(/^W\//i, '').replace(/^"|"$/g, '') : ''
          const etagMatched = Boolean(
            preGet.etag && link.etag && normEtag(preGet.etag) === normEtag(link.etag)
          )
          if (parsedRemote && !opts.force && link.baseHash && !etagMatched) {
            const remoteHash = hashProjection(projectRemoteSeries(parsedRemote, projOpts))
            const reprojectedBaseHash = existingBase
              ? hashProjection(reprojectSnapshot(existingBase, projOpts))
              : null
            if (
              remoteHash !== link.baseHash &&
              (!reprojectedBaseHash || remoteHash !== reprojectedBaseHash)
            ) {
              return {
                ok: false,
                error: { type: 'stale', message: '원격 Naver 일정이 변경되어 선행 pull이 필요합니다.' },
              }
            }
          }
          effectiveExistingRaw = preGet.body
        } catch {
          // 기존 rawPayload 유지
        }
      }
    }

    // R5: 캘린더 이동은 먼저 서버 MOVE(원자적 이동)로 옮긴다.
    // 2026-12-02 실측: 리소스 MOVE 201, 원래 주소 404, UID·X-CALENTASK-ID 보존(네이버 앱도 파일 이름 유지).
    // 원본 없음(404)·도착지 충돌(412)·미지원(405/501)·오류면 아래 기존 경로(새 주소 PUT → 원본 DELETE)로 간다.
    let movedByServer = false
    if (isMovingCalendar && link?.remoteEventId) {
      const oldHref = canonicalizeCalDavHref(link.remoteEventId)
      const baseName = oldHref.split('/').filter(Boolean).pop() || `${series.activityId}.ics`
      const moveTarget = canonicalizeCalDavHref(`${targetCollection}${baseName}`)
      if (oldHref && moveTarget && moveTarget !== oldHref) {
        try {
          const mv = await client.request('MOVE', oldHref, {
            headers: { Destination: CalDavClient.resolveUrl(moveTarget), Overwrite: 'F' },
          })
          if (mv.status === 401) {
            return { ok: false, error: classifyCalDavHttpError(401) }
          }
          if (mv.status === 201 || mv.status === 204) {
            movedByServer = true
            targetHref = moveTarget
            // 옮겨진 원본을 기준으로 바뀐 필드만 덮어쓴다(외부 속성 보존)
            const movedGet = await client.request('GET', targetHref)
            if (movedGet.status === 200 && movedGet.body) effectiveExistingRaw = movedGet.body
          }
        } catch {
          // 기존 PUT + DELETE 경로로 계속
        }
      }
    }

    let icsPayload: string
    try {
      icsPayload = patchOrBuildIcsBundle({
        series,
        uid,
        existingRaw: effectiveExistingRaw,
        isPrivate: target.isPrivate,
        includeReminders: projOpts.includeReminders,
        includeLocation: projOpts.includeLocation,
        baseSnapshot: existingBase,
        preservedRecurrence: link?.preservedRecurrence ?? [],
      })
    } catch (err) {
      return {
        ok: false,
        error: {
          type: 'permanent',
          reason: 'invalid',
          message: err instanceof Error ? err.message : 'ICS 직렬화 오류',
        },
      }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'text/calendar; charset=utf-8',
    }
    const isCreate = !link || isNeedsRecreate || (isMovingCalendar && !movedByServer)
    if (isCreate) {
      headers['If-None-Match'] = '*'
    }

    // If-Match는 conditional_write=true일 때만 사용 (Naver 기본 false: stale If-Match 시 500 방지)
    if (!isCreate && ctx.connection.capabilities?.conditional_write && link?.etag) {
      headers['If-Match'] = link.etag
    }

    let putRes = await client.request('PUT', targetHref, { headers, body: icsPayload })

    // BUG-09: 생성 시 412 반환 -> 대상이 내 활동(UID/X-CALENTASK-ID 일치)이면 덮어쓰기 PUT 1회 복구
    if (isCreate && putRes.status === 412) {
      const checkGet = await client.request('GET', targetHref)
      if (checkGet.status === 200 && checkGet.body) {
        try {
          const existing = parseIcsBundle(checkGet.body, {
            remoteEventId: targetHref,
            remoteCalendarKey: canonicalizeCalDavHref(targetCollection),
            etag: checkGet.etag,
            readOnly: false,
          })
          if (
            existing &&
            (existing.calentaskTagId === series.activityId || existing.uid === uid)
          ) {
            icsPayload = patchOrBuildIcsBundle({
              series,
              uid,
              existingRaw: checkGet.body,
              isPrivate: target.isPrivate,
              includeReminders: projOpts.includeReminders,
              includeLocation: projOpts.includeLocation,
              preservedRecurrence: existing.preservedRecurrence,
            })
            const retryHeaders: Record<string, string> = {
              'Content-Type': 'text/calendar; charset=utf-8',
            }
            putRes = await client.request('PUT', targetHref, {
              headers: retryHeaders,
              body: icsPayload,
            })
          }
        } catch {
          // 412 그대로 반환
        }
      }
    }

    if (putRes.status === 412) {
      return {
        ok: false,
        error: classifyCalDavHttpError(412, { retryAfterHeader: putRes.retryAfter }),
      }
    }

    if (putRes.status < 200 || putRes.status >= 300) {
      return {
        ok: false,
        error: classifyCalDavHttpError(putRes.status, {
          retryAfterHeader: putRes.retryAfter,
          body: putRes.body,
        }),
      }
    }

    // 다른 캘린더로 이동 완료 시에만 기존 컬렉션 리소스 DELETE (무손실: PUT 성공 확인 후 DELETE)
    // 서버 MOVE로 옮겼으면 원본이 이미 없으므로 지우지 않는다
    if (isMovingCalendar && !movedByServer && link?.remoteEventId) {
      const oldHref = canonicalizeCalDavHref(link.remoteEventId)
      if (oldHref && oldHref !== targetHref) {
        let deleteStatus: number | null = null
        try {
          deleteStatus = (await client.request('DELETE', oldHref)).status
        } catch {
          deleteStatus = null
        }
        if (deleteStatus !== 200 && deleteStatus !== 204 && deleteStatus !== 404 && deleteStatus !== 410) {
          // R5(I-7): 로그만 남기면 유령 사본이 된다 → 링크에 표식을 남겨 다음 실행에서 다시 정리한다
          ctx.log.warn('캘린더 이동 후 원래 위치 사본 삭제 실패, 정리 예약', { status: deleteStatus })
          carryCleanupHref = oldHref
        }
      }
    }

    const componentHashes: Record<string, { hash: string }> = {}
    for (const ov of series.overrides) {
      componentHashes[ov.occKey] = {
        hash: hashComponentProjection(ov.component, projOpts),
      }
    }
    if (carryCleanupHref && canonicalizeCalDavHref(carryCleanupHref) !== targetHref) {
      componentHashes[PENDING_CLEANUP_KEY] = { hash: canonicalizeCalDavHref(carryCleanupHref) }
    }

    const finalRemoteEventId = resolveCalDavPutLocationHref(
      putRes.location,
      targetCollection,
      targetHref
    )

    return {
      ok: true,
      remoteCalendarKey: canonicalizeCalDavHref(targetCollection),
      remoteEventId: finalRemoteEventId,
      icalUid: uid,
      etag: putRes.etag ?? link?.etag ?? null,
      remoteUpdatedAt: new Date().toISOString(),
      componentHashes,
      // 최초 생성/수정 모두 우리가 보낸 최신 .ics를 raw_payload에 저장(SEQUENCE++ 기점 확보)
      rawPayload: icsPayload,
    }
  }

  async deleteActivity(ctx: SyncContext, link: LinkSnapshot): Promise<DeleteResult> {
    const client = this.clientFor(ctx)
    const href = canonicalizeCalDavHref(link.remoteEventId)
    if (!href) return { ok: true, alreadyGone: true }

    const res = await client.request('DELETE', href)
    if (res.status === 200 || res.status === 204) {
      return { ok: true }
    }
    if (res.status === 404 || res.status === 410) {
      return { ok: true, alreadyGone: true }
    }
    return {
      ok: false,
      error: classifyCalDavHttpError(res.status, { retryAfterHeader: res.retryAfter, body: res.body }),
    }
  }

  private async cleanupStaleCopyWithClient(
    client: CalDavClient,
    params: { href: string; icalUid: string | null; activityId: string; currentHref: string | null }
  ): Promise<'done' | 'retry'> {
    const target = canonicalizeCalDavHref(params.href)
    if (!target) return 'done'
    // 현재 링크 위치는 절대 지우지 않는다(원격 앱에서 같은 자리로 되돌린 경우 포함)
    if (params.currentHref && canonicalizeCalDavHref(params.currentHref) === target) return 'done'
    try {
      const getRes = await client.request('GET', target)
      if (getRes.status === 404 || getRes.status === 410) return 'done'
      if (getRes.status === 401 || getRes.status === 429 || getRes.status >= 500) return 'retry'
      if (getRes.status !== 200 || !getRes.body) return 'done'
      const uid = extractIcsUid(getRes.body)
      const tag = extractIcsCalentaskTag(getRes.body)
      const sameEvent = Boolean(
        (params.icalUid && uid === params.icalUid) || (tag && tag === params.activityId)
      )
      // 그 자리에 다른 일정이 들어 있으면 건드리지 않는다
      if (!sameEvent) return 'done'
      const del = await client.request('DELETE', target)
      if (del.status === 200 || del.status === 204 || del.status === 404 || del.status === 410) {
        return 'done'
      }
      return 'retry'
    } catch {
      return 'retry'
    }
  }

  async cleanupStaleCopy(
    ctx: SyncContext,
    params: { href: string; icalUid: string | null; activityId: string; currentHref: string | null }
  ): Promise<'done' | 'retry'> {
    return this.cleanupStaleCopyWithClient(this.clientFor(ctx), params)
  }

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

    const client = this.clientFor(ctx)
    let complete = true
    const byUid = new Map<string, RelocationTarget>()
    const byTag = new Map<string, RelocationTarget>()
    for (const t of targets) {
      if (t.uid) byUid.set(t.uid, t)
      byTag.set(t.activityId, t)
    }

    const report = async (
      calHref: string,
      xml: string
    ): Promise<{ status: number; body: string } | null> => {
      try {
        const res = await client.request('REPORT', calHref, {
          headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
          body: xml,
          timeoutMs: 20_000,
        })
        if (res.status === 401) {
          throw Object.assign(new Error('네이버 인증 실패 (401)'), { code: 'AUTH_FAILED' })
        }
        if (res.status === 429 || res.status >= 500) complete = false
        return res
      } catch (err) {
        if ((err as { code?: string })?.code === 'AUTH_FAILED') throw err
        complete = false
        return null
      }
    }

    // ── 1단계: UID·X-CALENTASK-ID 두 속성만 부분 조회(RFC 4791 §9.6). 서버가 거부하면 전체 calendar-data로 한 번 더 ──
    const idQueryXml = (partial: boolean) => `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    ${
      partial
        ? '<C:calendar-data><C:comp name="VCALENDAR"><C:comp name="VEVENT"><C:prop name="UID"/><C:prop name="X-CALENTASK-ID"/></C:comp></C:comp></C:calendar-data>'
        : '<C:calendar-data/>'
    }
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT"/>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`

    for (const key of calendarKeys) {
      if (found.size >= targets.length) break
      if (Date.now() > ctx.deadlineAt) {
        complete = false
        break
      }
      const calHref = ensureTrailingSlash(key)
      let res = await report(calHref, idQueryXml(true))
      if (res && res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 410) {
        res = await report(calHref, idQueryXml(false))
      }
      if (!res || res.status !== 207) continue

      for (const r of parseMultistatusXml(res.body).responses) {
        if (!r.calendarData || !r.href) continue
        const location = {
          calendarKey: canonicalizeCalDavHref(calHref),
          remoteEventId: canonicalizeCalDavHref(r.href),
        }
        const uid = extractIcsUid(r.calendarData)
        const tag = extractIcsCalentaskTag(r.calendarData)
        const target = (uid && byUid.get(uid)) || (tag && byTag.get(tag)) || null
        if (target && !found.has(target.key)) found.set(target.key, location)
      }
    }

    // ── 2단계: UID·태그를 모두 잃은 이동 대비 — 남은 대상만 시작 시각 앞뒤 하루를 읽어 내용 지문으로 찾는다 ──
    // 지문이 여러 일정과 겹치면 확정하지 않고 ambiguous로 돌려 호출부가 삭제 대신 연동만 멈추게 한다.
    const remaining = targets.filter((t) => !found.has(t.key) && t.startTime)
    for (const t of remaining) {
      if (Date.now() > ctx.deadlineAt) {
        complete = false
        break
      }
      const startMs = Date.parse(t.startTime)
      if (Number.isNaN(startMs)) continue
      const want = fingerprintKey(t.title, t.startTime)
      const from = formatCompactUtcIso(new Date(startMs - 24 * 60 * 60 * 1000))
      const to = formatCompactUtcIso(new Date(startMs + 24 * 60 * 60 * 1000))
      const rangeXml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${from}" end="${to}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`
      const hits: Array<{ calendarKey: string; remoteEventId: string }> = []
      for (const key of calendarKeys) {
        const calHref = ensureTrailingSlash(key)
        const res = await report(calHref, rangeXml)
        if (!res || res.status !== 207) continue
        for (const r of parseMultistatusXml(res.body).responses) {
          if (!r.calendarData || !r.href) continue
          let bundle: CanonicalSeries | null = null
          try {
            bundle = parseIcsBundle(r.calendarData, {
              remoteEventId: canonicalizeCalDavHref(r.href),
              remoteCalendarKey: canonicalizeCalDavHref(calHref),
              readOnly: false,
            })
          } catch {
            bundle = null
          }
          if (!bundle) continue
          if (fingerprintKey(bundle.master.title, bundle.master.startTime) === want) {
            hits.push({
              calendarKey: canonicalizeCalDavHref(calHref),
              remoteEventId: canonicalizeCalDavHref(r.href),
            })
          }
        }
      }
      if (hits.length === 1) found.set(t.key, hits[0])
      else if (hits.length > 1) ambiguous.add(t.key)
    }

    return { found, ambiguous, complete }
  }

  async teardown(_ctx: SyncContext): Promise<void> {
    // CalDAV는 서버 측 웹훅/OAuth 토큰 폐기가 없으며 DB의 암호화 비밀 삭제로 완료된다.
  }
}
