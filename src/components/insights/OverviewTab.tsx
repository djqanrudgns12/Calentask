'use client'

import { useState, useMemo, useDeferredValue } from 'react'
import dynamic from 'next/dynamic'
import { Flame } from 'lucide-react'
import { RadarChart, Radar, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts'
import { useOverviewDashboard } from '@/hooks/useInsightsQueries'
import { useCategories } from '@/hooks/useCalendarQueries'
import { useInsightsFilterStore } from '@/store/useInsightsFilterStore'
import { useSharedPeriodStore, getDatesForPreset } from '@/store/useSharedPeriodStore'
import type { Activity } from '@/app/actions/calendar'
import { MetricCard, PanelHeader, SurfacePanel, SurfaceWell, UiIcon } from '@/components/system'
import WeeklySummaryCard, { type WeeklyChartPoint } from './WeeklySummaryCard'
import ActivityBreakdownGrid, { type BreakdownEntry } from './ActivityBreakdownGrid'
import QuickAddCarousel from './QuickAddCarousel'
import DashboardFilterBar from './DashboardFilterBar'
import SharedPeriodDropdown from './SharedPeriodDropdown'
import SmartInsightComment from './SmartInsightComment'
import ActivityHeatmap from './ActivityHeatmap'
import ActivityPunchCard from './ActivityPunchCard'
import AnnualGoalWidget from './AnnualGoalWidget'
import DDayWidget from './DDayWidget'

const SubjectDetailSheet = dynamic(() => import('./SubjectDetailSheet'), { ssr: false })

export default function OverviewTab() {
  const activityType = useInsightsFilterStore((state) => state.activityType)
  const selectedCategoryIds = useInsightsFilterStore((state) => state.selectedCategoryIds)

  const { preset, customRange } = useSharedPeriodStore()
  const dates = getDatesForPreset(preset, customRange)
  const { startDate: startDateIso, endDate: endDateIso, prevLabel } = dates

  const { data: categoriesData = [] } = useCategories()
  const {
    data: dashboard,
    isLoading: isLoadingInsights,
    error,
    isFetching,
    isPlaceholderData,
  } = useOverviewDashboard(dates, preset)
  const templates = dashboard?.templates ?? []
  const kpi = dashboard?.kpi
  const isLoadingKPI = isLoadingInsights

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null)

  const insightsData = dashboard?.insights
  const prevInsightsData = dashboard?.previousInsights

  const deferredInsightsData = useDeferredValue(insightsData)
  const deferredPrevInsightsData = useDeferredValue(prevInsightsData)
  const deferredActivityType = useDeferredValue(activityType)
  const deferredSelectedCategoryIds = useDeferredValue(selectedCategoryIds)

  const rawActivities = useMemo(
    () => (deferredInsightsData?.rawData || []) as Activity[],
    [deferredInsightsData?.rawData],
  )
  const prevRawActivities = useMemo(
    () => (deferredPrevInsightsData?.rawData || []) as Activity[],
    [deferredPrevInsightsData?.rawData],
  )

  const processedData = useMemo(() => {
    if (!deferredInsightsData) {
      return {
        summary: { totalHours: 0, totalCount: 0 },
        breakdown: {} as Record<string, BreakdownEntry>,
        weeklyData: [] as WeeklyChartPoint[],
      }
    }

    if (deferredActivityType === 'ALL' && deferredSelectedCategoryIds.length === 0) {
      return {
        summary: deferredInsightsData.summary,
        breakdown: deferredInsightsData.breakdown as Record<string, BreakdownEntry>,
        weeklyData: deferredInsightsData.weeklyData as WeeklyChartPoint[],
      }
    }

    let filtered = rawActivities
    if (deferredActivityType !== 'ALL') {
      filtered = filtered.filter((a) => a.type === deferredActivityType)
    }
    if (deferredSelectedCategoryIds.length > 0) {
      filtered = filtered.filter((a) =>
        a.categories?.some((c) => deferredSelectedCategoryIds.includes(c.id)),
      )
    }

    const breakdown: Record<string, BreakdownEntry> = {}
    const days = ['월', '화', '수', '목', '금', '토', '일']
    const weeklyData: WeeklyChartPoint[] = days.map((day) => ({
      day,
      hours: 0,
      activities: [],
    }))
    let totalMinutes = 0

    filtered.forEach((act) => {
      const start = new Date(act.start_time)
      const end = new Date(act.end_time)
      const mins = (end.getTime() - start.getTime()) / 60000
      totalMinutes += mins

      const dayOfWeek = start.getDay()
      const idx = dayOfWeek === 0 ? 6 : dayOfWeek - 1
      if (idx >= 0 && idx <= 6) {
        weeklyData[idx].hours += Number((mins / 60).toFixed(1))
        weeklyData[idx].activities.push(act)
      }

      if (act.categories && act.categories.length > 0) {
        const cat = act.categories[0]
        if (!breakdown[cat.id]) {
          breakdown[cat.id] = {
            name: cat.name,
            hex_color: cat.hex_color,
            minutes: 0,
            count: 0,
          }
        }
        breakdown[cat.id].minutes += mins
        breakdown[cat.id].count++
      } else {
        if (!breakdown['unclassified']) {
          breakdown['unclassified'] = {
            name: '미분류',
            hex_color: '#7e8594',
            minutes: 0,
            count: 0,
          }
        }
        breakdown['unclassified'].minutes += mins
        breakdown['unclassified'].count++
      }
    })

    return {
      summary: {
        totalHours: Number((totalMinutes / 60).toFixed(1)),
        totalCount: filtered.length,
      },
      breakdown,
      weeklyData,
    }
  }, [
    deferredInsightsData,
    deferredActivityType,
    deferredSelectedCategoryIds,
    rawActivities,
  ])

  const prevProcessedData = useMemo(() => {
    if (!deferredPrevInsightsData) return null
    return deferredPrevInsightsData.summary
  }, [deferredPrevInsightsData])

  const radarData = useMemo(() => {
    if (!kpi) return []
    const maxHours = Math.max(kpi.currentWeekHours, kpi.prevWeekHours, 10)
    const maxDone = Math.max(kpi.currentWeekDone, kpi.prevWeekDone, 5)
    const maxSession = Math.max(kpi.avgSessionMins, 60)
    const maxStreak = Math.max(kpi.currentStreak, kpi.maxStreak, 7)
    const totalCats = Math.max(kpi.totalCategoryCount, 1)

    return [
      {
        axis: '투입량',
        current: (kpi.currentWeekHours / maxHours) * 100,
        prev: (kpi.prevWeekHours / maxHours) * 100,
      },
      {
        axis: '실행력',
        current: (kpi.currentWeekDone / maxDone) * 100,
        prev: (kpi.prevWeekDone / maxDone) * 100,
      },
      {
        axis: '집중도',
        current: Math.min((kpi.avgSessionMins / maxSession) * 100, 100),
        prev: 50,
      },
      {
        axis: '꾸준함',
        current: (kpi.currentStreak / maxStreak) * 100,
        prev: 50,
      },
      {
        axis: '다양성',
        current: (kpi.activeCategoryCount / totalCats) * 100,
        prev: 50,
      },
    ]
  }, [kpi])

  const getChange = (current: number, prev: number) => {
    if (prev === 0) return current > 0 ? 100 : 0
    return Math.round(((current - prev) / prev) * 100)
  }

  if (error && !dashboard) {
    return (
      <SurfaceWell
        role="alert"
        className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] p-4 text-ct-body font-medium text-[var(--ct-danger)]"
      >
        인사이트를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
      </SurfaceWell>
    )
  }

  const getDeltaSub = (current: number, prev: number) => {
    const ch = getChange(current, prev)
    if (ch === 0) return { text: `${prevLabel} 대비 변동 없음`, tone: 'neutral' as const }
    return {
      text: `${ch > 0 ? '+' : '-'}${Math.abs(ch)}% vs ${prevLabel}`,
      tone: ch > 0 ? ('success' as const) : ('danger' as const),
    }
  }

  return (
    <div className="space-y-4" aria-busy={isFetching}>
      {error && (
        <SurfaceWell
          role="alert"
          className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] px-3.5 py-2.5 text-ct-meta font-medium text-[var(--ct-danger)]"
        >
          인사이트를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
        </SurfaceWell>
      )}
      {isPlaceholderData && (
        <SurfaceWell
          role="status"
          className="px-3.5 py-2 text-ct-meta font-medium text-[var(--ct-text-secondary)]"
        >
          이전 기간 데이터를 표시하며 선택한 기간을 불러오는 중입니다.
        </SurfaceWell>
      )}

      {/* 필터 & 기간 바 */}
      <SurfacePanel className="p-3 flex flex-wrap items-center justify-between gap-2.5">
        <DashboardFilterBar categories={categoriesData} />
        <SharedPeriodDropdown />
      </SurfacePanel>

      {/* Hero KPI Strip */}
      {kpi && !isLoadingKPI && (
        <section
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
          aria-label="종합 현황 주요 지표"
        >
          {(() => {
            const delta = getDeltaSub(kpi.currentWeekHours, kpi.prevWeekHours)
            return (
              <MetricCard
                label="투입 시간"
                value={
                  <span>
                    {kpi.currentWeekHours}
                    <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                      h
                    </span>
                  </span>
                }
                sub={delta.text}
                subTone={delta.tone}
                rightSlot={
                  <UiIcon name="clock" size={15} className="text-[var(--ct-text-muted)]" />
                }
              />
            )
          })()}

          {(() => {
            const delta = getDeltaSub(kpi.currentWeekDone, kpi.prevWeekDone)
            return (
              <MetricCard
                label="완료한 할 일"
                value={
                  <span>
                    {kpi.currentWeekDone}
                    <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                      건
                    </span>
                  </span>
                }
                sub={delta.text}
                subTone={delta.tone}
                rightSlot={
                  <UiIcon
                    name="checkCircle"
                    size={15}
                    className="text-[var(--ct-text-muted)]"
                  />
                }
              />
            )
          })()}

          {(() => {
            const delta = getDeltaSub(kpi.currentWeekNotes, kpi.prevWeekNotes)
            return (
              <MetricCard
                label="아카이브 메모"
                value={
                  <span>
                    {kpi.currentWeekNotes}
                    <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                      건
                    </span>
                  </span>
                }
                sub={delta.text}
                subTone={delta.tone}
                rightSlot={
                  <UiIcon name="fileText" size={15} className="text-[var(--ct-text-muted)]" />
                }
              />
            )
          })()}

          <MetricCard
            label="연속 기록일"
            value={
              <span>
                {kpi.currentStreak}
                <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                  일
                </span>
              </span>
            }
            sub={`최고 ${kpi.maxStreak}일`}
            subTone="neutral"
            rightSlot={<Flame size={15} className="text-[var(--ct-warning)]" />}
          />
        </section>
      )}

      {isLoadingInsights ? (
        <div className="flex flex-col gap-4 animate-pulse">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-8 h-[120px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
            <div className="lg:col-span-4 h-[120px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          </div>
          <div className="h-[280px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)] w-full" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="col-span-1 lg:col-span-8 min-w-0">
            <SmartInsightComment
              activities={rawActivities}
              prevActivities={prevRawActivities}
            />
          </div>
          <div className="col-span-1 lg:col-span-4 min-w-0">
            {preset === 'custom' &&
            customRange.start &&
            customRange.start === customRange.end ? (
              <DDayWidget />
            ) : (
              <AnnualGoalWidget progressData={dashboard?.annualGoal} />
            )}
          </div>

          <div className="col-span-1 lg:col-span-7 min-w-0">
            <WeeklySummaryCard
              totalHours={processedData.summary.totalHours}
              totalCount={processedData.summary.totalCount}
              prevTotalHours={prevProcessedData?.totalHours}
              prevTotalCount={prevProcessedData?.totalCount}
              chartData={processedData.weeklyData}
              preset={preset}
            />
          </div>
          <div className="col-span-1 lg:col-span-5 min-w-0">
            <ActivityBreakdownGrid
              breakdown={processedData.breakdown}
              onSelectSubject={(id) => setSelectedSubjectId(id)}
            />
          </div>

          {radarData.length > 0 && (
            <div className="col-span-1 lg:col-span-12 min-w-0">
              <SurfacePanel className="overflow-hidden">
                <PanelHeader
                  icon="sliders"
                  title="생산성 균형 레이더"
                  meta="이번 주(실선) vs 전주(점선)"
                />
                <div className="p-4 h-[260px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={radarData} cx="50%" cy="50%" outerRadius="70%">
                      <PolarGrid stroke="var(--ct-border-hairline)" />
                      <PolarAngleAxis
                        dataKey="axis"
                        tick={{
                          fontSize: 13,
                          fill: 'var(--ct-text-secondary)',
                          fontWeight: 600,
                        }}
                      />
                      <Radar
                        name="이번 주"
                        dataKey="current"
                        stroke="var(--ct-accent)"
                        fill="var(--ct-accent)"
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                      <Radar
                        name="전주"
                        dataKey="prev"
                        stroke="var(--ct-text-muted)"
                        fill="transparent"
                        strokeWidth={1.5}
                        strokeDasharray="5 5"
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                </div>
              </SurfacePanel>
            </div>
          )}

          <div className="col-span-1 lg:col-span-6 min-w-0">
            <ActivityHeatmap activities={rawActivities} />
          </div>
          <div className="col-span-1 lg:col-span-6 min-w-0">
            <ActivityPunchCard activities={rawActivities} />
          </div>
        </div>
      )}

      <QuickAddCarousel templates={templates} />

      {selectedSubjectId && (
        <SubjectDetailSheet
          subjectId={selectedSubjectId}
          onClose={() => setSelectedSubjectId(null)}
          startDate={startDateIso}
          endDate={endDateIso}
          breakdownInfo={
            selectedSubjectId && processedData.breakdown[selectedSubjectId]
              ? processedData.breakdown[selectedSubjectId]
              : null
          }
        />
      )}
    </div>
  )
}
