'use client'

import React, { useMemo } from 'react'
import { format, parseISO, isValid, isSameDay } from 'date-fns'
import { ko } from 'date-fns/locale'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { SurfacePanel, PanelHeader, EmptyState, UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { TimelineRange } from './HomeDashboard'

interface ScheduleTimelineProps {
  events: Activity[]
  currentRange: TimelineRange
  onRangeChange: (range: TimelineRange) => void
}

const PRIMARY_TABS: readonly { value: TimelineRange; label: string }[] = [
  { value: 'today', label: '오늘' },
  { value: 'this_week', label: '이번 주' },
  { value: 'this_month', label: '이번 달' },
]

const SECONDARY_RANGES: readonly { value: TimelineRange; label: string }[] = [
  { value: 'yesterday', label: '어제' },
  { value: 'tomorrow', label: '내일' },
  { value: 'last_month', label: '저번 달' },
  { value: 'next_month', label: '다음 달' },
]

function isPrimaryRange(range: TimelineRange): boolean {
  return range === 'today' || range === 'this_week' || range === 'this_month'
}

export const ScheduleTimeline = React.memo(function ScheduleTimeline({
  events,
  currentRange,
  onRangeChange,
}: ScheduleTimelineProps) {
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)

  const now = new Date()

  const isEventActive = (event: Activity) => {
    const start = new Date(event.start_time)
    const end = new Date(event.end_time)
    return now >= start && now <= end
  }

  const formatTime = (event: Activity) => {
    if (event.is_all_day) return '종일'
    const d = parseISO(event.start_time)
    if (!isValid(d)) return ''
    return format(d, 'HH:mm')
  }

  const formatEndTime = (event: Activity) => {
    const d = parseISO(event.end_time)
    if (!isValid(d)) return ''
    return format(d, 'HH:mm')
  }

  const handleAddEvent = () => {
    openAddEvent(new Date())
  }

  const isMultiDay = ['this_week', 'last_month', 'this_month', 'next_month'].includes(currentRange)

  const groupedEvents = useMemo(() => {
    if (!isMultiDay) {
      const allDay: Activity[] = []
      const timed: Activity[] = []
      events.forEach((e) => {
        if (e.is_all_day) allDay.push(e)
        else timed.push(e)
      })
      return { type: 'daily' as const, allDay, timed }
    }

    const groups: Record<string, Activity[]> = {}
    events.forEach((e) => {
      const d = parseISO(e.start_time)
      if (!isValid(d)) return
      const dateKey = format(d, 'yyyy-MM-dd')
      if (!groups[dateKey]) groups[dateKey] = []
      groups[dateKey].push(e)
    })

    const sortedKeys = Object.keys(groups).sort()
    return {
      type: 'monthly' as const,
      groups: sortedKeys.map((key) => ({
        dateStr: key,
        dateObj: parseISO(key),
        items: groups[key],
      })),
    }
  }, [events, isMultiDay])

  const getEmptyMessage = () => {
    switch (currentRange) {
      case 'yesterday':
        return '어제는 등록된 일정이 없어요'
      case 'tomorrow':
        return '내일은 예정된 일정이 없어요'
      case 'this_week':
        return '이번 주는 예정된 일정이 없어요'
      case 'last_month':
        return '저번 달에는 등록된 일정이 없어요'
      case 'this_month':
        return '이번 달은 등록된 일정이 없어요'
      case 'next_month':
        return '다음 달은 아직 계획된 일정이 없어요'
      case 'today':
      default:
        return '오늘은 예정된 일정이 없어요'
    }
  }

  const activeSecondaryLabel = SECONDARY_RANGES.find((r) => r.value === currentRange)?.label

  const renderEventRow = (event: Activity) => {
    const color = normalizeCategoryColor(event.categories?.[0]?.hex_color || event.hex_color)
    const active = isEventActive(event)
    const categoryName = event.categories?.[0]?.name

    return (
      <div
        key={event.id}
        role="button"
        tabIndex={0}
        onClick={() => openEventDetail(event)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            openEventDetail(event)
          }
        }}
        style={getCategoryLeftStripStyle(color)}
        className={cn(
          'flex items-center justify-between gap-2.5 rounded-[var(--ct-radius-card)] border border-l-2 px-3 py-2.5 text-left transition-colors duration-[120ms] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
          active
            ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)]',
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--ct-text-muted)] whitespace-nowrap shrink-0 ct-tnum">
              <UiIcon name="clock" size={11} />
              <span>
                {event.is_all_day
                  ? '종일'
                  : `${formatTime(event)} – ${formatEndTime(event)}`}
              </span>
            </span>
            {active && (
              <Badge variant="accent" className="whitespace-nowrap shrink-0">
                진행 중
              </Badge>
            )}
            {categoryName && (
              <span
                style={getCategoryBadgeStyle(color)}
                className="inline-flex items-center rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-semibold leading-tight max-w-[110px] truncate whitespace-nowrap shrink-0"
              >
                {categoryName}
              </span>
            )}
          </div>
          <p className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] leading-snug truncate">
            {event.title}
          </p>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`${event.title} 작업`}
                onClick={(e) => e.stopPropagation()}
                className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
              />
            }
          >
            <UiIcon name="dots" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
            <DropdownMenuItem onClick={() => openEventDetail(event)}>
              <UiIcon name="eye" size={13} />
              <span>상세 보기</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openEditEvent(event)}>
              <UiIcon name="edit" size={13} />
              <span>수정</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              destructive
              onClick={() => openDeleteConfirm(event.id, event)}
            >
              <UiIcon name="trash" size={13} />
              <span>삭제</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }

  return (
    <SurfacePanel className="flex flex-col overflow-hidden">
      <PanelHeader
        icon="calendar"
        title="일정 타임라인"
        meta={`${events.length}건`}
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setViewMode('monthly')}
              className="whitespace-nowrap shrink-0"
            >
              <span>전체 보기</span>
              <UiIcon name="chevronRight" size={12} />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleAddEvent}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="plus" size={12} />
              <span>일정 추가</span>
            </Button>
          </>
        }
      />

      {/* 기간 전환 세그먼트 바 */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2 flex-wrap">
        <Tabs
          value={isPrimaryRange(currentRange) ? currentRange : ''}
          onValueChange={(value) => {
            if (typeof value === 'string' && value) {
              onRangeChange(value as TimelineRange)
            }
          }}
        >
          <TabsList variant="segmented">
            {PRIMARY_TABS.map((tab) => (
              <TabsTrigger key={tab.value} value={tab.value}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant={activeSecondaryLabel ? 'secondary' : 'outline'}
                size="xs"
                className="whitespace-nowrap shrink-0"
              />
            }
          >
            <span>{activeSecondaryLabel ?? '다른 기간'}</span>
            <UiIcon name="chevronDown" size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {SECONDARY_RANGES.map((item) => (
              <DropdownMenuItem
                key={item.value}
                onClick={() => onRangeChange(item.value)}
                className={cn(
                  currentRange === item.value &&
                    'font-semibold text-[var(--ct-accent)] bg-[var(--ct-accent-soft)]',
                )}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* 일간 뷰 종일 일정 스트립 */}
      {!isMultiDay && groupedEvents.type === 'daily' && groupedEvents.allDay.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--ct-border-hairline)] px-3.5 py-2">
          {groupedEvents.allDay.map((event) => {
            const color = normalizeCategoryColor(
              event.categories?.[0]?.hex_color || event.hex_color,
            )
            return (
              <button
                key={event.id}
                type="button"
                onClick={() => openEventDetail(event)}
                style={getCategoryTintVars(color)}
                className="inline-flex items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] px-2 py-1 text-[11.5px] font-semibold text-[var(--ct-text-primary)] whitespace-nowrap shrink-0 transition-opacity hover:opacity-85 max-w-full"
              >
                <span
                  className="size-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate max-w-[180px]">{event.title}</span>
              </button>
            )
          })}
        </div>
      )}

      {/* 본문 */}
      <div className="max-h-[520px] min-h-[280px] overflow-y-auto p-3.5">
        {events.length === 0 ? (
          <EmptyState
            spot="empty-calendar"
            compact
            title={getEmptyMessage()}
            description="새 일정을 추가해 하루 일정을 정리해 보세요."
            action={
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleAddEvent}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="plus" size={13} />
                <span>새 일정 만들기</span>
              </Button>
            }
          />
        ) : groupedEvents.type === 'daily' ? (
          groupedEvents.timed.length === 0 ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--ct-text-muted)]">
              종일 일정 외 시간 지정 일정이 없습니다.
            </div>
          ) : (
            <div className="space-y-2">
              {groupedEvents.timed.map((event) => renderEventRow(event))}
            </div>
          )
        ) : (
          <div className="space-y-4">
            {groupedEvents.groups.map((group) => {
              const dateStr = format(group.dateObj, 'M월 d일 EEEE', { locale: ko })
              const isToday = isSameDay(group.dateObj, now)
              return (
                <div key={group.dateStr} className="space-y-2">
                  <div className="sticky top-0 z-10 flex items-center gap-2 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-2.5 py-1.5">
                    <span className="text-[12px] font-semibold text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                      {dateStr}
                    </span>
                    {isToday && (
                      <Badge variant="accent" className="whitespace-nowrap shrink-0">
                        오늘
                      </Badge>
                    )}
                    <span className="ml-auto text-[11px] font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                      {group.items.length}건
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((event) => renderEventRow(event))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </SurfacePanel>
  )
})
