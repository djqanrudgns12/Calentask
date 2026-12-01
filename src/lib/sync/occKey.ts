import { toZonedYmd, zonedYmdToUtcIso } from '@/lib/google/eventTime'

/** 시간 일정: 원래 시작 UTC ISO / 종일 일정: KST 날짜 'YYYY-MM-DD' */
export type OccKey = string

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

export function todayKstMidnightIso(now = new Date()): string {
  const ymd = toZonedYmd(now, 'Asia/Seoul')
  return zonedYmdToUtcIso(ymd, 'start', 'Asia/Seoul')
}
