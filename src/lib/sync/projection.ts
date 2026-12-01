import { toGoogleAllDayRange } from '@/lib/google/eventTime'
import { normalizeRRuleString } from './rrule'
import {
  sha256Hex,
  toOccKey,
  type CanonicalComponent,
  type CanonicalSeries,
  type LocalSeries,
  type OccKey,
  type ProviderId,
} from './types'

export interface ProjectedTiming {
  isAllDay: boolean
  startDate?: string // KST YYYY-MM-DD (종일)
  endDateExclusive?: string // KST YYYY-MM-DD 배타적 종료일 (종일)
  startTime?: string // UTC 초 단위 ISO (시간)
  endTime?: string // UTC 초 단위 ISO (시간)
}

export interface ProjectedComponent {
  title: string
  description: string
  location?: string
  timing: ProjectedTiming
  rrule: string | null
  reminders: Array<{ method: string; minutes: number }>
}

export interface ProjectedSeries {
  master: ProjectedComponent
  exdates: OccKey[]
  overrides: Record<OccKey, ProjectedComponent | 'cancelled'>
}

export interface ProjectionOptions {
  includeReminders: boolean
  isPrivate: boolean
  reminderMethodPolicy?: 'preserve' | 'caldav_display'
  provider?: ProviderId
  includeLocation?: boolean
}

export function normalizeTitle(raw: string | null | undefined): string {
  const normalized = (raw ?? '').normalize('NFC').trim()
  return normalized
}

export function normalizeDescription(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\r\n?/g, '\n').trimEnd()
}

export function normalizeLocation(raw: string | null | undefined): string {
  return (raw ?? '').normalize('NFC').trim()
}

/**
 * Push와 Pull이 공유하는 단일 알림 정규화 규칙 (C2 / F2):
 * - minutes: 0 <= m <= 40320 정수
 * - method: caldav_display (또는 naver_caldav)면 'popup' 통일, 그 외는 'email' | 'popup'
 * - 중복 (method, minutes) 제거 + 정렬
 * - Google은 최대 5개 클램핑
 */
export function normalizeReminders(
  raw: Array<{ method?: string; minutes: number }> | null | undefined,
  opts: Pick<ProjectionOptions, 'includeReminders' | 'reminderMethodPolicy' | 'provider'>
): Array<{ method: string; minutes: number }> {
  if (!opts.includeReminders || !Array.isArray(raw) || raw.length === 0) {
    return []
  }

  const forceDisplay =
    opts.reminderMethodPolicy === 'caldav_display' || opts.provider === 'naver_caldav'

  const seen = new Set<string>()
  const normalized: Array<{ method: string; minutes: number }> = []

  for (const r of raw) {
    if (!r || typeof r.minutes !== 'number' || !Number.isFinite(r.minutes)) continue
    const minutes = Math.trunc(r.minutes)
    if (minutes < 0 || minutes > 40320) continue
    const rawMethod = (r.method || 'popup').toLowerCase()
    const method = forceDisplay ? 'popup' : rawMethod === 'email' ? 'email' : 'popup'
    const key = `${method}:${minutes}`
    if (seen.has(key)) continue
    seen.add(key)
    normalized.push({ method, minutes })
  }

  normalized.sort((a, b) => a.minutes - b.minutes || a.method.localeCompare(b.method))

  if (opts.provider === 'google' && normalized.length > 5) {
    return normalized.slice(0, 5)
  }
  return normalized
}

export function computePresentationHash(params: {
  provider: ProviderId
  eventColorMode?: 'off' | 'category_and_activity'
  colorId?: string | null
}): string {
  if (params.eventColorMode !== 'category_and_activity') {
    return ''
  }
  return sha256Hex(
    canonicalStringify({
      provider: params.provider,
      colorId: params.colorId ?? null,
    })
  )
}

function normalizeSecondsUtc(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')
}

export function projectComponent(
  comp: CanonicalComponent,
  opts: ProjectionOptions
): ProjectedComponent {
  const timing: ProjectedTiming = comp.isAllDay
    ? (() => {
        const range = toGoogleAllDayRange(comp.startTime, comp.endTime, 'Asia/Seoul')
        return {
          isAllDay: true,
          startDate: range.start,
          endDateExclusive: range.end,
        }
      })()
    : {
        isAllDay: false,
        startTime: normalizeSecondsUtc(comp.startTime),
        endTime: normalizeSecondsUtc(comp.endTime),
      }

  const reminders = normalizeReminders(comp.reminders, opts)
  const loc = opts.includeLocation && !opts.isPrivate ? normalizeLocation(comp.location) : ''

  return {
    title: opts.isPrivate ? '바쁨' : normalizeTitle(comp.title),
    description: opts.isPrivate ? '' : normalizeDescription(comp.description),
    ...(loc ? { location: loc } : {}),
    timing,
    rrule: normalizeRRuleString(comp.rrule, comp.isAllDay),
    reminders,
  }
}

export function projectLocalSeries(series: LocalSeries, opts: ProjectionOptions): ProjectedSeries {
  const isAllDay = Boolean(series.master.isAllDay)
  const master = projectComponent(series.master, opts)

  const exdateSet = new Set<OccKey>()
  for (const ex of series.exdates || []) {
    exdateSet.add(toOccKey(ex.occKey || ex.originalStartTime, isAllDay))
  }
  const exdates = [...exdateSet].sort()

  const overrides: Record<OccKey, ProjectedComponent | 'cancelled'> = {}
  const sortedOv = [...(series.overrides || [])]
    .map((ov) => ({
      ...ov,
      key: toOccKey(ov.occKey || ov.originalStartTime, isAllDay),
    }))
    .sort((a, b) => a.key.localeCompare(b.key))

  for (const ov of sortedOv) {
    if (exdateSet.has(ov.key)) continue
    overrides[ov.key] = projectComponent({ ...ov.component, rrule: null }, opts)
  }

  return { master, exdates, overrides }
}

export function projectRemoteSeries(series: CanonicalSeries, opts: ProjectionOptions): ProjectedSeries {
  const isAllDay = Boolean(series.master.isAllDay)
  const master = projectComponent(series.master, opts)

  const exdateSet = new Set<OccKey>()
  for (const rawKey of series.exdates || []) {
    exdateSet.add(toOccKey(rawKey, isAllDay))
  }

  const overrides: Record<OccKey, ProjectedComponent | 'cancelled'> = {}
  for (const rawKey of Object.keys(series.overrides || {}).sort()) {
    const key = toOccKey(rawKey, isAllDay)
    const val = series.overrides[rawKey]
    if (val === 'cancelled') {
      exdateSet.add(key)
      continue
    }
    overrides[key] = projectComponent({ ...val, rrule: null }, opts)
  }

  for (const k of exdateSet) {
    delete overrides[k]
  }

  return {
    master,
    exdates: [...exdateSet].sort(),
    overrides,
  }
}

function stableSortJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortJson)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k]
      if (v !== undefined) {
        out[k] = stableSortJson(v)
      }
    }
    return out
  }
  return value
}

export function canonicalStringify(value: unknown): string {
  return JSON.stringify(stableSortJson(value))
}

export function hashProjection(projected: ProjectedSeries | ProjectedComponent): string {
  return sha256Hex(canonicalStringify(projected))
}

function reprojectProjectedComponent(
  comp: ProjectedComponent,
  opts: ProjectionOptions
): ProjectedComponent {
  const loc = opts.includeLocation && !opts.isPrivate ? normalizeLocation(comp.location) : ''
  return {
    title: opts.isPrivate ? '바쁨' : normalizeTitle(comp.title),
    description: opts.isPrivate ? '' : normalizeDescription(comp.description),
    ...(loc ? { location: loc } : {}),
    timing: comp.timing,
    rrule: comp.rrule,
    reminders: normalizeReminders(comp.reminders, opts),
  }
}

/**
 * 저장된 base_snapshot을 현재 연결 ProjectionOptions 기준으로 재투영한다.
 * (능력·옵션 변경으로 인한 원격 stale 오탐 방지용)
 */
export function reprojectSnapshot(
  snapshot: ProjectedSeries,
  opts: ProjectionOptions
): ProjectedSeries {
  const exdateSet = new Set<OccKey>(snapshot.exdates || [])
  const overrides: Record<OccKey, ProjectedComponent | 'cancelled'> = {}

  for (const key of Object.keys(snapshot.overrides || {}).sort()) {
    const val = snapshot.overrides[key]
    if (val === 'cancelled') {
      exdateSet.add(key)
      continue
    }
    overrides[key] = reprojectProjectedComponent(val, opts)
  }

  for (const k of exdateSet) {
    delete overrides[k]
  }

  return {
    master: reprojectProjectedComponent(snapshot.master, opts),
    exdates: [...exdateSet].sort(),
    overrides,
  }
}

export function hashComponentProjection(comp: CanonicalComponent, opts: ProjectionOptions): string {
  return hashProjection(projectComponent(comp, opts))
}
