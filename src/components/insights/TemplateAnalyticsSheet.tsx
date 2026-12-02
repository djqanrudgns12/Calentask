'use client'

import { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Link2, Loader2 } from 'lucide-react'
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import {
  useTemplateFullAnalytics,
  useTemplateLinkedActivities,
} from '@/hooks/useInsightsQueries'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import {
  EmptyState,
  MetricCard,
  PanelHeader,
  SurfacePanel,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import TemplateActivityLinker from './TemplateActivityLinker'

interface TemplateAnalyticsSheetProps {
  templateId: string | null
  templateTitle: string
  templateColor: string
  customUnitEnabled?: boolean
  customUnitMinutes?: number
  onClose: () => void
}

interface TooltipEntry {
  name?: string
  value?: number | string
  dataKey?: string
  color?: string
  stroke?: string
}

interface CustomTooltipProps {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string
  customUnitEnabled?: boolean
}

const CustomTooltip = ({
  active,
  payload,
  label,
  customUnitEnabled = false,
}: CustomTooltipProps) => {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta">
      <p className="font-semibold text-[var(--ct-text-muted)] mb-0.5">{label}</p>
      {payload.map((p, i) => {
        const key = String(p.dataKey ?? '')
        const unit =
          key === 'count' || key === 'value'
            ? '회'
            : customUnitEnabled
              ? '차시'
              : 'h'
        return (
          <p key={i} className="font-semibold text-[var(--ct-text-primary)] ct-tnum">
            {p.name}: {p.value}
            {unit}
          </p>
        )
      })}
    </div>
  )
}

export function TemplateAnalyticsSheet({
  templateId,
  templateTitle,
  templateColor,
  customUnitEnabled = false,
  customUnitMinutes = 60,
  onClose,
}: TemplateAnalyticsSheetProps) {
  const safeColor = normalizeCategoryColor(templateColor)
  const safeUnitMinutes = customUnitMinutes > 0 ? customUnitMinutes : 60

  const { data: fullAnalytics, isLoading } = useTemplateFullAnalytics(templateId)
  const stats = fullAnalytics?.usageStats
  const monthlyTrend = fullAnalytics?.monthlyTrend
  const weeklyTrend = fullAnalytics?.weeklyTrend
  const dailyTrend = fullAnalytics?.dailyTrend

  const { data: linkedActivities } = useTemplateLinkedActivities(templateId)
  const [showLinker, setShowLinker] = useState(false)
  const [showAllLinked, setShowAllLinked] = useState(false)

  const monthlyChartData = useMemo(() => {
    if (!monthlyTrend) return []
    return monthlyTrend.map((m) => ({
      month: m.month.split('-')[1] + '월',
      hours: customUnitEnabled
        ? Number((m.minutes / safeUnitMinutes).toFixed(1))
        : Number((m.minutes / 60).toFixed(1)),
      count: m.count,
      fullMonth: m.month,
    }))
  }, [monthlyTrend, customUnitEnabled, safeUnitMinutes])

  const weeklyChartData = useMemo(() => {
    if (!weeklyTrend) return []
    const data = weeklyTrend.map((w, idx) => ({
      week: `W${idx + 1}`,
      hours: customUnitEnabled
        ? Number((w.minutes / safeUnitMinutes).toFixed(1))
        : Number((w.minutes / 60).toFixed(1)),
      count: w.count,
      weekStart: w.weekStart,
    }))
    return data.map((d, idx) => {
      const windowSlice = data.slice(Math.max(0, idx - 3), idx + 1)
      const avg =
        windowSlice.reduce((sum, w) => sum + w.hours, 0) / windowSlice.length
      return { ...d, movingAvg: Number(avg.toFixed(1)) }
    })
  }, [weeklyTrend, customUnitEnabled, safeUnitMinutes])

  const cumulativeData = useMemo(() => {
    if (!dailyTrend) return []
    let cumulative = 0
    return dailyTrend.map((d) => {
      const val = customUnitEnabled ? d.minutes / safeUnitMinutes : d.minutes / 60
      cumulative += val
      return {
        date: d.date.split('-').slice(1).join('/'),
        cumHours: Number(cumulative.toFixed(1)),
        dailyHours: Number(val.toFixed(1)),
      }
    })
  }, [dailyTrend, customUnitEnabled, safeUnitMinutes])

  const weekdayRadarData = useMemo(() => {
    if (!dailyTrend) return []
    const days = ['일', '월', '화', '수', '목', '금', '토']
    const counts = new Array<number>(7).fill(0)
    dailyTrend.forEach((d) => {
      const dow = new Date(d.date + 'T00:00:00+09:00').getDay()
      counts[dow] += d.count
    })
    const order = [1, 2, 3, 4, 5, 6, 0]
    return order.map((i) => ({
      day: days[i] + '요일',
      value: counts[i],
    }))
  }, [dailyTrend])

  const miniCalendarData = useMemo(() => {
    if (!dailyTrend) {
      return { days: [], performedCount: 0, totalDays: 0, firstDayOfWeek: 0 }
    }
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const firstDayOfWeek = new Date(year, month, 1).getDay()

    const performedDates = new Set(
      dailyTrend
        .filter(
          (d) =>
            d.count > 0 &&
            d.date.startsWith(`${year}-${String(month + 1).padStart(2, '0')}`),
        )
        .map((d) => d.date),
    )

    const days: { day: number; performed: boolean; minutes: number }[] = []
    for (let i = 1; i <= daysInMonth; i++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`
      const trend = dailyTrend.find((d) => d.date === dateKey)
      days.push({
        day: i,
        performed: performedDates.has(dateKey),
        minutes: trend?.minutes || 0,
      })
    }

    return {
      days,
      performedCount: performedDates.size,
      totalDays: daysInMonth,
      firstDayOfWeek,
    }
  }, [dailyTrend])

  return (
    <>
      <Sheet
        open={Boolean(templateId)}
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-[560px] p-0 flex flex-col">
          <SheetHeader className="px-5 py-4 pr-12 shrink-0 bg-[var(--ct-bg-canvas)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="size-3 rounded-full shrink-0"
                style={{ backgroundColor: safeColor }}
              />
              <SheetTitle className="truncate">
                <span style={{ color: safeColor }}>{templateTitle}</span> 상세 분석
              </SheetTitle>
              {customUnitEnabled && (
                <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
                  {safeUnitMinutes}분/1차시
                </Badge>
              )}
            </div>
            <SheetDescription className="sr-only">
              템플릿별 누적 시간, 추세 및 연결된 일정을 확인합니다.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto bg-[var(--ct-bg-well)] p-4 sm:p-5">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center h-full min-h-[240px] gap-2.5 text-[var(--ct-text-muted)]">
                <Loader2 className="size-5 animate-spin text-[var(--ct-accent)]" />
                <p className="text-ct-body font-medium">데이터를 불러오는 중…</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <MetricCard
                    label="총 누적 시간"
                    value={
                      stats ? (
                        stats.totalMinutes === 0 ? (
                          <span>
                            0
                            <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                              분
                            </span>
                          </span>
                        ) : stats.totalMinutes >= 60 ? (
                          <span>
                            {Math.floor(stats.totalMinutes / 60)}
                            <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                              시간
                            </span>
                            {stats.totalMinutes % 60 > 0 && (
                              <span className="ml-1.5">
                                {stats.totalMinutes % 60}
                                <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                                  분
                                </span>
                              </span>
                            )}
                          </span>
                        ) : (
                          <span>
                            {stats.totalMinutes}
                            <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                              분
                            </span>
                          </span>
                        )
                      ) : (
                        <span>
                          0
                          <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                            분
                          </span>
                        </span>
                      )
                    }
                    sub={
                      stats?.firstPerformedAt
                        ? `${format(new Date(stats.firstPerformedAt), 'yyyy.M.d', { locale: ko })} ~`
                        : undefined
                    }
                    rightSlot={
                      <UiIcon name="clock" size={14} className="text-[var(--ct-text-muted)]" />
                    }
                  />

                  <MetricCard
                    label="총 수행 횟수"
                    value={
                      <span>
                        {stats?.totalCount || 0}
                        <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                          회
                        </span>
                      </span>
                    }
                    rightSlot={
                      <UiIcon
                        name="calendar"
                        size={14}
                        className="text-[var(--ct-text-muted)]"
                      />
                    }
                  />

                  {customUnitEnabled && (
                    <MetricCard
                      className="col-span-2"
                      label="총 누적 차시"
                      value={
                        <span>
                          {stats?.totalUnits || 0}
                          <span className="ml-0.5 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                            차시
                          </span>
                        </span>
                      }
                      rightSlot={
                        <Badge variant="neutral" className="ct-tnum">
                          {safeUnitMinutes}분 단위
                        </Badge>
                      }
                    />
                  )}
                </div>

                {/* 월별 누적 시간 */}
                <SurfacePanel className="overflow-hidden">
                  <PanelHeader
                    icon="insights"
                    title={customUnitEnabled ? '월별 누적 차시' : '월별 누적 시간'}
                  />
                  <div className="p-4 h-[196px]">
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
                        <Tooltip
                          content={<CustomTooltip customUnitEnabled={customUnitEnabled} />}
                        />
                        <Bar
                          dataKey="hours"
                          name={customUnitEnabled ? '차시' : '시간'}
                          fill={safeColor}
                          radius={[5, 5, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </SurfacePanel>

                {/* 주간 추이 */}
                {weeklyChartData.length > 0 && (
                  <SurfacePanel className="overflow-hidden">
                    <PanelHeader
                      icon="insights"
                      title="주간 추이"
                      meta="점선 = 4주 이동 평균"
                    />
                    <div className="p-4 h-[180px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={weeklyChartData}
                          margin={{ top: 5, right: 5, left: -20, bottom: 0 }}
                        >
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="var(--ct-border-hairline)"
                          />
                          <XAxis
                            dataKey="week"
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
                          <Tooltip
                            content={<CustomTooltip customUnitEnabled={customUnitEnabled} />}
                          />
                          <Line
                            type="monotone"
                            dataKey="hours"
                            name={customUnitEnabled ? '차시' : '시간'}
                            stroke={safeColor}
                            strokeWidth={2.2}
                            dot={{ r: 3.5, fill: safeColor }}
                          />
                          <Line
                            type="monotone"
                            dataKey="movingAvg"
                            name="이동평균"
                            stroke="var(--ct-text-muted)"
                            strokeWidth={1.5}
                            strokeDasharray="5 5"
                            dot={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </SurfacePanel>
                )}

                {/* 성장 곡선 */}
                {cumulativeData.length > 0 && (
                  <SurfacePanel className="overflow-hidden">
                    <PanelHeader
                      icon="insights"
                      title="성장 곡선"
                      meta={`최근 90일 누적 ${customUnitEnabled ? '차시' : '시간'}`}
                    />
                    <div className="p-4 h-[180px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={cumulativeData}
                          margin={{ top: 5, right: 5, left: -20, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="cumGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={safeColor} stopOpacity={0.28} />
                              <stop offset="100%" stopColor={safeColor} stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="date"
                            tick={{ fontSize: 13, fill: 'var(--ct-text-muted)' }}
                            axisLine={false}
                            tickLine={false}
                            interval={14}
                          />
                          <YAxis
                            tick={{ fontSize: 13, fill: 'var(--ct-text-muted)' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip
                            content={<CustomTooltip customUnitEnabled={customUnitEnabled} />}
                          />
                          <Area
                            type="stepAfter"
                            dataKey="cumHours"
                            name={customUnitEnabled ? '누적 차시' : '누적 시간'}
                            stroke={safeColor}
                            strokeWidth={2}
                            fill="url(#cumGradient)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </SurfacePanel>
                )}

                {/* 수행 요일 패턴 레이더 */}
                {weekdayRadarData.some((d) => d.value > 0) && (
                  <SurfacePanel className="overflow-hidden">
                    <PanelHeader icon="sliders" title="수행 요일 패턴" />
                    <div className="p-4 h-[220px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <RadarChart
                          data={weekdayRadarData}
                          cx="50%"
                          cy="50%"
                          outerRadius="74%"
                        >
                          <PolarGrid stroke="var(--ct-border-hairline)" />
                          <PolarAngleAxis
                            dataKey="day"
                            tick={{
                              fontSize: 13,
                              fill: 'var(--ct-text-secondary)',
                              fontWeight: 600,
                            }}
                          />
                          <Radar
                            name="수행 횟수"
                            dataKey="value"
                            stroke={safeColor}
                            fill={safeColor}
                            fillOpacity={0.22}
                            strokeWidth={2}
                          />
                        </RadarChart>
                      </ResponsiveContainer>
                    </div>
                  </SurfacePanel>
                )}

                {/* 미니 캘린더 */}
                {miniCalendarData.days.length > 0 && (
                  <SurfacePanel className="overflow-hidden">
                    <PanelHeader
                      icon="calendar"
                      title={`${format(new Date(), 'M월', { locale: ko })} 수행 캘린더`}
                      meta={
                        <span className="ct-tnum">
                          {miniCalendarData.performedCount}/{miniCalendarData.totalDays}일 수행
                        </span>
                      }
                    />
                    <div className="p-4 grid grid-cols-7 gap-1.5">
                      {['일', '월', '화', '수', '목', '금', '토'].map((d) => (
                        <div
                          key={d}
                          className="text-center text-ct-meta font-semibold text-[var(--ct-text-muted)] pb-1"
                        >
                          {d}
                        </div>
                      ))}
                      {Array.from({ length: miniCalendarData.firstDayOfWeek || 0 }).map(
                        (_, i) => (
                          <div key={`empty-${i}`} />
                        ),
                      )}
                      {miniCalendarData.days.map((d) => {
                        const mixStrength = Math.round(
                          Math.min(0.35 + (d.minutes / 120) * 0.65, 1) * 100,
                        )
                        return (
                          <div
                            key={d.day}
                            className={cn(
                              'aspect-square rounded-[var(--ct-radius-control)] flex items-center justify-center text-ct-meta font-semibold ct-tnum border',
                              d.performed
                                ? 'border-transparent text-[var(--ct-text-primary)]'
                                : d.day <= new Date().getDate()
                                  ? 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)]'
                                  : 'border-transparent text-[var(--ct-text-muted)] opacity-50',
                            )}
                            style={
                              d.performed
                                ? {
                                    backgroundColor: `color-mix(in srgb, ${safeColor} ${mixStrength}%, var(--ct-bg-canvas))`,
                                  }
                                : undefined
                            }
                          >
                            {d.day}
                          </div>
                        )
                      })}
                    </div>
                  </SurfacePanel>
                )}

                {/* 연결된 일정 목록 */}
                <SurfacePanel className="overflow-hidden">
                  <PanelHeader
                    icon="calendar"
                    title="연결된 일정 목록"
                    meta={
                      linkedActivities ? (
                        <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                          {linkedActivities.length}건
                        </Badge>
                      ) : undefined
                    }
                    actions={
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
                    }
                  />

                  <div className="p-3.5 space-y-2.5">
                    {!linkedActivities || linkedActivities.length === 0 ? (
                      <EmptyState
                        icon="calendar"
                        compact
                        title="연결된 일정이 없습니다"
                        description="일정 연결 버튼으로 기존 일정을 이 템플릿 통계에 연결할 수 있습니다."
                      />
                    ) : (
                      <div className="space-y-1.5">
                        {(showAllLinked
                          ? linkedActivities
                          : linkedActivities.slice(0, 10)
                        ).map((act) => (
                          <div
                            key={act.id}
                            className="flex items-center gap-2.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3 py-2.5"
                          >
                            <span
                              className="w-1 h-8 rounded-full shrink-0"
                              style={{ backgroundColor: safeColor }}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 mb-0.5 min-w-0">
                                <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                                  {act.title}
                                </span>
                                {act.linkType === 'direct' ? (
                                  <Badge
                                    variant="accent"
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    <Link2 size={11} />
                                    <span>직접 생성</span>
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="success"
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    <Link2 size={11} />
                                    <span>수동 연결</span>
                                  </Badge>
                                )}
                              </div>
                              <div className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
                                {format(new Date(act.startTime), 'yyyy.MM.dd (EEE)', {
                                  locale: ko,
                                })}{' '}
                                {format(new Date(act.startTime), 'HH:mm')}~
                                {format(new Date(act.endTime), 'HH:mm')} ·{' '}
                                {act.durationMinutes >= 60
                                  ? `${Math.floor(act.durationMinutes / 60)}시간 ${act.durationMinutes % 60}분`
                                  : `${act.durationMinutes}분`}
                              </div>
                            </div>
                          </div>
                        ))}
                        {linkedActivities.length > 10 && !showAllLinked && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowAllLinked(true)}
                            className="w-full whitespace-nowrap"
                          >
                            <UiIcon name="chevronDown" size={13} />
                            <span>나머지 {linkedActivities.length - 10}건 더보기</span>
                          </Button>
                        )}
                      </div>
                    )}

                    <Button
                      type="button"
                      onClick={() => setShowLinker(true)}
                      variant="outline"
                      size="sm"
                      className="w-full border-dashed whitespace-nowrap"
                    >
                      <Link2 size={13} />
                      <span>일정 연결 관리</span>
                    </Button>
                  </div>
                </SurfacePanel>
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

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
