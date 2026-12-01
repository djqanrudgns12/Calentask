import { toGoogleAllDayRange } from '@/lib/google/eventTime'
import { normalizeRRuleString } from './rrule'
import {
  sha256Hex,
  toOccKey,
  type CanonicalComponent,
  type CanonicalSeries,
  type LocalSeries,
  type OccKey,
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
}

export function normalizeTitle(raw: string | null | undefined): string {
  const normalized = (raw ?? '').normalize('NFC').trim()
  return normalized
}

export function normalizeDescription(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\r\n?/g, '\n').trimEnd()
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

  const reminders = opts.includeReminders
    ? [...(comp.reminders || [])]
        .filter((r) => typeof r.minutes === 'number' && Number.isFinite(r.minutes))
        .map((r) => ({ method: (r.method || 'popup').toLowerCase(), minutes: Math.trunc(r.minutes) }))
        .sort((a, b) => a.minutes - b.minutes || a.method.localeCompare(b.method))
    : []

  return {
    title: opts.isPrivate ? '바쁨' : normalizeTitle(comp.title),
    description: opts.isPrivate ? '' : normalizeDescription(comp.description),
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

export function hashComponentProjection(comp: CanonicalComponent, opts: ProjectionOptions): string {
  return hashProjection(projectComponent(comp, opts))
}
