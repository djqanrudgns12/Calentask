'use client'

import { useState, useEffect, useMemo } from 'react'
import {
  format,
  startOfYesterday,
  endOfYesterday,
  startOfToday,
  endOfToday,
  startOfTomorrow,
  endOfTomorrow,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subMonths,
  addMonths,
} from 'date-fns'
import { ko } from 'date-fns/locale'
import {
  useUserProfile,
  useActivities,
  usePendingActivities,
  useCategories,
} from '@/hooks/useCalendarQueries'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useAnniversaryOverlay } from '@/hooks/useAnniversaryOverlay'
import type { Activity } from '@/app/actions/calendar'
import { PageShell, MetricCard, UiIcon } from '@/components/system'
import { ScheduleTimeline } from './ScheduleTimeline'
import { SmartAgenda } from './SmartAgenda'
import { QuickActions } from './QuickActions'
import { PendingClassification } from './PendingClassification'
import { RecentNotes } from './RecentNotes'

export type TimelineRange =
  | 'yesterday'
  | 'today'
  | 'tomorrow'
  | 'this_week'
  | 'last_month'
  | 'this_month'
  | 'next_month'

const VALID_TIMELINE_RANGES: ReadonlySet<TimelineRange> = new Set([
  'yesterday',
  'today',
  'tomorrow',
  'this_week',
  'last_month',
  'this_month',
  'next_month',
])

const RANGE_STORAGE_KEY = 'calentask_timeline_range'

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour >= 5 && hour < 12) return '좋은 아침이에요'
  if (hour >= 12 && hour < 18) return '좋은 오후예요'
  return '좋은 저녁이에요'
}

function getRangeLabelText(range: TimelineRange): string {
  switch (range) {
    case 'yesterday':
      return '어제는'
    case 'tomorrow':
      return '내일은'
    case 'this_week':
      return '이번 주는'
    case 'last_month':
      return '저번 달은'
    case 'this_month':
      return '이번 달은'
    case 'next_month':
      return '다음 달은'
    case 'today':
    default:
      return '오늘은'
  }
}

export function HomeDashboard() {
  const { data: profile } = useUserProfile()
  const tasks = useAgendaStore(s => s.tasks)
  const isInitialized = useAgendaStore(s => s.isInitialized)
  const fetchTasks = useAgendaStore(s => s.fetchTasks)
  const { data: pendingActivities } = usePendingActivities()
  const { data: categories = [] } = useCategories()
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)

  const [selectedRange, setSelectedRange] = useState<TimelineRange>(() => {
    if (typeof window === 'undefined') return 'today'
    try {
      const saved = localStorage.getItem(RANGE_STORAGE_KEY) as TimelineRange | null
      return saved && VALID_TIMELINE_RANGES.has(saved) ? saved : 'today'
    } catch {
      return 'today' // 저장소가 막힌 환경(사생활 보호 모드 등)
    }
  })

  useEffect(() => {
    if (!isInitialized) void fetchTasks()
  }, [fetchTasks, isInitialized])

  const handleRangeChange = (range: TimelineRange) => {
    setSelectedRange(range)
    try {
      localStorage.setItem(RANGE_STORAGE_KEY, range)
    } catch {
      // 저장하지 못해도 이번 화면에는 반영된다.
    }
  }

  const todayKey = format(new Date(), 'yyyy-MM-dd')

  const { todayStart, todayEnd } = useMemo(() => {
    const start = startOfToday()
    const end = endOfToday()
    return {
      todayStart: start.toISOString(),
      todayEnd: end.toISOString(),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey])

  const { dateStart, dateEnd } = useMemo(() => {
    const now = new Date()
    let start: Date
    let end: Date

    switch (selectedRange) {
      case 'yesterday':
        start = startOfYesterday()
        end = endOfYesterday()
        break
      case 'tomorrow':
        start = startOfTomorrow()
        end = endOfTomorrow()
        break
      case 'this_week':
        start = startOfWeek(now, { weekStartsOn })
        end = endOfWeek(now, { weekStartsOn })
        break
      case 'last_month':
        start = startOfMonth(subMonths(now, 1))
        end = endOfMonth(subMonths(now, 1))
        break
      case 'this_month':
        start = startOfMonth(now)
        end = endOfMonth(now)
        break
      case 'next_month':
        start = startOfMonth(addMonths(now, 1))
        end = endOfMonth(addMonths(now, 1))
        break
      case 'today':
      default:
        start = startOfToday()
        end = endOfToday()
        break
    }
    return { dateStart: start.toISOString(), dateEnd: end.toISOString() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRange, weekStartsOn, todayKey])

  const { data: activitiesData } = useActivities(dateStart, dateEnd)
  const { data: anniversaryEvents } = useAnniversaryOverlay(dateStart, dateEnd)

  const { data: todayActivitiesSeparate } = useActivities(
    todayStart,
    todayEnd,
    selectedRange !== 'today',
  )
  const { data: todayAnniversariesSeparate } = useAnniversaryOverlay(
    todayStart,
    todayEnd,
    selectedRange !== 'today',
  )

  const categoryById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories],
  )

  // 아젠다 이벤트 (캘린더 등록된 항목)
  const agendaEvents = useMemo(() => {
    return tasks
      .filter((task) => task.status !== 'trash' && task.deadline && task.is_calendar_registered === true)
      .map((task) => {
        const taskDate = new Date(task.deadline!)
        const matchedCategory = task.category_id ? categoryById.get(task.category_id) : undefined
        const hexColor = matchedCategory?.hex_color || '#3b74d4'
        const categoryName = matchedCategory?.name || '할 일'

        return {
          id: task.id,
          user_id: task.user_id,
          title: task.title,
          start_time: taskDate.toISOString(),
          end_time: new Date(taskDate.getTime() + 60 * 60 * 1000).toISOString(),
          categories: [
            {
              id: matchedCategory?.id || 'agenda-category',
              name: categoryName,
              hex_color: hexColor,
              user_id: task.user_id,
              is_default: false,
            },
          ],
          is_all_day: false,
          memo: task.memo || '할 일에서 등록됨',
          type: 'EVENT' as const,
          hex_color: hexColor,
          template_id: null,
          deleted_at: null,
          attachments: [],
          recurrence_rule: null,
          parent_activity_id: null,
          original_start_time: null,
        } satisfies Activity
      })
  }, [tasks, categoryById])

  const filterAndSortEvents = (
    activities: Activity[] | undefined,
    anniversaries: unknown[] | undefined,
    rangeStartIso: string,
    rangeEndIso: string,
  ) => {
    const rangeStart = new Date(rangeStartIso)
    const rangeEnd = new Date(rangeEndIso)

    return [
      ...(activities || []),
      ...((anniversaries || []) as Activity[]),
      ...agendaEvents,
    ]
      .filter((event) => {
        const eventStart = new Date(event.start_time)
        const eventEnd = event.end_time ? new Date(event.end_time) : eventStart

        // 종료는 배타적이다(종일 일정은 다음 날 0시에 끝남). 어제 종일 일정이 오늘로 넘어오지 않게 '>'로 비교하고,
        // 시작과 끝이 같은 0분 일정(마감 등)만 시작 시각으로 판단한다.
        if (eventStart > rangeEnd) return false
        if (eventEnd.getTime() === eventStart.getTime()) return eventStart >= rangeStart
        return eventEnd > rangeStart
      })
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
  }

  const timelineEvents = useMemo(
    () => filterAndSortEvents(activitiesData, anniversaryEvents, dateStart, dateEnd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activitiesData, anniversaryEvents, agendaEvents, dateStart, dateEnd],
  )

  const todayEvents = useMemo(() => {
    if (selectedRange === 'today') return timelineEvents
    return filterAndSortEvents(
      todayActivitiesSeparate,
      todayAnniversariesSeparate,
      todayStart,
      todayEnd,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedRange,
    timelineEvents,
    todayActivitiesSeparate,
    todayAnniversariesSeparate,
    agendaEvents,
    todayStart,
    todayEnd,
  ])

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'trash' && t.status !== 'done'),
    [tasks],
  )

  const taskSummary = useMemo(() => {
    const startToday = startOfToday()
    const endToday = endOfToday()
    let overdue = 0
    let dueToday = 0
    let important = 0

    for (const task of activeTasks) {
      if (task.is_important) important += 1
      if (!task.deadline) continue
      const deadlineDate = new Date(task.deadline)
      if (deadlineDate < startToday) overdue += 1
      else if (deadlineDate <= endToday) dueToday += 1
    }
    return { overdue, dueToday, important }
  }, [activeTasks])

  const todayScheduleSummary = useMemo(() => {
    const now = new Date()
    const upcoming = todayEvents.find(
      (event) => !event.is_all_day && new Date(event.start_time) >= now,
    )
    const allDayCount = todayEvents.filter((event) => event.is_all_day).length
    if (upcoming) {
      return {
        text: `다음: ${format(new Date(upcoming.start_time), 'HH:mm')} · ${upcoming.title}`,
        tone: 'accent' as const,
      }
    }
    if (allDayCount > 0) {
      return { text: `종일 일정 ${allDayCount}건 포함`, tone: 'neutral' as const }
    }
    if (todayEvents.length > 0) {
      return { text: '오늘 예정된 일정이 지나갔습니다', tone: 'neutral' as const }
    }
    return { text: '예정된 일정이 없습니다', tone: 'neutral' as const }
  }, [todayEvents])

  const taskMetricSub = useMemo(() => {
    if (activeTasks.length === 0) {
      return { text: '모든 할 일을 완료했습니다', tone: 'success' as const }
    }
    if (taskSummary.overdue > 0) {
      return {
        text:
          taskSummary.dueToday > 0
            ? `기한 경과 ${taskSummary.overdue}개 · 오늘 마감 ${taskSummary.dueToday}개`
            : `기한 경과 ${taskSummary.overdue}개 확인 필요`,
        tone: 'danger' as const,
      }
    }
    if (taskSummary.dueToday > 0) {
      return { text: `오늘 마감 ${taskSummary.dueToday}개`, tone: 'accent' as const }
    }
    if (taskSummary.important > 0) {
      return { text: `중요 항목 ${taskSummary.important}개`, tone: 'warning' as const }
    }
    return { text: '진행 대기 중인 항목', tone: 'neutral' as const }
  }, [activeTasks.length, taskSummary])

  const pendingCount = pendingActivities?.length ?? 0

  const greeting = getGreeting()
  const userName = profile?.full_name || ''
  const dateString = format(new Date(), 'yyyy년 M월 d일 EEEE', { locale: ko })

  const summaryText = useMemo(() => {
    const parts: string[] = []
    if (timelineEvents.length > 0) parts.push(`${timelineEvents.length}개의 일정`)
    if (activeTasks.length > 0 && selectedRange === 'today') {
      parts.push(`${activeTasks.length}개의 할 일`)
    }

    if (parts.length === 0) {
      if (selectedRange === 'yesterday' || selectedRange === 'last_month') {
        return `${getRangeLabelText(selectedRange)} 여유로웠어요.`
      }
      return `${getRangeLabelText(selectedRange)} 여유로운 시간이에요.`
    }

    const joined = parts.join('과 ')
    if (selectedRange === 'yesterday' || selectedRange === 'last_month') {
      return `${getRangeLabelText(selectedRange)} ${joined}이 있었어요.`
    }
    return `${getRangeLabelText(selectedRange)} ${joined}이 기다리고 있어요.`
  }, [timelineEvents.length, activeTasks.length, selectedRange])

  return (
    <PageShell archetype="bento" className="min-h-full" innerClassName="flex flex-col gap-4">
      {/* Compact Greet Strip */}
      <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[12px] font-medium text-[var(--ct-text-muted)] ct-tnum">
            {dateString}
          </p>
          <h1 className="font-display text-[24px] md:text-[26px] leading-[1.18] font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] truncate">
            {greeting}
            {userName ? `, ${userName}님` : ''}
          </h1>
          <p className="text-[13px] text-[var(--ct-text-secondary)] truncate">{summaryText}</p>
        </div>

        <QuickActions />
      </header>

      {/* Top 3 Metric Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="오늘 요약 지표">
        <MetricCard
          label="오늘 일정"
          value={`${todayEvents.length}건`}
          sub={todayScheduleSummary.text}
          subTone={todayScheduleSummary.tone}
          rightSlot={<UiIcon name="calendar" size={14} className="text-[var(--ct-text-muted)]" />}
        />
        <MetricCard
          label="미완료 할 일"
          value={`${activeTasks.length}개`}
          sub={taskMetricSub.text}
          subTone={taskMetricSub.tone}
          rightSlot={<UiIcon name="agenda" size={14} className="text-[var(--ct-text-muted)]" />}
        />
        <MetricCard
          label="분류 대기"
          value={`${pendingCount}건`}
          sub={pendingCount > 0 ? '외부 일정 카테고리 지정 필요' : '모든 일정 분류 완료'}
          subTone={pendingCount > 0 ? 'warning' : 'success'}
          rightSlot={<UiIcon name="sync" size={14} className="text-[var(--ct-text-muted)]" />}
        />
      </section>

      {/* Main Bento Grid: Left 7 cols Timeline, Right 5 cols SmartAgenda + PendingClassification */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 min-w-0">
          <ScheduleTimeline
            events={timelineEvents}
            currentRange={selectedRange}
            onRangeChange={handleRangeChange}
          />
        </div>

        <div className="lg:col-span-5 min-w-0 flex flex-col gap-4">
          <SmartAgenda />
          <PendingClassification />
        </div>
      </section>

      {/* Bottom Full Width Recent Notes */}
      <section className="min-w-0">
        <RecentNotes />
      </section>
    </PageShell>
  )
}
