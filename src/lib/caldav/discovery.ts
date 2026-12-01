import 'server-only'
import { canonicalizeCalDavHref, type RemoteCalendar } from '@/lib/sync/types'
import { CalDavClient } from './client'
import { parseMultistatusXml } from './xml'

export interface DiscoveryResult {
  principalPath: string | null
  homeSetPath: string | null
  calendars: RemoteCalendar[]
}

const PROPFIND_PRINCIPAL_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:current-user-principal/>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>`

const PROPFIND_HOME_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>`

const PROPFIND_CALENDARS_XML = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/">
  <D:prop>
    <D:displayname/>
    <D:resourcetype/>
    <C:supported-calendar-component-set/>
    <D:current-user-privilege-set/>
    <CS:getctag/>
    <D:sync-token/>
    <A:calendar-color/>
  </D:prop>
</D:propfind>`

function detectMirrorSuspect(params: {
  displayName: string | null
  isWritable: boolean
  remoteKey: string
}): boolean {
  if (!params.isWritable) {
    const label = `${params.displayName || ''} ${params.remoteKey}`.toLowerCase()
    if (
      label.includes('google') ||
      label.includes('gmail') ||
      label.includes('구글') ||
      label.includes('subscribe') ||
      label.includes('holiday')
    ) {
      return true
    }
  }
  const lowerName = (params.displayName || '').toLowerCase()
  return lowerName.includes('google') || lowerName.includes('구글') || lowerName.includes('@gmail.com')
}

export async function discoverNaverCalendars(
  client: CalDavClient,
  username: string
): Promise<DiscoveryResult> {
  const shortId = username.trim().replace(/@naver\.com$/i, '')

  const principalCandidates = [
    '/',
    '/principals/',
    `/principals/users/${encodeURIComponent(shortId)}/`,
    `/caldav/users/${encodeURIComponent(shortId)}/`,
  ]

  let principalPath: string | null = null
  let homeSetPath: string | null = null

  for (const path of principalCandidates) {
    const res = await client.request('PROPFIND', path, {
      headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: PROPFIND_PRINCIPAL_XML,
    })

    if (res.status === 401) {
      const authErr = new Error('네이버 아이디 또는 애플리케이션 비밀번호가 올바르지 않습니다.') as Error & {
        status?: number
      }
      authErr.status = 401
      throw authErr
    }
    if (res.status === 403) {
      const forbiddenErr = new Error('네이버 CalDAV 접근이 거부되었습니다 (403).') as Error & {
        status?: number
      }
      forbiddenErr.status = 403
      throw forbiddenErr
    }
    if (res.status === 429) {
      const rateErr = new Error('네이버 서버 요청 제한 (429).') as Error & { status?: number }
      rateErr.status = 429
      throw rateErr
    }
    if (res.status !== 207 && res.status !== 200) continue

    const parsed = parseMultistatusXml(res.body)
    const pHref = parsed.responses.find((r) => r.principalHref)?.principalHref
    const hHref = parsed.responses.find((r) => r.homeSetHref)?.homeSetHref
    if (pHref) principalPath = canonicalizeCalDavHref(pHref)
    if (hHref) homeSetPath = canonicalizeCalDavHref(hHref)
    if (principalPath || homeSetPath) break
  }

  if (!homeSetPath && principalPath) {
    const res = await client.request('PROPFIND', principalPath, {
      headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
      body: PROPFIND_HOME_XML,
    })
    if (res.status === 207 || res.status === 200) {
      const parsed = parseMultistatusXml(res.body)
      const hHref = parsed.responses.find((r) => r.homeSetHref)?.homeSetHref
      if (hHref) homeSetPath = canonicalizeCalDavHref(hHref)
    }
  }

  const homeCandidates = [
    ...(homeSetPath ? [homeSetPath] : []),
    `/caldav/${encodeURIComponent(shortId)}/calendar/`,
    `/caldav/users/${encodeURIComponent(shortId)}/`,
    `/calendars/${encodeURIComponent(shortId)}/`,
  ]

  const calendars: RemoteCalendar[] = []
  let resolvedHome: string | null = homeSetPath

  for (const candidate of homeCandidates) {
    const res = await client.request('PROPFIND', candidate, {
      headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      body: PROPFIND_CALENDARS_XML,
    })
    if (res.status !== 207 && res.status !== 200) continue

    const parsed = parseMultistatusXml(res.body)
    const normHome = canonicalizeCalDavHref(candidate)
    const filtered = parsed.responses.filter((r) => {
      if (!r.isCalendar) return false
      const normHref = canonicalizeCalDavHref(r.href)
      if (!normHref) return false
      if (normHref === normHome && parsed.responses.length > 1) return false
      return true
    })

    const veventFiltered = filtered.filter((r) => r.supportsVevent)
    if (veventFiltered.length > 0) {
      resolvedHome = normHome
      for (let i = 0; i < filtered.length; i++) {
        const item = filtered[i]
        const remoteKey = canonicalizeCalDavHref(item.href)
        const isWritable = item.hasPrivilegeSet ? item.canWrite : true
        const displayName = item.displayName || `네이버 캘린더 ${i + 1}`
        calendars.push({
          remoteKey,
          displayName,
          color: item.color,
          isWritable,
          supportsVevent: item.supportsVevent,
          isPrimary: i === 0,
          mirrorSuspect: detectMirrorSuspect({ displayName, isWritable, remoteKey }),
          ctag: item.ctag,
          syncToken: item.syncToken,
        })
      }
      break
    }
  }

  return {
    principalPath,
    homeSetPath: resolvedHome,
    calendars,
  }
}

export async function countNaverCalendarWindowEvents(
  client: CalDavClient,
  calendarHref: string,
  startIso: string,
  endIso: string
): Promise<number> {
  const fmt = (iso: string) =>
    new Date(iso).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${fmt(startIso)}" end="${fmt(endIso)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`

  const res = await client.request('REPORT', calendarHref, {
    headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
    body: xml,
  })
  if (res.status !== 207) return 0
  const parsed = parseMultistatusXml(res.body)
  return parsed.responses.length
}
