'use client'

import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link2, Loader2, Unlink } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { toast } from 'sonner'
import { getCalendarEventDetail } from '@/app/actions/calendarMonth'
import { EmptyState, SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  useTemplateLinkedActivities,
  useUnlinkActivity,
} from '@/hooks/useInsightsQueries'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import {
  computeMonthCalendarAndWeeks,
  computeTemplateKpi,
  computeYearlyMonthlySeries,
  formatChartValue,
  formatDurationKo,
  getKstDateParts,
  getKstTodayParts,
  shiftYearMonth,
  type MonthWeekBucket,
  type TemplateLinkedActivityItem,
  type YearlyMonthlyBucket,
} from '@/lib/templateAnalytics'
import { cn } from '@/lib/utils'
import { useCalendarStore } from '@/store/useCalendarStore'
import TemplateActivityLinker from './TemplateActivityLinker'

interface TemplateAnalyticsModalProps {
  templateId: string | null
  templateTitle: string
  templateColor: string
  customUnitEnabled?: boolean
  customUnitMinutes?: number
  onClose: () => void
}

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const
const KST_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function formatKstTime(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '--:--'
  return KST_TIME_FORMATTER.format(new Date(ms))
}

function formatKstDateDisplay(iso: string): string {
  const parts = getKstDateParts(iso)
  const mm = String(parts.month).padStart(2, '0')
  const dd = String(parts.day).padStart(2, '0')
  const dow = WEEKDAY_KO[parts.dayOfWeek] ?? ''
  return `${parts.year}.${mm}.${dd} (${dow})`
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  if ([r, g, b].some(Number.isNaN)) return false
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 165
}

interface MonthlyTooltipProps {
  active?: boolean
  payload?: Array<{ payload?: YearlyMonthlyBucket }>
  customUnitEnabled: boolean
}

function MonthlyChartTooltip({
  active,
  payload,
  customUnitEnabled,
}: MonthlyTooltipProps) {
  const bucket = payload?.[0]?.payload
  if (!active || !bucket) return null
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta">
      <p className="font-semibold text-[var(--ct-text-primary)] mb-0.5">
        {bucket.year}년 {bucket.month}월
      </p>
      <p className="text-[var(--ct-text-secondary)] ct-tnum">
        {customUnitEnabled
          ? `${formatChartValue(bucket.chartValue)}차시 (${formatDurationKo(bucket.minutes)})`
          : formatDurationKo(bucket.minutes)}
      </p>
      <p className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
        수행 {bucket.count}회
      </p>
    </div>
  )
}

interface WeeklyTooltipProps {
  active?: boolean
  payload?: Array<{ payload?: MonthWeekBucket }>
  selectedMonth: number
  customUnitEnabled: boolean
}

function WeeklyChartTooltip({
  active,
  payload,
  selectedMonth,
  customUnitEnabled,
}: WeeklyTooltipProps) {
  const bucket = payload?.[0]?.payload
  if (!active || !bucket) return null
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta">
      <p className="font-semibold text-[var(--ct-text-primary)] mb-0.5">
        {selectedMonth}월 {bucket.label}{' '}
        <span className="font-normal text-[var(--ct-text-muted)] ct-tnum">
          ({bucket.rangeLabel})
        </span>
      </p>
      <p className="text-[var(--ct-text-secondary)] ct-tnum">
        {customUnitEnabled
          ? `${formatChartValue(bucket.chartValue)}차시 (${formatDurationKo(bucket.minutes)})`
          : formatDurationKo(bucket.minutes)}
      </p>
      <p className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
        수행 {bucket.count}회
      </p>
    </div>
  )
}

export function TemplateAnalyticsModal({
  templateId,
  templateTitle,
  templateColor,
  customUnitEnabled = false,
  customUnitMinutes = 60,
  onClose,
}: TemplateAnalyticsModalProps) {
  const queryClient = useQueryClient()
  const safeColor = normalizeCategoryColor(templateColor)
  const safeUnitMinutes = customUnitMinutes > 0 ? customUnitMinutes : 60
  const unitSuffix = customUnitEnabled ? '차시' : 'h'

  const today = useMemo(() => getKstTodayParts(), [])
  const [selectedYear, setSelectedYear] = useState(today.year)
  const [selectedMonth, setSelectedMonth] = useState(today.month)
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null)
  const [listScope, setListScope] = useState<'all' | 'month'>('all')
  const [hoveredWeekNumber, setHoveredWeekNumber] = useState<number | null>(null)
  const [showLinker, setShowLinker] = useState(false)
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null)

  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const isAddEventOpen = useCalendarStore((s) => s.isAddEventOpen)
  const deletingEventId = useCalendarStore((s) => s.deletingEventId)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)

  const { data: linkedActivities = [], isLoading } = useTemplateLinkedActivities(templateId)
  const { mutate: unlinkActivity, isPending: isUnlinking } = useUnlinkActivity()

  const isSubDialogOpen = isAddEventOpen || Boolean(deletingEventId) || showLinker

  const kpi = useMemo(
    () =>
      computeTemplateKpi(linkedActivities, {
        customUnitEnabled,
        customUnitMinutes: safeUnitMinutes,
        selectedYear,
        selectedMonth,
      }),
    [linkedActivities, customUnitEnabled, safeUnitMinutes, selectedYear, selectedMonth],
  )

  const monthlySeries = useMemo(
    () =>
      computeYearlyMonthlySeries(linkedActivities, selectedYear, {
        customUnitEnabled,
        customUnitMinutes: safeUnitMinutes,
      }),
    [linkedActivities, selectedYear, customUnitEnabled, safeUnitMinutes],
  )

  const monthData = useMemo(
    () =>
      computeMonthCalendarAndWeeks(linkedActivities, selectedYear, selectedMonth, {
        weekStartsOn,
        customUnitEnabled,
        customUnitMinutes: safeUnitMinutes,
        todayDateKey: today.dateKey,
      }),
    [
      linkedActivities,
      selectedYear,
      selectedMonth,
      weekStartsOn,
      customUnitEnabled,
      safeUnitMinutes,
      today.dateKey,
    ],
  )

  const monthActivitiesCount = useMemo(
    () =>
      linkedActivities.filter((act) => {
        const parts = getKstDateParts(act.startTime)
        return parts.year === selectedYear && parts.month === selectedMonth
      }).length,
    [linkedActivities, selectedYear, selectedMonth],
  )

  const filteredActivities = useMemo(() => {
    if (selectedDateKey) {
      return linkedActivities.filter(
        (act) => getKstDateParts(act.startTime).dateKey === selectedDateKey,
      )
    }
    if (listScope === 'month') {
      return linkedActivities.filter((act) => {
        const parts = getKstDateParts(act.startTime)
        return parts.year === selectedYear && parts.month === selectedMonth
      })
    }
    return linkedActivities
  }, [linkedActivities, selectedDateKey, listScope, selectedYear, selectedMonth])

  const handleSelectMonth = (year: number, month: number) => {
    setSelectedYear(year)
    setSelectedMonth(month)
    setSelectedDateKey(null)
    setHoveredWeekNumber(null)
  }

  const handleShiftMonth = (delta: number) => {
    const next = shiftYearMonth(selectedYear, selectedMonth, delta)
    handleSelectMonth(next.year, next.month)
  }

  const handleShiftYear = (delta: number) => {
    handleSelectMonth(selectedYear + delta, selectedMonth)
  }

  const handleGoToday = () => {
    handleSelectMonth(today.year, today.month)
  }

  const handleEditActivity = async (act: TemplateLinkedActivityItem) => {
    if (loadingActionId) return
    setLoadingActionId(act.id)
    try {
      const detail = await getCalendarEventDetail('activity', act.id, act.startTime)
      if (!detail) {
        toast.error('일정을 찾을 수 없습니다. 목록을 새로고침합니다.')
        if (templateId) {
          void queryClient.invalidateQueries({
            queryKey: ['templateLinkedActivities', templateId],
          })
        }
        return
      }
      openEditEvent(detail)
    } catch {
      toast.error('일정 상세 정보를 불러오지 못했습니다.')
    } finally {
      setLoadingActionId(null)
    }
  }

  const handleDeleteActivity = async (act: TemplateLinkedActivityItem) => {
    if (loadingActionId) return
    setLoadingActionId(act.id)
    try {
      const detail = await getCalendarEventDetail('activity', act.id, act.startTime)
      if (!detail) {
        toast.error('일정을 찾을 수 없습니다. 목록을 새로고침합니다.')
        if (templateId) {
          void queryClient.invalidateQueries({
            queryKey: ['templateLinkedActivities', templateId],
          })
        }
        return
      }
      openDeleteConfirm(detail.id, detail)
    } catch {
      toast.error('일정 정보를 확인하지 못했습니다.')
    } finally {
      setLoadingActionId(null)
    }
  }

  const handleUnlinkActivity = (act: TemplateLinkedActivityItem) => {
    if (!templateId || isUnlinking) return
    unlinkActivity(
      { templateId, activityId: act.id },
      {
        onSuccess: () => {
          toast.success('템플릿 연결을 해제했습니다. 캘린더 일정은 유지됩니다.')
        },
        onError: () => {
          toast.error('연결 해제에 실패했습니다.')
        },
      },
    )
  }

  const isCurrentMonth =
    selectedYear === today.year && selectedMonth === today.month
  const selectedMonthStr = `${selectedYear}.${String(selectedMonth).padStart(2, '0')}`
  const solidTextClass = isLightHex(safeColor)
    ? 'text-[#111318]'
    : 'text-[#ffffff]'

  const firstPerformedLabel = kpi.firstPerformedAt
    ? `${formatKstDateDisplay(kpi.firstPerformedAt).slice(0, 10)} ~`
    : '기록 없음'

  return (
    <>
      <Dialog
        open={Boolean(templateId)}
        modal={!isSubDialogOpen}
        onOpenChange={(open) => {
          if (!open && !isSubDialogOpen) onClose()
        }}
      >
        <DialogContent
          overlayClassName="z-[45]"
          className="z-[45] w-[calc(100%-2rem)] max-w-[1100px] sm:max-w-[1100px] h-[min(88dvh,800px)] p-0 gap-0 overflow-hidden flex flex-col bg-[var(--ct-bg-canvas)]"
        >
          {/* 모달 헤더 */}
          <DialogHeader className="px-6 py-4 pr-14 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shrink-0 flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="size-2.5 rounded-full shrink-0"
                style={{ backgroundColor: safeColor }}
              />
              <DialogTitle className="font-display text-ct-toolbar font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] truncate">
                {templateTitle}
              </DialogTitle>
              <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] whitespace-nowrap shrink-0">
                상세 통계
              </span>
              {customUnitEnabled && (
                <span className="hidden sm:inline-flex items-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2 py-0.5 text-ct-micro font-medium text-[var(--ct-text-secondary)] ct-tnum whitespace-nowrap shrink-0">
                  {safeUnitMinutes}분 = 1차시
                </span>
              )}
            </div>
            <DialogDescription className="sr-only">
              루틴 템플릿의 누적 통계, 월별·주차별 추이, 수행 캘린더 및 연결된 일정을 관리합니다.
            </DialogDescription>
          </DialogHeader>

          {isLoading ? (
            <div className="flex flex-col items-center justify-center flex-1 gap-2.5 text-[var(--ct-text-muted)]">
              <Loader2 className="size-5 animate-spin text-[var(--ct-accent)]" />
              <p className="text-ct-body font-medium">데이터를 불러오는 중…</p>
            </div>
          ) : (
            <>
              {/* 상단 통합 KPI 스트립 */}
              <div
                className={cn(
                  'grid grid-cols-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]/65 shrink-0',
                  customUnitEnabled ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
                )}
              >
                {customUnitEnabled && (
                  <div className="px-5 py-3.5 min-w-0 border-r border-b lg:border-b-0 border-[var(--ct-border-hairline)]">
                    <div className="text-ct-micro font-medium text-[var(--ct-text-muted)] truncate">
                      총 누적 차시
                    </div>
                    <div className="mt-1 flex items-baseline gap-1 ct-tnum">
                      <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                        {kpi.totalUnits}
                      </span>
                      <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        차시
                      </span>
                    </div>
                    <div className="mt-1 text-ct-micro text-[var(--ct-text-muted)] ct-tnum truncate">
                      {safeUnitMinutes}분 기준
                    </div>
                  </div>
                )}

                <div
                  className={cn(
                    'px-5 py-3.5 min-w-0 border-b lg:border-b-0 border-[var(--ct-border-hairline)]',
                    customUnitEnabled ? 'lg:border-r' : 'border-r',
                  )}
                >
                  <div className="text-ct-micro font-medium text-[var(--ct-text-muted)] truncate">
                    총 누적 시간
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 ct-tnum whitespace-nowrap">
                    {kpi.totalMinutes >= 60 ? (
                      <>
                        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                          {Math.floor(kpi.totalMinutes / 60)}
                        </span>
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          시간
                        </span>
                        {kpi.totalMinutes % 60 > 0 && (
                          <>
                            <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ml-1">
                              {kpi.totalMinutes % 60}
                            </span>
                            <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                              분
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                          {kpi.totalMinutes}
                        </span>
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          분
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 text-ct-micro text-[var(--ct-text-muted)] ct-tnum truncate">
                    {firstPerformedLabel}
                  </div>
                </div>

                <div
                  className={cn(
                    'px-5 py-3.5 min-w-0 border-[var(--ct-border-hairline)]',
                    customUnitEnabled
                      ? 'border-r'
                      : 'border-b lg:border-b-0 lg:border-r',
                  )}
                >
                  <div className="text-ct-micro font-medium text-[var(--ct-text-muted)] truncate">
                    총 수행 횟수
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 ct-tnum">
                    <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                      {kpi.totalCount}
                    </span>
                    <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                      회
                    </span>
                  </div>
                  <div className="mt-1 text-ct-micro text-[var(--ct-text-muted)] ct-tnum truncate">
                    회당 평균 {formatDurationKo(kpi.avgSessionMinutes)}
                  </div>
                </div>

                <div
                  className={cn(
                    'px-5 py-3.5 min-w-0',
                    !customUnitEnabled && 'col-span-2 lg:col-span-1',
                  )}
                >
                  <div className="text-ct-micro font-medium text-[var(--ct-text-muted)] truncate">
                    {selectedMonth}월 실적
                  </div>
                  <div className="mt-1 flex items-baseline gap-1 ct-tnum whitespace-nowrap">
                    {customUnitEnabled ? (
                      <>
                        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                          {kpi.selectedMonthUnits}
                        </span>
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          차시
                        </span>
                      </>
                    ) : kpi.selectedMonthMinutes >= 60 ? (
                      <>
                        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                          {Math.floor(kpi.selectedMonthMinutes / 60)}
                        </span>
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          시간
                        </span>
                        {kpi.selectedMonthMinutes % 60 > 0 && (
                          <>
                            <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ml-1">
                              {kpi.selectedMonthMinutes % 60}
                            </span>
                            <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                              분
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
                          {kpi.selectedMonthMinutes}
                        </span>
                        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          분
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-1 text-ct-micro text-[var(--ct-text-muted)] ct-tnum truncate">
                    {customUnitEnabled
                      ? `${formatDurationKo(kpi.selectedMonthMinutes)} · ${kpi.selectedMonthCount}회`
                      : `${kpi.selectedMonthCount}회 수행`}
                  </div>
                </div>
              </div>

              {/* 메인 2단 워크스페이스 */}
              <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
                {/* 좌측 분석 컬럼 */}
                <div className="lg:w-[62%] lg:min-h-0 lg:overflow-y-auto p-4 sm:p-5 space-y-4 bg-[var(--ct-bg-well)]/35">
                  {/* 월별 누적 차시/시간 */}
                  <SurfacePanel className="overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--ct-border-hairline)]">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <h3 className="text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                          {customUnitEnabled ? '월별 누적 차시' : '월별 누적 시간'}
                        </h3>
                        <span className="hidden sm:inline text-ct-micro text-[var(--ct-text-muted)] truncate">
                          막대를 눌러 월 선택
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="이전 연도"
                          onClick={() => handleShiftYear(-1)}
                        >
                          <UiIcon name="chevronLeft" size={14} />
                        </Button>
                        <span className="px-1.5 text-ct-control-sm font-semibold text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                          {selectedYear}년
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="다음 연도"
                          onClick={() => handleShiftYear(1)}
                        >
                          <UiIcon name="chevronRight" size={14} />
                        </Button>
                      </div>
                    </div>

                    <div className="px-3 pt-3 pb-2 h-[190px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={monthlySeries}
                          margin={{ top: 8, right: 6, left: -20, bottom: 0 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            strokeDasharray="3 3"
                            stroke="var(--ct-border-hairline)"
                          />
                          <XAxis
                            dataKey="label"
                            tick={{
                              fontSize: 12,
                              fill: 'var(--ct-text-muted)',
                              fontWeight: 600,
                            }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={!customUnitEnabled}
                            tick={{ fontSize: 12, fill: 'var(--ct-text-muted)' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <RechartsTooltip
                            cursor={{ fill: 'var(--ct-bg-hover)' }}
                            content={
                              <MonthlyChartTooltip
                                customUnitEnabled={customUnitEnabled}
                              />
                            }
                          />
                          <Bar
                            dataKey="chartValue"
                            radius={[5, 5, 0, 0]}
                            maxBarSize={26}
                            className="cursor-pointer"
                            onClick={(_data, index) => {
                              if (typeof index === 'number' && index >= 0 && index < 12) {
                                handleSelectMonth(selectedYear, index + 1)
                              }
                            }}
                          >
                            {monthlySeries.map((entry) => (
                              <Cell
                                key={entry.monthKey}
                                fill={safeColor}
                                fillOpacity={entry.month === selectedMonth ? 1 : 0.28}
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </SurfacePanel>

                  {/* 선택 월 상세: 주간 추이 & 수행 캘린더 (연동) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* 주간 추이 */}
                    <SurfacePanel className="overflow-hidden flex flex-col">
                      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--ct-border-hairline)]">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <h3 className="text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                            {selectedMonth}월 주간 추이
                          </h3>
                          {monthData.hasMonthData && (
                            <span className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum truncate">
                              평균 {formatChartValue(monthData.weeklyAverage)}
                              {unitSuffix}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="이전 월 (주간 추이)"
                            onClick={() => handleShiftMonth(-1)}
                          >
                            <UiIcon name="chevronLeft" size={14} />
                          </Button>
                          <span className="px-1 text-ct-micro font-semibold text-[var(--ct-text-secondary)] ct-tnum whitespace-nowrap">
                            {selectedMonthStr}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="다음 월 (주간 추이)"
                            onClick={() => handleShiftMonth(1)}
                          >
                            <UiIcon name="chevronRight" size={14} />
                          </Button>
                        </div>
                      </div>

                      <div className="px-3 pt-3 pb-2.5 h-[228px] flex-1">
                        {!monthData.hasMonthData ? (
                          <div className="h-full flex items-center justify-center text-ct-meta text-[var(--ct-text-muted)]">
                            {selectedMonth}월 수행 기록이 없습니다
                          </div>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={monthData.weeks}
                              margin={{ top: 20, right: 6, left: -22, bottom: 0 }}
                              onMouseMove={(state) => {
                                const idx =
                                  typeof state?.activeTooltipIndex === 'number'
                                    ? state.activeTooltipIndex
                                    : -1
                                setHoveredWeekNumber(
                                  idx >= 0
                                    ? (monthData.weeks[idx]?.weekNumber ?? null)
                                    : null,
                                )
                              }}
                              onMouseLeave={() => setHoveredWeekNumber(null)}
                            >
                              <CartesianGrid
                                vertical={false}
                                strokeDasharray="3 3"
                                stroke="var(--ct-border-hairline)"
                              />
                              <XAxis
                                dataKey="label"
                                tick={{
                                  fontSize: 12,
                                  fill: 'var(--ct-text-muted)',
                                  fontWeight: 600,
                                }}
                                axisLine={false}
                                tickLine={false}
                              />
                              <YAxis
                                allowDecimals={!customUnitEnabled}
                                tick={{ fontSize: 12, fill: 'var(--ct-text-muted)' }}
                                axisLine={false}
                                tickLine={false}
                              />
                              {monthData.weeklyAverage > 0 && (
                                <ReferenceLine
                                  y={monthData.weeklyAverage}
                                  stroke="var(--ct-text-muted)"
                                  strokeDasharray="4 4"
                                  strokeOpacity={0.6}
                                />
                              )}
                              <RechartsTooltip
                                cursor={{ fill: 'var(--ct-bg-hover)' }}
                                content={
                                  <WeeklyChartTooltip
                                    selectedMonth={selectedMonth}
                                    customUnitEnabled={customUnitEnabled}
                                  />
                                }
                              />
                              <Bar
                                dataKey="chartValue"
                                fill={safeColor}
                                radius={[5, 5, 0, 0]}
                                maxBarSize={32}
                              >
                                <LabelList
                                  dataKey="chartValue"
                                  position="top"
                                  formatter={(v) => {
                                    const num = Number(v)
                                    return Number.isFinite(num) && num > 0
                                      ? formatChartValue(num)
                                      : ''
                                  }}
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    fill: 'var(--ct-text-secondary)',
                                  }}
                                />
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </SurfacePanel>

                    {/* 수행 캘린더 */}
                    <SurfacePanel className="overflow-hidden flex flex-col">
                      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--ct-border-hairline)]">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <h3 className="text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                            {selectedMonth}월 수행 캘린더
                          </h3>
                          <span className="text-ct-micro font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                            {monthData.performedDayCount}일
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {!isCurrentMonth && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={handleGoToday}
                              className="h-6 px-1.5 text-ct-micro text-[var(--ct-accent)]"
                            >
                              오늘
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="이전 월 (수행 캘린더)"
                            onClick={() => handleShiftMonth(-1)}
                          >
                            <UiIcon name="chevronLeft" size={14} />
                          </Button>
                          <span className="px-1 text-ct-micro font-semibold text-[var(--ct-text-secondary)] ct-tnum whitespace-nowrap">
                            {selectedMonthStr}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="다음 월 (수행 캘린더)"
                            onClick={() => handleShiftMonth(1)}
                          >
                            <UiIcon name="chevronRight" size={14} />
                          </Button>
                        </div>
                      </div>

                      <TooltipProvider delay={150}>
                        <div className="p-3.5 flex-1 flex flex-col justify-center">
                          <div className="grid grid-cols-7 gap-1 mb-1.5">
                            {monthData.weekdayHeaders.map((header) => (
                              <div
                                key={header}
                                className="text-center text-ct-micro font-semibold text-[var(--ct-text-muted)]"
                              >
                                {header}
                              </div>
                            ))}
                          </div>

                          <div className="grid grid-cols-7 gap-1">
                            {Array.from({ length: monthData.leadingEmpty }).map((_, idx) => (
                              <div key={`empty-${idx}`} className="h-8" />
                            ))}

                            {monthData.days.map((cell) => {
                              const isSelected = selectedDateKey === cell.dateKey
                              const isHoveredWeek =
                                hoveredWeekNumber !== null &&
                                hoveredWeekNumber === cell.weekNumber

                              const cellStyle =
                                cell.performed && cell.intensity === 3
                                  ? { backgroundColor: safeColor }
                                  : cell.performed && cell.intensity === 2
                                    ? {
                                        backgroundColor: `color-mix(in srgb, ${safeColor} 38%, var(--ct-bg-canvas))`,
                                      }
                                    : cell.performed
                                      ? {
                                          backgroundColor: `color-mix(in srgb, ${safeColor} 18%, var(--ct-bg-canvas))`,
                                        }
                                      : undefined

                              const dayButton = (
                                <button
                                  key={cell.dateKey}
                                  type="button"
                                  disabled={!cell.performed}
                                  onClick={() => {
                                    if (!cell.performed) return
                                    setSelectedDateKey((prev) =>
                                      prev === cell.dateKey ? null : cell.dateKey,
                                    )
                                  }}
                                  aria-label={
                                    cell.performed
                                      ? `${selectedMonth}월 ${cell.day}일 ${formatDurationKo(cell.minutes)} (${cell.count}회)`
                                      : `${selectedMonth}월 ${cell.day}일`
                                  }
                                  aria-pressed={isSelected}
                                  style={cellStyle}
                                  className={cn(
                                    'h-8 rounded-[var(--ct-radius-control)] flex items-center justify-center text-ct-micro font-semibold ct-tnum border transition-colors outline-none',
                                    cell.performed
                                      ? cn(
                                          'cursor-pointer border-transparent hover:brightness-95',
                                          cell.intensity === 3
                                            ? solidTextClass
                                            : 'text-[var(--ct-text-primary)]',
                                        )
                                      : cell.isFuture
                                        ? 'cursor-default border-transparent text-[var(--ct-text-muted)] opacity-45'
                                        : 'cursor-default border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]/70 text-[var(--ct-text-muted)]',
                                    cell.isToday &&
                                      !isSelected &&
                                      'border-[var(--ct-accent)] ring-1 ring-[var(--ct-accent)]/40',
                                    isHoveredWeek &&
                                      !isSelected &&
                                      'ring-1 ring-[var(--ct-border-strong)]',
                                    isSelected &&
                                      'ring-2 ring-[var(--ct-text-primary)] ring-offset-1 ring-offset-[var(--ct-bg-canvas)]',
                                  )}
                                >
                                  {cell.day}
                                </button>
                              )

                              if (!cell.performed) return dayButton

                              return (
                                <Tooltip key={cell.dateKey}>
                                  <TooltipTrigger render={dayButton} />
                                  <TooltipContent>
                                    {selectedMonth}월 {cell.day}일 ·{' '}
                                    {formatDurationKo(cell.minutes)}
                                    {customUnitEnabled
                                      ? ` · ${cell.units}차시`
                                      : ''}{' '}
                                    ({cell.count}회)
                                  </TooltipContent>
                                </Tooltip>
                              )
                            })}
                          </div>
                        </div>
                      </TooltipProvider>
                    </SurfacePanel>
                  </div>
                </div>

                {/* 우측 연결된 일정 관리 패널 */}
                <div className="lg:w-[38%] flex flex-col min-h-[340px] lg:min-h-0 border-t lg:border-t-0 lg:border-l border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]">
                  {/* 패널 헤더 */}
                  <div className="px-4 py-3 border-b border-[var(--ct-border-hairline)] flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                        연결된 일정
                      </h3>
                      <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                        {filteredActivities.length}건
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setShowLinker(true)}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Link2 size={12} />
                      <span>일정 연결</span>
                    </Button>
                  </div>

                  {/* 필터 바 */}
                  <div className="px-4 py-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]/50 flex items-center justify-between gap-2 shrink-0">
                    <div className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-subtle)] p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDateKey(null)
                          setListScope('all')
                        }}
                        className={cn(
                          'px-2.5 py-1 rounded-[5px] text-ct-micro font-semibold transition-colors ct-tnum cursor-pointer',
                          !selectedDateKey && listScope === 'all'
                            ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                            : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                        )}
                      >
                        전체 ({linkedActivities.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDateKey(null)
                          setListScope('month')
                        }}
                        className={cn(
                          'px-2.5 py-1 rounded-[5px] text-ct-micro font-semibold transition-colors ct-tnum cursor-pointer',
                          !selectedDateKey && listScope === 'month'
                            ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                            : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                        )}
                      >
                        {selectedMonth}월 ({monthActivitiesCount})
                      </button>
                    </div>

                    {selectedDateKey && (
                      <button
                        type="button"
                        onClick={() => setSelectedDateKey(null)}
                        className="inline-flex items-center gap-1 rounded-[var(--ct-radius-pill)] border border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] px-2 py-0.5 text-ct-micro font-semibold text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] ct-tnum cursor-pointer"
                      >
                        <span>
                          {Number(selectedDateKey.slice(5, 7))}.
                          {Number(selectedDateKey.slice(8, 10))}
                        </span>
                        <UiIcon name="close" size={11} />
                      </button>
                    )}
                  </div>

                  {/* 일정 리스트 (독립 스크롤) */}
                  <div className="flex-1 min-h-0 overflow-y-auto">
                    {filteredActivities.length === 0 ? (
                      <div className="h-full flex items-center justify-center p-6">
                        <EmptyState
                          icon="calendar"
                          compact
                          title={
                            selectedDateKey
                              ? '선택한 날짜에 일정이 없습니다'
                              : listScope === 'month'
                                ? `${selectedMonth}월에 연결된 일정이 없습니다`
                                : '연결된 일정이 없습니다'
                          }
                          description={
                            linkedActivities.length === 0
                              ? '우측 상단 일정 연결 버튼으로 기존 일정을 추가할 수 있습니다.'
                              : '필터를 변경하거나 다른 날짜를 선택해 보세요.'
                          }
                        />
                      </div>
                    ) : (
                      <ul className="divide-y divide-[var(--ct-border-hairline)]">
                        {filteredActivities.map((act) => {
                          const isBusy = loadingActionId === act.id
                          const units = customUnitEnabled
                            ? Math.floor(Math.max(0, act.durationMinutes) / safeUnitMinutes)
                            : 0
                          return (
                            <li
                              key={act.id}
                              className="group flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--ct-bg-hover)] transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                                    {act.title}
                                  </span>
                                  {act.isRecurring && (
                                    <span className="text-[11px] font-medium text-[var(--ct-text-muted)] shrink-0">
                                      반복
                                    </span>
                                  )}
                                  {act.linkType === 'manual' && (
                                    <span className="rounded-[4px] bg-[var(--ct-bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ct-text-secondary)] shrink-0">
                                      수동 연결
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 text-ct-meta text-[var(--ct-text-muted)] ct-tnum truncate">
                                  {formatKstDateDisplay(act.startTime)} ·{' '}
                                  {act.isAllDay
                                    ? '종일'
                                    : `${formatKstTime(act.startTime)}–${formatKstTime(act.endTime)}`}{' '}
                                  · {formatDurationKo(act.durationMinutes)}
                                  {customUnitEnabled && units > 0 ? ` · ${units}차시` : ''}
                                </div>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={isBusy}
                                  aria-label={`${act.title} 수정`}
                                  title="일정 수정"
                                  onClick={() => void handleEditActivity(act)}
                                  className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                                >
                                  {isBusy ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <UiIcon name="edit" size={13.5} />
                                  )}
                                </Button>

                                {act.linkType === 'manual' && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    disabled={isUnlinking || isBusy}
                                    aria-label={`${act.title} 연결 해제`}
                                    title="통계 연결만 해제 (캘린더 일정 유지)"
                                    onClick={() => handleUnlinkActivity(act)}
                                    className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                                  >
                                    <Unlink size={13.5} />
                                  </Button>
                                )}

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={isBusy}
                                  aria-label={`${act.title} 삭제`}
                                  title="캘린더 일정 삭제"
                                  onClick={() => void handleDeleteActivity(act)}
                                  className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                                >
                                  <UiIcon name="trash" size={13.5} />
                                </Button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {templateId && (
        <TemplateActivityLinker
          isOpen={showLinker}
          onClose={() => setShowLinker(false)}
          templateId={templateId}
          templateTitle={templateTitle}
        />
      )}
    </>
  )
}
