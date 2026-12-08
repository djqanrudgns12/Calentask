'use client'

import { useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { calendarMonthQueryOptions } from '@/hooks/useCalendarMonth'
import { toCalendarMonthKey } from '@/lib/calendarMonth'
import { templatesSummaryQueryOptions } from '@/lib/insightsQueryOptions'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { getDatesForPreset, useSharedPeriodStore } from '@/store/useSharedPeriodStore'

export function useViewWarmup() {
  const queryClient = useQueryClient()
  const warm = useCallback((view: ViewMode) => {
    if (view === 'home') {
      void import('@/components/home/HomeDashboard').catch(() => {})
    } else if (view === 'monthly') {
      void import('@/components/calendar/MonthlyView').catch(() => {})
      void queryClient.prefetchQuery(calendarMonthQueryOptions(toCalendarMonthKey(useCalendarStore.getState().currentDate)))
    } else if (view === 'weekly' || view === 'list' || view === 'semester') {
      void import('@/components/calendar/LegacyCalendarViews').catch(() => {})
    } else if (view === 'archive_notes') {
      // PIN 잠금 해제를 우회하지 않도록 화면 청크만 미리 불러온다(데이터 조회 금지).
      void import('@/components/archive/ArchiveNotesView').catch(() => {})
    } else if (view === 'archive_agenda') {
      void import('@/components/archive/ArchiveAgendaView').catch(() => {})
    } else if (view === 'template_center') {
      void import('@/components/insights/TemplateCenterTab').catch(() => {})
      const { preset, customRange } = useSharedPeriodStore.getState()
      void queryClient.prefetchQuery(templatesSummaryQueryOptions(getDatesForPreset(preset, customRange)))
    } else if (view === 'instructor_audit') {
      void import('@/components/instructor-audit/InstructorAuditView').catch(() => {})
    }
  }, [queryClient])

  // 모든 진입점(모바일·단축 동작 포함)에서 화면 코드와 데이터를 함께 시작한다.
  useEffect(() => useCalendarStore.subscribe((state, previous) => {
    if (state.viewMode !== previous.viewMode) warm(state.viewMode)
  }), [warm])

  return warm
}
