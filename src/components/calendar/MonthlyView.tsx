'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import interactionPlugin from '@fullcalendar/interaction'
import type {
  DayCellContentArg,
  DayHeaderContentArg,
  EventContentArg,
  EventDropArg,
  EventInput,
  MoreLinkArg,
  MoreLinkContentArg,
} from '@fullcalendar/core'
import { useQueryClient } from '@tanstack/react-query'
import { format, isSameDay } from 'date-fns'
import { ko } from 'date-fns/locale'
import { toast } from 'sonner'
import { moveCalendarEvent } from '@/app/actions/calendarMonth'
import { useCalendarStore } from '@/store/useCalendarStore'
import { createHoverTooltipStore, type HoverTooltipStore } from '@/lib/hoverTooltipStore'
import {
  formatCalendarDateKey,
  isCalendarEventOnDate,
  sortCalendarEventSummaries,
} from '@/lib/calendarMonth'
import { getCalendarFontClasses } from '@/lib/calendarFontSize'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { RecurringMoveScopeDialog } from '@/components/calendar/RecurringMoveScopeDialog'
import { EmptyState, PanelHeader, SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent } from '@/components/ui/tooltip'
import type {
  CalendarEventSummary,
  CalendarMonthSnapshot,
  RecurringMoveScope,
  SpecialDay,
  SpecialDaysMap,
} from '@/types/calendarMonth'

type PendingDrop = {
  summary: CalendarEventSummary
  start: string
  end: string
  revert: () => void
}

interface MonthlyViewProps {
  currentDate: Date
  events: CalendarEventSummary[]
  specialDays: SpecialDaysMap
  isLoading?: boolean
  /** 일정 한 번 클릭 시 해당 일정의 상세 팝오버를 연다. 없으면 날짜 요약으로 대체. */
  onEventOpen?: (summary: CalendarEventSummary) => void
}

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토']
const CALENDAR_PLUGINS = [dayGridPlugin, interactionPlugin]
const SOURCE_LABELS = {
  activity: '일정',
  agenda: '아젠다',
  anniversary: '기념일',
  academic: '학사일정',
} as const

function specialDayVisible(
  day: SpecialDay,
  settings: {
    showHolidays: boolean
    showNationalDays: boolean
    showAnniversaries: boolean
    showTraditionalTerms: boolean
  }
) {
  if (day.type === 'holiday') return settings.showHolidays
  if (day.type === 'national') return settings.showNationalDays
  if (day.type === 'anniversary') return settings.showAnniversaries
  return settings.showTraditionalTerms
}

function eventAriaLabel(event: CalendarEventSummary) {
  const start = new Date(event.start).toLocaleDateString('ko-KR', {
    month: 'long',
    day: 'numeric',
  })
  const end = new Date(event.end).toLocaleDateString('ko-KR', {
    month: 'long',
    day: 'numeric',
  })
  const period =
    event.allDay && event.end.slice(0, 10) !== event.start.slice(0, 10)
      ? `${start}부터 ${end} 전까지`
      : start
  return `${SOURCE_LABELS[event.source]}, ${event.title}, ${period}`
}

function eventStripe(summary: CalendarEventSummary) {
  if (summary.categories.length > 1) {
    const total = summary.categories.length
    return `linear-gradient(180deg, ${summary.categories
      .map((category, index) => {
        const safe = normalizeCategoryColor(category.hexColor)
        return `${safe} ${(index / total) * 100}% ${((index + 1) / total) * 100}%`
      })
      .join(', ')})`
  }
  return normalizeCategoryColor(summary.color)
}

function createLockSvgElement(): SVGSVGElement {
  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('width', '10')
  svg.setAttribute('height', '10')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('shrink-0', 'opacity-65', 'ml-1')

  const rect = document.createElementNS(svgNS, 'rect')
  rect.setAttribute('width', '18')
  rect.setAttribute('height', '11')
  rect.setAttribute('x', '3')
  rect.setAttribute('y', '11')
  rect.setAttribute('rx', '2')
  rect.setAttribute('ry', '2')

  const path = document.createElementNS(svgNS, 'path')
  path.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4')

  svg.append(rect, path)
  return svg
}

type ActiveTooltip = {
  summary: CalendarEventSummary
  anchor: HTMLElement
}

type FullCalendarProps = React.ComponentProps<typeof FullCalendar>

const MonthlyHoverTooltip = React.memo(function MonthlyHoverTooltip({
  store,
}: {
  store: HoverTooltipStore<ActiveTooltip>
}) {
  const activeTooltip = useSyncExternalStore(store.subscribe, store.getSnapshot, () => null)

  return (
    <Tooltip
      open={Boolean(activeTooltip)}
      onOpenChange={(open) => {
        if (!open) store.clear()
      }}
    >
      {activeTooltip && (
        <TooltipContent anchor={activeTooltip.anchor}>
          {activeTooltip.summary.title}
        </TooltipContent>
      )}
    </Tooltip>
  )
})

function formatInspectorTime(summary: CalendarEventSummary): string {
  if (summary.allDay) return '종일'
  const start = new Date(summary.start)
  const end = new Date(summary.end)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return ''
  return `${format(start, 'HH:mm')} - ${format(end, 'HH:mm')}`
}

export const MonthlyView = React.memo(function MonthlyView({
  currentDate,
  events,
  specialDays,
  isLoading = false,
  onEventOpen,
}: MonthlyViewProps) {
  const calendarRef = useRef<FullCalendar>(null)
  const gridWrapperRef = useRef<HTMLDivElement>(null)
  const queryClient = useQueryClient()
  const [tooltipStore] = useState(() => createHoverTooltipStore<ActiveTooltip>())
  const openDaySummary = useCalendarStore((state) => state.openDaySummary)
  const closeDaySummary = useCalendarStore((state) => state.closeDaySummary)
  const openAddEvent = useCalendarStore((state) => state.openAddEvent)
  const showHolidays = useCalendarStore((state) => state.showHolidays)
  const showHolidaysAsTags = useCalendarStore((state) => state.showHolidaysAsTags)
  const showNationalDays = useCalendarStore((state) => state.showNationalDays)
  const showAnniversaries = useCalendarStore((state) => state.showAnniversaries)
  const showTraditionalTerms = useCalendarStore((state) => state.showTraditionalTerms)
  const showSaturdayBlue = useCalendarStore((state) => state.showSaturdayBlue)
  const calendarFontSize = useCalendarStore((state) => state.calendarFontSize)
  const weekStartsOn = useCalendarStore((state) => state.weekStartsOn)

  const [isCompact, setIsCompact] = useState(false)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  )
  const [selection, setSelection] = useState<{ baseKey: string; date: Date } | null>(null)
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | null>(null)
  const [moveScope, setMoveScope] = useState<RecurringMoveScope>('THIS_EVENT')
  const [isMoving, setIsMoving] = useState(false)

  const fontClasses = getCalendarFontClasses(calendarFontSize)
  const currentDateKey = formatCalendarDateKey(currentDate)
  const selectedDate =
    selection && selection.baseKey === currentDateKey ? selection.date : currentDate
  const selectedDateKey = formatCalendarDateKey(selectedDate)
  const selectedDateKeyRef = useRef(selectedDateKey)

  useEffect(() => {
    selectedDateKeyRef.current = selectedDateKey
  }, [selectedDateKey])

  const setSelectedDate = useCallback(
    (date: Date) => {
      setSelection({ baseKey: currentDateKey, date })
    },
    [currentDateKey]
  )

  const specialDaySettings = useMemo(
    () => ({
      showHolidays,
      showNationalDays,
      showAnniversaries,
      showTraditionalTerms,
    }),
    [showAnniversaries, showHolidays, showNationalDays, showTraditionalTerms]
  )

  useEffect(() => {
    const compactMedia = window.matchMedia('(max-width: 767px)')
    const desktopMedia = window.matchMedia('(min-width: 1024px)')

    const updateCompact = () => setIsCompact(compactMedia.matches)
    const updateDesktop = () => {
      setIsDesktop(desktopMedia.matches)
      if (desktopMedia.matches && useCalendarStore.getState().selectedDaySummary) {
        closeDaySummary()
      }
    }

    updateCompact()
    updateDesktop()

    compactMedia.addEventListener('change', updateCompact)
    desktopMedia.addEventListener('change', updateDesktop)
    return () => {
      compactMedia.removeEventListener('change', updateCompact)
      desktopMedia.removeEventListener('change', updateDesktop)
    }
  }, [closeDaySummary])

  useEffect(() => {
    const api = calendarRef.current?.getApi()
    if (!api) return
    const target = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1)
    if (
      api.getDate().getFullYear() !== target.getFullYear() ||
      api.getDate().getMonth() !== target.getMonth()
    ) {
      if (process.env.NEXT_PUBLIC_CALENDAR_PERF_MARKS === '1') {
        performance.mark('calendar:navigation-start')
      }
      api.gotoDate(target)
    }
  }, [currentDate])

  useEffect(() => {
    if (!isLoading && process.env.NEXT_PUBLIC_CALENDAR_PERF_MARKS === '1') {
      performance.mark('calendar:data-ready')
    }
  }, [events, isLoading])

  // 선택된 날짜 셀 하이라이트 동기화
  useEffect(() => {
    const root = gridWrapperRef.current
    if (!root) return
    root.querySelectorAll<HTMLElement>('.fc-daygrid-day').forEach((cell) => {
      const isSelected = cell.dataset.date === selectedDateKey
      cell.classList.toggle('is-selected', isSelected)
      cell.setAttribute('aria-selected', isSelected ? 'true' : 'false')
    })
  }, [selectedDateKey, currentDate])

  const visibleSpecialDays = useCallback(
    (date: Date) => {
      const key = formatCalendarDateKey(date)
      return (specialDays[key] ?? []).filter((day) => specialDayVisible(day, specialDaySettings))
    },
    [specialDaySettings, specialDays]
  )

  const handleDaySelect = useCallback(
    (date: Date) => {
      setSelectedDate(date)
      if (!isDesktop) {
        openDaySummary(date)
      }
    },
    [isDesktop, openDaySummary, setSelectedDate]
  )

  const calendarEvents = useMemo<EventInput[]>(() => {
    const result: EventInput[] = events.map((event) => ({
      id: event.instanceId,
      title: event.title,
      start: event.start,
      end: event.end,
      allDay: event.allDay,
      editable: event.editable,
      startEditable: event.editable,
      durationEditable: false,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      extendedProps: {
        summary: event,
        orderPriority: event.allDay ? 1 : 2,
      },
    }))

    if (showHolidays && showHolidaysAsTags) {
      Object.entries(specialDays).forEach(([date, days]) => {
        days
          .filter((day) => day.type === 'holiday')
          .forEach((day, index) => {
            result.push({
              id: `holiday:${date}:${index}`,
              title: day.name,
              start: date,
              end: addOneDay(date),
              allDay: true,
              editable: false,
              backgroundColor: 'transparent',
              borderColor: 'transparent',
              extendedProps: { holiday: day, orderPriority: 0 },
            })
          })
      })
    }
    return result
  }, [events, showHolidays, showHolidaysAsTags, specialDays])

  const eventCountByDate = useMemo(() => {
    const counts = new Map<string, number>()
    const increment = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
    events.forEach((event) => {
      const start = new Date(event.start)
      const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate())
      const end = new Date(event.end)
      let guard = 0
      while (cursor < end && guard < 62) {
        increment(formatCalendarDateKey(cursor))
        cursor.setDate(cursor.getDate() + 1)
        guard++
      }
    })
    if (showHolidays && showHolidaysAsTags) {
      Object.entries(specialDays).forEach(([key, days]) => {
        days.filter((day) => day.type === 'holiday').forEach(() => increment(key))
      })
    }
    return counts
  }, [events, showHolidays, showHolidaysAsTags, specialDays])

  const selectedDayEvents = useMemo(
    () =>
      sortCalendarEventSummaries(
        events.filter((event) => isCalendarEventOnDate(event, selectedDate))
      ),
    [events, selectedDate]
  )

  const selectedSpecialDays = useMemo(
    () => visibleSpecialDays(selectedDate),
    [selectedDate, visibleSpecialDays]
  )

  const applyMove = useCallback(
    async (drop: PendingDrop, scope?: RecurringMoveScope) => {
      setIsMoving(true)
      await queryClient.cancelQueries({ queryKey: ['calendar-month'] })
      const previous = queryClient.getQueriesData<CalendarMonthSnapshot>({
        queryKey: ['calendar-month'],
      })
      queryClient.setQueriesData<CalendarMonthSnapshot>(
        { queryKey: ['calendar-month'] },
        (snapshot) => {
          if (!snapshot) return snapshot
          return {
            ...snapshot,
            events: snapshot.events.map((event) =>
              event.instanceId === drop.summary.instanceId
                ? { ...event, start: drop.start, end: drop.end }
                : event
            ),
          }
        }
      )

      try {
        await moveCalendarEvent({
          instanceId: drop.summary.instanceId,
          entityId: drop.summary.entityId,
          source: drop.summary.source as 'activity' | 'agenda',
          start: drop.start,
          end: drop.end,
          allDay: drop.summary.allDay,
          recurrenceRule: drop.summary.recurrenceRule,
          parentActivityId: drop.summary.parentActivityId,
          originalStartTime: drop.summary.originalStartTime,
          scope,
        })
        toast.success('일정을 이동했습니다.')
      } catch (error) {
        previous.forEach(([key, snapshot]) => queryClient.setQueryData(key, snapshot))
        drop.revert()
        toast.error(error instanceof Error ? error.message : '일정을 이동하지 못했습니다.')
      } finally {
        setIsMoving(false)
        setPendingDrop(null)
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] })
        queryClient.invalidateQueries({ queryKey: ['activities'] })
      }
    },
    [queryClient]
  )

  const handleEventDrop = useCallback(
    (arg: EventDropArg) => {
      const summary = arg.event.extendedProps.summary as CalendarEventSummary | undefined
      if (!summary || !summary.editable || !['activity', 'agenda'].includes(summary.source)) {
        arg.revert()
        return
      }

      const start = arg.event.allDay
        ? arg.event.startStr.slice(0, 10)
        : arg.event.start?.toISOString()
      const end = arg.event.allDay
        ? (arg.event.endStr || addOneDay(arg.event.startStr.slice(0, 10))).slice(0, 10)
        : arg.event.end?.toISOString()
      if (!start || !end) {
        arg.revert()
        return
      }

      const drop = { summary, start, end, revert: arg.revert }
      if (summary.isReadOnly) {
        toast.info('읽기 전용 외부 일정은 Calentask에서만 이동됩니다.')
      }
      if (summary.recurrenceRule || summary.parentActivityId || summary.originalStartTime) {
        setMoveScope('THIS_EVENT')
        setPendingDrop(drop)
        return
      }
      void applyMove(drop)
    },
    [applyMove]
  )

  const renderEvent = useCallback(
    (arg: EventContentArg) => {
      const holiday = arg.event.extendedProps.holiday as SpecialDay | undefined
      if (holiday) {
        const row = document.createElement('span')
        row.className = 'cal-month-event cal-month-event--holiday'
        const title = document.createElement('span')
        title.className = 'truncate'
        title.textContent = holiday.name
        row.append(title)
        return { domNodes: [row] }
      }

      const summary = arg.event.extendedProps.summary as CalendarEventSummary
      const safeColor = normalizeCategoryColor(summary.color)
      const row = document.createElement('span')
      row.className = `cal-month-event ${fontClasses.eventTitle}`
      row.style.setProperty('--cal-event-color', safeColor)
      row.style.setProperty('--cal-event-stripe', eventStripe(summary))
      const stripe = document.createElement('span')
      stripe.className = 'cal-month-event__stripe'
      stripe.setAttribute('aria-hidden', 'true')
      row.append(stripe)
      if (summary.isReadOnly && summary.source !== 'academic') {
        const lockWrapper = document.createElement('span')
        lockWrapper.className = 'inline-flex items-center justify-center shrink-0'
        lockWrapper.setAttribute('aria-label', '읽기 전용')
        lockWrapper.append(createLockSvgElement())
        row.append(lockWrapper)
      }
      const title = document.createElement('span')
      title.className = 'cal-month-event__title'
      title.textContent = summary.title
      row.append(title)
      return { domNodes: [row] }
    },
    [fontClasses.eventTitle]
  )

  const handleEventOpen = useCallback(
    (summary: CalendarEventSummary) => {
      if (onEventOpen) onEventOpen(summary)
      else handleDaySelect(new Date(summary.start))
    },
    [handleDaySelect, onEventOpen]
  )

  const renderDayCell = useCallback(
    (arg: DayCellContentArg) => {
      const visible = visibleSpecialDays(arg.date)
      const holiday = visible.find((day) => day.type === 'holiday' && day.isHoliday)
      const labels = visible
        .filter((day) => !(showHolidaysAsTags && day.type === 'holiday'))
        .map((day) => day.name)
      const day = arg.date.getDay()
      const tone = holiday || day === 0 ? 'coral' : day === 6 && showSaturdayBlue ? 'blue' : 'ink'

      return (
        <div className="cal-month-date-line">
          <span
            className={`cal-month-date cal-month-date--${tone} ${arg.isToday ? 'is-today' : ''} ct-tnum`}
          >
            {arg.dayNumberText.replace('일', '')}
          </span>
          {labels.length > 0 && (
            <span className="cal-month-special-label">{labels.join(' · ')}</span>
          )}
        </div>
      )
    },
    [showHolidaysAsTags, showSaturdayBlue, visibleSpecialDays]
  )

  useEffect(() => () => tooltipStore.clear(), [tooltipStore])

  const handlersRef = useRef({
    handleDaySelect,
    handleEventOpen,
    setSelectedDate,
    openAddEvent,
    eventCountByDate,
  })

  useEffect(() => {
    handlersRef.current = {
      handleDaySelect,
      handleEventOpen,
      setSelectedDate,
      openAddEvent,
      eventCountByDate,
    }
  }, [handleDaySelect, handleEventOpen, setSelectedDate, openAddEvent, eventCountByDate])

  // 이벤트 핸들러 콜백(C12): ref + useCallback으로 참조를 고정해 FullCalendar 불필요 재바인딩을 방지한다.
  const handleDateClick = useCallback<NonNullable<FullCalendarProps['dateClick']>>((arg) => {
    handlersRef.current.handleDaySelect(arg.date)
  }, [])

  const handleEventClick = useCallback<NonNullable<FullCalendarProps['eventClick']>>((arg) => {
    const summary = arg.event.extendedProps.summary as CalendarEventSummary | undefined
    if (summary) {
      handlersRef.current.setSelectedDate(new Date(summary.start))
      handlersRef.current.handleEventOpen(summary)
    } else {
      handlersRef.current.handleDaySelect(arg.event.start ?? new Date())
    }
  }, [])

  const handleMoreLinkClick = useCallback((arg: MoreLinkArg) => {
    handlersRef.current.handleDaySelect(arg.date)
    return 'none'
  }, [])

  const handleEventAllow = useCallback<NonNullable<FullCalendarProps['eventAllow']>>(
    (_dropInfo, draggedEvent) =>
      Boolean(
        (draggedEvent?.extendedProps.summary as CalendarEventSummary | undefined)?.editable
      ),
    []
  )

  const handleDayCellDidMount = useCallback<NonNullable<FullCalendarProps['dayCellDidMount']>>(
    (arg) => {
      const dateKey = formatCalendarDateKey(arg.date)
      const count = handlersRef.current.eventCountByDate.get(dateKey) ?? 0
      const isSelected = dateKey === selectedDateKeyRef.current
      arg.el.tabIndex = 0
      arg.el.setAttribute('role', 'button')
      arg.el.setAttribute('aria-selected', isSelected ? 'true' : 'false')
      arg.el.setAttribute(
        'aria-label',
        `${arg.date.toLocaleDateString('ko-KR', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          weekday: 'long',
        })}, 일정 ${count}개`
      )
      arg.el.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          handlersRef.current.handleDaySelect(arg.date)
        }
      }
      arg.el.ondblclick = (event) => {
        const target = event.target as HTMLElement | null
        if (target?.closest('.fc-event, .fc-more-link')) return
        handlersRef.current.openAddEvent(arg.date)
      }
    },
    []
  )

  const handleEventDidMount = useCallback<NonNullable<FullCalendarProps['eventDidMount']>>(
    (arg) => {
      const summary = arg.event.extendedProps.summary as CalendarEventSummary | undefined
      if (!summary) return
      arg.el.tabIndex = 0
      arg.el.setAttribute('role', 'button')
      arg.el.setAttribute('aria-label', eventAriaLabel(summary))
      const showTooltip = () => tooltipStore.show({ summary, anchor: arg.el })
      const hideTooltip = () => tooltipStore.hideIf((current) => current.anchor === arg.el)
      arg.el.onmouseenter = showTooltip
      arg.el.onmouseleave = hideTooltip
      arg.el.onfocus = showTooltip
      arg.el.onblur = hideTooltip
      arg.el.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          event.stopPropagation()
          handlersRef.current.handleEventOpen(summary)
        }
      }
    },
    [tooltipStore]
  )

  const handleEventWillUnmount = useCallback<NonNullable<FullCalendarProps['eventWillUnmount']>>(
    (arg) => {
      tooltipStore.hideIf((current) => current.anchor === arg.el)
    },
    [tooltipStore]
  )

  const handleDatesSet = useCallback(() => {
    if (process.env.NEXT_PUBLIC_CALENDAR_PERF_MARKS === '1') {
      performance.mark('calendar:grid-ready')
    }
  }, [])

  const handleDayHeaderContent = useCallback(
    (arg: DayHeaderContentArg) => <span>{DAY_LABELS[arg.date.getDay()]}</span>,
    []
  )

  const handleEventClassNames = useCallback((arg: EventContentArg) => {
    const classes = ['cal-month-segment']
    if (arg.event.extendedProps.holiday) classes.push('is-holiday-tag')
    if (arg.isStart) classes.push('is-start')
    if (arg.isEnd) classes.push('is-end')
    return classes
  }, [])

  // 렌더 콜백 4종(dayHeaderClassNames, dayCellContent, dayCellClassNames, eventContent)과 moreLinkContent는
  // 설정 토글/글꼴 크기 변경에 즉시 반응하도록 ref로 고정하지 않는다(C12 규칙).
  const handleDayHeaderClassNames = useCallback(
    (arg: DayHeaderContentArg) => [
      arg.date.getDay() === 0
        ? 'is-sunday'
        : arg.date.getDay() === 6 && showSaturdayBlue
          ? 'is-saturday'
          : '',
    ],
    [showSaturdayBlue]
  )

  const handleDayCellClassNames = useCallback(
    (arg: DayCellContentArg) => [
      arg.isOther ? 'is-other-month' : '',
      visibleSpecialDays(arg.date).some((day) => day.isHoliday) ? 'is-holiday' : '',
      formatCalendarDateKey(arg.date) === selectedDateKeyRef.current ? 'is-selected' : '',
    ],
    [visibleSpecialDays]
  )

  const handleMoreLinkContent = useCallback(
    (arg: MoreLinkContentArg) => (
      <span
        className={`ct-tnum ${fontClasses.moreButton}`}
        aria-label={`${arg.num}개의 숨은 일정`}
      >
        +{arg.num}
      </span>
    ),
    [fontClasses.moreButton]
  )

  const handleCancelPendingDrop = useCallback(() => {
    if (pendingDrop) pendingDrop.revert()
    setPendingDrop(null)
  }, [pendingDrop])

  const handleConfirmPendingDrop = useCallback(() => {
    if (pendingDrop) void applyMove(pendingDrop, moveScope)
  }, [applyMove, moveScope, pendingDrop])

  const isSelectedToday = isSameDay(selectedDate, new Date())

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_292px] gap-3.5 min-h-0 flex-1">
      {/* 좌측: 월간 그리드 */}
      <section
        className="monthly-calendar-v2 relative flex min-w-0 min-h-0 flex-1 flex-col [&_.fc-daygrid-day.is-selected]:bg-[var(--ct-accent-soft)] [&_.fc-daygrid-day.is-selected]:shadow-[inset_0_0_0_1.5px_var(--ct-accent-border)] [&_.fc-daygrid-day.is-selected_.cal-month-date:not(.is-today)]:text-[var(--ct-accent)]"
        aria-label="월간 캘린더"
      >
        <div
          ref={gridWrapperRef}
          className="cal-month-frame min-h-0 flex-1 overflow-hidden rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shadow-[var(--ct-shadow-xs)]"
        >
          <FullCalendar
            ref={calendarRef}
            plugins={CALENDAR_PLUGINS}
            rerenderDelay={16}
            initialView="dayGridMonth"
            initialDate={currentDate}
            headerToolbar={false}
            firstDay={weekStartsOn}
            locale="ko"
            height="100%"
            expandRows
            fixedWeekCount={false}
            showNonCurrentDates
            displayEventTime={false}
            editable
            eventDurationEditable={false}
            eventStartEditable
            dragScroll
            dayMaxEvents={isCompact ? 1 : false}
            dayMaxEventRows={isCompact ? false : true}
            eventOrder="orderPriority,start,-duration,title"
            eventOrderStrict
            events={calendarEvents}
            dayHeaderContent={handleDayHeaderContent}
            dayHeaderClassNames={handleDayHeaderClassNames}
            dayCellContent={renderDayCell}
            dayCellClassNames={handleDayCellClassNames}
            dayCellDidMount={handleDayCellDidMount}
            dateClick={handleDateClick}
            eventClick={handleEventClick}
            eventDrop={handleEventDrop}
            eventContent={renderEvent}
            eventClassNames={handleEventClassNames}
            eventDidMount={handleEventDidMount}
            eventWillUnmount={handleEventWillUnmount}
            eventAllow={handleEventAllow}
            moreLinkContent={handleMoreLinkContent}
            moreLinkClick={handleMoreLinkClick}
            datesSet={handleDatesSet}
          />
        </div>

        {isLoading && (
          <div
            className="pointer-events-none absolute inset-x-0 top-9 bottom-0 grid grid-cols-7 overflow-hidden rounded-b-[var(--ct-radius-panel)]"
            aria-label="일정을 불러오는 중"
          >
            {Array.from({ length: 21 }).map((_, index) => (
              <div
                key={index}
                className="border-r border-b border-[var(--ct-border-hairline)] p-2"
              >
                <div className="h-5 animate-pulse rounded-[4px] bg-[var(--ct-bg-subtle)]" />
              </div>
            ))}
          </div>
        )}

        <MonthlyHoverTooltip store={tooltipStore} />

        <RecurringMoveScopeDialog
          open={Boolean(pendingDrop)}
          scope={moveScope}
          onScopeChange={setMoveScope}
          isMoving={isMoving}
          onCancel={handleCancelPendingDrop}
          onConfirm={handleConfirmPendingDrop}
        />
      </section>

      {/* 우측: 데스크톱 선택 날짜 인스펙터 패널 (292px) */}
      <aside className="hidden lg:flex flex-col min-w-0 min-h-0" aria-label="선택 날짜 일정 인스펙터">
        <SurfacePanel className="flex-1 flex flex-col min-h-0 overflow-hidden shadow-[var(--ct-shadow-xs)]">
          <PanelHeader
            icon="calendar"
            title={format(selectedDate, 'M월 d일 (E)', { locale: ko })}
            meta={`${selectedDayEvents.length}건`}
            actions={
              <Button
                type="button"
                variant="accent"
                size="xs"
                onClick={() => openAddEvent(selectedDate)}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="plus" size={12} />
                새 일정
              </Button>
            }
          />

          {/* 날짜 배지 · 공휴일/특일 스트립 */}
          {(isSelectedToday || selectedSpecialDays.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2 shrink-0">
              {isSelectedToday && (
                <Badge variant="accent" className="whitespace-nowrap shrink-0">
                  오늘
                </Badge>
              )}
              {selectedSpecialDays.map((day, idx) => (
                <Badge
                  key={`${day.type}-${day.name}-${idx}`}
                  variant={day.isHoliday ? 'danger' : 'neutral'}
                  className="whitespace-nowrap shrink-0"
                >
                  {day.name}
                </Badge>
              ))}
            </div>
          )}

          {/* 선택 날짜 일정 목록 */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3">
            {selectedDayEvents.length === 0 ? (
              <EmptyState
                spot="empty-calendar"
                compact
                title="등록된 일정이 없습니다"
                description="선택한 날짜에 새 일정을 빠르게 추가해 보세요."
                action={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openAddEvent(selectedDate)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="plus" size={13.5} />
                    새 일정 추가
                  </Button>
                }
              />
            ) : (
              <div className="space-y-2">
                {selectedDayEvents.map((summary) => {
                  const safeColor = normalizeCategoryColor(summary.color)
                  return (
                    <button
                      key={summary.instanceId}
                      type="button"
                      onClick={() => handleEventOpen(summary)}
                      style={{
                        ...getCategoryTintVars(safeColor, 'var(--ct-bg-canvas)', 10),
                        ...getCategoryLeftStripStyle(safeColor),
                      }}
                      className="group w-full text-left flex flex-col gap-1.5 rounded-[var(--ct-radius-card)] border border-[var(--item-border-soft)] border-l-[3px] bg-[var(--item-bg-soft)] px-3 py-2.5 transition-colors hover:bg-[var(--ct-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                          {formatInspectorTime(summary)}
                        </span>
                        <div className="flex items-center gap-1 min-w-0 justify-end">
                          {summary.categories.length > 0 ? (
                            summary.categories.slice(0, 2).map((cat) => (
                              <Badge
                                key={cat.id}
                                className="max-w-[96px] truncate whitespace-nowrap shrink-0"
                                style={getCategoryBadgeStyle(cat.hexColor)}
                              >
                                {cat.name}
                              </Badge>
                            ))
                          ) : (
                            <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                              {SOURCE_LABELS[summary.source]}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 min-w-0">
                        {summary.isReadOnly && summary.source !== 'academic' && (
                          <UiIcon
                            name="lock"
                            size={12.5}
                            className="shrink-0 text-[var(--ct-text-muted)]"
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate text-ct-body font-semibold text-[var(--ct-text-primary)] group-hover:text-[var(--ct-accent)] transition-colors">
                          {summary.title}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </SurfacePanel>
      </aside>
    </div>
  )
})

function addOneDay(dateKey: string) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}
