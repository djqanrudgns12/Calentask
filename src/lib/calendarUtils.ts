import {
  addMonths,
  eachDayOfInterval,
  endOfDay,
  endOfMonth,
  endOfWeek,
  isSameDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { Activity } from '@/app/actions/calendar'

/**
 * 로컬 Date를 'YYYY-MM-DD' 날짜 키로 포맷한다 (date-fns/format 대비 할당 최소화).
 */
export function fastDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = date.getMonth() + 1
  const d = date.getDate()
  return `${y}-${m < 10 ? '0' : ''}${m}-${d < 10 ? '0' : ''}${d}`
}

/**
 * 특정 날짜(day)에 해당 일정(event)이 포함되어 렌더링되어야 하는지 검사합니다.
 * 자정(00:00) 종료 일정이 다음 날짜로 이월되는 것을 방지하기 위해 eventEnd > dayStart 초과 조건을 사용합니다.
 */
export const isEventOnDay = (event: Activity, day: Date) => {
  const eventStart = new Date(event.start_time)
  const eventEnd = new Date(event.end_time)
  const dayStart = startOfDay(day)
  const dayEnd = endOfDay(day)
  
  return eventStart <= dayEnd && eventEnd > dayStart
}

/**
 * [rangeStart, rangeEnd] 범위의 날짜별로 일정을 O(1) 조회 가능하게 사전 색인한다.
 * - isEventOnDay(event, day)와 100% 동일한 집합 규칙({ D | D >= startOfDay(start) ∧ startOfDay(D) < end })을 따른다.
 * - 자정(00:00) 종료 미이월, 0분 일정, DST(서머타임) 날짜 이동, 입력 순서 보존을 보장한다.
 */
export function indexEventsByDay(
  events: Activity[],
  rangeStart: Date,
  rangeEnd: Date,
): Map<string, Activity[]> {
  const byDay = new Map<string, Activity[]>()
  if (!Number.isFinite(rangeStart.getTime()) || !Number.isFinite(rangeEnd.getTime())) {
    return byDay
  }

  const gridStart = startOfDay(rangeStart)
  const gridEnd = startOfDay(rangeEnd)
  if (gridStart.getTime() > gridEnd.getTime()) {
    return byDay
  }

  for (const event of events) {
    const startMs = Date.parse(event.start_time)
    const endMs = Date.parse(event.end_time)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue

    const eventFirstDay = startOfDay(new Date(startMs))
    // eventEnd > dayStart(D) <-> startOfDay(D).getTime() <= endMs - 1
    const eventLastDay = startOfDay(new Date(endMs - 1))
    if (eventFirstDay.getTime() > eventLastDay.getTime()) continue

    const first = eventFirstDay.getTime() > gridStart.getTime() ? eventFirstDay : gridStart
    const last = eventLastDay.getTime() < gridEnd.getTime() ? eventLastDay : gridEnd
    if (first.getTime() > last.getTime()) continue

    const cursor = new Date(first.getFullYear(), first.getMonth(), first.getDate())
    const lastTime = last.getTime()
    while (cursor.getTime() <= lastTime) {
      const key = fastDateKey(cursor)
      let bucket = byDay.get(key)
      if (!bucket) {
        bucket = []
        byDay.set(key, bucket)
      }
      bucket.push(event)
      cursor.setDate(cursor.getDate() + 1)
    }
  }

  return byDay
}

/**
 * 해당 일정이 이틀 이상에 걸쳐 있는 다중 일자(Multi-day) 일정인지 검사합니다.
 * 0분짜리 일정을 방어하고, 00:00 종료 일정이 다음 날로 인식되는 것을 방지합니다.
 */
export const isMultiDayEvent = (event: Activity) => {
  const start = new Date(event.start_time)
  const end = new Date(event.end_time)
  
  // 0분 이하 일정은 다중 일자가 아님
  if (start.getTime() >= end.getTime()) return false
  
  // 종료 시간에서 1ms를 빼서 자정(00:00) 롤오버 방지
  return !isSameDay(start, new Date(end.getTime() - 1))
}

export interface SemesterMonthGrid {
  monthDate: Date
  days: Date[]
}

export interface SemesterGridRange {
  months: SemesterMonthGrid[]
  rangeStart: Date
  rangeEnd: Date
  years: number[]
}

/**
 * 학기 보기(6개월)의 월별 그리드 날짜, 전체 [rangeStart, rangeEnd] 범위,
 * 그리고 그리드 경계에 걸치는 모든 연도(예: 2학기 익년 1~2월) 목록을 계산한다.
 */
export function getSemesterGridRange(
  semesterYear: number,
  semesterTerm: 1 | 2,
  weekStartsOn: 0 | 1,
): SemesterGridRange {
  const semesterStartDate = new Date(semesterYear, semesterTerm === 1 ? 2 : 8, 1)
  const yearSet = new Set<number>()
  const months: SemesterMonthGrid[] = []

  let rangeStart = semesterStartDate
  let rangeEnd = semesterStartDate

  for (let i = 0; i < 6; i++) {
    const monthDate = addMonths(semesterStartDate, i)
    const gridStart = startOfWeek(startOfMonth(monthDate), { weekStartsOn })
    const gridEnd = endOfWeek(endOfMonth(monthDate), { weekStartsOn })
    const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

    if (i === 0) rangeStart = gridStart
    if (i === 5) rangeEnd = gridEnd

    yearSet.add(gridStart.getFullYear())
    yearSet.add(monthDate.getFullYear())
    yearSet.add(gridEnd.getFullYear())

    months.push({ monthDate, days })
  }

  return {
    months,
    rangeStart,
    rangeEnd,
    years: Array.from(yearSet).sort((a, b) => a - b),
  }
}
