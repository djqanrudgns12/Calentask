'use client'

import React, { useCallback, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { endOfMonth, format, parseISO, startOfMonth } from 'date-fns'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import { indexEventsByDay } from '@/lib/calendarUtils'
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

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const

interface ListViewGroupItem {
  dateStr: string
  dayLabel: string
  monthWeekdayLabel: string
  dayEvents: Activity[]
}

interface ListViewDayGroupProps {
  group: ListViewGroupItem
  isExpanded: boolean
  withVirtualSpacing?: boolean
  onToggleExpand: (dateStr: string) => void
  onOpenDetail: (event: Activity) => void
  onOpenEdit: (event: Activity) => void
  onOpenDelete: (id: string, event: Activity) => void
}

const ListViewDayGroup = React.memo(function ListViewDayGroup({
  group,
  isExpanded,
  withVirtualSpacing = false,
  onToggleExpand,
  onOpenDetail,
  onOpenEdit,
  onOpenDelete,
}: ListViewDayGroupProps) {
  const visibleEvents = isExpanded ? group.dayEvents : group.dayEvents.slice(0, 3)

  return (
    <div
      className={`flex flex-col md:flex-row relative group ${withVirtualSpacing ? 'pb-7' : 'mb-7'}`}
    >
      {/* 좌측: 날짜 타이포 */}
      <div className="md:w-32 shrink-0 flex flex-col md:items-end md:pr-8 mb-3 md:mb-0 relative z-10">
        <span className="font-display text-2xl md:text-3xl font-light text-[var(--ct-text-primary)] tracking-tight ct-tnum">
          {group.dayLabel}
        </span>
        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] tracking-wider mt-0.5 ct-tnum whitespace-nowrap">
          {group.monthWeekdayLabel}
        </span>
        <div className="hidden md:block absolute right-[-4.5px] top-3 size-2 rounded-full bg-[var(--ct-border-strong)] ring-4 ring-[var(--ct-bg-canvas)] transition-colors group-hover:bg-[var(--ct-accent)]" />
      </div>

      {/* 우측: 일정 목록 */}
      <div className="flex-1 md:pl-6 space-y-2 min-w-0">
        {visibleEvents.map((event) => {
          const primaryColor = normalizeCategoryColor(getEventPrimaryColor(event))
          return (
            <div
              key={event.id}
              onClick={() => onOpenDetail(event)}
              onDoubleClick={(e) => {
                e.stopPropagation()
                onOpenEdit(event)
              }}
              style={getCategoryLeftStripStyle(primaryColor)}
              className="group/card relative flex flex-col px-3.5 py-2.5 rounded-[var(--ct-radius-card)] cursor-pointer transition-colors border border-[var(--ct-border-hairline)] border-l-[3px] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-xs)]"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] flex items-center gap-1.5 ct-tnum whitespace-nowrap shrink-0">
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

              <h4 className="text-ct-body font-semibold text-[var(--ct-text-primary)] group-hover/card:text-[var(--ct-accent)] transition-colors pr-14 flex items-center gap-1.5 min-w-0">
                {event.isReadOnly && event.calendar_source !== 'academic' && (
                  <UiIcon
                    name="lock"
                    size={13.5}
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
                    onOpenEdit(event)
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
                    onOpenDelete(event.id, event)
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

        {group.dayEvents.length > 3 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onToggleExpand(group.dateStr)}
            className="w-full mt-1.5 ct-tnum whitespace-nowrap"
          >
            <UiIcon name={isExpanded ? 'chevronUp' : 'chevronDown'} size={14} />
            {isExpanded ? '접기' : `${group.dayEvents.length - 3}개의 일정 더보기`}
          </Button>
        )}
      </div>
    </div>
  )
})

export const ListView = React.memo(function ListView({ currentDate, events }: ListViewProps) {
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({})
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  const toggleExpand = useCallback((dateStr: string) => {
    setExpandedDates((prev) => ({
      ...prev,
      [dateStr]: !prev[dateStr],
    }))
  }, [])

  const currentYear = currentDate.getFullYear()
  const currentMonth = currentDate.getMonth()

  const { hasMonthEvents, sortedGroupedEntries, totalVisibleEvents } = useMemo(() => {
    const baseDate = new Date(currentYear, currentMonth, 1)
    const monthStart = startOfMonth(baseDate)
    const monthEnd = endOfMonth(baseDate)
    const monthStartMs = monthStart.getTime()
    const monthEndMs = monthEnd.getTime()

    const matched: Array<{ event: Activity; startMs: number }> = []
    for (const event of events) {
      const eStartMs = Date.parse(event.start_time)
      const eEndMs = Date.parse(event.end_time)
      if (!Number.isFinite(eStartMs) || !Number.isFinite(eEndMs)) continue
      if (eStartMs <= monthEndMs && eEndMs > monthStartMs) {
        matched.push({ event, startMs: eStartMs })
      }
    }

    matched.sort((a, b) => a.startMs - b.startMs)
    const sortedMonthEvents = matched.map((item) => item.event)
    const indexedByDay = indexEventsByDay(sortedMonthEvents, monthStart, monthEnd)

    let total = 0
    const groups: ListViewGroupItem[] = Array.from(indexedByDay.entries())
      .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
      .map(([dateStr, dayEvents]) => {
        total += dayEvents.length
        const date = parseISO(dateStr)
        return {
          dateStr,
          dayLabel: format(date, 'dd'),
          monthWeekdayLabel: `${format(date, 'M월')} ${WEEKDAY_NAMES[date.getDay()]}요일`,
          dayEvents,
        }
      })

    return {
      hasMonthEvents: sortedMonthEvents.length > 0,
      sortedGroupedEntries: groups,
      totalVisibleEvents: total,
    }
  }, [currentMonth, currentYear, events])

  const shouldVirtualize = totalVisibleEvents > 40 && sortedGroupedEntries.length > 10

  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? sortedGroupedEntries.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (index) => {
      const group = sortedGroupedEntries[index]
      if (!group) return 120
      const shownCount = expandedDates[group.dateStr]
        ? group.dayEvents.length
        : Math.min(group.dayEvents.length, 3)
      const hasMoreBtn = group.dayEvents.length > 3 ? 42 : 0
      return 36 + shownCount * 74 + hasMoreBtn + 28
    },
    overscan: 6,
  })

  if (!hasMonthEvents) {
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
    <SurfacePanel
      ref={scrollContainerRef}
      className="flex-1 overflow-auto p-4 md:p-8 lg:p-10 pb-24 md:pb-12"
    >
      <div className="max-w-3xl mx-auto w-full relative">
        {shouldVirtualize ? (
          <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
            {/* 연속 타임라인 선 */}
            <div className="hidden md:block absolute left-[128px] top-6 bottom-0 w-px bg-[var(--ct-border-hairline)] -translate-x-1/2 z-0" />
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const group = sortedGroupedEntries[virtualRow.index]
              if (!group) return null
              return (
                <div
                  key={group.dateStr}
                  data-index={virtualRow.index}
                  ref={rowVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <ListViewDayGroup
                    group={group}
                    isExpanded={Boolean(expandedDates[group.dateStr])}
                    withVirtualSpacing
                    onToggleExpand={toggleExpand}
                    onOpenDetail={openEventDetail}
                    onOpenEdit={openEditEvent}
                    onOpenDelete={openDeleteConfirm}
                  />
                </div>
              )
            })}
          </div>
        ) : (
          <>
            {/* 연속 타임라인 선 */}
            <div className="hidden md:block absolute left-[128px] top-6 bottom-0 w-px bg-[var(--ct-border-hairline)] -translate-x-1/2 z-0" />
            {sortedGroupedEntries.map((group) => (
              <ListViewDayGroup
                key={group.dateStr}
                group={group}
                isExpanded={Boolean(expandedDates[group.dateStr])}
                onToggleExpand={toggleExpand}
                onOpenDetail={openEventDetail}
                onOpenEdit={openEditEvent}
                onOpenDelete={openDeleteConfirm}
              />
            ))}
          </>
        )}
      </div>
    </SurfacePanel>
  )
})
