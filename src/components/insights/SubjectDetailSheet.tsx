'use client'

import { useMemo } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import { BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { useSubjectDetails, useCategoryMonthlyTrend } from '@/hooks/useInsightsQueries'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import {
  EmptyState,
  MetricCard,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import type { BreakdownEntry } from './ActivityBreakdownGrid'

interface TooltipEntry {
  name?: string
  value?: number | string
  dataKey?: string
  fill?: string
  color?: string
}

interface ChartTooltipProps {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string
}

const ChartTooltip = ({ active, payload, label }: ChartTooltipProps) => {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta">
      <p className="font-semibold text-[var(--ct-text-muted)] mb-0.5">{label}</p>
      {payload.map((p, i) => (
        <p key={i} className="font-semibold text-[var(--ct-text-primary)] ct-tnum">
          {p.name}: {p.value}
          {p.dataKey === 'hours' ? 'h' : '건'}
        </p>
      ))}
    </div>
  )
}

export default function SubjectDetailSheet({
  subjectId,
  onClose,
  startDate,
  endDate,
  breakdownInfo,
}: {
  subjectId: string | null
  onClose: () => void
  startDate: string
  endDate: string
  breakdownInfo: BreakdownEntry | null
}) {
  const { data, isLoading } = useSubjectDetails(subjectId || '', startDate, endDate)
  const { data: monthlyTrend } = useCategoryMonthlyTrend(subjectId)
  const openEditEvent = useCalendarStore((state) => state.openEditEvent)

  const catColor = normalizeCategoryColor(breakdownInfo?.hex_color)

  const stats = useMemo(() => {
    if (!data?.activities || data.activities.length === 0) return null

    let totalMins = 0
    let maxSession = 0
    let maxSessionDate = ''
    const sessions: number[] = []
    const weeklyMap: Record<number, number> = {}

    data.activities.forEach((act: Activity) => {
      const start = new Date(act.start_time)
      const end = new Date(act.end_time)
      const mins = (end.getTime() - start.getTime()) / 60000
      totalMins += mins
      sessions.push(mins)
      if (mins > maxSession) {
        maxSession = mins
        maxSessionDate = act.start_time
      }
      const weekKey = Math.floor(start.getTime() / (7 * 24 * 60 * 60 * 1000))
      weeklyMap[weekKey] = (weeklyMap[weekKey] || 0) + mins
    })

    const weekKeys = Object.keys(weeklyMap)
    const recentWeeks = weekKeys.slice(-4)
    const weeklyAvg =
      recentWeeks.length > 0
        ? recentWeeks.reduce((s, k) => s + weeklyMap[Number(k)], 0) / recentWeeks.length
        : 0

    return {
      avgSessionMins: Math.round(totalMins / data.activities.length),
      maxSessionMins: Math.round(maxSession),
      maxSessionDate,
      weeklyAvgMins: Math.round(weeklyAvg),
      sessions,
    }
  }, [data])

  const weekdayHeatmap = useMemo(() => {
    if (!data?.activities) return []
    const days = ['월', '화', '수', '목', '금', '토', '일']
    const totals = new Array<number>(7).fill(0)
    const counts = new Array<number>(7).fill(0)

    data.activities.forEach((act: Activity) => {
      const start = new Date(act.start_time)
      const dow = start.getDay()
      const idx = dow === 0 ? 6 : dow - 1
      const mins = (new Date(act.end_time).getTime() - start.getTime()) / 60000
      totals[idx] += mins
      counts[idx]++
    })

    const maxTotal = Math.max(...totals, 1)
    return days.map((day, i) => ({
      day,
      totalMins: Math.round(totals[i]),
      count: counts[i],
      intensity: totals[i] / maxTotal,
    }))
  }, [data])

  const sessionHistogram = useMemo(() => {
    if (!stats?.sessions) return []
    const buckets = [
      { label: '~30분', min: 0, max: 30, count: 0 },
      { label: '30분~1h', min: 30, max: 60, count: 0 },
      { label: '1~2h', min: 60, max: 120, count: 0 },
      { label: '2~3h', min: 120, max: 180, count: 0 },
      { label: '3h+', min: 180, max: Infinity, count: 0 },
    ]
    stats.sessions.forEach((m) => {
      const bucket = buckets.find((b) => m >= b.min && m < b.max)
      if (bucket) bucket.count++
    })
    return buckets
  }, [stats])

  const monthlyChartData = useMemo(() => {
    if (!monthlyTrend) return []
    return monthlyTrend.map((m) => ({
      month: m.month.split('-')[1] + '월',
      hours: Number((m.minutes / 60).toFixed(1)),
      count: m.count,
    }))
  }, [monthlyTrend])

  const analytics = useMemo(() => {
    if (!data?.activities || data.activities.length === 0) return null
    const dayCounts = new Array<number>(7).fill(0)
    const hourCounts = new Array<number>(24).fill(0)
    data.activities.forEach((act: Activity) => {
      const start = new Date(act.start_time)
      dayCounts[start.getDay()]++
      if (!act.is_all_day) hourCounts[start.getHours()]++
    })
    const days = ['일', '월', '화', '수', '목', '금', '토']
    const maxDayIdx = dayCounts.indexOf(Math.max(...dayCounts))
    const maxHour = hourCounts.indexOf(Math.max(...hourCounts))
    const timeOfDay =
      maxHour >= 5 && maxHour < 12
        ? '아침'
        : maxHour >= 12 && maxHour < 18
          ? '오후'
          : maxHour >= 18 && maxHour < 24
            ? '저녁'
            : '새벽'
    return { mostFrequentDay: days[maxDayIdx], timeOfDay }
  }, [data])

  const formatMins = (mins: number) => {
    if (mins >= 60) return `${Math.floor(mins / 60)}시간 ${mins % 60}분`
    return `${mins}분`
  }

  return (
    <Sheet
      open={Boolean(subjectId)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent side="right" className="w-full sm:max-w-[540px] p-0 flex flex-col">
        <SheetHeader className="px-5 py-4 pr-12 shrink-0 bg-[var(--ct-bg-canvas)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="size-3 rounded-full shrink-0"
              style={{ backgroundColor: catColor }}
            />
            <SheetTitle className="truncate">
              <span style={{ color: catColor }}>{breakdownInfo?.name || '카테고리'}</span> 집중
              분석
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            선택한 카테고리의 세션 통계와 타임라인을 확인합니다.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto bg-[var(--ct-bg-well)] p-4 sm:p-5">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full min-h-[240px] gap-2.5 text-[var(--ct-text-muted)]">
              <Loader2 className="size-5 animate-spin text-[var(--ct-accent)]" />
              <p className="text-ct-body font-medium">상세 데이터를 불러오는 중…</p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5">
                <MetricCard
                  label="평균 세션"
                  value={
                    <span className="text-ct-toolbar">
                      {stats ? formatMins(stats.avgSessionMins) : '0분'}
                    </span>
                  }
                  rightSlot={
                    <UiIcon name="clock" size={12} className="text-[var(--ct-text-muted)]" />
                  }
                />
                <MetricCard
                  label="최장 세션"
                  value={
                    <span className="text-ct-toolbar">
                      {stats ? formatMins(stats.maxSessionMins) : '0분'}
                    </span>
                  }
                  sub={
                    stats?.maxSessionDate
                      ? format(new Date(stats.maxSessionDate), 'M.d(EEE)', { locale: ko })
                      : undefined
                  }
                  rightSlot={
                    <UiIcon name="sparkles" size={12} className="text-[var(--ct-text-muted)]" />
                  }
                />
                <MetricCard
                  label="주간 평균"
                  value={
                    <span className="text-ct-toolbar">
                      {stats ? formatMins(stats.weeklyAvgMins) : '0분'}
                    </span>
                  }
                  rightSlot={
                    <UiIcon name="calendar" size={12} className="text-[var(--ct-text-muted)]" />
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <MetricCard
                  label="총 소요 시간"
                  value={
                    <span>
                      {Math.round((breakdownInfo?.minutes || 0) / 60)}
                      <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        시간
                      </span>
                    </span>
                  }
                />
                <MetricCard
                  label="진행 횟수"
                  value={
                    <span>
                      {breakdownInfo?.count || 0}
                      <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        회
                      </span>
                    </span>
                  }
                />
              </div>

              {analytics && (
                <SurfacePanel className="p-4 flex items-center justify-around gap-4">
                  <div className="text-center min-w-0">
                    <p className="text-ct-meta font-medium text-[var(--ct-text-muted)] mb-1">
                      가장 활발한 요일
                    </p>
                    <p className="font-display text-[18px] font-bold text-[var(--ct-text-primary)]">
                      {analytics.mostFrequentDay}요일
                    </p>
                  </div>
                  <div className="w-px h-8 bg-[var(--ct-border-hairline)] shrink-0" />
                  <div className="text-center min-w-0">
                    <p className="text-ct-meta font-medium text-[var(--ct-text-muted)] mb-1">
                      주 활동 시간대
                    </p>
                    <p className="font-display text-[18px] font-bold text-[var(--ct-text-primary)]">
                      {analytics.timeOfDay}
                    </p>
                  </div>
                </SurfacePanel>
              )}

              {monthlyChartData.length > 0 && (
                <SurfacePanel className="overflow-hidden">
                  <PanelHeader icon="insights" title="월별 추이" />
                  <div className="p-4 h-[176px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={monthlyChartData}
                        margin={{ top: 5, right: 5, left: -20, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--ct-border-hairline)"
                        />
                        <XAxis
                          dataKey="month"
                          tick={{
                            fontSize: 13,
                            fill: 'var(--ct-text-muted)',
                            fontWeight: 600,
                          }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 13, fill: 'var(--ct-text-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<ChartTooltip />} />
                        <Bar dataKey="hours" name="시간" fill={catColor} radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </SurfacePanel>
              )}

              {weekdayHeatmap.length > 0 && (
                <SurfacePanel className="overflow-hidden">
                  <PanelHeader icon="calendar" title="요일별 분포" />
                  <div className="p-4 grid grid-cols-7 gap-1.5">
                    {weekdayHeatmap.map((d) => (
                      <div key={d.day} className="flex flex-col items-center gap-1">
                        <div
                          className="w-full aspect-square rounded-[var(--ct-radius-control)] flex items-center justify-center text-ct-meta font-semibold ct-tnum border border-[var(--ct-border-hairline)]"
                          style={{
                            backgroundColor:
                              d.intensity > 0
                                ? `color-mix(in srgb, ${catColor} ${Math.round(
                                    Math.max(0.24, d.intensity) * 100,
                                  )}%, var(--ct-bg-canvas))`
                                : 'var(--ct-bg-well)',
                            color:
                              d.intensity > 0
                                ? 'var(--ct-text-primary)'
                                : 'var(--ct-text-muted)',
                          }}
                        >
                          {d.totalMins > 0 ? `${Math.round(d.totalMins / 60)}h` : '-'}
                        </div>
                        <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                          {d.day}
                        </span>
                      </div>
                    ))}
                  </div>
                </SurfacePanel>
              )}

              {sessionHistogram.some((b) => b.count > 0) && (
                <SurfacePanel className="overflow-hidden">
                  <PanelHeader icon="clock" title="세션 길이 분포" />
                  <div className="p-4 h-[140px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={sessionHistogram}
                        margin={{ top: 5, right: 5, left: -20, bottom: 0 }}
                      >
                        <XAxis
                          dataKey="label"
                          tick={{
                            fontSize: 13,
                            fill: 'var(--ct-text-muted)',
                            fontWeight: 600,
                          }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 13, fill: 'var(--ct-text-muted)' }}
                          axisLine={false}
                          tickLine={false}
                          allowDecimals={false}
                        />
                        <Tooltip content={<ChartTooltip />} />
                        <Bar
                          dataKey="count"
                          name="세션 수"
                          fill={catColor}
                          radius={[5, 5, 0, 0]}
                          fillOpacity={0.78}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </SurfacePanel>
              )}

              <SurfacePanel className="overflow-hidden">
                <PanelHeader
                  icon="list"
                  title="진행 타임라인"
                  meta={data?.activities ? `${data.activities.length}건` : undefined}
                />
                <div className="p-3">
                  {data?.activities && data.activities.length > 0 ? (
                    <div className="space-y-1.5">
                      {data.activities.slice(0, 20).map((act: Activity) => {
                        const date = new Date(act.start_time)
                        const end = new Date(act.end_time)
                        const durationMins = Math.round(
                          (end.getTime() - date.getTime()) / 60000,
                        )
                        const isSameDay = act.is_all_day
                        return (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => openEditEvent(act)}
                            className="flex w-full items-center justify-between gap-3 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-2.5 text-left transition-colors hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span
                                className="size-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: catColor }}
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                                  {act.title}
                                </p>
                                <p className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                                  {format(date, 'yyyy.MM.dd', { locale: ko })} ·{' '}
                                  {isSameDay ? '하루 종일' : format(date, 'a h:mm', { locale: ko })}
                                </p>
                              </div>
                            </div>

                            {durationMins > 0 && !isSameDay && (
                              <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                                {durationMins >= 60
                                  ? `${Math.floor(durationMins / 60)}h ${durationMins % 60}m`
                                  : `${durationMins}m`}
                              </Badge>
                            )}
                          </button>
                        )
                      })}
                      {data.activities.length > 20 && (
                        <SurfaceWell className="py-2 text-center text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
                          +{data.activities.length - 20}건 더 있음
                        </SurfaceWell>
                      )}
                    </div>
                  ) : (
                    <EmptyState
                      icon="calendar"
                      compact
                      title="해당 기간에 진행된 일정이 없습니다"
                    />
                  )}
                </div>
              </SurfacePanel>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
