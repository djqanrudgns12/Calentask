'use client'

import React, { useEffect, useMemo } from 'react'
import { endOfWeek, startOfWeek } from 'date-fns'
import { useShallow } from 'zustand/react/shallow'
import type { Activity } from '@/app/actions/calendar'
import { DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { useActivities } from '@/hooks/useCalendarQueries'
import { useAnniversaryOverlay } from '@/hooks/useAnniversaryOverlay'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { DaySummarySheet } from '@/components/calendar/DaySummarySheet'
import { ListView } from '@/components/calendar/ListView'
import { SemesterView } from '@/components/calendar/SemesterView'
import { WeeklyViewWithDnd } from '@/components/calendar/WeeklyViewWithDnd'

interface LegacyCalendarViewsProps {
  viewMode: Extract<ViewMode, 'weekly' | 'list' | 'semester'>
  currentDate: Date
}

export const LegacyCalendarViews = React.memo(function LegacyCalendarViews({
  viewMode,
  currentDate,
}: LegacyCalendarViewsProps) {
  const semesterYear = useCalendarStore(state => state.semesterYear)
  const semesterTerm = useCalendarStore(state => state.semesterTerm)
  const weekStartsOn = useCalendarStore(state => state.weekStartsOn)
  const activeCategories = useCalendarStore(state => state.activeCategories)
  const selectedDaySummary = useCalendarStore(state => state.selectedDaySummary)
  const { tasks, fetchTasks, isInitialized } = useAgendaStore(
    useShallow(state => ({
      tasks: state.tasks,
      fetchTasks: state.fetchTasks,
      isInitialized: state.isInitialized,
    }))
  )

  const currentYear = currentDate.getFullYear()
  const currentMonth = currentDate.getMonth()
  const { startDateStr, endDateStr } = useMemo(() => {
    const monthStart = new Date(currentYear, currentMonth, 1)
    const monthEnd = new Date(currentYear, currentMonth + 1, 0)
    const semesterStart = new Date(semesterYear, semesterTerm === 1 ? 2 : 8, 1)
    // 2학기는 다음 해 2월 말일까지(윤년 2월 29일 포함). 일자 0은 앞 달의 말일이다.
    const semesterEnd = semesterTerm === 1
      ? new Date(semesterYear, 7, 31)
      : new Date(semesterYear + 1, 2, 0)
    const queryStart = viewMode === 'semester'
      ? startOfWeek(semesterStart, { weekStartsOn })
      : startOfWeek(monthStart, { weekStartsOn })
    const queryEnd = viewMode === 'semester'
      ? endOfWeek(semesterEnd, { weekStartsOn })
      : endOfWeek(monthEnd, { weekStartsOn })
    return {
      startDateStr: queryStart.toISOString(),
      endDateStr: queryEnd.toISOString(),
    }
  }, [currentMonth, currentYear, semesterTerm, semesterYear, viewMode, weekStartsOn])

  const { data: activities } = useActivities(startDateStr, endDateStr)
  const { data: anniversaries } = useAnniversaryOverlay(startDateStr, endDateStr)

  useEffect(() => {
    if (!isInitialized) void fetchTasks()
  }, [fetchTasks, isInitialized])

  const agendaEvents = useMemo(() => tasks
    .filter(task => task.status !== 'trash' && task.deadline && task.is_calendar_registered === true)
    .map(task => {
      const taskDate = new Date(task.deadline!)
      return {
        id: task.id,
        title: task.title,
        start_time: taskDate.toISOString(),
        end_time: new Date(taskDate.getTime() + 60 * 60 * 1000).toISOString(),
        categories: [{ id: 'agenda-category', name: 'Agenda', color: DEFAULT_CATEGORY_HEX, hex_color: DEFAULT_CATEGORY_HEX }],
        is_all_day: false,
        memo: task.memo || 'From Archive Agenda',
        color: DEFAULT_CATEGORY_HEX,
        hex_color: DEFAULT_CATEGORY_HEX,
      }
    }) as unknown as Activity[], [tasks])

  const activeCategorySet = useMemo(() => new Set(activeCategories), [activeCategories])

  const events = useMemo(() => {
    const merged = [
      ...(activities ?? []),
      ...((anniversaries ?? []) as unknown as Activity[]),
      ...agendaEvents,
    ]
    if (activeCategorySet.size === 0) return merged
    return merged.filter(event => event.categories?.some(category => (
      activeCategorySet.has(category.id) || category.id === 'agenda-category'
    )))
  }, [activities, activeCategorySet, agendaEvents, anniversaries])

  return (
    <>
      {viewMode === 'weekly' && (
        <WeeklyViewWithDnd
          currentDate={currentDate}
          events={events}
          startDateStr={startDateStr}
          endDateStr={endDateStr}
        />
      )}
      {viewMode === 'list' && <ListView currentDate={currentDate} events={events} />}
      {viewMode === 'semester' && <SemesterView currentDate={currentDate} events={events} />}
      {selectedDaySummary && <DaySummarySheet events={events} />}
    </>
  )
})
