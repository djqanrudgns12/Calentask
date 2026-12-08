import type { Activity } from '@/app/actions/calendar'
import { expandActivities, type ActivityExdateRow } from '@/lib/expandActivities'
import { SYS_ANNIVERSARY_CATEGORY } from '@/lib/systemCategories'

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const NAIVE_ISO_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/

export interface CategoryOverviewMonthStats {
  total: number
  categorized: number
  uncategorized: number
}

export interface CategoryOverviewSnapshot {
  items: Activity[]
  thisMonth: CategoryOverviewMonthStats
}

export interface CategoryOverviewAnniversaryRow {
  id: string
  user_id: string
  title: string
  base_date: string
  is_lunar: boolean
}

export interface KstMonthBounds {
  year: number
  month: number
  fromYmd: string
  toYmd: string
  startIso: string
  endIso: string
  startMs: number
  endMs: number
  paddedStartIso: string
  paddedEndIso: string
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function getKstMonthBounds(now = new Date()): KstMonthBounds {
  const kstDate = new Date(now.getTime() + KST_OFFSET_MS)
  const year = kstDate.getUTCFullYear()
  const month = kstDate.getUTCMonth() + 1
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()

  const nextYear = month === 12 ? year + 1 : year
  const nextMonth = month === 12 ? 1 : month + 1

  const fromYmd = `${year}-${pad2(month)}-01`
  const toYmd = `${year}-${pad2(month)}-${pad2(lastDay)}`
  const nextMonthStartYmd = `${nextYear}-${pad2(nextMonth)}-01`

  const startMs = Date.parse(`${fromYmd}T00:00:00+09:00`)
  const endMs = Date.parse(`${nextMonthStartYmd}T00:00:00+09:00`)

  return {
    year,
    month,
    fromYmd,
    toYmd,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    startMs,
    endMs,
    paddedStartIso: new Date(startMs - DAY_MS).toISOString(),
    paddedEndIso: new Date(endMs + DAY_MS).toISOString(),
  }
}

function parseActivityStartMs(startTime: string): number {
  const normalized = NAIVE_ISO_DATE_TIME_RE.test(startTime) ? `${startTime}+09:00` : startTime
  return Date.parse(normalized)
}

export interface BuildCategoryOverviewParams {
  activities: Activity[]
  monthActivities: Activity[]
  monthExdates?: ActivityExdateRow[]
  academicEvents?: Activity[]
  anniversaries?: CategoryOverviewAnniversaryRow[]
  now?: Date
}

export function buildCategoryOverviewSnapshot({
  activities,
  monthActivities,
  monthExdates = [],
  academicEvents = [],
  anniversaries = [],
  now = new Date(),
}: BuildCategoryOverviewParams): CategoryOverviewSnapshot {
  const topLevelActivities = activities.filter(
    (act) => !act.deleted_at && !act.parent_activity_id,
  )

  const mappedAnniversaries: Activity[] = anniversaries.map((row) => ({
    id: `anniversary:${row.id}`,
    user_id: row.user_id,
    title: row.title,
    start_time: `${row.base_date}T00:00:00+09:00`,
    end_time: `${row.base_date}T23:59:59+09:00`,
    is_all_day: true,
    memo: row.is_lunar ? '음력 기념일' : null,
    type: 'EVENT',
    hex_color: SYS_ANNIVERSARY_CATEGORY.hex_color,
    template_id: null,
    deleted_at: null,
    categories: [SYS_ANNIVERSARY_CATEGORY],
    attachments: [],
    reminders: null,
    recurrence_rule: null,
    parent_activity_id: null,
    original_start_time: null,
    calendar_source: 'anniversary',
    calendar_entity_id: row.id,
    isReadOnly: true,
  }))

  const items: Activity[] = [
    ...topLevelActivities,
    ...academicEvents,
    ...mappedAnniversaries,
  ]

  const bounds = getKstMonthBounds(now)
  const expandedMonth = expandActivities(
    monthActivities,
    bounds.startIso,
    bounds.endIso,
    monthExdates,
  )

  let total = 0
  let categorized = 0
  for (const act of [...expandedMonth, ...academicEvents]) {
    if (act.deleted_at) continue
    const startMs = parseActivityStartMs(act.start_time)
    if (!Number.isFinite(startMs) || startMs < bounds.startMs || startMs >= bounds.endMs) {
      continue
    }
    total += 1
    if (act.categories && act.categories.length > 0) {
      categorized += 1
    }
  }

  return {
    items,
    thisMonth: {
      total,
      categorized,
      uncategorized: Math.max(0, total - categorized),
    },
  }
}
