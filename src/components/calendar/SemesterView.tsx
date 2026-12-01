'use client'

import React from 'react'
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
} from 'date-fns'
import type { Activity } from '@/app/actions/calendar'
import { isEventOnDay } from '@/lib/calendarUtils'
import { getEventPrimaryColor, getEventBarGradient } from '@/lib/eventColor'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useSpecialDays } from '@/hooks/useSpecialDays'
import { getCalendarFontClasses, getWeekdayHeaders } from '@/lib/calendarFontSize'
import { SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'

interface SemesterViewProps {
  currentDate: Date
  events: Activity[]
}

export const SemesterView = React.memo(function SemesterView({ events }: SemesterViewProps) {
  const semesterYear = useCalendarStore((s) => s.semesterYear)
  const semesterTerm = useCalendarStore((s) => s.semesterTerm)
  const openDaySummary = useCalendarStore((s) => s.openDaySummary)
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)
  const showHolidays = useCalendarStore((s) => s.showHolidays)
  const showHolidaysAsTags = useCalendarStore((s) => s.showHolidaysAsTags)
  const showNationalDays = useCalendarStore((s) => s.showNationalDays)
  const showAnniversaries = useCalendarStore((s) => s.showAnniversaries)
  const showTraditionalTerms = useCalendarStore((s) => s.showTraditionalTerms)
  const calendarFontSize = useCalendarStore((s) => s.calendarFontSize)
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const showSaturdayBlue = useCalendarStore((s) => s.showSaturdayBlue)

  const weekdayHeaders = getWeekdayHeaders(weekStartsOn)
  const fontClasses = getCalendarFontClasses(calendarFontSize)

  const { data: specialDaysMap = {} } = useSpecialDays(semesterYear)

  const semesterStartDate = new Date(semesterYear, semesterTerm === 1 ? 2 : 8, 1)
  const months = Array.from({ length: 6 }, (_, i) => addMonths(semesterStartDate, i))

  return (
    <div className="flex-1 overflow-y-auto bg-[var(--ct-bg-canvas)] p-2 md:p-4 no-scrollbar pb-24 md:pb-6">
      <div className="max-w-[1400px] mx-auto w-full">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 pb-10">
          {months.map((monthDate, monthIdx) => {
            const mStart = startOfMonth(monthDate)
            const mEnd = endOfMonth(monthDate)
            const gridStart = startOfWeek(mStart, { weekStartsOn })
            const gridEnd = endOfWeek(mEnd, { weekStartsOn })
            const days = eachDayOfInterval({ start: gridStart, end: gridEnd })

            return (
              <SurfacePanel
                key={monthIdx}
                className="flex flex-col overflow-hidden shadow-[var(--ct-shadow-xs)]"
              >
                {/* 월 헤더 */}
                <div className="px-4 py-3 border-b border-[var(--ct-border-hairline)] flex items-center justify-between bg-[var(--ct-bg-canvas)]">
                  <h3 className="font-display text-[15.5px] font-bold text-[var(--ct-text-primary)] tracking-tight ct-tnum whitespace-nowrap">
                    {format(monthDate, 'yyyy년 M월')}
                  </h3>
                  <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                    {monthIdx + 1}개월차
                  </Badge>
                </div>

                {/* 요일 헤더 */}
                <div className="grid grid-cols-7 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
                  {weekdayHeaders.map((day, idx) => (
                    <div
                      key={idx}
                      className={`text-center ${fontClasses.weekdayHeader} font-semibold py-2 whitespace-nowrap ${
                        day === '일'
                          ? 'text-[var(--ct-danger)]'
                          : day === '토' && showSaturdayBlue
                            ? 'text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-muted)]'
                      }`}
                    >
                      {day}
                    </div>
                  ))}
                </div>

                {/* 달력 그리드 */}
                <div className="grid grid-cols-7 auto-rows-fr flex-1 bg-[var(--ct-bg-canvas)]">
                  {days.map((day, dayIdx) => {
                    const isCurrentMonth = isSameMonth(day, monthDate)
                    const isToday = isSameDay(day, new Date())
                    const dayEvents = events.filter((e) => isEventOnDay(e, day))

                    const dateStr = format(day, 'yyyy-MM-dd')
                    const specialDays = specialDaysMap[dateStr] || []

                    const holidays = specialDays.filter((d) => d.type === 'holiday')
                    const nationalDays = specialDays.filter((d) => d.type === 'national')
                    const anniversaries = specialDays.filter((d) => d.type === 'anniversary')
                    const traditionalTerms = specialDays.filter((d) => d.type === 'traditional')

                    const isHolidayDay = showHolidays && holidays.some((d) => d.isHoliday)
                    const holidayName =
                      showHolidays && holidays.length > 0 ? holidays[0].name : null

                    const otherTerms = [
                      showNationalDays ? nationalDays.map((d) => d.name) : [],
                      showAnniversaries ? anniversaries.map((d) => d.name) : [],
                      showTraditionalTerms ? traditionalTerms.map((d) => d.name) : [],
                    ]
                      .flat()
                      .join(', ')

                    return (
                      <div
                        key={dayIdx}
                        onClick={() => openDaySummary(day)}
                        className={`min-h-[80px] md:min-h-[104px] border-b border-r border-[var(--ct-border-hairline)] p-1 md:p-1.5 flex flex-col cursor-pointer transition-colors hover:bg-[var(--ct-bg-hover)] ${
                          isCurrentMonth
                            ? 'bg-[var(--ct-bg-canvas)]'
                            : 'bg-[var(--ct-bg-well)] opacity-55'
                        }`}
                      >
                        <div className="flex justify-between items-start mb-1.5">
                          <div className="flex flex-col gap-0.5 max-w-[70%] min-w-0">
                            {holidayName && !showHolidaysAsTags && (
                              <span
                                className={`${fontClasses.holidayName} font-semibold text-[var(--ct-danger)] truncate`}
                              >
                                {holidayName}
                              </span>
                            )}
                            {otherTerms && (
                              <span
                                className={`${fontClasses.otherTerms} font-medium text-[var(--ct-text-muted)] truncate leading-tight`}
                              >
                                {otherTerms}
                              </span>
                            )}
                          </div>
                          <span
                            className={`${fontClasses.dateNumber} font-bold size-5 md:size-6 flex items-center justify-center rounded-full shrink-0 ct-tnum ${
                              isToday
                                ? 'bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                                : isHolidayDay || day.getDay() === 0
                                  ? 'text-[var(--ct-danger)]'
                                  : showSaturdayBlue && day.getDay() === 6
                                    ? 'text-[var(--ct-accent)]'
                                    : 'text-[var(--ct-text-primary)]'
                            }`}
                          >
                            {format(day, 'd')}
                          </span>
                        </div>

                        <div className="flex-1 flex flex-col justify-between overflow-hidden">
                          <div className="space-y-1">
                            {holidayName && showHolidaysAsTags && (
                              <div
                                className={`flex items-stretch rounded-[4px] border-l-[3px] border-l-[var(--ct-danger)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] overflow-hidden ${fontClasses.holidayTag}`}
                              >
                                <div className="flex-1 px-1.5 py-0.5 min-w-0">
                                  <span className="font-semibold truncate block leading-tight">
                                    {holidayName}
                                  </span>
                                </div>
                              </div>
                            )}
                            {dayEvents
                              .slice(0, holidayName && showHolidaysAsTags ? 1 : 2)
                              .map((event) => {
                                const safeColor = normalizeCategoryColor(
                                  getEventPrimaryColor(event)
                                )
                                return (
                                  <div
                                    key={event.id}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openEventDetail(event)
                                    }}
                                    onDoubleClick={(e) => {
                                      e.stopPropagation()
                                      openEditEvent(event)
                                    }}
                                    style={getCategoryTintVars(
                                      safeColor,
                                      'var(--ct-bg-canvas)',
                                      11
                                    )}
                                    className={`group relative flex items-stretch rounded-[4px] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] overflow-hidden cursor-pointer ${fontClasses.eventTitle}`}
                                  >
                                    <div
                                      className="w-[3px] shrink-0"
                                      style={{ background: getEventBarGradient(event) }}
                                    />
                                    <div className="flex-1 flex flex-col px-1.5 py-0.5 min-w-0">
                                      <span className="font-medium text-[var(--ct-text-primary)] truncate leading-tight pr-1 group-hover:pr-9 flex items-center gap-1 min-w-0">
                                        {event.isReadOnly &&
                                          event.calendar_source !== 'academic' && (
                                            <UiIcon
                                              name="lock"
                                              size={9.5}
                                              className="shrink-0 text-[var(--ct-text-muted)]"
                                            />
                                          )}
                                        <span className="min-w-0 truncate">{event.title}</span>
                                      </span>
                                    </div>

                                    <div className="absolute right-0.5 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-0.5 rounded-[4px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-elevated)] px-0.5 py-0.5 shadow-[var(--ct-shadow-xs)]">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          openEditEvent(event)
                                        }}
                                        aria-label={`${event.title} 수정`}
                                        className="p-0.5 rounded-[3px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-accent)] transition-colors"
                                      >
                                        <UiIcon name="edit" size={10} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          openDeleteConfirm(event.id, event)
                                        }}
                                        aria-label={`${event.title} 삭제`}
                                        className="p-0.5 rounded-[3px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] transition-colors"
                                      >
                                        <UiIcon name="trash" size={10} />
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                          </div>

                          {dayEvents.length > (holidayName && showHolidaysAsTags ? 1 : 2) && (
                            <div className="flex justify-end mt-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openDaySummary(day)
                                }}
                                className={`rounded-[4px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-accent-soft)] px-1.5 py-0.5 ${fontClasses.moreButton} font-semibold text-[var(--ct-accent)] ct-tnum whitespace-nowrap shrink-0 transition-colors`}
                              >
                                +{dayEvents.length - (holidayName && showHolidaysAsTags ? 1 : 2)}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </SurfacePanel>
            )
          })}
        </div>
      </div>
    </div>
  )
})
