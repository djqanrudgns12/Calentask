'use client'

import { useState, useEffect, useRef, useMemo, useCallback, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSwipeable } from 'react-swipeable'
import { toast } from 'sonner'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { useSyncConnections, useUserProfile } from '@/hooks/useCalendarQueries'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Plus } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { MacIcon, UiIcon } from '@/components/system'
import { SEQUOIA_NAV_GROUPS, getNavItemByViewMode, isNavItemActive } from '@/config/navigation'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'

import { getCalendarEventDetail } from '@/app/actions/calendarMonth'
import type { Activity } from '@/app/actions/calendar'
import { logout } from '@/app/actions/auth'
import { useQueryClient } from '@tanstack/react-query'
import { CalendarHeader } from '@/components/calendar/CalendarHeader'
import { useSyncJobSubscription } from '@/hooks/useSyncJob'
import { BottomNavigation } from '@/components/shell/BottomNavigation'
import { MobileCategoryBar } from '@/components/calendar/MobileCategoryBar'
import dynamic from 'next/dynamic'
import { useCalendarMonth, calendarMonthQueryOptions } from '@/hooks/useCalendarMonth'
import { calendarSummaryToActivity, getAdjacentMonthKey, toCalendarMonthKey } from '@/lib/calendarMonth'
import type { CalendarEventSummary } from '@/types/calendarMonth'
import { CalentaskViewLoading } from '@/components/loading/CalentaskLoadingScreen'
import { isJobInFlight, useSyncJobStore } from '@/store/useSyncJobStore'
import { scheduleIdleTask } from '@/lib/scheduleIdleTask'
import { CommandPaletteProvider } from '@/providers/CommandPaletteProvider'
import { tidyStatsWarmup } from '@/components/tidy-stats/useTidyStats'
import { shookshokStatsWarmup } from '@/components/shookshok-stats/useShookshokStats'
import { useViewWarmup } from '@/hooks/useViewWarmup'
import { invalidateQueryRoots } from '@/lib/queryDependencies'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import type { SpecialDaysMap } from '@/types/calendarMonth'

const viewLoading = () => <CalentaskViewLoading />
const EMPTY_EVENTS: CalendarEventSummary[] = []
const EMPTY_SPECIAL_DAYS: SpecialDaysMap = {}
const MonthlyView = dynamic(() => import('@/components/calendar/MonthlyView').then(module => module.MonthlyView), { ssr: false, loading: viewLoading })
const LegacyCalendarViews = dynamic(() => import('@/components/calendar/LegacyCalendarViews').then(module => module.LegacyCalendarViews), { ssr: false, loading: viewLoading })
const TagsView = dynamic(() => import('@/components/data-center/TagsView').then(module => module.TagsView), { ssr: false, loading: viewLoading })
const TrashView = dynamic(() => import('@/components/data-center/TrashView').then(module => module.TrashView), { ssr: false, loading: viewLoading })
const AnniversarySettingsView = dynamic(() => import('@/components/anniversary/AnniversarySettingsView').then(module => module.AnniversarySettingsView), { ssr: false, loading: viewLoading })
const GoogleSyncTab = dynamic(() => import('@/components/calendar/GoogleSyncTab').then(module => module.GoogleSyncTab), { ssr: false, loading: viewLoading })
const TidyStatsDashboard = dynamic(() => import('@/components/tidy-stats/TidyStatsDashboard'), { ssr: false, loading: viewLoading })
const ShookshokStatsDashboard = dynamic(() => import('@/components/shookshok-stats/ShookshokStatsDashboard'), { ssr: false, loading: viewLoading })
const InsightsClient = dynamic(() => import('@/app/insights/InsightsClient'), { ssr: false, loading: viewLoading })
const ArchiveNotesView = dynamic(() => import('@/components/archive/ArchiveNotesView').then(module => module.ArchiveNotesView), { ssr: false, loading: viewLoading })
const ArchiveAgendaView = dynamic(() => import('@/components/archive/ArchiveAgendaView').then(module => module.ArchiveAgendaView), { ssr: false, loading: viewLoading })
const HomeDashboard = dynamic(() => import('@/components/home/HomeDashboard').then(module => module.HomeDashboard), { ssr: false, loading: viewLoading })
const SchoolMealsClient = dynamic(() => import('@/components/school-meals/SchoolMealsClient').then(module => module.SchoolMealsClient), { ssr: false, loading: viewLoading })
const SchoolScheduleClient = dynamic(() => import('@/components/school-schedule/SchoolScheduleClient').then(module => module.SchoolScheduleClient), { ssr: false, loading: viewLoading })
const AcademicDataClient = dynamic(() => import('@/components/school-schedule/AcademicDataClient').then(module => module.AcademicDataClient), { ssr: false, loading: viewLoading })
const AddEventDialog = dynamic(() => import('@/components/calendar/AddEventDialog').then(module => module.AddEventDialog), { ssr: false })
const DaySummarySheet = dynamic(() => import('@/components/calendar/DaySummarySheet').then(module => module.DaySummarySheet), { ssr: false })
const EventDetailPopover = dynamic(() => import('@/components/calendar/EventDetailPopover').then(module => module.EventDetailPopover), { ssr: false })
const DeleteConfirmDialog = dynamic(() => import('@/components/calendar/DeleteConfirmDialog').then(module => module.DeleteConfirmDialog), { ssr: false })
const EditCategoryDialog = dynamic(() => import('@/components/calendar/EditCategoryDialog').then(module => module.EditCategoryDialog), { ssr: false })
const SettingsModal = dynamic(() => import('@/components/profile/SettingsModal').then(module => module.SettingsModal), { ssr: false })
const ClearAllDataDialog = dynamic(() => import('@/components/profile/ClearAllDataDialog').then(module => module.ClearAllDataDialog), { ssr: false })
const AnniversaryConfetti = dynamic(() => import('@/components/anniversary/AnniversaryConfetti').then(module => module.AnniversaryConfetti), { ssr: false })
const AddAgendaTaskDialog = dynamic(() => import('@/components/archive/AddAgendaTaskDialog').then(module => module.AddAgendaTaskDialog), { ssr: false })
const UpcomingAnniversaryWidget = dynamic(() => import('@/components/anniversary/UpcomingAnniversaryWidget').then(module => module.UpcomingAnniversaryWidget), { ssr: false })
const SyncProgressModal = dynamic(() => import('@/components/calendar/SyncProgressModal').then(module => module.SyncProgressModal), { ssr: false })
const SyncStatusPill = dynamic(() => import('@/components/calendar/SyncProgressModal').then(module => module.SyncStatusPill), { ssr: false })
const TemplateCenterTab = dynamic(() => import('@/components/insights/TemplateCenterTab'), { ssr: false, loading: viewLoading })
// xlsx·papaparse를 초기 번들에서 분리하기 위해 지연 로딩
const NiceImportView = dynamic(() => import('@/components/calendar/NiceImportView').then(m => m.NiceImportView), { ssr: false, loading: viewLoading })
const MobileSidebar = dynamic(() => import('@/components/shell/MobileSidebar').then(module => module.MobileSidebar), { ssr: false })

const CALENDAR_VIEWS = ['monthly', 'weekly', 'list', 'semester'] as const
type CalendarViewMode = (typeof CALENDAR_VIEWS)[number]
type MajorView = ViewMode | 'CALENDAR_GROUP'
const MAJOR_VIEWS: readonly MajorView[] = [
  'home', 'school_meals', 'CALENDAR_GROUP', 'school_schedule', 'academic_data',
  'archive_agenda', 'anniversary', 'integrations', 'archive_notes',
  'insights', 'template_center', 'tidy_stats', 'shookshok_stats', 'nice_import', 'tags', 'trash',
]

function IntegrationQuerySync() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  useEffect(() => {
    if (!searchParams) return
    const panel = searchParams.get('panel')
    const result = searchParams.get('result')
    const tab = searchParams.get('tab')
    const success = searchParams.get('success')
    const error = searchParams.get('error')

    const isIntegrationRedirect =
      panel === 'integrations' ||
      tab === 'profile' && (Boolean(success) || error === 'google_auth_failed') ||
      result === 'google_linked' ||
      result === 'google_linked_mirror_check'

    if (!isIntegrationRedirect && !error) return

    if (error && error !== 'identity_already_linked') {
      toast.error(
        error === 'google_auth_failed'
          ? 'Google 캘린더 인증에 실패했습니다. 다시 시도해 주세요.'
          : `연동 중 오류가 발생했습니다: ${error}`
      )
      if (panel === 'integrations' || tab === 'profile') {
        setViewMode('integrations')
      }
      router.replace('/', { scroll: false })
      return
    }

    if (result === 'google_linked' || result === 'google_linked_mirror_check' || success === 'google_linked') {
      setViewMode('integrations')
      void queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      void queryClient.invalidateQueries({ queryKey: ['userProfile'] })
      toast.success(
        result === 'google_linked_mirror_check'
          ? 'Google 캘린더가 연결되었습니다. 동기화가 완료되면 네이버 중복 방지 확인 창이 열립니다.'
          : 'Google 캘린더 계정이 연결되었습니다.'
      )
      router.replace('/', { scroll: false })
    } else if (panel === 'integrations') {
      setViewMode('integrations')
      router.replace('/', { scroll: false })
    }
  }, [searchParams, router, setViewMode, queryClient])

  return null
}

function isCalendarViewMode(mode: ViewMode): mode is CalendarViewMode {
  return (CALENDAR_VIEWS as readonly ViewMode[]).includes(mode)
}

export function CalendarClient({
  canViewTidyStats = false,
  canViewShookshokStats = canViewTidyStats,
}: {
  canViewTidyStats?: boolean
  canViewShookshokStats?: boolean
}) {
  const majorViews = MAJOR_VIEWS.filter(
    v => (v !== 'tidy_stats' || canViewTidyStats) && (v !== 'shookshok_stats' || canViewShookshokStats),
  )
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<'profile' | 'calendar' | 'display'>('profile')
  const isSidebarCollapsed = useGlobalUIStore((s) => s.isSidebarCollapsed)
  const toggleSidebar = useGlobalUIStore((s) => s.toggleSidebar)
  const expandedNavGroups = useGlobalUIStore((s) => s.expandedNavGroups)
  const toggleNavGroup = useGlobalUIStore((s) => s.toggleNavGroup)
  const ensureNavGroupExpanded = useGlobalUIStore((s) => s.ensureNavGroupExpanded)
  const hydrateGlobalUI = useGlobalUIStore((s) => s.hydrateGlobalUI)
  const { data: userProfile } = useUserProfile()
  const queryClient = useQueryClient()
  const warmView = useViewWarmup()
  const prefersReducedMotion = useReducedMotion()
  // 통계 메뉴에 머무르면 화면 코드와 집계를 미리 받아 열자마자 보이게 한다.
  const tidyStatsWarm = useMemo(() => tidyStatsWarmup(queryClient, () => import('@/components/tidy-stats/TidyStatsDashboard')), [queryClient])
  const shookshokStatsWarm = useMemo(() => shookshokStatsWarmup(queryClient, () => import('@/components/shookshok-stats/ShookshokStatsDashboard')), [queryClient])

  // 구글 내보내기 작업 구독. 앱 셸에서 한 번만 호출해 중복 구독을 피한다.
  // 멈춘(PAUSED/heartbeat 끊김) 작업을 자동으로 이어받는 것도 여기서 처리한다.
  useSyncJobSubscription()

  // 필드별 셀렉터: 다이얼로그 등 일시 상태 변경 시 불필요한 전체 리렌더 방지
  const currentDate = useCalendarStore(s => s.currentDate)
  const viewMode = useCalendarStore(s => s.viewMode)
  const setViewMode = useCalendarStore(s => s.setViewMode)
  const activeCategories = useCalendarStore(s => s.activeCategories)
  const resetStore = useCalendarStore(s => s.resetStore)
  const openEventDetail = useCalendarStore(s => s.openEventDetail)
  const openAddEvent = useCalendarStore(s => s.openAddEvent)
  const isAddEventOpen = useCalendarStore(s => s.isAddEventOpen)
  const selectedDaySummary = useCalendarStore(s => s.selectedDaySummary)
  const selectedEventDetail = useCalendarStore(s => s.selectedEventDetail)
  const deletingEventId = useCalendarStore(s => s.deletingEventId)
  const editingCategory = useCalendarStore(s => s.editingCategory)
  const syncJob = useSyncJobStore(s => s.job)
  const jobsByConnection = useSyncJobStore(s => s.jobsByConnection)
  const isSyncPanelOpen = useSyncJobStore(s => s.isPanelOpen)
  const hasAnyInFlightSyncJob = Object.values(jobsByConnection).some((j) => isJobInFlight(j.status))

  const { data: hubState } = useSyncConnections(true)
  const syncStatusDot: 'critical' | 'warning' | null = hubState?.connections.some(
    (c) => c.status === 'needs_reauth' || c.status === 'paused' || c.errorCount > 0
  )
    ? 'critical'
    : hubState?.mirrorGatePending
      ? 'warning'
      : null

  // --- 스와이프 전역 모바일 뷰 전환 (Swipe Navigation) 상태 ---
  // 마지막으로 보던 캘린더 하위 뷰 기억
  const lastCalendarViewRef = useRef<ViewMode>('monthly');
  useEffect(() => {
    hydrateGlobalUI();
  }, [hydrateGlobalUI]);

  useEffect(() => {
    ensureNavGroupExpanded(getNavItemByViewMode(viewMode).group);
    if (isCalendarViewMode(viewMode)) {
      lastCalendarViewRef.current = viewMode;
    } else if (
      (viewMode === 'tidy_stats' && !canViewTidyStats) ||
      (viewMode === 'shookshok_stats' && !canViewShookshokStats)
    ) {
      setViewMode('home');
    }
  }, [canViewShookshokStats, canViewTidyStats, ensureNavGroupExpanded, setViewMode, viewMode]);

  // 현재 viewMode가 CALENDAR_VIEWS에 속하면 'CALENDAR_GROUP'으로 취급
  const currentMajorView: MajorView = isCalendarViewMode(viewMode) ? 'CALENDAR_GROUP' : viewMode

  const slideDirection = 'left'
  // 동일한 그룹 내에서의 이동(예: monthly -> weekly 사이드바 클릭 등)일 경우 애니메이션 방향 계산 보완
  const swipeHandlers = useSwipeable({
    onSwipedLeft: (e) => {
      // 스마트 스와이프 예외 로직: 가로 스크롤 영역이나 지정된 예외 요소에서의 스와이프 무시
      if ((e.event.target as HTMLElement).closest('.no-swipe, .overflow-x-auto, .overflow-x-scroll, .touch-pan-x, [data-no-swipe="true"]')) return;

      const currentIndex = majorViews.indexOf(currentMajorView)
      if (currentIndex !== -1 && currentIndex < majorViews.length - 1) {
        const nextView = majorViews[currentIndex + 1];
        setViewMode(nextView === 'CALENDAR_GROUP' ? lastCalendarViewRef.current : nextView)
      }
    },
    onSwipedRight: (e) => {
      // 스마트 스와이프 예외 로직
      if ((e.event.target as HTMLElement).closest('.no-swipe, .overflow-x-auto, .overflow-x-scroll, .touch-pan-x, [data-no-swipe="true"]')) return;

      const currentIndex = majorViews.indexOf(currentMajorView)
      if (currentIndex > 0) {
        const prevView = majorViews[currentIndex - 1];
        setViewMode(prevView === 'CALENDAR_GROUP' ? lastCalendarViewRef.current : prevView)
      }
    },
    preventScrollOnSwipe: false, // 스크롤을 막지 않아 캘린더 세로 스크롤 허용
    trackMouse: false, // 데스크톱에서는 동작하지 않음
    delta: 50 // 터치 민감도 50px
  })


  const isMyCalendarActive = ['monthly', 'weekly', 'list', 'semester'].includes(viewMode)
  const isNoteFocusMode = viewMode === 'archive_notes'
  const isSlimSidebar = !isSidebarCollapsed && isNoteFocusMode

  const handleLogout = async () => {
    resetStore()
    lastCalendarViewRef.current = 'monthly'
    queryClient.clear()
    await logout()
  }

  const monthKey = toCalendarMonthKey(currentDate)
  const monthlyQuery = useCalendarMonth(monthKey, viewMode === 'monthly')

  const monthlyEvents = useMemo(() => {
    const snapshotEvents = monthlyQuery.data?.events ?? EMPTY_EVENTS
    if (activeCategories.length === 0) return snapshotEvents
    return snapshotEvents.filter(event => event.categories.some(category =>
      activeCategories.includes(category.id) || category.id === 'agenda-category'))
  }, [activeCategories, monthlyQuery.data?.events])

  const monthlyActivities = useMemo(
    () => monthlyEvents.map(calendarSummaryToActivity),
    [monthlyEvents],
  )

  const loadMonthlyDetail = useCallback(async (summary: CalendarEventSummary) => {
    const detail = await getCalendarEventDetail(
      summary.source,
      summary.entityId,
      summary.originalStartTime ?? summary.start,
    )
    if (!detail) return null
    return {
      ...detail,
      id: summary.instanceId,
      calendar_source: summary.source,
      calendar_entity_id: summary.entityId,
      calendar_is_summary: false,
    } as Activity
  }, [])

  const handleMonthlyEventOpen = useCallback((summary: CalendarEventSummary) => {
    const placeholder = calendarSummaryToActivity(summary)
    openEventDetail(placeholder)
    void loadMonthlyDetail(summary)
      .then((detail) => {
        if (useCalendarStore.getState().selectedEventDetail?.id !== summary.instanceId) return
        if (detail) {
          openEventDetail(detail)
        } else {
          openEventDetail({ ...placeholder, calendar_detail_error: true })
        }
      })
      .catch((err) => {
        console.error(err)
        if (useCalendarStore.getState().selectedEventDetail?.id === summary.instanceId) {
          openEventDetail({ ...placeholder, calendar_detail_error: true })
        }
      })
  }, [loadMonthlyDetail, openEventDetail])

  useEffect(() => {
    // 아카이브 노트 렌더링 체감 속도를 0초로 만들기 위한 백그라운드 선탑재(Prefetching) 실행

    // 실시간 DB 변경 감지 (구글 웹훅·다른 기기 입력을 새로고침 없이 자동 반영하는 WebSocket 연동)
    // ※ 동작하려면 Supabase에서 각 테이블이 supabase_realtime publication에 등록되어 있어야 함
    //   (마이그레이션 20260626020000_enable_realtime.sql 참고)
    let isMounted = true

    const initRealtime = async () => {
      const { createClient } = await import('@/lib/supabase/client')
      const supabase = createClient()

      // 방어 코드: 기존에 db_realtime 채널이 남아있으면 깔끔하게 지우기 (StrictMode Race Condition 방지)
      supabase.getChannels().forEach((ch) => {
        if (ch.topic === 'realtime:db_realtime') {
          supabase.removeChannel(ch)
        }
      })

      // 잦은 연속 변경 시 과도한 재조회를 막기 위한 가벼운 디바운스
      const timers: Record<string, ReturnType<typeof setTimeout>> = {}
      const debounce = (key: string, fn: () => void, delay = 250) => {
        if (timers[key]) clearTimeout(timers[key])
        timers[key] = setTimeout(fn, delay)
      }
      const invalidate = (keys: string[][]) => {
        void invalidateQueryRoots(queryClient, keys.map(key => key[0]))
      }

      const channel = supabase.channel('db_realtime')
        // 캘린더 일정
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activities' }, () =>
          debounce('activities', () => invalidate([['activities'], ['calendar-month'], ['pendingActivities'], ['deleted_activities']])))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_category_map' }, () =>
          debounce('activities', () => invalidate([['activities'], ['calendar-month'], ['pendingActivities']])))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_exdates' }, () =>
          debounce('exdates', () => invalidate([['activities'], ['calendar-month']])))
        // 외부 동기화 링크 상태
        .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_event_links' }, () =>
          debounce('sync-links', () => invalidate([['activitySyncLinks'], ['syncConnections'], ['syncHistory']])))
        // 카테고리
        .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () =>
          debounce('categories', () => invalidate([['categories'], ['activities'], ['calendar-month']])))
        // 기념일
        .on('postgres_changes', { event: '*', schema: 'public', table: 'anniversaries' }, () =>
          debounce('anniversaries', () => invalidate([['anniversaries'], ['anniversaries_list'], ['calendar-month']])))
        // Agenda 할일 (Zustand 스토어)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'agenda_tasks' }, () =>
          debounce('agenda', () => {
            invalidate([['calendar-month'], ['overviewDashboard'], ['executionAnalytics']])
            if (useCalendarStore.getState().viewMode !== 'monthly') {
              void import('@/store/useAgendaStore').then(module => module.useAgendaStore.getState().fetchTasks())
            }
          }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'agenda_subtasks' }, () =>
          debounce('agenda', () => {
            invalidate([['overviewDashboard'], ['executionAnalytics']])
            void import('@/store/useAgendaStore').then(module => module.useAgendaStore.getState().fetchTasks())
          }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'academic_events' }, () =>
          debounce('academic-events', () => invalidate([['calendar-month'], ['academic_events']])))
        // 아카이브 노트 (Zustand 스토어)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, () =>
          debounce('archive', () => {
            invalidate([['overviewDashboard']])
            void import('@/store/useArchiveStore').then(module => module.useArchiveStore.getState().fetchTabs())
          }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'archive_tabs' }, () =>
          debounce('archive', () => {
            void import('@/store/useArchiveStore').then(module => module.useArchiveStore.getState().fetchTabs())
          }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'activity_templates' }, () =>
          debounce('templates', () => invalidate([['activityTemplates'], ['templatesSummary'], ['overviewDashboard'], ['templateFullAnalytics']])) )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'template_category_map' }, () =>
          debounce('templates', () => invalidate([['activityTemplates'], ['templatesSummary'], ['overviewDashboard']])) )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'template_activity_links' }, () =>
          debounce('template-links', () => invalidate([['templateLinkedActivities'], ['templatesSummary'], ['templateFullAnalytics'], ['overviewDashboard']])) )
        .subscribe()

      return () => {
        Object.values(timers).forEach(clearTimeout)
        supabase.removeChannel(channel)
      }
    }

    let cleanupFunc: (() => void) | undefined
    const cancelScheduledInit = scheduleIdleTask(() => {
      void initRealtime().then(cleanup => {
        cleanupFunc = cleanup
        if (!isMounted && cleanupFunc) cleanupFunc()
      })
    })

    return () => {
      isMounted = false
      cancelScheduledInit()
      if (cleanupFunc) cleanupFunc()
    }
  }, [queryClient])

  const hasAnyActiveConnRef = useRef(false)
  useEffect(() => {
    hasAnyActiveConnRef.current = Boolean(hubState?.hasAnyActiveConnection)
  }, [hubState?.hasAnyActiveConnection])

  const focusKickInFlightRef = useRef(false)
  const lastFocusKickAtRef = useRef(0)

  // 포커스 복귀 및 네트워크 재연결 시:
  // - React Query는 QueryProvider에서 refetchOnWindowFocus=false, refetchOnReconnect=true로 설정됨
  // - Zustand 기반 탭(Agenda/Notes)을 즉시 갱신하고, 활성 외부 연동이 있으면 90초 쿨다운 + 무음 포커스 풀 실행
  useEffect(() => {
    let onlineDebounceTimer: ReturnType<typeof setTimeout> | null = null

    const triggerFocusSyncKick = async () => {
      if (!hasAnyActiveConnRef.current) return
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      if (focusKickInFlightRef.current) return
      const now = Date.now()
      if (now - lastFocusKickAtRef.current < 90_000) return

      focusKickInFlightRef.current = true
      lastFocusKickAtRef.current = now
      try {
        const res = await fetch('/api/calendar/sync/kick', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'focus' }),
        })
        if (!res.ok) return
        const data = (await res.json().catch(() => ({}))) as {
          changedCount?: number
          needsReauthProviders?: string[]
        }
        if ((data.changedCount ?? 0) > 0) {
          await invalidateQueryRoots(queryClient, ['activities', 'calendar-month', 'pendingActivities'])
        }
        if (data.needsReauthProviders && data.needsReauthProviders.length > 0) {
          await invalidateQueryRoots(queryClient, ['syncConnections', 'userProfile'])
        }
      } catch {
        // 포커스 풀 일시 오류는 무음 처리 (사용자 작업 방해 금지)
      } finally {
        focusKickInFlightRef.current = false
      }
    }

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const vm = useCalendarStore.getState().viewMode
      if (vm === 'archive_agenda' || vm === 'home') {
        void import('@/store/useAgendaStore').then(module => module.useAgendaStore.getState().fetchTasks())
      }
      if (vm === 'archive_notes') {
        void import('@/store/useArchiveStore').then(module => module.useArchiveStore.getState().fetchTabs())
      }
      void triggerFocusSyncKick()
    }

    const onOnline = () => {
      if (onlineDebounceTimer) clearTimeout(onlineDebounceTimer)
      onlineDebounceTimer = setTimeout(() => {
        void triggerFocusSyncKick()
      }, 1500)
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      if (onlineDebounceTimer) clearTimeout(onlineDebounceTimer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [queryClient])

  // 인접 월(이전/다음 달) 프리패치 로직 (전략 4)
  useEffect(() => {
    if (viewMode !== 'monthly' || !monthlyQuery.data || monthlyQuery.isPlaceholderData) return

    const prefetchAdjacent = () => {
      ;([-1, 1] as const).forEach(delta => {
        const adjacentMonth = getAdjacentMonthKey(monthKey, delta)
        void queryClient.prefetchQuery(calendarMonthQueryOptions(adjacentMonth))
      })
    }

    if ('requestIdleCallback' in window) {
      const idleId = window.requestIdleCallback(prefetchAdjacent, { timeout: 1500 })
      return () => window.cancelIdleCallback(idleId)
    }
    const timer = globalThis.setTimeout(prefetchAdjacent, 250)
    return () => globalThis.clearTimeout(timer)
  }, [monthKey, monthlyQuery.data, monthlyQuery.isPlaceholderData, queryClient, viewMode])

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-[var(--ct-bg-canvas)]">
      {/* Sequoia Finder Style Left Sidebar (⌘\ 로 접기/펼치기, 노트 집중 시 84px 슬림 레일) */}
      <aside
        aria-hidden={isSidebarCollapsed}
        className={`hidden md:flex flex-col shrink-0 h-full bg-[var(--ct-bg-sidebar)] transition-[width,opacity] duration-200 ease-[var(--ct-ease)] overflow-hidden select-none ${
          isSidebarCollapsed
            ? 'w-0 border-r-0 opacity-0 pointer-events-none'
            : isSlimSidebar
              ? 'w-[var(--ct-sidebar-slim-width)] border-r border-[var(--ct-border-hairline)]'
              : 'w-[var(--ct-sidebar-width)] border-r border-[var(--ct-border-hairline)]'
        }`}
      >
        {/* 상단 브랜드 바 (48px 통합 툴바 높이 정렬) */}
        <div
          className={`flex h-[var(--ct-toolbar-height)] shrink-0 items-center border-b border-[var(--ct-border-hairline)] ${
            isSlimSidebar ? 'justify-center px-2' : 'justify-between px-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setViewMode('home')}
            className="flex items-center gap-2 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] rounded-[var(--ct-radius-control)]"
            title="홈으로 이동"
          >
            <MacIcon kind="app-icon" size={24} priority alt="Calentask 로고" />
            {!isSlimSidebar && (
              <span className="font-display text-[15px] font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] truncate whitespace-nowrap">
                Calentask
              </span>
            )}
          </button>

          {!isSlimSidebar && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={toggleSidebar}
                    aria-label="사이드바 접기"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors"
                  />
                }
              >
                <UiIcon name="panelLeft" size={14.5} />
              </TooltipTrigger>
              <TooltipContent side="right" shortcut="⌘\">
                사이드바 접기
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* 4개 기능 그룹 × 16개 조용한 Finder 아코디언 내비게이션 */}
        <nav
          aria-label="주 메뉴"
          className={`flex-1 overflow-y-auto overflow-x-hidden ${
            isSlimSidebar ? 'px-1.5 py-2.5 space-y-2' : 'px-2.5 py-2.5 space-y-2'
          }`}
        >
          {SEQUOIA_NAV_GROUPS.map((group, groupIndex) => {
            const visibleItems = group.items.filter((item) => {
              if (!item.adminOnly) return true
              if (item.id === 'shookshok_stats') return canViewShookshokStats
              return canViewTidyStats
            })
            if (visibleItems.length === 0) return null
            const isExpanded = expandedNavGroups[group.id]
            const hasActiveInGroup = visibleItems.some((item) => isNavItemActive(item, viewMode))

            if (isSlimSidebar) {
              return (
                <div key={group.id} className="space-y-0.5">
                  <div className="flex flex-col gap-0.5">
                    {visibleItems.map((item) => {
                      const active = isNavItemActive(item, viewMode)
                      const warmProps =
                        item.id === 'tidy_stats'
                          ? tidyStatsWarm.handlers
                          : item.id === 'shookshok_stats'
                            ? shookshokStatsWarm.handlers
                            : item.id === 'monthly' ||
                                item.id === 'insights' ||
                                item.id === 'template_center'
                              ? {
                                  onMouseEnter: () => warmView(item.id),
                                  onFocus: () => warmView(item.id),
                                }
                              : {}

                      const handleClick = () => {
                        if (item.id === 'tidy_stats') tidyStatsWarm.warm()
                        if (item.id === 'shookshok_stats') shookshokStatsWarm.warm()
                        setViewMode(item.id)
                      }

                      return (
                        <Tooltip key={item.id}>
                          <TooltipTrigger
                            render={
                              <button
                                type="button"
                                onClick={handleClick}
                                {...warmProps}
                                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-[var(--ct-radius-control)] px-1 py-1.5 transition-colors duration-[120ms] ${
                                  active
                                    ? 'bg-[var(--ct-bg-active-row)] text-[var(--ct-text-primary)] font-semibold'
                                    : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
                                }`}
                              />
                            }
                          >
                            <UiIcon
                              name={item.iconKey}
                              size={16}
                              className={active ? 'text-[var(--ct-accent)]' : undefined}
                            />
                            <span className="max-w-[72px] truncate text-[10px] leading-tight whitespace-nowrap">
                              {item.label}
                            </span>
                            {item.id === 'integrations' && syncStatusDot && (
                              <span
                                aria-label={syncStatusDot === 'critical' ? '연동 확인 필요' : '중복 점검 필요'}
                                className={`absolute top-1.5 right-2 h-1.5 w-1.5 rounded-full ${
                                  syncStatusDot === 'critical'
                                    ? 'bg-[var(--ct-danger)]'
                                    : 'bg-[var(--ct-warning)]'
                                }`}
                              />
                            )}
                          </TooltipTrigger>
                          <TooltipContent side="right">{item.label}</TooltipContent>
                        </Tooltip>
                      )
                    })}
                  </div>
                </div>
              )
            }

            return (
              <div
                key={group.id}
                className={
                  groupIndex > 0 ? 'border-t border-[var(--ct-border-hairline)] pt-2' : undefined
                }
              >
                <button
                  type="button"
                  onClick={() => toggleNavGroup(group.id)}
                  aria-expanded={isExpanded}
                  className="group flex h-[30px] w-full items-center justify-between gap-2 rounded-[var(--ct-radius-control)] px-2 text-left transition-colors hover:bg-[var(--ct-bg-hover)]"
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <UiIcon
                      name="chevronRight"
                      size={12}
                      className={`text-[var(--ct-text-muted)] transition-transform duration-150 ${
                        isExpanded ? 'rotate-90' : ''
                      }`}
                    />
                    <span className="text-[12px] font-semibold tracking-[0.01em] text-[var(--ct-text-muted)] group-hover:text-[var(--ct-text-primary)] truncate whitespace-nowrap">
                      {group.label}
                    </span>
                  </span>
                  {!isExpanded && (hasActiveInGroup || (group.id === 'ops' && syncStatusDot)) && (
                    <span
                      aria-label={
                        group.id === 'ops' && syncStatusDot
                          ? syncStatusDot === 'critical'
                            ? '연동 확인 필요'
                            : '중복 점검 필요'
                          : '현재 활성 메뉴 포함'
                      }
                      className={`size-1.5 shrink-0 rounded-full ${
                        group.id === 'ops' && syncStatusDot === 'critical'
                          ? 'bg-[var(--ct-danger)]'
                          : group.id === 'ops' && syncStatusDot === 'warning'
                            ? 'bg-[var(--ct-warning)]'
                            : 'bg-[var(--ct-accent)]'
                      }`}
                    />
                  )}
                </button>

                {isExpanded && (
                  <div className="ml-2.5 mt-0.5 flex flex-col gap-0.5 border-l border-[var(--ct-border-hairline)] pl-2">
                    {visibleItems.map((item) => {
                      const active = isNavItemActive(item, viewMode)
                      const warmProps =
                        item.id === 'tidy_stats'
                          ? tidyStatsWarm.handlers
                          : item.id === 'shookshok_stats'
                            ? shookshokStatsWarm.handlers
                            : item.id === 'monthly' ||
                                item.id === 'insights' ||
                                item.id === 'template_center'
                              ? {
                                  onMouseEnter: () => warmView(item.id),
                                  onFocus: () => warmView(item.id),
                                }
                              : {}

                      const handleClick = () => {
                        if (item.id === 'tidy_stats') tidyStatsWarm.warm()
                        if (item.id === 'shookshok_stats') shookshokStatsWarm.warm()
                        setViewMode(item.id)
                      }

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={handleClick}
                          {...warmProps}
                          className={`group relative flex h-[34px] w-full items-center justify-between gap-2 rounded-[var(--ct-radius-control)] px-2 text-[length:var(--ct-fs-nav)] transition-colors duration-[120ms] ${
                            active
                              ? 'bg-[var(--ct-bg-active-row)] font-semibold text-[var(--ct-text-primary)]'
                              : 'font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1/2 -translate-y-1/2 h-3.5 w-[2.5px] rounded-full bg-[var(--ct-accent)]"
                            />
                          )}
                          <span className="flex items-center gap-2.5 min-w-0 flex-1">
                            <span className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                              <UiIcon
                                name={item.iconKey}
                                size={15.5}
                                className={
                                  active
                                    ? 'text-[var(--ct-accent)]'
                                    : 'text-[var(--ct-text-muted)] group-hover:text-[var(--ct-text-primary)]'
                                }
                              />
                            </span>
                            <span className="min-w-0 truncate text-left whitespace-nowrap">
                              {item.label}
                            </span>
                          </span>
                          {item.adminOnly && (
                            <span
                              title="rudgnswh12 전용"
                              aria-label="관리자 전용"
                              className="shrink-0 text-[var(--ct-text-muted)] opacity-65"
                            >
                              <UiIcon name="lock" size={11.5} />
                            </span>
                          )}
                          {item.id === 'integrations' && syncStatusDot && (
                            <span
                              title={syncStatusDot === 'critical' ? '연동 확인 필요' : '중복 점검 필요'}
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                syncStatusDot === 'critical'
                                  ? 'bg-[var(--ct-danger)]'
                                  : 'bg-[var(--ct-warning)]'
                              }`}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        {/* 하단 푸터: 슬림 기념일 위젯 + 설정/초기화/로그아웃 + 사용자·버전 */}
        <div className="shrink-0 border-t border-[var(--ct-border-hairline)] p-2.5 flex flex-col gap-2">
          {!isSlimSidebar ? (
            <>
              <UpcomingAnniversaryWidget compact />

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  onClick={() => {
                    setSettingsTab('profile')
                    setIsSettingsOpen(true)
                  }}
                  className="flex-1 justify-start gap-2 px-2.5 min-w-0"
                >
                  <UiIcon name="settings" size={14.5} className="text-[var(--ct-text-secondary)]" />
                  <span className="truncate whitespace-nowrap">환경설정</span>
                </Button>
                <ClearAllDataDialog compact />
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={handleLogout}
                        aria-label="로그아웃"
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] shrink-0"
                      />
                    }
                  >
                    <UiIcon name="logout" size={14.5} />
                  </TooltipTrigger>
                  <TooltipContent side="top">로그아웃</TooltipContent>
                </Tooltip>
              </div>

              <div className="flex items-center justify-between gap-2 px-1 text-[12px] text-[var(--ct-text-muted)] select-none">
                <span className="min-w-0 truncate font-medium">
                  {userProfile?.full_name || '사용자'}
                </span>
                <span className="shrink-0 font-mono ct-tnum whitespace-nowrap">
                  {APP_VERSION_LABEL}
                </span>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-1">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={toggleSidebar}
                      aria-label="사이드바 펼치기"
                    />
                  }
                >
                  <UiIcon name="panelLeft" size={14.5} />
                </TooltipTrigger>
                <TooltipContent side="right" shortcut="⌘\">
                  사이드바 펼치기
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => {
                        setSettingsTab('profile')
                        setIsSettingsOpen(true)
                      }}
                      aria-label="환경설정"
                    />
                  }
                >
                  <UiIcon name="settings" size={14.5} />
                </TooltipTrigger>
                <TooltipContent side="right">환경설정</TooltipContent>
              </Tooltip>
              <span className="font-mono text-[9.5px] text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                {APP_VERSION_LABEL}
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main
        className={`flex-1 flex flex-col min-w-0 relative pb-[calc(4rem+env(safe-area-inset-bottom)+0.5rem)] md:pb-0 ${
          isMyCalendarActive || isNoteFocusMode
            ? 'bg-[var(--ct-bg-canvas)]'
            : 'bg-[var(--ct-bg-well)]'
        }`}
      >
        {/* Unified Calendar Header */}
        <CalendarHeader
          onOpenSettings={() => {
            setSettingsTab('profile')
            setIsSettingsOpen(true)
          }}
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
        />

        {/* Dynamic Views Viewport */}
        <div
          className={`flex flex-1 flex-col min-h-0 ${
            isMyCalendarActive
              ? 'overflow-y-auto overflow-x-hidden px-1.5 pb-2 md:px-3.5 md:pb-3.5'
              : isNoteFocusMode
                ? 'overflow-hidden p-0'
                : 'overflow-y-auto overflow-x-hidden'
          }`}
          {...swipeHandlers}
        >
          <AnimatePresence mode="popLayout" initial={false} custom={slideDirection}>
            <motion.div
              key={viewMode}
              custom={slideDirection}
              variants={{
                enter: (direction: string) => ({
                  x: prefersReducedMotion && viewMode === 'monthly' ? 0 : direction === 'left' ? '20%' : '-20%',
                  opacity: prefersReducedMotion && viewMode === 'monthly' ? 1 : 0,
                }),
                center: {
                  x: 0,
                  opacity: 1,
                },
                exit: (direction: string) => ({
                  x: prefersReducedMotion && viewMode === 'monthly' ? 0 : direction === 'left' ? '-20%' : '20%',
                  opacity: prefersReducedMotion && viewMode === 'monthly' ? 1 : 0,
                }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.12 }}
              className="w-full flex-1 flex flex-col min-h-0"
            >
              {/* 모바일 카테고리 필터 바 — 캘린더 뷰에서만 표시, 캘린더와 함께 스크롤 */}
              {isMyCalendarActive && <MobileCategoryBar />}

              {viewMode === 'monthly' && monthlyQuery.error && (
                <p role="alert" className="p-3 text-sm text-[var(--ct-danger)]">
                  캘린더 데이터를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
                </p>
              )}
              {viewMode === 'monthly' && (
                <MonthlyView
                  currentDate={currentDate}
                  events={monthlyEvents}
                  specialDays={monthlyQuery.data?.specialDays ?? EMPTY_SPECIAL_DAYS}
                  isLoading={monthlyQuery.isFetching && (!monthlyQuery.data || monthlyQuery.isPlaceholderData)}
                  onEventOpen={handleMonthlyEventOpen}
                />
              )}
              {(viewMode === 'weekly' || viewMode === 'list' || viewMode === 'semester') && (
                <LegacyCalendarViews viewMode={viewMode} currentDate={currentDate} />
              )}
              {viewMode === 'tidy_stats' &&
                (canViewTidyStats ? (
                  <TidyStatsDashboard />
                ) : (
                  <p className="p-6 text-[var(--ct-text-muted)]">이 계정에는 통계 열람 권한이 없습니다.</p>
                ))}
              {viewMode === 'shookshok_stats' &&
                (canViewShookshokStats ? (
                  <ShookshokStatsDashboard />
                ) : (
                  <p className="p-6 text-[var(--ct-text-muted)]">이 계정에는 슉쇽 통계 열람 권한이 없습니다.</p>
                ))}
              {viewMode === 'nice_import' && <NiceImportView />}
              {viewMode === 'anniversary' && <AnniversarySettingsView />}
              {(viewMode === 'integrations' || viewMode === 'google_sync') && <GoogleSyncTab />}
              {viewMode === 'insights' && (
                <div className="min-h-full overflow-x-hidden">
                  <InsightsClient />
                </div>
              )}
              {viewMode === 'school_meals' && (
                <div className="min-h-full overflow-x-hidden">
                  <SchoolMealsClient />
                </div>
              )}
              {viewMode === 'school_schedule' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-x-hidden">
                  <SchoolScheduleClient />
                </div>
              )}
              {viewMode === 'academic_data' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-x-hidden">
                  <AcademicDataClient />
                </div>
              )}
              {viewMode === 'template_center' && (
                <div className="min-h-full overflow-x-hidden">
                  <TemplateCenterTab />
                </div>
              )}
              {viewMode === 'archive_notes' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <ArchiveNotesView />
                </div>
              )}
              {viewMode === 'archive_agenda' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <ArchiveAgendaView />
                </div>
              )}
              {viewMode === 'tags' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <TagsView />
                </div>
              )}
              {viewMode === 'trash' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <TrashView />
                </div>
              )}
              {viewMode === 'home' && (
                <div className="min-h-full">
                  <HomeDashboard />
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Floating Action Button (캘린더 뷰 전용) */}
      {isMyCalendarActive && (
        <button
          type="button"
          aria-label="새 일정 추가"
          onClick={() => openAddEvent(currentDate)}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-7 right-5 md:right-7 w-12 h-12 md:w-13 md:h-13 rounded-full bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] shadow-[var(--ct-shadow-modal)] border border-[var(--ct-border-strong)] hover:opacity-90 active:scale-[0.97] transition-all flex items-center justify-center z-40"
        >
          <Plus className="w-5 h-5 md:w-6 md:h-6" strokeWidth={2} />
        </button>
      )}

      <BottomNavigation 
        viewMode={viewMode} 
        setViewMode={setViewMode} 
        onOpenSettings={() => { setSettingsTab('profile'); setIsSettingsOpen(true); }} 
        onOpenTags={() => setViewMode('tags')} 
        onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
      />

      {/* Mobile Sidebar Drawer */}
      {isMobileSidebarOpen && (
        <MobileSidebar
          canViewTidyStats={canViewTidyStats}
          canViewShookshokStats={canViewShookshokStats}
          open={isMobileSidebarOpen}
          onOpenChange={setIsMobileSidebarOpen}
          onOpenSettings={() => { setSettingsTab('profile'); setIsSettingsOpen(true); }}
        />
      )}

      {/* Settings Modal */}
      {isSettingsOpen && (
        <SettingsModal
          open={isSettingsOpen}
          onOpenChange={setIsSettingsOpen}
          initialTab={settingsTab}
        />
      )}

      {viewMode === 'monthly' && selectedDaySummary && (
        <DaySummarySheet
          events={monthlyActivities}
          onEventOpen={viewMode === 'monthly' ? event => {
            const summary = monthlyEvents.find(item => item.instanceId === event.id)
            if (summary) handleMonthlyEventOpen(summary)
            else openEventDetail(event)
          } : undefined}
        />
      )}
      {selectedEventDetail && <EventDetailPopover />}

      {/* Delete Confirmation Dialog */}
      {deletingEventId && <DeleteConfirmDialog />}
      
      {/* Edit Category Dialog */}
      {editingCategory && <EditCategoryDialog />}
      
      {/* Confetti Animation wrapper */}
      <AnniversaryConfetti />

      {/* 동기화 진행 표시 — 앱 셸에 상주하므로 어떤 화면으로 이동해도 유지된다. */}
      {isSyncPanelOpen && (syncJob || Object.keys(jobsByConnection).length > 0) && <SyncProgressModal />}
      {hasAnyInFlightSyncJob && <SyncStatusPill />}

      <Suspense fallback={null}>
        <IntegrationQuerySync />
      </Suspense>

      {/* Global Add Event Dialog - always mounted so it can be opened from any view (e.g. archive agenda "캘린더에 등록") */}
      {isAddEventOpen && <AddEventDialog />}
      
      {/* Global Add Agenda Task Dialog */}
      <AddAgendaTaskDialog />

      {/* Global Command Palette */}
      <CommandPaletteProvider
        canViewTidyStats={canViewTidyStats}
        canViewShookshokStats={canViewShookshokStats}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />
    </div>
  )
}
