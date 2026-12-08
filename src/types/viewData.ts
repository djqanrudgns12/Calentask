import type { getCalendarMonthSnapshot } from '@/app/actions/calendarMonth'
import type { getActivities, getPendingActivities } from '@/app/actions/calendar'
import type { getCategoryOverview } from '@/app/actions/categoryOverview'
import type { getUserProfile } from '@/app/actions/profile'
import type { getIntegrationsHubStateAction } from '@/app/actions/syncIntegrations'
import type { getAllTemplatesSummary, getOverviewDashboardSnapshot, getInsightsData, getExecutionAnalytics } from '@/app/actions/insights'
import type { CalendarMonthKey } from '@/types/calendarMonth'

interface PeriodParameters { startDate: string; endDate: string }
interface ComparisonParameters extends PeriodParameters { prevStartDate: string; prevEndDate: string }

export interface ViewDataParameters {
  month: { monthKey: CalendarMonthKey }
  activities: PeriodParameters
  categoryOverview: Record<string, never>
  pending: Record<string, never>
  profile: Record<string, never>
  syncConnections: Record<string, never>
  templates: ComparisonParameters & { trendType: 'daily' | 'weekly' | 'monthly' }
  overview: ComparisonParameters & { periodType: string; yearStart: string; yearEnd: string }
  time: PeriodParameters
  execution: PeriodParameters
}
export interface ViewDataResults {
  month: Awaited<ReturnType<typeof getCalendarMonthSnapshot>>
  activities: Awaited<ReturnType<typeof getActivities>>
  categoryOverview: Awaited<ReturnType<typeof getCategoryOverview>>
  pending: Awaited<ReturnType<typeof getPendingActivities>>
  profile: Awaited<ReturnType<typeof getUserProfile>>
  syncConnections: Awaited<ReturnType<typeof getIntegrationsHubStateAction>>
  templates: Awaited<ReturnType<typeof getAllTemplatesSummary>>
  overview: Awaited<ReturnType<typeof getOverviewDashboardSnapshot>>
  time: Awaited<ReturnType<typeof getInsightsData>>
  execution: Awaited<ReturnType<typeof getExecutionAnalytics>>
}
export type ViewDataRequest = { [K in keyof ViewDataParameters]: ViewDataParameters[K] & { kind: K } }[keyof ViewDataParameters]

const validDate = (value: unknown): value is string => typeof value === 'string' && value.length <= 35
  && /^(19|20|21)\d{2}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value))
const validRange = (start: unknown, end: unknown) => validDate(start) && validDate(end)
  && Date.parse(start) <= Date.parse(end) && Date.parse(end) - Date.parse(start) <= 102 * 366 * 86400000

export function isViewDataRequest(value: unknown): value is ViewDataRequest {
  if (!value || typeof value !== 'object') return false
  const data = value as Record<string, unknown>
  if (data.kind === 'month') return typeof data.monthKey === 'string' && /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(data.monthKey)
  if (data.kind === 'categoryOverview' || data.kind === 'pending' || data.kind === 'profile' || data.kind === 'syncConnections') return true
  if (data.kind === 'activities') return validRange(data.startDate, data.endDate)
  if (!['templates', 'overview', 'time', 'execution'].includes(String(data.kind))) return false
  if (!validRange(data.startDate, data.endDate)) return false
  if (data.kind === 'time' || data.kind === 'execution') return true
  if (!validRange(data.prevStartDate, data.prevEndDate)) return false
  if (data.kind === 'templates') return ['daily', 'weekly', 'monthly'].includes(String(data.trendType))
  return typeof data.periodType === 'string' && data.periodType.length <= 30
    && validRange(data.yearStart, data.yearEnd)
}
