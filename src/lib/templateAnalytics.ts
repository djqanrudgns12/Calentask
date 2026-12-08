export interface TemplateLinkedActivityItem {
  id: string
  title: string
  startTime: string
  endTime: string
  isAllDay: boolean
  durationMinutes: number
  linkType: 'direct' | 'manual'
  isRecurring?: boolean
}

export interface KstDateParts {
  year: number
  month: number // 1~12
  day: number // 1~31
  dateKey: string // YYYY-MM-DD
  dayOfWeek: number // 0(일)~6(토)
}

export interface TemplateUnitOptions {
  customUnitEnabled?: boolean
  customUnitMinutes?: number
}

export interface TemplateKpiSummary {
  totalMinutes: number
  totalUnits: number
  totalCount: number
  avgSessionMinutes: number
  firstPerformedAt: string | null
  selectedMonthMinutes: number
  selectedMonthUnits: number
  selectedMonthCount: number
}

export interface YearlyMonthlyBucket {
  year: number
  month: number
  monthKey: string
  label: string
  minutes: number
  count: number
  units: number
  chartValue: number
}

export interface MonthWeekBucket {
  weekNumber: number
  label: string
  startDay: number
  endDay: number
  rangeLabel: string
  minutes: number
  count: number
  units: number
  chartValue: number
}

export interface MonthCalendarDay {
  day: number
  dateKey: string
  weekNumber: number
  minutes: number
  count: number
  units: number
  performed: boolean
  intensity: 0 | 1 | 2 | 3
  isToday: boolean
  isFuture: boolean
}

export interface MonthCalendarAndWeeksResult {
  year: number
  month: number
  leadingEmpty: number
  totalDays: number
  totalWeeks: number
  weekdayHeaders: readonly string[]
  days: MonthCalendarDay[]
  weeks: MonthWeekBucket[]
  weeklyAverage: number
  performedDayCount: number
  hasMonthData: boolean
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const WEEKDAY_HEADERS_SUN = ['일', '월', '화', '수', '목', '금', '토'] as const
const WEEKDAY_HEADERS_MON = ['월', '화', '수', '목', '금', '토', '일'] as const

function resolveSafeUnitMinutes(customUnitMinutes?: number): number {
  return customUnitMinutes && customUnitMinutes > 0 ? customUnitMinutes : 60
}

function toChartValue(
  minutes: number,
  customUnitEnabled: boolean,
  safeUnitMinutes: number,
): number {
  const raw = customUnitEnabled ? minutes / safeUnitMinutes : minutes / 60
  return Number(raw.toFixed(1))
}

function calcUnits(
  durationMinutes: number,
  customUnitEnabled: boolean,
  safeUnitMinutes: number,
): number {
  if (!customUnitEnabled) return 0
  return Math.floor(Math.max(0, durationMinutes) / safeUnitMinutes)
}

/**
 * ISO 문자열 또는 Date를 브라우저 타임존과 무관하게 KST(UTC+9) 달력 요소로 변환합니다.
 */
export function getKstDateParts(isoOrDate: string | Date): KstDateParts {
  const ms = typeof isoOrDate === 'string' ? Date.parse(isoOrDate) : isoOrDate.getTime()
  const safeMs = Number.isFinite(ms) ? ms : Date.now()
  const kst = new Date(safeMs + KST_OFFSET_MS)
  const year = kst.getUTCFullYear()
  const month = kst.getUTCMonth() + 1
  const day = kst.getUTCDate()
  const dayOfWeek = kst.getUTCDay()
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return { year, month, day, dateKey, dayOfWeek }
}

export function getKstTodayParts(now: Date = new Date()): KstDateParts {
  return getKstDateParts(now)
}

/**
 * 연/월을 delta개월만큼 이동합니다 (1월 ↔ 전년도 12월 경계 처리).
 */
export function shiftYearMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1))
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
  }
}

export function formatDurationKo(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes))
  if (safe === 0) return '0분'
  if (safe >= 60) {
    const h = Math.floor(safe / 60)
    const m = safe % 60
    return m > 0 ? `${h}시간 ${m}분` : `${h}시간`
  }
  return `${safe}분`
}

export function formatChartValue(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Number(value.toFixed(1))
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function getAvailableYears(
  activities: readonly TemplateLinkedActivityItem[],
  currentYear: number,
): number[] {
  const years = new Set<number>([currentYear])
  for (const act of activities) {
    years.add(getKstDateParts(act.startTime).year)
  }
  return Array.from(years).sort((a, b) => a - b)
}

export function computeTemplateKpi(
  activities: readonly TemplateLinkedActivityItem[],
  options: TemplateUnitOptions & {
    selectedYear: number
    selectedMonth: number
  },
): TemplateKpiSummary {
  const customUnitEnabled = Boolean(options.customUnitEnabled)
  const safeUnitMinutes = resolveSafeUnitMinutes(options.customUnitMinutes)

  let totalMinutes = 0
  let totalUnits = 0
  let selectedMonthMinutes = 0
  let selectedMonthUnits = 0
  let selectedMonthCount = 0
  let firstMs = Infinity
  let firstPerformedAt: string | null = null

  for (const act of activities) {
    const mins = Math.max(0, act.durationMinutes)
    const units = calcUnits(mins, customUnitEnabled, safeUnitMinutes)
    totalMinutes += mins
    totalUnits += units

    const startMs = Date.parse(act.startTime)
    if (Number.isFinite(startMs) && startMs < firstMs) {
      firstMs = startMs
      firstPerformedAt = act.startTime
    }

    const parts = getKstDateParts(act.startTime)
    if (parts.year === options.selectedYear && parts.month === options.selectedMonth) {
      selectedMonthMinutes += mins
      selectedMonthUnits += units
      selectedMonthCount += 1
    }
  }

  const totalCount = activities.length
  const avgSessionMinutes = totalCount > 0 ? Math.round(totalMinutes / totalCount) : 0

  return {
    totalMinutes: Math.round(totalMinutes),
    totalUnits,
    totalCount,
    avgSessionMinutes,
    firstPerformedAt,
    selectedMonthMinutes: Math.round(selectedMonthMinutes),
    selectedMonthUnits,
    selectedMonthCount,
  }
}

export function computeYearlyMonthlySeries(
  activities: readonly TemplateLinkedActivityItem[],
  year: number,
  options: TemplateUnitOptions = {},
): YearlyMonthlyBucket[] {
  const customUnitEnabled = Boolean(options.customUnitEnabled)
  const safeUnitMinutes = resolveSafeUnitMinutes(options.customUnitMinutes)

  const buckets = Array.from({ length: 12 }, (_, idx) => {
    const month = idx + 1
    return {
      year,
      month,
      monthKey: `${year}-${String(month).padStart(2, '0')}`,
      label: `${month}월`,
      minutes: 0,
      count: 0,
      units: 0,
      chartValue: 0,
    }
  })

  for (const act of activities) {
    const parts = getKstDateParts(act.startTime)
    if (parts.year !== year) continue
    const bucket = buckets[parts.month - 1]
    if (!bucket) continue
    const mins = Math.max(0, act.durationMinutes)
    bucket.minutes += mins
    bucket.count += 1
    bucket.units += calcUnits(mins, customUnitEnabled, safeUnitMinutes)
  }

  return buckets.map((bucket) => {
    const roundedMinutes = Math.round(bucket.minutes)
    return {
      ...bucket,
      minutes: roundedMinutes,
      chartValue: toChartValue(roundedMinutes, customUnitEnabled, safeUnitMinutes),
    }
  })
}

/**
 * 선택 연/월의 수행 캘린더 그리드와 주간 추이(1주차~N주차)를 1:1 행 기준으로 산출합니다.
 */
export function computeMonthCalendarAndWeeks(
  activities: readonly TemplateLinkedActivityItem[],
  year: number,
  month: number,
  options: TemplateUnitOptions & {
    weekStartsOn?: 0 | 1
    todayDateKey?: string
  } = {},
): MonthCalendarAndWeeksResult {
  const weekStartsOn: 0 | 1 = options.weekStartsOn === 1 ? 1 : 0
  const customUnitEnabled = Boolean(options.customUnitEnabled)
  const safeUnitMinutes = resolveSafeUnitMinutes(options.customUnitMinutes)
  const todayDateKey = options.todayDateKey ?? getKstTodayParts().dateKey

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const leadingEmpty =
    weekStartsOn === 1 ? (firstDow === 0 ? 6 : firstDow - 1) : firstDow
  const totalWeeks = Math.ceil((leadingEmpty + daysInMonth) / 7)

  const dayTotals = new Map<number, { minutes: number; count: number; units: number }>()
  for (const act of activities) {
    const parts = getKstDateParts(act.startTime)
    if (parts.year !== year || parts.month !== month) continue
    const prev = dayTotals.get(parts.day) ?? { minutes: 0, count: 0, units: 0 }
    const mins = Math.max(0, act.durationMinutes)
    prev.minutes += mins
    prev.count += 1
    prev.units += calcUnits(mins, customUnitEnabled, safeUnitMinutes)
    dayTotals.set(parts.day, prev)
  }

  let maxDayMinutes = 0
  for (const entry of dayTotals.values()) {
    if (entry.minutes > maxDayMinutes) maxDayMinutes = entry.minutes
  }

  const weeks: MonthWeekBucket[] = Array.from({ length: totalWeeks }, (_, idx) => {
    const weekNumber = idx + 1
    const startDay = Math.max(1, idx * 7 - leadingEmpty + 1)
    const endDay = Math.min(daysInMonth, (idx + 1) * 7 - leadingEmpty)
    const rangeLabel =
      startDay === endDay ? `${month}.${startDay}` : `${month}.${startDay}~${month}.${endDay}`
    return {
      weekNumber,
      label: `${weekNumber}주차`,
      startDay,
      endDay,
      rangeLabel,
      minutes: 0,
      count: 0,
      units: 0,
      chartValue: 0,
    }
  })

  const days: MonthCalendarDay[] = []
  let performedDayCount = 0

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const weekNumber = Math.floor((leadingEmpty + day - 1) / 7) + 1
    const entry = dayTotals.get(day)
    const minutes = entry ? Math.round(entry.minutes) : 0
    const count = entry?.count ?? 0
    const units = entry?.units ?? 0
    const performed = count > 0
    if (performed) performedDayCount += 1

    let intensity: 0 | 1 | 2 | 3 = 0
    if (performed) {
      if (minutes <= 0 || maxDayMinutes <= 0) {
        intensity = 1
      } else {
        const ratio = minutes / maxDayMinutes
        intensity = ratio >= 0.72 ? 3 : ratio >= 0.38 ? 2 : 1
      }
    }

    days.push({
      day,
      dateKey,
      weekNumber,
      minutes,
      count,
      units,
      performed,
      intensity,
      isToday: dateKey === todayDateKey,
      isFuture: dateKey > todayDateKey,
    })

    const weekBucket = weeks[weekNumber - 1]
    if (weekBucket && performed) {
      weekBucket.minutes += minutes
      weekBucket.count += count
      weekBucket.units += units
    }
  }

  let totalWeekChartValues = 0
  let totalMonthCount = 0
  const finalizedWeeks = weeks.map((week) => {
    const chartValue = toChartValue(week.minutes, customUnitEnabled, safeUnitMinutes)
    totalWeekChartValues += chartValue
    totalMonthCount += week.count
    return {
      ...week,
      chartValue,
    }
  })

  const hasMonthData = totalMonthCount > 0
  const weeklyAverage =
    hasMonthData && finalizedWeeks.length > 0
      ? Number((totalWeekChartValues / finalizedWeeks.length).toFixed(1))
      : 0

  return {
    year,
    month,
    leadingEmpty,
    totalDays: daysInMonth,
    totalWeeks,
    weekdayHeaders: weekStartsOn === 1 ? WEEKDAY_HEADERS_MON : WEEKDAY_HEADERS_SUN,
    days,
    weeks: finalizedWeeks,
    weeklyAverage,
    performedDayCount,
    hasMonthData,
  }
}
