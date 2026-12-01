import 'server-only'
import { hashComponentProjection, type ProjectionOptions } from '@/lib/sync/projection'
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
  type RemoteChange,
  type SyncContext,
} from '@/lib/sync/types'
import { CalDavClient } from './client'
import { classifyCalDavHttpError } from './clientErrors'
import { discoverNaverCalendars } from './discovery'
import { parseIcsBundle, patchOrBuildIcsBundle } from './ics'
import { parseMultistatusXml } from './xml'

const MULTIGET_BATCH_SIZE = 50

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
            if (!r.isNotFound && r.calendarData) {
              items.push({ href: canonicalizeCalDavHref(r.href), etag: r.etag, ics: r.calendarData })
            }
          }
          continue
        }
        // multiget 실패 시 단건 GET 폴백
        supportsMultiget = false
        break
      }
      if (supportsMultiget) return { items, complete: true }
    }

    // 단건 GET (p-limit(3)은 CalDavClient 내부에서 보장)
    const remaining = hrefs.filter((h) => !items.some((x) => x.href === canonicalizeCalDavHref(h)))
    for (const href of remaining) {
      if (Date.now() > deadlineAt) return { items, complete: false }
      const getRes = await client.request('GET', href)
      if (getRes.status === 200 && getRes.body) {
        items.push({
          href: canonicalizeCalDavHref(href),
          etag: getRes.etag,
          ics: getRes.body,
        })
      }
    }
    return { items, complete: true }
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
            if (r.isNotFound) {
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

      // 시드가 complete=true로 끝났을 때만 메모리 선확보 토큰 커밋
      results.push({
        calendarKey: calHref,
        changes,
        nextCursor: extraFetched.complete
          ? {
              syncToken: tokenInMemory ?? undefined,
              ctag: ctagInMemory ?? undefined,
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
    const isMovingCalendar = Boolean(
      link?.remoteCalendarKey &&
        canonicalizeCalDavHref(link.remoteCalendarKey) !== canonicalizeCalDavHref(targetCollection)
    )

    // 기존 링크 갱신 시: 신선도 확인 (getctag 비교 → 다르면 stale 반환 → 허브가 pull 후 재시도)
    if (link && link.remoteCalendarKey && !isMovingCalendar) {
      const meta = await this.fetchCollectionMeta(client, canonicalizeCalDavHref(link.remoteCalendarKey))
      if (meta.status === 401) {
        return { ok: false, error: classifyCalDavHttpError(401) }
      }
      // 만약 DB가 ctag를 갖고 있고 원격 ctag가 이미 바뀌어 있다면 pull 후 3-way 병합하도록 stale 반환
      const dbCal = await this.findCachedCtag(ctx, link.remoteCalendarKey)
      if (dbCal && meta.ctag && dbCal !== meta.ctag && !opts.force) {
        return {
          ok: false,
          error: { type: 'stale', message: '원격 Naver 캘린더 ctag가 변경되어 선행 pull이 필요합니다.' },
        }
      }
    }

    const uid = link?.icalUid || `calentask-${series.activityId}@calentask`
    const targetHref =
      link && !isMovingCalendar && link.remoteEventId
        ? canonicalizeCalDavHref(link.remoteEventId)
        : canonicalizeCalDavHref(`${targetCollection}${series.activityId}.ics`)

    let icsPayload: string
    try {
      icsPayload = patchOrBuildIcsBundle({
        series,
        uid,
        existingRaw: link?.rawPayload ?? null,
        isPrivate: target.isPrivate,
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
    const isCreate = !link || isMovingCalendar
    if (isCreate) {
      headers['If-None-Match'] = '*'
    }

    // If-Match는 conditional_write=true일 때만 사용 (Naver 기본 false: stale If-Match 시 500 방지)
    if (!isCreate && ctx.connection.capabilities?.conditional_write && link?.etag) {
      headers['If-Match'] = link.etag
    }

    const putRes = await client.request('PUT', targetHref, { headers, body: icsPayload })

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
    if (isMovingCalendar && link?.remoteEventId) {
      const oldHref = canonicalizeCalDavHref(link.remoteEventId)
      if (oldHref && oldHref !== targetHref) {
        const delRes = await client.request('DELETE', oldHref)
        if (delRes.status !== 200 && delRes.status !== 204 && delRes.status !== 404 && delRes.status !== 410) {
          ctx.log.warn('Old CalDAV resource cleanup failed after calendar move', {
            status: delRes.status,
          })
        }
      }
    }

    const projOpts: ProjectionOptions = {
      includeReminders: ctx.connection.capabilities?.reminders === true,
      isPrivate: target.isPrivate,
    }
    const componentHashes: Record<string, { hash: string }> = {}
    for (const ov of series.overrides) {
      componentHashes[ov.occKey] = {
        hash: hashComponentProjection(ov.component, projOpts),
      }
    }

    return {
      ok: true,
      remoteCalendarKey: canonicalizeCalDavHref(targetCollection),
      remoteEventId: targetHref,
      icalUid: uid,
      etag: putRes.etag ?? link?.etag ?? null,
      remoteUpdatedAt: new Date().toISOString(),
      componentHashes,
      // 최초 생성/수정 모두 우리가 보낸 최신 .ics를 raw_payload에 저장(SEQUENCE++ 기점 확보)
      rawPayload: icsPayload,
    }
  }

  private async findCachedCtag(ctx: SyncContext, remoteKey: string): Promise<string | null> {
    const norm = canonicalizeCalDavHref(remoteKey)
    return ctx.calendarCtags?.[norm] ?? ctx.calendarCtags?.[remoteKey] ?? null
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

  async teardown(_ctx: SyncContext): Promise<void> {
    // CalDAV는 서버 측 웹훅/OAuth 토큰 폐기가 없으며 DB의 암호화 비밀 삭제로 완료된다.
  }
}
