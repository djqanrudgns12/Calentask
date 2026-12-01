'use client'

import React, { useMemo, useState } from 'react'
import { eachDayOfInterval, endOfWeek, format, startOfWeek } from 'date-fns'
import { ko } from 'date-fns/locale'
import type { Activity } from '@/app/actions/calendar'
import { fastDateKey, indexEventsByDay } from '@/lib/calendarUtils'
import { getEventBarGradient, getEventPrimaryColor } from '@/lib/eventColor'
import { getCategoryBadgeStyle, getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useSpecialDaysForYears } from '@/hooks/useSpecialDays'
import { getCalendarFontClasses, getWeekdayHeaders } from '@/lib/calendarFontSize'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { SurfacePanel, UiIcon } from '@/components/system'

const EMPTY_EVENTS: Activity[] = []

interface DayCellProps {
  isCurrentMonth: boolean
  children: React.ReactNode
}

function DayCell({ isCurrentMonth, children }: DayCellProps) {
  return (
    <div
      className={cn(
        'relative flex min-h-[82px] md:min-h-0 flex-col border-r border-b border-[var(--ct-border-hairline)] p-1 md:p-2 transition-colors duration-[120ms] [&:nth-child(7n)]:border-r-0',
        isCurrentMonth
          ? 'bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)]'
          : 'bg-[var(--ct-bg-well)] opacity-55',
      )}
    >
      {children}
    </div>
  )
}

interface AcademicMonthlyViewProps {
  currentDate: Date
  events: Activity[]
  onEventClick: (event: Activity) => void
}

export const AcademicMonthlyView = React.memo(function AcademicMonthlyView({
  currentDate,
  events,
  onEventClick,
}: AcademicMonthlyViewProps) {
  const showHolidays = useCalendarStore((s) => s.showHolidays)
  const showHolidaysAsTags = useCalendarStore((s) => s.showHolidaysAsTags)
  const showNationalDays = useCalendarStore((s) => s.showNationalDays)
  const showAnniversaries = useCalendarStore((s) => s.showAnniversaries)
  const showTraditionalTerms = useCalendarStore((s) => s.showTraditionalTerms)
  const calendarFontSize = useCalendarStore((s) => s.calendarFontSize)
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const showSaturdayBlue = useCalendarStore((s) => s.showSaturdayBlue)

  const [overflowDay, setOverflowDay] = useState<{ date: Date; events: Activity[] } | null>(null)

  const fontClasses = getCalendarFontClasses(calendarFontSize)
  const weekdayHeaders = getWeekdayHeaders(weekStartsOn)

  const year = currentDate.getFullYear()
  const month = currentDate.getMonth()

  const { startDate, endDate, days, gridYears } = useMemo(() => {
    const mStart = new Date(year, month, 1)
    const mEnd = new Date(year, month + 1, 0)
    const gStart = startOfWeek(mStart, { weekStartsOn })
    const gEnd = endOfWeek(mEnd, { weekStartsOn })
    return {
      startDate: gStart,
      endDate: gEnd,
      days: eachDayOfInterval({ start: gStart, end: gEnd }),
      gridYears: [gStart.getFullYear(), gEnd.getFullYear()],
    }
  }, [year, month, weekStartsOn])

  const { data: specialDaysMap = {} } = useSpecialDaysForYears(gridYears)

  const eventsByDay = useMemo(
    () => indexEventsByDay(events, startDate, endDate),
    [events, startDate, endDate],
  )
  const todayKey = fastDateKey(new Date())

  return (
    <>
      <SurfacePanel className="flex flex-1 flex-col min-h-0 overflow-hidden">
        {/* 요일 헤더 */}
        <div className="grid grid-cols-7 shrink-0 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
          {weekdayHeaders.map((day) => (
            <div
              key={day}
              className={cn(
                'py-1.5 text-center font-semibold tracking-wider border-r border-[var(--ct-border-hairline)] last:border-r-0',
                fontClasses.weekdayHeader,
                day === '일'
                  ? 'text-[var(--ct-danger)]'
                  : day === '토' && showSaturdayBlue
                    ? 'text-[var(--ct-accent)]'
                    : 'text-[var(--ct-text-muted)]',
              )}
            >
              {day}
            </div>
          ))}
        </div>

        {/* 월간 격자 */}
        <div className="grid flex-1 min-h-0 grid-cols-7 auto-rows-fr overflow-y-auto">
          {days.map((day, idx) => {
            const isCurrentMonth = day.getFullYear() === year && day.getMonth() === month
            const dateStr = fastDateKey(day)
            const isToday = dateStr === todayKey
            const dayEvents = eventsByDay.get(dateStr) ?? EMPTY_EVENTS

            const specialDays = specialDaysMap[dateStr] || []

            const holidays = specialDays.filter((d) => d.type === 'holiday')
            const nationalDays = specialDays.filter((d) => d.type === 'national')
            const anniversaries = specialDays.filter((d) => d.type === 'anniversary')
            const traditionalTerms = specialDays.filter((d) => d.type === 'traditional')

            const isHolidayDay = showHolidays && holidays.some((d) => d.isHoliday)
            const holidayName = showHolidays && holidays.length > 0 ? holidays[0].name : null

            const otherTerms = [
              showNationalDays ? nationalDays.map((d) => d.name) : [],
              showAnniversaries ? anniversaries.map((d) => d.name) : [],
              showTraditionalTerms ? traditionalTerms.map((d) => d.name) : [],
            ]
              .flat()
              .join(', ')

            const maxVisible = holidayName && showHolidaysAsTags ? 2 : 3
            const visibleEvents = dayEvents.slice(0, maxVisible)
            const overflowCount = dayEvents.length - maxVisible

            return (
              <DayCell key={idx} isCurrentMonth={isCurrentMonth}>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <div className="flex min-w-0 flex-1 flex-col">
                    {holidayName && !showHolidaysAsTags && (
                      <span
                        className={cn(
                          'truncate font-semibold leading-tight text-[var(--ct-danger)]',
                          fontClasses.holidayName,
                        )}
                      >
                        {holidayName}
                      </span>
                    )}
                    {otherTerms && (
                      <span
                        className={cn(
                          'truncate font-medium leading-tight text-[var(--ct-text-muted)]',
                          fontClasses.otherTerms,
                        )}
                      >
                        {otherTerms}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      'inline-grid size-5 md:size-6 shrink-0 place-items-center rounded-full font-bold ct-tnum',
                      fontClasses.dateNumber,
                      isToday
                        ? 'bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                        : isHolidayDay || day.getDay() === 0
                          ? 'text-[var(--ct-danger)]'
                          : showSaturdayBlue && day.getDay() === 6
                            ? 'text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-primary)]',
                    )}
                  >
                    {day.getDate()}
                  </span>
                </div>

                <div className="flex-1 space-y-1 overflow-hidden">
                  {holidayName && showHolidaysAsTags && (
                    <div
                      className={cn(
                        'flex items-center overflow-hidden rounded-[4px] border-l-[2.5px] border-l-[var(--ct-danger)] bg-[var(--ct-danger-soft)] px-1.5 py-0.5 text-[var(--ct-danger)]',
                        fontClasses.holidayTag,
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate font-semibold leading-tight">
                        {holidayName}
                      </span>
                    </div>
                  )}

                  {visibleEvents.map((event) => {
                    const primaryHex = normalizeCategoryColor(getEventPrimaryColor(event))
                    const tintVars = getCategoryTintVars(primaryHex, 'var(--ct-bg-canvas)', 11)

                    return (
                      <button
                        key={event.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onEventClick(event)
                        }}
                        style={{ ...tintVars, backgroundColor: 'var(--item-bg-soft)' }}
                        className={cn(
                          'flex w-full items-stretch overflow-hidden rounded-[4px] text-left transition-opacity hover:opacity-85 cursor-pointer',
                          fontClasses.eventTitle,
                        )}
                      >
                        <span
                          className="w-[2.5px] shrink-0"
                          style={{ background: getEventBarGradient(event) }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate px-1.5 py-[2px] font-medium text-[var(--ct-text-primary)] leading-tight">
                          {event.title}
                        </span>
                      </button>
                    )
                  })}

                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setOverflowDay({ date: day, events: dayEvents })
                      }}
                      className={cn(
                        'inline-flex w-full items-center justify-center rounded-[4px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-[2px] font-semibold text-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)] whitespace-nowrap ct-tnum transition-colors cursor-pointer',
                        fontClasses.moreButton,
                      )}
                    >
                      +{overflowCount} 더보기
                    </button>
                  )}
                </div>
              </DayCell>
            )
          })}
        </div>
      </SurfacePanel>

      {/* DEF-05: +N 더보기 날짜 전체 학사일정 Sheet */}
      <Sheet
        open={Boolean(overflowDay)}
        onOpenChange={(open) => {
          if (!open) setOverflowDay(null)
        }}
      >
        <SheetContent side="right" className="p-0 flex flex-col">
          <SheetHeader>
            <SheetTitle className="font-display ct-tnum">
              {overflowDay
                ? format(overflowDay.date, 'yyyy년 M월 d일 (EEEE)', { locale: ko })
                : ''}
            </SheetTitle>
            <SheetDescription className="ct-tnum">
              총 {overflowDay?.events.length ?? 0}건의 학사일정 · 항목을 눌러 상세 확인 및 내 캘린더에 추가하세요.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
            {overflowDay?.events.map((ev) => {
              const hex = normalizeCategoryColor(getEventPrimaryColor(ev))
              const badgeStyle = getCategoryBadgeStyle(hex)
              const categoryName = ev.categories?.[0]?.name

              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    setOverflowDay(null)
                    onEventClick(ev)
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-2.5 text-left transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)] cursor-pointer"
                >
                  <span
                    className="h-5 w-[3px] shrink-0 rounded-full"
                    style={{ background: getEventBarGradient(ev) }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-[var(--ct-text-primary)]">
                    {ev.title}
                  </span>
                  {categoryName && (
                    <Badge style={badgeStyle} className="whitespace-nowrap shrink-0">
                      {categoryName}
                    </Badge>
                  )}
                  <UiIcon
                    name="chevronRight"
                    size={14}
                    className="shrink-0 text-[var(--ct-text-muted)]"
                  />
                </button>
              )
            })}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
})
