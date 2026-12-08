'use client'

import {
  format,
  subMonths,
  addMonths,
  subWeeks,
  addWeeks,
  startOfWeek,
  endOfWeek,
  isSameMonth,
  isSameYear,
} from 'date-fns'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { useSyncConnections } from '@/hooks/useCalendarQueries'
import { GlobalCategoryFilter } from '@/components/calendar/GlobalCategoryFilter'
import { CategoryPresetMenu } from '@/components/calendar/CategoryPresetMenu'
import { ProfileDropdown } from '@/components/profile/ProfileDropdown'
import { DatePickerPopover } from '@/components/calendar/DatePickerPopover'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { RefreshButton } from '@/components/calendar/RefreshButton'
import { usePrefetchCalendarMonth } from '@/hooks/useCalendarMonth'
import { toCalendarMonthKey } from '@/lib/calendarMonth'
import {
  CALENDAR_SUB_VIEWS,
  SCHOOL_SCHEDULE_SUB_VIEWS,
  getNavItemByViewMode,
} from '@/config/navigation'
import { UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface CalendarHeaderProps {
  onOpenSettings: () => void
  onOpenMobileSidebar?: () => void
}

const SUB_VIEW_LABELS: Record<string, string> = {
  monthly: '월',
  weekly: '주',
  list: '목록',
  semester: '학기',
}

const SCHOOL_SCHEDULE_SUB_LABELS: Record<string, string> = {
  school_schedule: '학사 달력',
  academic_data: '학사 시트',
}

export function CalendarHeader({ onOpenSettings, onOpenMobileSidebar }: CalendarHeaderProps) {
  const currentDate = useCalendarStore((s) => s.currentDate)
  const viewMode = useCalendarStore((s) => s.viewMode)
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const semesterYear = useCalendarStore((s) => s.semesterYear)
  const semesterTerm = useCalendarStore((s) => s.semesterTerm)
  const setCurrentDate = useCalendarStore((s) => s.setCurrentDate)
  const setSemesterYear = useCalendarStore((s) => s.setSemesterYear)
  const setSemesterTerm = useCalendarStore((s) => s.setSemesterTerm)
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const prefetchCalendarMonth = usePrefetchCalendarMonth()

  const openCommandPalette = useGlobalUIStore((s) => s.openCommandPalette)
  const isSidebarCollapsed = useGlobalUIStore((s) => s.isSidebarCollapsed)
  const toggleSidebar = useGlobalUIStore((s) => s.toggleSidebar)
  const { data: hubState } = useSyncConnections(true)

  const navItem = getNavItemByViewMode(viewMode)
  const isCalendarView = (CALENDAR_SUB_VIEWS as readonly ViewMode[]).includes(viewMode)
  const isSchoolScheduleView = (SCHOOL_SCHEDULE_SUB_VIEWS as readonly ViewMode[]).includes(viewMode)

  const headerAlert = (() => {
    const reauthConn = hubState?.connections.find((c) => c.status === 'needs_reauth')
    if (reauthConn) {
      return {
        severity: 'critical' as const,
        label:
          reauthConn.provider === 'naver_caldav'
            ? 'Naver 앱 비밀번호 재설정 필요'
            : 'Google 캘린더 재인증 필요',
        actionLabel: '해결',
      }
    }
    const pausedConn = hubState?.connections.find((c) => c.status === 'paused')
    if (pausedConn) {
      return {
        severity: 'critical' as const,
        label: `${pausedConn.provider === 'naver_caldav' ? 'Naver' : 'Google'} 동기화 일시중지`,
        actionLabel: '확인',
      }
    }
    if (hubState?.mirrorGatePending) {
      return {
        severity: 'warning' as const,
        label: '네이버 구독 중복 점검 필요',
        actionLabel: '확인',
      }
    }
    return null
  })()

  const prefetchAdjacentMonth = (delta: -1 | 1) => {
    if (viewMode !== 'monthly') return
    void prefetchCalendarMonth(toCalendarMonthKey(addMonths(currentDate, delta)))
  }

  const handlePrev = () => {
    switch (viewMode) {
      case 'semester':
        if (semesterTerm === 1) {
          setSemesterTerm(2)
          setSemesterYear(semesterYear - 1)
        } else {
          setSemesterTerm(1)
        }
        break
      case 'weekly':
        setCurrentDate(subWeeks(currentDate, 1))
        break
      case 'list':
      case 'monthly':
      default:
        setCurrentDate(subMonths(currentDate, 1))
        break
    }
  }

  const handleNext = () => {
    switch (viewMode) {
      case 'semester':
        if (semesterTerm === 2) {
          setSemesterTerm(1)
          setSemesterYear(semesterYear + 1)
        } else {
          setSemesterTerm(2)
        }
        break
      case 'weekly':
        setCurrentDate(addWeeks(currentDate, 1))
        break
      case 'list':
      case 'monthly':
      default:
        setCurrentDate(addMonths(currentDate, 1))
        break
    }
  }

  const handleToday = () => {
    if (viewMode === 'semester') {
      setSemesterYear(new Date().getFullYear())
      setSemesterTerm(new Date().getMonth() >= 2 && new Date().getMonth() <= 7 ? 1 : 2)
    } else {
      setCurrentDate(new Date())
    }
  }

  const getWeeklyTitle = (date: Date) => {
    const start = startOfWeek(date, { weekStartsOn })
    const end = endOfWeek(date, { weekStartsOn })

    if (!isSameYear(start, end)) {
      return `${format(start, 'yyyy. M.d')} ~ ${format(end, 'yyyy. M.d')}`
    }
    if (!isSameMonth(start, end)) {
      return `${format(start, 'yyyy. M.d')} ~ ${format(end, 'M.d')}`
    }
    return `${format(start, 'yyyy. M.d')} ~ ${format(end, 'd')}`
  }

  const renderHeaderTitle = () => {
    switch (viewMode) {
      case 'semester':
        return `${semesterYear}년 ${semesterTerm}학기`
      case 'weekly':
        return getWeeklyTitle(currentDate)
      case 'list':
      case 'monthly':
      default:
        return format(currentDate, 'yyyy년 M월')
    }
  }

  return (
    <header className="w-full shrink-0 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] z-20">
      <div className="flex h-[var(--ct-toolbar-height)] items-center justify-between gap-2 px-3 md:px-4">
        {/* 좌측 슬롯: 사이드바 토글 + 뷰 제목/날짜 네비게이션 */}
        <div className="flex items-center gap-1.5 md:gap-2 min-w-0 flex-1">
          {onOpenMobileSidebar && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onOpenMobileSidebar}
              className="md:hidden shrink-0"
              aria-label="메뉴 열기"
            >
              <UiIcon name="menu" size={16} />
            </Button>
          )}

          {isSidebarCollapsed && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={toggleSidebar}
                    className="hidden md:inline-flex shrink-0"
                    aria-label="사이드바 열기"
                  />
                }
              >
                <UiIcon name="panelLeft" size={15} />
              </TooltipTrigger>
              <TooltipContent shortcut="⌘\">사이드바 열기</TooltipContent>
            </Tooltip>
          )}

          {isCalendarView ? (
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <div className="flex items-center gap-0.5 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={handlePrev}
                  onPointerEnter={() => prefetchAdjacentMonth(-1)}
                  onFocus={() => prefetchAdjacentMonth(-1)}
                  aria-label="이전 기간"
                >
                  <UiIcon name="chevronLeft" size={16} />
                </Button>
                <div className="min-w-0">
                  <DatePickerPopover>{renderHeaderTitle()}</DatePickerPopover>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={handleNext}
                  onPointerEnter={() => prefetchAdjacentMonth(1)}
                  onFocus={() => prefetchAdjacentMonth(1)}
                  aria-label="다음 기간"
                >
                  <UiIcon name="chevronRight" size={16} />
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleToday}
                className="shrink-0 whitespace-nowrap"
              >
                오늘
              </Button>

              <Tabs
                value={viewMode}
                onValueChange={(value) => {
                  if (typeof value === 'string') setViewMode(value as ViewMode)
                }}
                className="hidden sm:inline-flex shrink-0"
              >
                <TabsList variant="segmented">
                  {CALENDAR_SUB_VIEWS.map((mode) => (
                    <TabsTrigger
                      key={mode}
                      value={mode}
                      onPointerEnter={() => {
                        if (mode === 'monthly') void import('@/components/calendar/MonthlyView')
                      }}
                      onFocus={() => {
                        if (mode === 'monthly') void import('@/components/calendar/MonthlyView')
                      }}
                    >
                      {SUB_VIEW_LABELS[mode]}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>

              <div className="hidden xl:flex items-center pl-2 border-l border-[var(--ct-border-hairline)] min-w-0">
                <GlobalCategoryFilter />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] text-[var(--ct-text-secondary)]">
                <UiIcon name={navItem.iconKey} size={16} />
              </span>
              <h1 className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] truncate whitespace-nowrap">
                {navItem.label}
              </h1>
              {isSchoolScheduleView && (
                <Tabs
                  value={viewMode}
                  onValueChange={(value) => {
                    if (typeof value === 'string') setViewMode(value as ViewMode)
                  }}
                  className="hidden sm:inline-flex shrink-0 ml-1"
                >
                  <TabsList variant="segmented">
                    {SCHOOL_SCHEDULE_SUB_VIEWS.map((mode) => (
                      <TabsTrigger key={mode} value={mode} className="whitespace-nowrap">
                        {SCHOOL_SCHEDULE_SUB_LABELS[mode]}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
            </div>
          )}
        </div>

        {/* 우측 슬롯: 연동 경고 칩 + 캘린더 프리셋 + ⌘K 검색 + 새로고침 + 프로필 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isCalendarView && (
            <div className="hidden sm:inline-flex items-center shrink-0">
              <CategoryPresetMenu />
            </div>
          )}

          {headerAlert && (
            <button
              type="button"
              onClick={() => setViewMode('integrations')}
              title={headerAlert.label}
              className={`hidden md:inline-flex h-8 max-w-[240px] items-center gap-1.5 rounded-[var(--ct-radius-control)] border px-2.5 text-ct-control-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                headerAlert.severity === 'critical'
                  ? 'border-[var(--ct-danger)]/25 bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] hover:opacity-90'
                  : 'border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] text-[var(--ct-warning)] hover:opacity-90'
              }`}
            >
              <UiIcon name="alert" size={14} className="shrink-0" />
              <span className="truncate">{headerAlert.label}</span>
              <span className="shrink-0 font-semibold underline underline-offset-2">
                {headerAlert.actionLabel}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="빠른 검색 (⌘K)"
            className="hidden md:inline-flex h-9 w-[204px] items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3 text-ct-control text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors whitespace-nowrap shrink-0"
          >
            <span className="flex items-center gap-2 min-w-0 truncate">
              <UiIcon name="search" size={15} className="shrink-0" />
              <span className="truncate">빠른 이동…</span>
            </span>
            <kbd className="shrink-0 rounded-[4px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-[var(--ct-text-muted)]">
              ⌘K
            </kbd>
          </button>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={openCommandPalette}
            className="md:hidden shrink-0"
            aria-label="검색"
          >
            <UiIcon name="search" size={16} />
          </Button>

          {viewMode !== 'tidy_stats' && viewMode !== 'shookshok_stats' && <RefreshButton />}

          <div className="hidden sm:flex items-center">
            <ProfileDropdown onOpenSettings={onOpenSettings} />
          </div>
        </div>
      </div>

      {/* 모바일 전용 2줄 서브뷰 바 (375px 가로 넘침 방지) */}
      {isCalendarView && (
        <div className="sm:hidden flex items-center justify-center border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-1">
          <Tabs
            value={viewMode}
            onValueChange={(value) => {
              if (typeof value === 'string') setViewMode(value as ViewMode)
            }}
            className="w-full"
          >
            <TabsList variant="segmented" className="w-full grid grid-cols-4">
              {CALENDAR_SUB_VIEWS.map((mode) => (
                <TabsTrigger key={mode} value={mode} className="text-ct-micro whitespace-nowrap">
                  {SUB_VIEW_LABELS[mode]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}
      {isSchoolScheduleView && (
        <div className="sm:hidden flex items-center justify-center border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-1">
          <Tabs
            value={viewMode}
            onValueChange={(value) => {
              if (typeof value === 'string') setViewMode(value as ViewMode)
            }}
            className="w-full"
          >
            <TabsList variant="segmented" className="w-full grid grid-cols-2">
              {SCHOOL_SCHEDULE_SUB_VIEWS.map((mode) => (
                <TabsTrigger key={mode} value={mode} className="text-ct-micro whitespace-nowrap">
                  {SCHOOL_SCHEDULE_SUB_LABELS[mode]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}

      {/* 모바일 전용 슬림 연동 경고 줄 */}
      {headerAlert && (
        <button
          type="button"
          onClick={() => setViewMode('integrations')}
          className={`md:hidden flex w-full items-center justify-between gap-2 border-t px-3 py-1.5 text-ct-control-sm font-medium text-left ${
            headerAlert.severity === 'critical'
              ? 'border-[var(--ct-danger)]/20 bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
              : 'border-[var(--ct-warning)]/20 bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <UiIcon name="alert" size={13.5} className="shrink-0" />
            <span className="truncate">{headerAlert.label}</span>
          </span>
          <span className="shrink-0 font-semibold whitespace-nowrap">{headerAlert.actionLabel} →</span>
        </button>
      )}
    </header>
  )
}
