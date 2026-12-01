import { XMLParser } from 'fast-xml-parser'
import { canonicalizeCalDavHref } from '@/lib/sync/types'

export interface DavMultistatusResponse {
  href: string
  status: number | null
  responseStatus: number | null
  isNotFound: boolean
  etag: string | null
  ctag: string | null
  syncToken: string | null
  displayName: string | null
  color: string | null
  principalHref: string | null
  homeSetHref: string | null
  isCalendar: boolean
  supportsVevent: boolean
  hasPrivilegeSet: boolean
  canWrite: boolean
  calendarData: string | null
}

export interface ParsedMultistatus {
  topLevelSyncToken: string | null
  responses: DavMultistatusResponse[]
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
  isArray: (tagName) =>
    ['response', 'propstat', 'comp', 'privilege', 'href'].includes(tagName),
})

function textValue(node: unknown): string | null {
  if (node == null) return null
  if (typeof node === 'string') {
    const trimmed = node.trim()
    return trimmed || null
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    if (typeof rec['#text'] === 'string') {
      const trimmed = rec['#text'].trim()
      return trimmed || null
    }
  }
  return null
}

function firstHref(node: unknown, baseOrigin?: string): string | null {
  if (!node) return null
  if (Array.isArray(node)) {
    for (const item of node) {
      const resolved = firstHref(item, baseOrigin)
      if (resolved) return resolved
    }
    return null
  }
  if (typeof node === 'string') {
    const t = node.trim()
    if (!t) return null
    if (baseOrigin && t.startsWith('/')) return canonicalizeCalDavHref(t)
    return canonicalizeCalDavHref(t)
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>
    if ('href' in rec) return firstHref(rec.href, baseOrigin)
    if ('#text' in rec) return firstHref(rec['#text'], baseOrigin)
  }
  return null
}

function parseHttpStatusLine(statusLine: unknown): number | null {
  const txt = textValue(statusLine)
  if (!txt) return null
  const m = /HTTP\/\d\.\d\s+(\d{3})/.exec(txt)
  return m ? Number(m[1]) : null
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v == null) return []
  return Array.isArray(v) ? v : [v]
}

export function parseMultistatusXml(xmlBody: string): ParsedMultistatus {
  if (!xmlBody || !xmlBody.trim()) {
    return { topLevelSyncToken: null, responses: [] }
  }

  const doc = xmlParser.parse(xmlBody) as Record<string, unknown>
  const ms = (doc.multistatus || doc) as Record<string, unknown>
  const topLevelSyncToken = textValue(ms['sync-token'])
  const rawResponses = asArray<Record<string, unknown>>(
    ms.response as Record<string, unknown>[] | Record<string, unknown> | undefined
  )

  const responses: DavMultistatusResponse[] = []

  for (const resNode of rawResponses) {
    const href = firstHref(resNode.href) || ''
    const topStatus = parseHttpStatusLine(resNode.status)

    let effectiveStatus: number | null = topStatus
    let hasOkPropstat = false
    let etag: string | null = null
    let ctag: string | null = null
    let syncToken: string | null = null
    let displayName: string | null = null
    let color: string | null = null
    let principalHref: string | null = null
    let homeSetHref: string | null = null
    let isCalendar = false
    let supportsVevent = false
    let hasPrivilegeSet = false
    let canWrite = false
    let calendarData: string | null = null

    const propstats = asArray<Record<string, unknown>>(
      resNode.propstat as Record<string, unknown>[] | Record<string, unknown> | undefined
    )

    for (const ps of propstats) {
      const psStatus = parseHttpStatusLine(ps.status)
      if (psStatus !== null && psStatus >= 200 && psStatus < 300) {
        hasOkPropstat = true
      }
      if (psStatus !== null && (effectiveStatus === null || (psStatus >= 200 && psStatus < 300))) {
        effectiveStatus = psStatus
      }
      if (psStatus !== null && psStatus >= 400) continue

      const prop = (ps.prop || {}) as Record<string, unknown>
      if (!etag) etag = textValue(prop.getetag)
      if (!ctag) ctag = textValue(prop.getctag)
      if (!syncToken) syncToken = textValue(prop['sync-token'])
      if (!displayName) displayName = textValue(prop.displayname)
      if (!color) color = textValue(prop['calendar-color'])
      if (!principalHref) principalHref = firstHref(prop['current-user-principal'])
      if (!homeSetHref) homeSetHref = firstHref(prop['calendar-home-set'])
      if (!calendarData) calendarData = textValue(prop['calendar-data'])

      const rt = prop.resourcetype as Record<string, unknown> | undefined
      if (rt && typeof rt === 'object' && 'calendar' in rt) {
        isCalendar = true
      }

      const compSet = prop['supported-calendar-component-set'] as Record<string, unknown> | undefined
      if (compSet && typeof compSet === 'object') {
        const comps = asArray<Record<string, unknown>>(
          compSet.comp as Record<string, unknown>[] | Record<string, unknown> | undefined
        )
        if (comps.some((c) => String(c['@_name'] || '').toUpperCase() === 'VEVENT')) {
          supportsVevent = true
        }
      }

      const privSet = prop['current-user-privilege-set'] as Record<string, unknown> | undefined
      if (privSet && typeof privSet === 'object') {
        hasPrivilegeSet = true
        const privs = asArray<Record<string, unknown>>(
          privSet.privilege as Record<string, unknown>[] | Record<string, unknown> | undefined
        )
        for (const p of privs) {
          if (p && typeof p === 'object') {
            if ('write' in p || 'write-content' in p || 'bind' in p || 'all' in p) {
              canWrite = true
            }
          }
        }
      }
    }

    const isNotFound =
      topStatus === 404 ||
      topStatus === 410 ||
      (!hasOkPropstat && (effectiveStatus === 404 || effectiveStatus === 410))

    responses.push({
      href,
      status: effectiveStatus,
      responseStatus: topStatus,
      isNotFound,
      etag,
      ctag,
      syncToken,
      displayName,
      color,
      principalHref,
      homeSetHref,
      isCalendar,
      supportsVevent,
      hasPrivilegeSet,
      canWrite,
      calendarData,
    })
  }

  return { topLevelSyncToken, responses }
}
