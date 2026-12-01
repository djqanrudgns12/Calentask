'use client'

import { useState } from 'react'
import { format, isSameMonth, parseISO, startOfMonth, endOfMonth, startOfDay, addDays } from 'date-fns'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import { isEventOnDay } from '@/lib/calendarUtils'
import { getEventPrimaryColor } from '@/lib/eventColor'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { EmptyState, SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface ListViewProps {
  currentDate: Date
  events: Activity[]
}

export function ListView({ currentDate, events }: ListViewProps) {
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({})

  const toggleExpand = (dateStr: string) => {
    setExpandedDates((prev) => ({
      ...prev,
      [dateStr]: !prev[dateStr],
    }))
  }

  const monthStart = startOfMonth(currentDate)
  const monthEnd = endOfMonth(currentDate)

  const monthEvents = events
    .filter((e) => {
      const eStart = new Date(e.start_time)
      const eEnd = new Date(e.end_time)
      return eStart <= monthEnd && eEnd > monthStart
    })
    .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())

  const groupedEvents: Record<string, Activity[]> = {}
  monthEvents.forEach((event) => {
    let current = startOfDay(new Date(event.start_time))
    const end = startOfDay(new Date(event.end_time))

    if (current.getTime() > end.getTime()) current = end

    let safetyCounter = 0
    while (current <= end && safetyCounter < 1000) {
      if (isSameMonth(current, currentDate) && isEventOnDay(event, current)) {
        const dateStr = format(current, 'yyyy-MM-dd')
        if (!groupedEvents[dateStr]) groupedEvents[dateStr] = []
        groupedEvents[dateStr].push(event)
      }
      current = addDays(current, 1)
      safetyCounter++
    }
  })

  const sortedGroupedEntries = Object.entries(groupedEvents).sort(([dateA], [dateB]) =>
    dateA.localeCompare(dateB)
  )

  if (monthEvents.length === 0) {
    return (
      <SurfacePanel className="flex-1 flex flex-col items-center justify-center p-6">
        <EmptyState
          spot="empty-calendar"
          title="이번 달 일정이 없습니다"
          description="새 일정을 추가해 이번 달 계획을 채워 보세요."
          action={
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => openAddEvent(currentDate)}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="plus" size={14} />
              새 일정 추가
            </Button>
          }
        />
      </SurfacePanel>
    )
  }

  return (
    <SurfacePanel className="flex-1 overflow-auto p-4 md:p-8 lg:p-10 pb-24 md:pb-12">
      <div className="max-w-3xl mx-auto w-full relative">
        {/* 연속 타임라인 선 */}
        <div className="hidden md:block absolute left-[128px] top-6 bottom-0 w-px bg-[var(--ct-border-hairline)] -translate-x-1/2 z-0" />

        {sortedGroupedEntries.map(([dateStr, dayEvents]) => {
          const date = parseISO(dateStr)
          const isExpanded = expandedDates[dateStr]

          return (
            <div key={dateStr} className="flex flex-col md:flex-row mb-7 relative group">
              {/* 좌측: 날짜 타이포 */}
              <div className="md:w-32 shrink-0 flex flex-col md:items-end md:pr-8 mb-3 md:mb-0 relative z-10">
                <span className="font-display text-2xl md:text-3xl font-light text-[var(--ct-text-primary)] tracking-tight ct-tnum">
                  {format(date, 'dd')}
                </span>
                <span className="text-[11px] font-semibold text-[var(--ct-text-muted)] tracking-wider mt-0.5 ct-tnum whitespace-nowrap">
                  {format(date, 'M월')} {['일', '월', '화', '수', '목', '금', '토'][date.getDay()]}요일
                </span>
                <div className="hidden md:block absolute right-[-4.5px] top-3 size-2 rounded-full bg-[var(--ct-border-strong)] ring-4 ring-[var(--ct-bg-canvas)] transition-colors group-hover:bg-[var(--ct-accent)]" />
              </div>

              {/* 우측: 일정 목록 */}
              <div className="flex-1 md:pl-6 space-y-2 min-w-0">
                {dayEvents.slice(0, isExpanded ? undefined : 3).map((event) => {
                  const primaryColor = normalizeCategoryColor(getEventPrimaryColor(event))
                  return (
                    <div
                      key={event.id}
                      onClick={() => openEventDetail(event)}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        openEditEvent(event)
                      }}
                      style={getCategoryLeftStripStyle(primaryColor)}
                      className="group/card relative flex flex-col px-3.5 py-2.5 rounded-[var(--ct-radius-card)] cursor-pointer transition-colors border border-[var(--ct-border-hairline)] border-l-[3px] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-xs)]"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11.5px] font-semibold text-[var(--ct-text-muted)] flex items-center gap-1.5 ct-tnum whitespace-nowrap shrink-0">
                          <span
                            className="size-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: primaryColor }}
                          />
                          {event.is_all_day
                            ? '하루 종일'
                            : `${format(new Date(event.start_time), 'HH:mm')} - ${format(
                                new Date(event.end_time),
                                'HH:mm'
                              )}`}
                        </span>
                        <div className="flex flex-wrap items-center gap-1 justify-end">
                          {event.categories?.map((tag) => (
                            <Badge
                              key={tag.id}
                              className="whitespace-nowrap shrink-0"
                              style={getCategoryBadgeStyle(tag.hex_color)}
                            >
                              {tag.name}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      <h4 className="text-[14px] font-semibold text-[var(--ct-text-primary)] group-hover/card:text-[var(--ct-accent)] transition-colors pr-14 flex items-center gap-1.5 min-w-0">
                        {event.isReadOnly && event.calendar_source !== 'academic' && (
                          <UiIcon
                            name="lock"
                            size={12.5}
                            className="shrink-0 text-[var(--ct-text-muted)]"
                          />
                        )}
                        <span className="min-w-0 truncate">{event.title}</span>
                      </h4>

                      {/* 호버 액션 */}
                      <div className="absolute right-2.5 top-1/2 -translate-y-1/2 hidden group-hover/card:flex items-center gap-0.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-elevated)] px-1 py-0.5 shadow-[var(--ct-shadow-xs)]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEditEvent(event)
                          }}
                          aria-label={`${event.title} 수정`}
                          className="p-1 rounded-[4px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-accent)] transition-colors"
                        >
                          <UiIcon name="edit" size={13} />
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
                          <UiIcon name="trash" size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}

                {dayEvents.length > 3 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => toggleExpand(dateStr)}
                    className="w-full mt-1.5 ct-tnum whitespace-nowrap"
                  >
                    <UiIcon name={isExpanded ? 'chevronUp' : 'chevronDown'} size={14} />
                    {isExpanded ? '접기' : `${dayEvents.length - 3}개의 일정 더보기`}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </SurfacePanel>
  )
}
