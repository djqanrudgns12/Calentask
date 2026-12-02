'use client'

import { useState, useMemo, useDeferredValue } from 'react'
import dynamic from 'next/dynamic'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { useInsightsData } from '@/hooks/useInsightsQueries'
import { useCategories } from '@/hooks/useCalendarQueries'
import { useInsightsFilterStore } from '@/store/useInsightsFilterStore'
import { useSharedPeriodStore, getDatesForPreset } from '@/store/useSharedPeriodStore'
import type { Activity } from '@/app/actions/calendar'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import {
  EmptyState,
  HairlineRow,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import {
  Tooltip as UiTooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import DashboardFilterBar from './DashboardFilterBar'
import SharedPeriodDropdown from './SharedPeriodDropdown'

const SubjectDetailSheet = dynamic(() => import('./SubjectDetailSheet'), { ssr: false })

interface DonutItem {
  id: string
  name: string
  value: number
  hours: number
  color: string
  percentage: number
}

interface PieTooltipProps {
  active?: boolean
  payload?: Array<{ payload: DonutItem }>
}

const PieTooltip = ({ active, payload }: PieTooltipProps) => {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta">
      <div className="flex items-center gap-2">
        <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
        <span className="font-semibold text-[var(--ct-text-primary)]">{d.name}</span>
        <span className="font-medium text-[var(--ct-text-muted)] ct-tnum">
          {d.hours.toFixed(1)}h ({d.percentage}%)
        </span>
      </div>
    </div>
  )
}

export default function TimeAnalysisTab() {
  const activityType = useInsightsFilterStore((state) => state.activityType)
  const selectedCategoryIds = useInsightsFilterStore((state) => state.selectedCategoryIds)

  const { preset, customRange } = useSharedPeriodStore()
  const { startDate: startDateIso, endDate: endDateIso } = getDatesForPreset(
    preset,
    customRange,
  )

  const { data: categoriesData = [] } = useCategories()
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null)

  const { data: insightsData, isLoading, error } = useInsightsData(startDateIso, endDateIso)

  const deferredInsightsData = useDeferredValue(insightsData)
  const deferredActivityType = useDeferredValue(activityType)
  const deferredSelectedCategoryIds = useDeferredValue(selectedCategoryIds)

  const rawActivities = useMemo(
    () => (deferredInsightsData?.rawData || []) as Activity[],
    [deferredInsightsData?.rawData],
  )

  const categoryBreakdown = useMemo(() => {
    if (!deferredInsightsData) return { items: [], totalMinutes: 0 }
    const map: Record<
      string,
      { name: string; color: string; minutes: number; count: number }
    > = {}

    rawActivities.forEach((act) => {
      if (deferredActivityType !== 'ALL' && act.type !== deferredActivityType) return
      if (deferredSelectedCategoryIds.length > 0) {
        if (!act.categories?.some((c) => deferredSelectedCategoryIds.includes(c.id))) return
      }
      const mins =
        (new Date(act.end_time).getTime() - new Date(act.start_time).getTime()) / 60000
      const cat = act.categories?.[0]
      const key = cat?.id || 'unclassified'
      if (!map[key]) {
        map[key] = {
          name: cat?.name || '미분류',
          color: normalizeCategoryColor(cat?.hex_color || '#7e8594'),
          minutes: 0,
          count: 0,
        }
      }
      map[key].minutes += mins
      map[key].count++
    })

    const items = Object.entries(map)
      .map(([id, d]) => ({ id, ...d }))
      .sort((a, b) => b.minutes - a.minutes)
    const totalMinutes = items.reduce((s, i) => s + i.minutes, 0)
    return { items, totalMinutes }
  }, [
    deferredInsightsData,
    rawActivities,
    deferredActivityType,
    deferredSelectedCategoryIds,
  ])

  const donutData: DonutItem[] = useMemo(() => {
    return categoryBreakdown.items.map((item) => ({
      id: item.id,
      name: item.name,
      value: item.minutes,
      hours: Number((item.minutes / 60).toFixed(1)),
      color: item.color,
      percentage:
        categoryBreakdown.totalMinutes > 0
          ? Math.round((item.minutes / categoryBreakdown.totalMinutes) * 100)
          : 0,
    }))
  }, [categoryBreakdown])

  if (error && !insightsData) {
    return (
      <SurfaceWell
        role="alert"
        className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] p-4 text-ct-body font-medium text-[var(--ct-danger)]"
      >
        시간 분석 데이터를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
      </SurfaceWell>
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-12 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
        <div className="h-[280px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
        <div className="h-[180px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
      </div>
    )
  }

  const selectedDetailItem = selectedSubjectId
    ? categoryBreakdown.items.find((i) => i.id === selectedSubjectId)
    : null

  return (
    <div className="space-y-4">
      <SurfacePanel className="p-3 flex flex-wrap items-center justify-between gap-2.5">
        <DashboardFilterBar categories={categoriesData} />
        <SharedPeriodDropdown />
      </SurfacePanel>

      {donutData.length > 0 && (
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="grid"
            title="카테고리 점유율"
            meta={
              <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                총 {(categoryBreakdown.totalMinutes / 60).toFixed(1)}시간
              </Badge>
            }
          />

          <div className="p-4 space-y-5">
            <TooltipProvider delay={100}>
              <div className="flex h-3.5 rounded-[var(--ct-radius-pill)] overflow-hidden bg-[var(--ct-bg-subtle)] gap-px">
                {donutData.map((d) => (
                  <UiTooltip key={d.id}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          onClick={() => setSelectedSubjectId(d.id)}
                          aria-label={`${d.name} ${d.hours}시간 (${d.percentage}%)`}
                          className="h-full transition-opacity hover:opacity-85 cursor-pointer outline-none"
                          style={{
                            width: `${Math.max(d.percentage, 2)}%`,
                            backgroundColor: d.color,
                          }}
                        />
                      }
                    />
                    <TooltipContent>
                      {d.name} · {d.hours}h ({d.percentage}%)
                    </TooltipContent>
                  </UiTooltip>
                ))}
              </div>
            </TooltipProvider>

            <div className="flex flex-col md:flex-row items-center gap-6">
              <div className="relative size-[160px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={70}
                      paddingAngle={2}
                      dataKey="value"
                      stroke="none"
                    >
                      {donutData.map((d) => (
                        <Cell key={d.id} fill={d.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<PieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">합계</span>
                  <span className="font-display text-ct-panel font-bold text-[var(--ct-text-primary)] ct-tnum">
                    {Math.round(categoryBreakdown.totalMinutes / 60)}h
                  </span>
                </div>
              </div>

              <div className="w-full flex-1 min-w-0">
                {donutData.slice(0, 6).map((d) => (
                  <HairlineRow key={d.id} className="py-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedSubjectId(d.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-[var(--ct-radius-control)] px-2 py-1 text-left transition-colors hover:bg-[var(--ct-bg-hover)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          className="size-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: d.color }}
                        />
                        <span className="text-ct-body font-medium text-[var(--ct-text-primary)] truncate">
                          {d.name}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0 whitespace-nowrap ct-tnum">
                        <span className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                          {d.hours}h
                        </span>
                        <Badge variant="neutral">{d.percentage}%</Badge>
                      </span>
                    </button>
                  </HairlineRow>
                ))}
              </div>
            </div>
          </div>
        </SurfacePanel>
      )}

      {categoryBreakdown.items.length > 0 && (
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="folder"
            title="카테고리별 상세"
            meta={`${categoryBreakdown.items.length}개`}
          />

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {categoryBreakdown.items.slice(0, 6).map((item) => {
              const hours = Number((item.minutes / 60).toFixed(1))
              const pct =
                categoryBreakdown.totalMinutes > 0
                  ? Math.round((item.minutes / categoryBreakdown.totalMinutes) * 100)
                  : 0
              const safeColor = normalizeCategoryColor(item.color)

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedSubjectId(item.id)}
                  style={getCategoryTintVars(safeColor)}
                  className="flex flex-col justify-between gap-3 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-4 text-left transition-colors hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
                >
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <span
                      className="flex size-6 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)]"
                      style={{ color: safeColor }}
                    >
                      <UiIcon name="folder" size={13} />
                    </span>
                    <span className="text-ct-control font-semibold text-[var(--ct-text-secondary)] truncate">
                      {item.name}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 w-full">
                    <span className="font-display text-ct-kpi leading-none font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] ct-tnum">
                      {hours}
                      <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        h
                      </span>
                    </span>
                    <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                      {pct}% · {item.count}건
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </SurfacePanel>
      )}

      {categoryBreakdown.items.length === 0 && !isLoading && (
        <SurfacePanel>
          <EmptyState
            spot="empty-calendar"
            compact
            title="해당 기간에 기록된 활동이 없습니다"
            description="조회 기간이나 카테고리 필터를 조정해 확인해 보세요."
          />
        </SurfacePanel>
      )}

      <SubjectDetailSheet
        subjectId={selectedSubjectId}
        onClose={() => setSelectedSubjectId(null)}
        startDate={startDateIso}
        endDate={endDateIso}
        breakdownInfo={
          selectedDetailItem
            ? {
                name: selectedDetailItem.name,
                hex_color: selectedDetailItem.color,
                minutes: selectedDetailItem.minutes,
                count: selectedDetailItem.count,
              }
            : null
        }
      />
    </div>
  )
}
