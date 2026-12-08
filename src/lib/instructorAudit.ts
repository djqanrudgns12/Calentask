export const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const EARLY_LEAVE_TITLE_RE = /조퇴|연가|병가|공가/

export type AuditYearBasis = 'academic' | 'calendar'
export type AuditPeriodScope = 'year' | 'sem1' | 'sem2' | 'month' | 'custom'
export type AuditNumberingMode = 'period' | 'cumulative'
export type AuditSeverity = 'ok' | 'warning' | 'danger'
export type AuditAdjustDirection = 'adjustEnd' | 'adjustStart'

export interface AuditYearOption {
  year: number
  sessionCount: number
  isCurrent: boolean
}

export interface AuditYearSessionCounts {
  academic: Record<number, number>
  calendar: Record<number, number>
}

export interface AuditTemplateInfo {
  id: string
  title: string
  hex_color?: string | null
  duration_minutes: number
  default_start_time?: string | null
  custom_unit_enabled?: boolean
  custom_unit_minutes?: number
  category_ids: string[]
}

export interface AuditCategoryInfo {
  id: string
  name: string
  hex_color: string
}

export interface AuditLinkedSessionInput {
  activityId: string
  templateId: string
  title: string
  start_time: string
  end_time: string
  is_all_day: boolean
  memo?: string | null
  linkType: 'direct' | 'manual'
}

export interface AuditCalendarEventInput {
  id: string
  title: string
  start_time: string
  end_time: string
  is_all_day: boolean
  categoryNames: string[]
}

export interface ClippedDayEvent {
  id: string
  title: string
  kind: string
  isDuty: boolean
  isAllDay: boolean
  isMultiDay: boolean
  startMin: number
  endMin: number
  startLabel: string
  endLabel: string
  categoryNames: string[]
}

export interface AuditReason {
  level: Exclude<AuditSeverity, 'ok'>
  tag: string
  detail: string
  isDuty: boolean
  overlapMinutes?: number
  overlapStartMin?: number
  overlapEndMin?: number
}

export interface EvaluatedInstructorSession {
  activityId: string
  templateId: string
  templateTitle: string
  color: string
  title: string
  dateKey: string
  startHHMM: string
  endHHMM: string
  startMin: number
  endMin: number
  startMs: number
  endMs: number
  durationMinutes: number
  unitMinutes: number
  isUnitConfigured: boolean
  units: number
  exactUnits: number
  isExactMultiple: boolean
  startNo: number
  endNo: number
  chasiLabel: string
  linkType: 'direct' | 'manual'
  severity: AuditSeverity
  reasons: AuditReason[]
  sameDayEvents: ClippedDayEvent[]
}

export interface ResolvedAuditPeriod {
  rangeStart: string
  rangeEnd: string
  countStart: string
  academicYearStart: string
  label: string
  rangeDisplay: string
  compactRangeDisplay: string
  yearBasis: AuditYearBasis
}

export interface AdjustedTimeResult {
  start: string
  end: string
  durationMinutes: number
  clamped: boolean
}

export interface SafeAlternativeResult {
  afterDutyTime: { start: string; end: string } | null
  safeDates: string[]
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function isValidYmd(value: string): boolean {
  if (!YMD_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  )
}

function toEpochMs(isoOrMs: string | number): number {
  return typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs)
}

/** UTC/ISO 시각을 KST(+09:00) 기준 YYYY-MM-DD로 변환한다. */
export function toKstDateKey(isoOrMs: string | number): string {
  const ms = toEpochMs(isoOrMs)
  if (!Number.isFinite(ms)) return ''
  const kst = new Date(ms + KST_OFFSET_MS)
  return `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`
}

/** UTC/ISO 시각을 KST 기준 하루 시작(00:00)부터의 분(0..1439)으로 변환한다. */
export function toKstMinutesOfDay(isoOrMs: string | number): number {
  const ms = toEpochMs(isoOrMs)
  if (!Number.isFinite(ms)) return 0
  const kst = new Date(ms + KST_OFFSET_MS)
  return kst.getUTCHours() * 60 + kst.getUTCMinutes()
}

export function parseHHMMToMinutes(hhmm: string): number {
  if (!HHMM_RE.test(hhmm)) return 0
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function formatMinutesHHMM(mins: number, allow2400 = false): string {
  const max = allow2400 ? 1440 : 1430
  const clamped = Math.max(0, Math.min(max, Math.round(mins)))
  if (clamped === 1440) return '24:00'
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`
}

export function kstDateTimeToIso(dateStr: string, hhmm: string): string {
  const safeTime = HHMM_RE.test(hhmm) ? hhmm : '00:00'
  return new Date(`${dateStr}T${safeTime}:00+09:00`).toISOString()
}

export function getKstDayBoundsMs(dateStr: string): { dayStartMs: number; dayEndMs: number } {
  const dayStartMs = Date.parse(`${dateStr}T00:00:00+09:00`)
  return { dayStartMs, dayEndMs: dayStartMs + DAY_MS }
}

export function getDefaultYearForBasis(
  basis: AuditYearBasis,
  now: Date = new Date(),
): number {
  const kstDate = toKstDateKey(now.getTime())
  const [y, m] = kstDate.split('-').map(Number)
  if (basis === 'calendar') return y
  return m < 3 ? y - 1 : y
}

export function getDefaultAcademicYear(now: Date = new Date()): number {
  return getDefaultYearForBasis('academic', now)
}

export function getYearBasisMonths(year: number, basis: AuditYearBasis): string[] {
  const months: string[] = []
  if (basis === 'calendar') {
    for (let m = 1; m <= 12; m++) {
      months.push(`${year}-${pad2(m)}`)
    }
    return months
  }
  for (let m = 3; m <= 12; m++) {
    months.push(`${year}-${pad2(m)}`)
  }
  for (let m = 1; m <= 2; m++) {
    months.push(`${year + 1}-${pad2(m)}`)
  }
  return months
}

export function getAcademicYearMonths(academicYear: number): string[] {
  return getYearBasisMonths(academicYear, 'academic')
}

function getDaysInMonthUtc(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate()
}

export function formatAuditRangeDisplay(
  rangeStart: string,
  rangeEnd: string,
  compact = false,
): string {
  const formatPart = (ymd: string) => {
    const dotted = ymd.replace(/-/g, '.')
    return compact && dotted.length === 10 ? dotted.slice(2) : dotted
  }
  return `${formatPart(rangeStart)} – ${formatPart(rangeEnd)}`
}

export function getYearBasisBounds(
  year: number,
  basis: AuditYearBasis,
): {
  start: string
  end: string
  label: string
  compactRange: string
  fullRange: string
} {
  if (basis === 'calendar') {
    const start = `${year}-01-01`
    const end = `${year}-12-31`
    const yy = String(year).slice(-2)
    return {
      start,
      end,
      label: `${year}년`,
      compactRange: `${yy}.01 – ${yy}.12`,
      fullRange: formatAuditRangeDisplay(start, end, false),
    }
  }
  const febLast = pad2(getDaysInMonthUtc(year + 1, 2))
  const start = `${year}-03-01`
  const end = `${year + 1}-02-${febLast}`
  const yy1 = String(year).slice(-2)
  const yy2 = String(year + 1).slice(-2)
  return {
    start,
    end,
    label: `${year}학년도`,
    compactRange: `${yy1}.03 – ${yy2}.02`,
    fullRange: formatAuditRangeDisplay(start, end, false),
  }
}

/** 강사 활동 시작 시각 목록을 KST 기준 학년도(3~2월)와 연도(1~12월)별 건수로 집계한다. */
export function countSessionsByYearBasis(
  sessionStartTimes: readonly string[],
): AuditYearSessionCounts {
  const academic: Record<number, number> = {}
  const calendar: Record<number, number> = {}

  for (const iso of sessionStartTimes) {
    const ymd = toKstDateKey(iso)
    if (!ymd) continue
    const [y, m] = ymd.split('-').map(Number)
    if (!Number.isFinite(y) || !Number.isFinite(m)) continue
    const ay = m < 3 ? y - 1 : y
    academic[ay] = (academic[ay] ?? 0) + 1
    calendar[y] = (calendar[y] ?? 0) + 1
  }

  return { academic, calendar }
}

/** 조회 기준별 연도 선택 옵션을 생성한다 (강사 활동이 있는 연도 + 현재 전후 연도 + 선택 연도). */
export function buildAuditYearOptions(params: {
  yearCounts: Readonly<Record<number, number>>
  basis: AuditYearBasis
  selectedYear?: number
  now?: Date
}): AuditYearOption[] {
  const { yearCounts, basis, selectedYear, now } = params
  const currentYear = getDefaultYearForBasis(basis, now)
  const yearSet = new Set<number>([currentYear - 1, currentYear, currentYear + 1])

  if (typeof selectedYear === 'number' && Number.isInteger(selectedYear)) {
    yearSet.add(selectedYear)
  }

  for (const [rawYear, count] of Object.entries(yearCounts)) {
    const y = Number(rawYear)
    if (Number.isInteger(y) && count > 0) {
      yearSet.add(y)
    }
  }

  return Array.from(yearSet)
    .sort((a, b) => b - a)
    .map((year) => ({
      year,
      sessionCount: yearCounts[year] ?? 0,
      isCurrent: year === currentYear,
    }))
}

/** 기준(학년도/연도)·범위·차시 기준점에 따른 조회 기간을 결정론적으로 산출한다. */
export function resolveAuditPeriodRange(params: {
  academicYear: number
  yearBasis?: AuditYearBasis
  scope: AuditPeriodScope
  selectedMonth: string
  customStart: string
  customEnd: string
  numberingMode: AuditNumberingMode
  fallbackMonth?: string
}): ResolvedAuditPeriod {
  const {
    academicYear,
    yearBasis = 'academic',
    scope,
    selectedMonth,
    customStart,
    customEnd,
    numberingMode,
  } = params

  const bounds = getYearBasisBounds(academicYear, yearBasis)
  const yearStart = bounds.start
  const yearEnd = bounds.end

  let rangeStart = yearStart
  let rangeEnd = yearEnd
  let label = bounds.label

  if (scope === 'sem1') {
    if (yearBasis === 'calendar') {
      rangeStart = `${academicYear}-01-01`
      rangeEnd = `${academicYear}-06-30`
      label = `${academicYear}년 상반기`
    } else {
      rangeStart = `${academicYear}-03-01`
      rangeEnd = `${academicYear}-08-31`
      label = `${academicYear}학년도 1학기`
    }
  } else if (scope === 'sem2') {
    if (yearBasis === 'calendar') {
      rangeStart = `${academicYear}-07-01`
      rangeEnd = `${academicYear}-12-31`
      label = `${academicYear}년 하반기`
    } else {
      rangeStart = `${academicYear}-09-01`
      rangeEnd = yearEnd
      label = `${academicYear}학년도 2학기`
    }
  } else if (scope === 'month') {
    const defaultStartYm = yearBasis === 'calendar' ? `${academicYear}-01` : `${academicYear}-03`
    const validYm = /^\d{4}-\d{2}$/.test(selectedMonth)
      ? selectedMonth
      : params.fallbackMonth && /^\d{4}-\d{2}$/.test(params.fallbackMonth)
        ? params.fallbackMonth
        : defaultStartYm
    const [y, m] = validYm.split('-').map(Number)
    const lastDay = pad2(getDaysInMonthUtc(y, m))
    rangeStart = `${validYm}-01`
    rangeEnd = `${validYm}-${lastDay}`
    label = `${y}년 ${m}월`
  } else if (scope === 'custom') {
    const validStart = isValidYmd(customStart) ? customStart : yearStart
    const validEnd = isValidYmd(customEnd) ? customEnd : yearEnd
    if (validStart <= validEnd) {
      rangeStart = validStart
      rangeEnd = validEnd
    } else {
      rangeStart = validEnd
      rangeEnd = validStart
    }
    label = `${rangeStart.replace(/-/g, '.')} – ${rangeEnd.replace(/-/g, '.')}`
  }

  const effectiveYearStart =
    scope === 'custom'
      ? yearBasis === 'calendar'
        ? `${rangeStart.slice(0, 4)}-01-01`
        : `${Number(rangeStart.slice(5, 7)) < 3 ? Number(rangeStart.slice(0, 4)) - 1 : Number(rangeStart.slice(0, 4))}-03-01`
      : yearStart

  const countStart =
    numberingMode === 'cumulative'
      ? effectiveYearStart < rangeStart
        ? effectiveYearStart
        : rangeStart
      : rangeStart

  return {
    rangeStart,
    rangeEnd,
    countStart,
    academicYearStart: effectiveYearStart,
    label,
    rangeDisplay: formatAuditRangeDisplay(rangeStart, rangeEnd, false),
    compactRangeDisplay: formatAuditRangeDisplay(rangeStart, rangeEnd, true),
    yearBasis,
  }
}

/**
 * 특정 KST 일자([dayStartMs, dayEndMs))에 걸친 복무·일반 일정을 클리핑한다.
 * - 전날 00:00~다음날 00:00 종일 일정이 다음날로 이월되지 않도록 반열린 구간으로 판정한다.
 * - 다일 연속 출장의 중간 일자는 00:00–24:00으로 정확히 클리핑한다.
 */
export function clipEventsToKstDate(
  dateKey: string,
  events: readonly AuditCalendarEventInput[],
  dutyCategoryNames: ReadonlySet<string>,
): ClippedDayEvent[] {
  if (!isValidYmd(dateKey)) return []
  const { dayStartMs, dayEndMs } = getKstDayBoundsMs(dateKey)
  const clipped: ClippedDayEvent[] = []

  for (const ev of events) {
    const rawStartMs = Date.parse(ev.start_time)
    const rawEndMs = Date.parse(ev.end_time)
    if (!Number.isFinite(rawStartMs) || !Number.isFinite(rawEndMs)) continue

    const isZeroLength = rawEndMs <= rawStartMs
    const intersects = isZeroLength
      ? rawStartMs >= dayStartMs && rawStartMs < dayEndMs
      : rawStartMs < dayEndMs && rawEndMs > dayStartMs

    if (!intersects) continue

    const isDuty = ev.categoryNames.some((name) => dutyCategoryNames.has(name))
    const kind =
      ev.categoryNames.find((name) => dutyCategoryNames.has(name)) ??
      ev.categoryNames[0] ??
      '일정'

    let startMin: number
    let endMin: number
    if (ev.is_all_day) {
      startMin = 0
      endMin = 1440
    } else {
      const clampedStartMs = Math.max(rawStartMs, dayStartMs)
      const clampedEndMs = Math.min(rawEndMs, dayEndMs)
      startMin = Math.max(0, Math.round((clampedStartMs - dayStartMs) / 60000))
      endMin = Math.min(1440, Math.max(startMin, Math.round((clampedEndMs - dayStartMs) / 60000)))
    }

    const startDateKey = toKstDateKey(rawStartMs)
    const endCheckMs = !isZeroLength && rawEndMs % DAY_MS !== 0 ? rawEndMs : Math.max(rawStartMs, rawEndMs - 1)
    const endDateKey = toKstDateKey(endCheckMs)
    const isMultiDay = startDateKey !== endDateKey

    clipped.push({
      id: ev.id,
      title: ev.title,
      kind,
      isDuty,
      isAllDay: ev.is_all_day,
      isMultiDay,
      startMin,
      endMin,
      startLabel: formatMinutesHHMM(startMin, true),
      endLabel: formatMinutesHHMM(endMin, true),
      categoryNames: ev.categoryNames,
    })
  }

  return clipped.sort((a, b) => (a.isDuty === b.isDuty ? a.startMin - b.startMin : a.isDuty ? -1 : 1))
}

function formatChasiLabel(startNo: number, endNo: number): string {
  return startNo === endNo ? `${startNo}차시` : `${startNo}~${endNo}차시`
}

function evaluateSingleSessionConflicts(params: {
  activityId: string
  dateKey: string
  startMin: number
  endMin: number
  dayEvents: readonly ClippedDayEvent[]
  otherSessionsOnDay: readonly { activityId: string; title: string; startMin: number; endMin: number }[]
  linkedActivityIdSet: ReadonlySet<string>
  bufferMinutes: number
  strictEarlyLeave: boolean
}): { severity: AuditSeverity; reasons: AuditReason[]; visibleDayEvents: ClippedDayEvent[] } {
  const {
    activityId,
    startMin,
    endMin,
    dayEvents,
    otherSessionsOnDay,
    linkedActivityIdSet,
    bufferMinutes,
    strictEarlyLeave,
  } = params

  const reasons: AuditReason[] = []
  let severity: AuditSeverity = 'ok'
  const visibleDayEvents: ClippedDayEvent[] = []

  const escalate = (next: Exclude<AuditSeverity, 'ok'>) => {
    if (next === 'danger') severity = 'danger'
    else if (severity === 'ok') severity = 'warning'
  }

  for (const ev of dayEvents) {
    if (ev.id === activityId) continue
    // 다른 강사 활동은 아래 강사 중복 검사에서 전용 메시지로 판정하므로 복무가 아닌 일반 중복을 건너뛴다.
    if (!ev.isDuty && linkedActivityIdSet.has(ev.id)) continue

    visibleDayEvents.push(ev)
    const overlapStart = Math.max(startMin, ev.startMin)
    const overlapEnd = Math.min(endMin, ev.endMin)
    const overlap = overlapEnd - overlapStart

    if (ev.isDuty) {
      if (overlap > 0) {
        escalate('danger')
        const tag = ev.isAllDay ? '전일 복무 겹침' : `${overlap}분 겹침`
        reasons.push({
          level: 'danger',
          tag,
          detail: `${ev.kind}「${ev.title}」(${ev.startLabel}–${ev.endLabel})`,
          isDuty: true,
          overlapMinutes: overlap,
          overlapStartMin: overlapStart,
          overlapEndMin: overlapEnd,
        })
      } else {
        const gapAfterLeave = startMin - ev.endMin
        const gapBeforeLeave = ev.startMin - endMin
        const minGap = gapAfterLeave >= 0 ? gapAfterLeave : gapBeforeLeave
        const isEarlyLeave = EARLY_LEAVE_TITLE_RE.test(ev.title)

        if (isEarlyLeave && startMin >= ev.startMin) {
          const lvl: Exclude<AuditSeverity, 'ok'> = strictEarlyLeave ? 'danger' : 'warning'
          escalate(lvl)
          reasons.push({
            level: lvl,
            tag: '조퇴·연가 뒤 활동',
            detail: `${ev.title}(${ev.startLabel}–${ev.endLabel}) 이후 진행`,
            isDuty: true,
          })
        } else if (bufferMinutes > 0 && minGap >= 0 && minGap < bufferMinutes) {
          escalate('warning')
          reasons.push({
            level: 'warning',
            tag: `여유 ${minGap}분`,
            detail: `${ev.kind}「${ev.title}」(${ev.startLabel}–${ev.endLabel}) 전후 간격`,
            isDuty: true,
          })
        } else {
          escalate('warning')
          reasons.push({
            level: 'warning',
            tag: `당일 ${ev.kind}`,
            detail: `${ev.title}(${ev.startLabel}–${ev.endLabel})`,
            isDuty: true,
          })
        }
      }
    } else if (overlap > 0) {
      escalate('warning')
      reasons.push({
        level: 'warning',
        tag: `타 일정 겹침`,
        detail: `${ev.title}(${ev.startLabel}–${ev.endLabel})과 ${overlap}분 교차`,
        isDuty: false,
        overlapMinutes: overlap,
        overlapStartMin: overlapStart,
        overlapEndMin: overlapEnd,
      })
    }
  }

  // 다른 강사 활동과 동시간 중복 (이중 수당 방지)
  const seenOtherIds = new Set<string>()
  for (const other of otherSessionsOnDay) {
    if (other.activityId === activityId || seenOtherIds.has(other.activityId)) continue
    const overlapStart = Math.max(startMin, other.startMin)
    const overlapEnd = Math.min(endMin, other.endMin)
    const overlap = overlapEnd - overlapStart
    if (overlap > 0) {
      seenOtherIds.add(other.activityId)
      escalate('danger')
      reasons.push({
        level: 'danger',
        tag: '활동 중복',
        detail: `${other.title}(${formatMinutesHHMM(other.startMin)}–${formatMinutesHHMM(other.endMin)})과 ${overlap}분 중복`,
        isDuty: false,
        overlapMinutes: overlap,
        overlapStartMin: overlapStart,
        overlapEndMin: overlapEnd,
      })
    }
  }

  // 위험 사유를 항상 최상단에 정렬
  reasons.sort((a, b) => (a.level === b.level ? 0 : a.level === 'danger' ? -1 : 1))

  return { severity, reasons, visibleDayEvents }
}

/**
 * 전체 강사 활동과 복무를 대조해 차시 번호, 충돌 등급, 당일 복무 요약을 산출한다.
 */
export function evaluateInstructorAudit(params: {
  templates: readonly AuditTemplateInfo[]
  linkedSessions: readonly AuditLinkedSessionInput[]
  calendarEvents: readonly AuditCalendarEventInput[]
  rangeStart: string
  rangeEnd: string
  countStart: string
  dutyCategoryNames: readonly string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
}): EvaluatedInstructorSession[] {
  const {
    templates,
    linkedSessions,
    calendarEvents,
    rangeStart,
    rangeEnd,
    countStart,
    dutyCategoryNames,
    bufferMinutes,
    strictEarlyLeave,
  } = params

  const templateMap = new Map(templates.map((t) => [t.id, t]))
  const dutySet = new Set(dutyCategoryNames)

  // (activityId, templateId) 중복 제거 + 시간순 정렬
  const seenPairs = new Set<string>()
  const normalized: Array<
    AuditLinkedSessionInput & {
      startMs: number
      endMs: number
      dateKey: string
      startMin: number
      endMin: number
      durationMinutes: number
    }
  > = []

  const linkedActivityIdSet = new Set<string>()

  for (const s of linkedSessions) {
    if (!templateMap.has(s.templateId)) continue
    const pairKey = `${s.templateId}:${s.activityId}`
    if (seenPairs.has(pairKey)) continue
    const startMs = Date.parse(s.start_time)
    const endMs = Date.parse(s.end_time)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) continue
    const dateKey = toKstDateKey(startMs)
    if (!dateKey || dateKey < countStart || dateKey > rangeEnd) continue

    seenPairs.add(pairKey)
    linkedActivityIdSet.add(s.activityId)

    const startMin = s.is_all_day ? 0 : toKstMinutesOfDay(startMs)
    const durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60000))
    const endDateKey = toKstDateKey(endMs)
    const rawEndMin = s.is_all_day
      ? 1440
      : endDateKey === dateKey
        ? toKstMinutesOfDay(endMs)
        : Math.min(1440, startMin + durationMinutes)
    const endMin = rawEndMin === 0 && endMs > startMs ? 1440 : Math.max(startMin + 1, rawEndMin)

    normalized.push({
      ...s,
      startMs,
      endMs,
      dateKey,
      startMin,
      endMin,
      durationMinutes,
    })
  }

  normalized.sort((a, b) =>
    a.startMs !== b.startMs ? a.startMs - b.startMs : a.activityId.localeCompare(b.activityId),
  )

  // 날짜별 타 강사 활동 인덱스 (이중 수당 검사)
  const sessionsByDate = new Map<
    string,
    Array<{ activityId: string; title: string; startMin: number; endMin: number }>
  >()
  for (const s of normalized) {
    const bucket = sessionsByDate.get(s.dateKey) ?? []
    bucket.push({
      activityId: s.activityId,
      title: s.title,
      startMin: s.startMin,
      endMin: s.endMin,
    })
    sessionsByDate.set(s.dateKey, bucket)
  }

  // 날짜별 클리핑된 복무/일정 캐시
  const clippedByDate = new Map<string, ClippedDayEvent[]>()
  const getDayEvents = (dateKey: string) => {
    let cached = clippedByDate.get(dateKey)
    if (!cached) {
      cached = clipEventsToKstDate(dateKey, calendarEvents, dutySet)
      clippedByDate.set(dateKey, cached)
    }
    return cached
  }

  const counters = new Map<string, number>()
  const results: EvaluatedInstructorSession[] = []

  for (const s of normalized) {
    const tpl = templateMap.get(s.templateId)!
    const isUnitConfigured = Boolean(tpl.custom_unit_enabled && (tpl.custom_unit_minutes ?? 0) > 0)
    const unitMinutes = isUnitConfigured ? Number(tpl.custom_unit_minutes) : 60
    const exactUnits = s.durationMinutes / unitMinutes
    const units = Math.max(1, Math.round(exactUnits))
    const isExactMultiple = s.durationMinutes % unitMinutes === 0

    const prevNo = counters.get(s.templateId) ?? 0
    const startNo = prevNo + 1
    const endNo = prevNo + units
    counters.set(s.templateId, endNo)

    // 누적 카운터만 반영하고 실제 표시 범위(rangeStart..rangeEnd) 밖은 건너뛴다.
    if (s.dateKey < rangeStart || s.dateKey > rangeEnd) continue

    const dayEvents = getDayEvents(s.dateKey)
    const otherSessionsOnDay = sessionsByDate.get(s.dateKey) ?? []

    const { severity, reasons, visibleDayEvents } = evaluateSingleSessionConflicts({
      activityId: s.activityId,
      dateKey: s.dateKey,
      startMin: s.startMin,
      endMin: s.endMin,
      dayEvents,
      otherSessionsOnDay,
      linkedActivityIdSet,
      bufferMinutes,
      strictEarlyLeave,
    })

    results.push({
      activityId: s.activityId,
      templateId: s.templateId,
      templateTitle: tpl.title,
      color: tpl.hex_color || '#3b74d4',
      title: s.title,
      dateKey: s.dateKey,
      startHHMM: formatMinutesHHMM(s.startMin, false),
      endHHMM: formatMinutesHHMM(s.endMin, true),
      startMin: s.startMin,
      endMin: s.endMin,
      startMs: s.startMs,
      endMs: s.endMs,
      durationMinutes: s.durationMinutes,
      unitMinutes,
      isUnitConfigured,
      units,
      exactUnits,
      isExactMultiple,
      startNo,
      endNo,
      chasiLabel: formatChasiLabel(startNo, endNo),
      linkType: s.linkType,
      severity,
      reasons,
      sameDayEvents: visibleDayEvents,
    })
  }

  return results
}

/** 단건 초안(수정·등록 미리보기)의 충돌 여부를 즉시 계산한다. */
export function evaluateDraftSessionConflict(params: {
  activityId: string
  dateKey: string
  startHHMM: string
  endHHMM: string
  calendarEvents: readonly AuditCalendarEventInput[]
  allSessions: readonly EvaluatedInstructorSession[]
  dutyCategoryNames: readonly string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
}): { severity: AuditSeverity; reasons: AuditReason[] } {
  const {
    activityId,
    dateKey,
    startHHMM,
    endHHMM,
    calendarEvents,
    allSessions,
    dutyCategoryNames,
    bufferMinutes,
    strictEarlyLeave,
  } = params

  if (!isValidYmd(dateKey) || !HHMM_RE.test(startHHMM) || !HHMM_RE.test(endHHMM)) {
    return { severity: 'ok', reasons: [] }
  }

  const startMin = parseHHMMToMinutes(startHHMM)
  const endMin = parseHHMMToMinutes(endHHMM)
  if (endMin <= startMin) {
    return {
      severity: 'danger',
      reasons: [{ level: 'danger', tag: '시간 오류', detail: '종료 시간이 시작 시간보다 빠릅니다.', isDuty: false }],
    }
  }

  const dutySet = new Set(dutyCategoryNames)
  const dayEvents = clipEventsToKstDate(dateKey, calendarEvents, dutySet)
  const linkedActivityIdSet = new Set(allSessions.map((s) => s.activityId))
  const otherSessionsOnDay = allSessions
    .filter((s) => s.dateKey === dateKey && s.activityId !== activityId)
    .map((s) => ({
      activityId: s.activityId,
      title: s.title,
      startMin: s.startMin,
      endMin: s.endMin,
    }))

  const res = evaluateSingleSessionConflicts({
    activityId,
    dateKey,
    startMin,
    endMin,
    dayEvents,
    otherSessionsOnDay,
    linkedActivityIdSet,
    bufferMinutes,
    strictEarlyLeave,
  })
  return { severity: res.severity, reasons: res.reasons }
}

/**
 * 차시 수와 템플릿 기준 시간으로 시작/종료 시간을 자동 계산한다 (00:00..23:50 경계 클램핑).
 */
export function computeAdjustedTimeRange(
  startHHMM: string,
  endHHMM: string,
  targetUnits: number,
  unitMinutes: number,
  direction: AuditAdjustDirection,
): AdjustedTimeResult {
  const safeUnits = Math.max(1, Math.min(12, Math.round(targetUnits)))
  const safeUnitMin = Math.max(10, unitMinutes)
  const targetDur = safeUnits * safeUnitMin
  const curStart = parseHHMMToMinutes(startHHMM)
  const curEnd = parseHHMMToMinutes(endHHMM)

  const MAX_EDITABLE_MIN = 23 * 60 + 50
  let nextStart = curStart
  let nextEnd = curEnd
  let clamped = false

  if (direction === 'adjustEnd') {
    nextStart = curStart
    nextEnd = curStart + targetDur
    if (nextEnd > MAX_EDITABLE_MIN) {
      nextEnd = MAX_EDITABLE_MIN
      nextStart = Math.max(0, nextEnd - targetDur)
      clamped = true
    }
  } else {
    nextEnd = Math.min(MAX_EDITABLE_MIN, curEnd)
    nextStart = nextEnd - targetDur
    if (nextStart < 0) {
      nextStart = 0
      nextEnd = Math.min(MAX_EDITABLE_MIN, targetDur)
      clamped = true
    }
  }

  return {
    start: formatMinutesHHMM(nextStart, false),
    end: formatMinutesHHMM(nextEnd, false),
    durationMinutes: Math.max(1, nextEnd - nextStart),
    clamped,
  }
}

/**
 * 조회 범위 내에서 복무·타 강사 활동이 겹치지 않는 안전한 시간/날짜 후보를 제안한다.
 * (조회 범위 바깥의 미조회 날짜를 오추천하지 않도록 rangeStart..rangeEnd 안으로 엄격히 제한한다.)
 */
export function suggestSafeAlternatives(params: {
  session: EvaluatedInstructorSession
  calendarEvents: readonly AuditCalendarEventInput[]
  allSessions: readonly EvaluatedInstructorSession[]
  rangeStart: string
  rangeEnd: string
  dutyCategoryNames: readonly string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
}): SafeAlternativeResult {
  const {
    session,
    calendarEvents,
    allSessions,
    rangeStart,
    rangeEnd,
    dutyCategoryNames,
    bufferMinutes,
    strictEarlyLeave,
  } = params

  const dutySet = new Set(dutyCategoryNames)
  const dutyOnDay = session.sameDayEvents.filter((e) => e.isDuty)
  const hasEarlyLeave = dutyOnDay.some((e) => EARLY_LEAVE_TITLE_RE.test(e.title))

  let afterDutyTime: { start: string; end: string } | null = null
  if (dutyOnDay.length > 0 && !hasEarlyLeave) {
    const latestEnd = Math.max(...dutyOnDay.map((e) => e.endMin))
    const gap = Math.max(10, bufferMinutes)
    const candStart = latestEnd + gap
    const candEnd = candStart + session.durationMinutes
    if (candEnd <= 21 * 60) {
      const startStr = formatMinutesHHMM(candStart, false)
      const endStr = formatMinutesHHMM(candEnd, false)
      const check = evaluateDraftSessionConflict({
        activityId: session.activityId,
        dateKey: session.dateKey,
        startHHMM: startStr,
        endHHMM: endStr,
        calendarEvents,
        allSessions,
        dutyCategoryNames,
        bufferMinutes,
        strictEarlyLeave,
      })
      if (check.severity === 'ok') {
        afterDutyTime = { start: startStr, end: endStr }
      }
    }
  }

  // 같은 주/월 우선으로 조회 범위 내 평일 중 복무·충돌 없는 날짜 2건 탐색
  const safeDates: string[] = []
  const baseMs = Date.parse(`${session.dateKey}T00:00:00+09:00`)
  const minMs = Date.parse(`${rangeStart}T00:00:00+09:00`)
  const maxMs = Date.parse(`${rangeEnd}T00:00:00+09:00`)

  if (Number.isFinite(baseMs) && Number.isFinite(minMs) && Number.isFinite(maxMs)) {
    for (let offset = 1; offset <= 21 && safeDates.length < 2; offset++) {
      for (const sign of [1, -1]) {
        if (safeDates.length >= 2) break
        const candMs = baseMs + sign * offset * DAY_MS
        if (candMs < minMs || candMs > maxMs) continue
        const candDate = toKstDateKey(candMs)
        const dow = new Date(candMs + KST_OFFSET_MS).getUTCDay()
        if (dow === 0 || dow === 6) continue

        const clipped = clipEventsToKstDate(candDate, calendarEvents, dutySet)
        if (clipped.some((e) => e.isDuty)) continue

        const check = evaluateDraftSessionConflict({
          activityId: session.activityId,
          dateKey: candDate,
          startHHMM: session.startHHMM,
          endHHMM: session.endHHMM,
          calendarEvents,
          allSessions,
          dutyCategoryNames,
          bufferMinutes,
          strictEarlyLeave,
        })
        if (check.severity === 'ok') {
          safeDates.push(candDate)
        }
      }
    }
  }

  return { afterDutyTime, safeDates }
}
