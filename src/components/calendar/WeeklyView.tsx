'use client'

import React, { useEffect, useRef, useState } from 'react'
import { format, startOfWeek, endOfWeek, eachDayOfInterval, isSameDay, differenceInMinutes } from 'date-fns'
import { useDroppable, useDraggable } from '@dnd-kit/core'
import type { Activity } from '@/app/actions/calendar'
import { isEventOnDay, isMultiDayEvent } from '@/lib/calendarUtils'
import { getEventPrimaryColor, getEventBarGradient } from '@/lib/eventColor'
import {
  getCategoryLeftStripStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useSpecialDays } from '@/hooks/useSpecialDays'
import { getCalendarFontClasses } from '@/lib/calendarFontSize'
import { SurfacePanel, UiIcon } from '@/components/system'

interface DraggableTimeBlockProps extends React.HTMLAttributes<HTMLDivElement> {
  event: Activity
  children: React.ReactNode
}

function DraggableTimeBlock({ event, children, style, className, ...props }: DraggableTimeBlockProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: event.id,
    disabled: (event.type as string) === 'ANNIVERSARY_OVERLAY',
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`${className ?? ''} ${isDragging ? 'opacity-50 !z-[999] pointer-events-none' : ''}`}
      style={style}
      {...props}
    >
      {children}
    </div>
  )
}

interface DroppableColumnProps extends React.HTMLAttributes<HTMLDivElement> {
  day: Date
  children: React.ReactNode
}

function DroppableColumn({ day, children, className, ...props }: DroppableColumnProps) {
  const dateStr = format(day, 'yyyy-MM-dd')
  const { setNodeRef, isOver } = useDroppable({ id: dateStr })
  return (
    <div
      ref={setNodeRef}
      {...props}
      className={`${className ?? ''} ${isOver ? 'bg-[var(--ct-accent-soft)]' : ''}`}
    >
      {children}
    </div>
  )
}

interface WeeklyViewProps {
  currentDate: Date
  events: Activity[]
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const PIXELS_PER_HOUR = 40

export const WeeklyView = React.memo(function WeeklyView({ currentDate, events }: WeeklyViewProps) {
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

  const fontClasses = getCalendarFontClasses(calendarFontSize)

  const year = currentDate.getFullYear()
  const { data: specialDaysMap = {} } = useSpecialDays(year)

  const startDate = startOfWeek(currentDate, { weekStartsOn })
  const endDate = endOfWeek(currentDate, { weekStartsOn })
  const days = eachDayOfInterval({ start: startDate, end: endDate })

  const [now, setNow] = useState(new Date())
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (scrollContainerRef.current) {
      const currentHour = new Date().getHours()
      const scrollToHour = Math.max(0, currentHour - 2)
      const scrollPosition = scrollToHour * PIXELS_PER_HOUR
      scrollContainerRef.current.scrollTo({
        top: scrollPosition,
        behavior: 'instant' as ScrollBehavior,
      })
    }
  }, [])

  return (
    <SurfacePanel className="flex-1 flex flex-col h-full overflow-hidden shadow-[var(--ct-shadow-xs)]">
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-auto snap-x snap-mandatory hide-scrollbar bg-[var(--ct-bg-canvas)] relative"
      >
        <div className="min-w-[700px] md:min-w-0 flex flex-col h-full">
          {/* 요일 헤더 */}
          <div className="flex border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] sticky top-0 z-30">
            <div className="w-12 md:w-16 shrink-0 border-r border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] sticky left-0 z-40" />
            <div className="flex-1 grid grid-cols-7">
              {days.map((day, idx) => {
                const isToday = isSameDay(day, now)

                const dateStr = format(day, 'yyyy-MM-dd')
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

                const allDayEvents = events.filter(
                  (e) => isEventOnDay(e, day) && (e.is_all_day || isMultiDayEvent(e))
                )

                return (
                  <div
                    key={idx}
                    className="flex flex-col items-center py-2.5 border-r border-[var(--ct-border-hairline)] last:border-r-0 relative"
                  >
                    <span
                      className={`${fontClasses.weekdayHeader} font-semibold uppercase tracking-wider mb-1 whitespace-nowrap shrink-0 ${
                        day.getDay() === 0
                          ? 'text-[var(--ct-danger)]'
                          : showSaturdayBlue && day.getDay() === 6
                            ? 'text-[var(--ct-accent)]'
                            : 'text-[var(--ct-text-muted)]'
                      }`}
                    >
                      {['일', '월', '화', '수', '목', '금', '토'][day.getDay()]}
                    </span>
                    <div
                      className={`size-7 flex items-center justify-center rounded-full ${fontClasses.dateNumber} font-bold ct-tnum whitespace-nowrap shrink-0 ${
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
                    </div>
                    {holidayName && !showHolidaysAsTags && (
                      <span
                        className={`mt-1 ${fontClasses.holidayName} font-medium text-[var(--ct-danger)] truncate px-1 text-center w-full`}
                      >
                        {holidayName}
                      </span>
                    )}
                    {otherTerms && (
                      <span
                        className={`mt-0.5 ${fontClasses.otherTerms} font-medium text-[var(--ct-text-muted)] truncate px-1 text-center w-full leading-tight`}
                      >
                        {otherTerms}
                      </span>
                    )}
                    {/* 종일 / 다중일 일정 */}
                    <div className="w-full px-1 mt-1 space-y-1">
                      {holidayName && showHolidaysAsTags && (
                        <div
                          className={`${fontClasses.holidayTag} font-semibold truncate rounded-[4px] border-l-[2.5px] border-l-[var(--ct-danger)] bg-[var(--ct-danger-soft)] px-1.5 py-0.5 text-[var(--ct-danger)]`}
                        >
                          {holidayName}
                        </div>
                      )}
                      {allDayEvents.map((event) => {
                        const safeColor = normalizeCategoryColor(getEventPrimaryColor(event))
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
                            style={{
                              ...getCategoryTintVars(safeColor, 'var(--ct-bg-canvas)', 12),
                              ...getCategoryLeftStripStyle(safeColor),
                            }}
                            className={`${fontClasses.eventTitle} font-semibold min-w-0 truncate rounded-[4px] border border-[var(--item-border-soft)] border-l-[2.5px] bg-[var(--item-bg-soft)] px-1.5 py-0.5 text-[var(--ct-text-primary)] cursor-pointer transition-opacity hover:opacity-90`}
                          >
                            {event.title}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 시간 그리드 */}
          <div className="flex-1 flex relative">
            {/* 시간 축 */}
            <div className="w-12 md:w-16 shrink-0 flex flex-col border-r border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] sticky left-0 z-20">
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className="relative text-ct-micro font-medium text-[var(--ct-text-muted)] text-right pr-2 ct-tnum whitespace-nowrap"
                  style={{ height: PIXELS_PER_HOUR }}
                >
                  <span
                    className={`absolute right-2 bg-[var(--ct-bg-well)] px-1 ${
                      hour === 0 ? 'top-1' : '-top-2'
                    }`}
                  >
                    {hour === 0
                      ? '12 AM'
                      : hour < 12
                        ? `${hour} AM`
                        : hour === 12
                          ? '12 PM'
                          : `${hour - 12} PM`}
                  </span>
                </div>
              ))}
            </div>

            {/* 요일 컬럼 */}
            <div className="flex-1 grid grid-cols-7 relative">
              <div className="absolute inset-0 pointer-events-none flex flex-col">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    className="w-full border-b border-[var(--ct-border-hairline)]"
                    style={{ height: PIXELS_PER_HOUR }}
                  />
                ))}
              </div>

              {days.map((day, dayIdx) => {
                const isToday = isSameDay(day, now)
                const dayEvents = events.filter(
                  (e) => isEventOnDay(e, day) && !e.is_all_day && !isMultiDayEvent(e)
                )

                const sortedEvents = [...dayEvents].sort((a, b) => {
                  const startA = new Date(a.start_time).getTime()
                  const startB = new Date(b.start_time).getTime()
                  if (startA !== startB) return startA - startB
                  return new Date(b.end_time).getTime() - new Date(a.end_time).getTime()
                })

                const eventLayouts = new Map<string, { column: number; totalColumns: number }>()
                let currentCluster: Activity[] = []
                let clusterEndTime = 0

                const processCluster = (cluster: Activity[]) => {
                  if (cluster.length === 0) return
                  const columns: Activity[][] = []

                  cluster.forEach((event) => {
                    let placed = false
                    for (let i = 0; i < columns.length; i++) {
                      const col = columns[i]
                      const lastEventInCol = col[col.length - 1]
                      if (
                        new Date(lastEventInCol.end_time).getTime() <=
                        new Date(event.start_time).getTime()
                      ) {
                        col.push(event)
                        placed = true
                        break
                      }
                    }
                    if (!placed) {
                      columns.push([event])
                    }
                  })

                  const numCols = columns.length
                  columns.forEach((col, colIndex) => {
                    col.forEach((event) => {
                      eventLayouts.set(event.id, { column: colIndex, totalColumns: numCols })
                    })
                  })
                }

                sortedEvents.forEach((event) => {
                  const start = new Date(event.start_time).getTime()
                  const end = new Date(event.end_time).getTime()

                  if (currentCluster.length === 0) {
                    currentCluster.push(event)
                    clusterEndTime = end
                  } else if (start < clusterEndTime) {
                    currentCluster.push(event)
                    clusterEndTime = Math.max(clusterEndTime, end)
                  } else {
                    processCluster(currentCluster)
                    currentCluster = [event]
                    clusterEndTime = end
                  }
                })
                processCluster(currentCluster)

                return (
                  <DroppableColumn
                    key={dayIdx}
                    day={day}
                    className="relative border-r border-[var(--ct-border-hairline)] last:border-r-0 snap-start"
                    style={{ minHeight: PIXELS_PER_HOUR * 24 }}
                    onClick={() => openDaySummary(day)}
                  >
                    {sortedEvents.map((event) => {
                      const startDate = new Date(event.start_time)
                      const endDate = new Date(event.end_time)
                      const startMins = startDate.getHours() * 60 + startDate.getMinutes()
                      const durationMins = differenceInMinutes(endDate, startDate) || 30
                      const top = startMins * (PIXELS_PER_HOUR / 60)
                      const height = Math.max(22, durationMins * (PIXELS_PER_HOUR / 60))
                      const safeColor = normalizeCategoryColor(getEventPrimaryColor(event))

                      const layout = eventLayouts.get(event.id) || { column: 0, totalColumns: 1 }
                      const widthPercent = 100 / layout.totalColumns
                      const leftPercent = layout.column * widthPercent
                      const leftStr = `calc(${leftPercent}% + 2px)`
                      const widthStr = `calc(${widthPercent}% - 4px)`

                      return (
                        <DraggableTimeBlock
                          key={event.id}
                          event={event}
                          onClick={(e: React.MouseEvent) => {
                            e.stopPropagation()
                            openEventDetail(event)
                          }}
                          onDoubleClick={(e: React.MouseEvent) => {
                            e.stopPropagation()
                            openEditEvent(event)
                          }}
                          className="group absolute rounded-[var(--ct-radius-control)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] overflow-hidden flex items-stretch transition-shadow duration-150 hover:z-50 hover:min-w-[140px] hover:shadow-[var(--ct-shadow-popover)] cursor-pointer"
                          style={{
                            ...getCategoryTintVars(safeColor, 'var(--ct-bg-canvas)', 12),
                            top: `${top}px`,
                            height: `${height}px`,
                            left: leftStr,
                            width: widthStr,
                            zIndex: layout.column,
                          }}
                        >
                          <div
                            className="w-[3px] shrink-0"
                            style={{ background: getEventBarGradient(event) }}
                          />
                          <div className="flex-1 flex flex-col px-1.5 py-1 min-w-0 overflow-hidden">
                            <div className="text-ct-micro font-semibold text-[var(--item-color)] ct-tnum whitespace-nowrap mb-0.5">
                              {format(startDate, 'HH:mm')} - {format(endDate, 'HH:mm')}
                            </div>
                            <div className="text-ct-control-sm font-semibold leading-tight text-[var(--ct-text-primary)] pr-8 flex items-center gap-1 min-w-0">
                              {event.isReadOnly && event.calendar_source !== 'academic' && (
                                <UiIcon
                                  name="lock"
                                  size={11.5}
                                  className="shrink-0 text-[var(--ct-text-muted)]"
                                />
                              )}
                              <span className="min-w-0 truncate">{event.title}</span>
                            </div>
                          </div>

                          <div className="absolute right-1 top-1 hidden group-hover:flex items-center gap-0.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-elevated)] px-0.5 py-0.5 shadow-[var(--ct-shadow-xs)]">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openEditEvent(event)
                              }}
                              aria-label={`${event.title} 수정`}
                              className="p-1 rounded-[4px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-accent)] transition-colors"
                            >
                              <UiIcon name="edit" size={11.5} />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openDeleteConfirm(event.id, event)
                              }}
                              aria-label={`${event.title} 삭제`}
                              className="p-1 rounded-[4px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] transition-colors"
                            >
                              <UiIcon name="trash" size={11.5} />
                            </button>
                          </div>
                        </DraggableTimeBlock>
                      )
                    })}

                    {/* 현재 시각 기준선 */}
                    {isToday && (
                      <div
                        className="absolute left-0 right-0 z-10 pointer-events-none flex items-center"
                        style={{
                          top: `${(now.getHours() * 60 + now.getMinutes()) * (PIXELS_PER_HOUR / 60)}px`,
                        }}
                      >
                        <div className="size-2 rounded-full bg-[var(--ct-danger)] -ml-1 shrink-0" />
                        <div className="flex-1 h-[1.5px] bg-[var(--ct-danger)]" />
                      </div>
                    )}
                  </DroppableColumn>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </SurfacePanel>
  )
})
