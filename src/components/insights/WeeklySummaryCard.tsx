'use client'

import { BarChart, Bar, ResponsiveContainer, XAxis, Tooltip, Cell } from 'recharts'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { TrendingUp, TrendingDown } from 'lucide-react'
import { useCalendarStore } from '@/store/useCalendarStore'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { EmptyState, PanelHeader, SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface WeeklyChartActivity {
  id: string
  title: string
  start_time: string
  is_all_day?: boolean
  hex_color?: string | null
  categories?: Array<{ hex_color?: string | null }>
}

export interface WeeklyChartPoint {
  day: string
  hours: number
  activities: WeeklyChartActivity[]
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ payload: WeeklyChartPoint }>
  label?: string
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  const openAddEvent = useCalendarStore((state) => state.openAddEvent)

  if (!active || !payload?.length) return null

  const data = payload[0].payload
  const activities = data.activities || []
  const sortedActivities = [...activities].sort(
    (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
  )
  const displayActivities = sortedActivities.slice(0, 3)
  const hasMore = sortedActivities.length > 3
  const formattedHours = Number((data.hours ?? 0).toFixed(1))

  return (
    <div className="min-w-[208px] rounded-[var(--ct-radius-card)] ct-elevated p-3.5 text-ct-meta z-50">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <p className="font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
          {label}요일
        </p>
        <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
          {formattedHours}시간
        </Badge>
      </div>

      {activities.length > 0 ? (
        <div className="space-y-2 mb-2.5">
          {displayActivities.map((act) => {
            const isSameDay = act.is_all_day
            const date = new Date(act.start_time)
            const dotColor = normalizeCategoryColor(
              act.hex_color || act.categories?.[0]?.hex_color,
            )
            return (
              <div key={act.id} className="flex items-start gap-2 min-w-0">
                <span
                  className="size-2 rounded-full mt-1.5 shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-ct-control font-medium text-[var(--ct-text-primary)] truncate">
                    {act.title}
                  </p>
                  <p className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                    {isSameDay ? '하루 종일' : format(date, 'a h:mm', { locale: ko })}
                  </p>
                </div>
              </div>
            )
          })}
          {hasMore && (
            <p className="text-ct-meta font-medium text-[var(--ct-text-muted)] text-center pt-0.5 ct-tnum">
              +{sortedActivities.length - 3}개 더보기
            </p>
          )}
        </div>
      ) : (
        <div className="py-2.5 flex flex-col items-center justify-center text-[var(--ct-text-muted)] mb-1.5">
          <UiIcon name="clock" size={14} className="mb-1 opacity-60" />
          <p className="text-ct-meta">활동 기록이 없습니다.</p>
        </div>
      )}

      <Button
        type="button"
        variant="secondary"
        size="xs"
        onClick={() => openAddEvent()}
        className="w-full whitespace-nowrap"
      >
        <UiIcon name="plus" size={12} />
        <span>일정 추가하기</span>
      </Button>
    </div>
  )
}

interface WeeklySummaryCardProps {
  totalHours: number
  totalCount: number
  prevTotalHours?: number
  prevTotalCount?: number
  chartData: WeeklyChartPoint[]
  preset: string
}

export default function WeeklySummaryCard({
  totalHours,
  totalCount,
  prevTotalHours,
  chartData,
  preset,
}: WeeklySummaryCardProps) {
  const openAddEvent = useCalendarStore((state) => state.openAddEvent)

  const periodLabel =
    preset === 'this_week'
      ? '이번 주 활동 요약'
      : preset === 'this_month'
        ? '이번 달 활동 요약'
        : preset === 'this_year'
          ? '올해 활동 요약'
          : preset === 'semester1'
            ? '1학기 활동 요약'
            : preset === 'semester2'
              ? '2학기 활동 요약'
              : '조회 기간 활동 요약'

  const todayIdx = (() => {
    const d = new Date().getDay()
    return d === 0 ? 6 : d - 1
  })()

  const diffHours = prevTotalHours !== undefined ? totalHours - prevTotalHours : 0
  const diffPercent = prevTotalHours
    ? Math.round((diffHours / prevTotalHours) * 100)
    : totalHours > 0
      ? 100
      : 0
  const isPositive = diffHours >= 0

  return (
    <SurfacePanel className="flex flex-col overflow-hidden h-full min-h-[280px]">
      <PanelHeader
        icon="insights"
        title={periodLabel}
        meta={
          <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
            총 {totalCount}건
          </Badge>
        }
        actions={
          prevTotalHours !== undefined && diffHours !== 0 ? (
            <Badge
              variant={isPositive ? 'success' : 'danger'}
              className="ct-tnum whitespace-nowrap shrink-0"
            >
              {isPositive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              {Math.abs(diffPercent)}%
            </Badge>
          ) : null
        }
      />

      <div className="flex flex-1 flex-col justify-between p-4 gap-4">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-[36px] leading-none font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] ct-tnum">
            {totalHours}
          </span>
          <span className="text-ct-panel font-semibold text-[var(--ct-text-muted)]">시간</span>
        </div>

        <div className="h-[132px] w-full">
          {chartData && chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
                <XAxis
                  dataKey="day"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 13, fill: 'var(--ct-text-muted)', fontWeight: 600 }}
                  dy={6}
                />
                <Tooltip
                  content={<CustomTooltip />}
                  cursor={{ fill: 'var(--ct-bg-hover)', radius: 6 }}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="hours"
                  radius={[5, 5, 5, 5]}
                  minPointSize={4}
                  onClick={() => openAddEvent()}
                  className="cursor-pointer"
                >
                  {chartData.map((_entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={index === todayIdx ? 'var(--ct-accent)' : 'var(--ct-border-strong)'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyState
              spot="empty-calendar"
              compact
              title="해당 기간에 기록된 활동이 없습니다"
              className="py-2"
            />
          )}
        </div>
      </div>
    </SurfacePanel>
  )
}
