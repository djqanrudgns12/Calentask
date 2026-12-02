'use client'

import { ResponsiveContainer, Cell, PieChart, Pie, Tooltip as RechartsTooltip } from 'recharts'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { EmptyState, PanelHeader, SurfacePanel, SurfaceWell, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'

export interface BreakdownEntry {
  name: string
  hex_color?: string | null
  minutes: number
  count: number
}

interface SortedCategory extends BreakdownEntry {
  id: string
  safeColor: string
  percentage: number
  hours: number
}

interface PieTooltipProps {
  active?: boolean
  payload?: Array<{ payload: SortedCategory }>
}

function CustomPieTooltip({ active, payload }: PieTooltipProps) {
  if (!active || !payload?.length) return null
  const data = payload[0].payload
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta flex items-center gap-2">
      <span
        className="size-2.5 rounded-full shrink-0"
        style={{ backgroundColor: data.safeColor }}
      />
      <span className="font-semibold text-[var(--ct-text-primary)]">{data.name}</span>
      <span className="font-semibold text-[var(--ct-text-muted)] ct-tnum">
        {data.percentage}%
      </span>
    </div>
  )
}

export default function ActivityBreakdownGrid({
  breakdown,
  onSelectSubject,
}: {
  breakdown: Record<string, BreakdownEntry>
  onSelectSubject: (id: string) => void
}) {
  const categories = Object.keys(breakdown).map((key) => ({
    id: key,
    ...breakdown[key],
  }))

  const totalMinutes = categories.reduce((acc, cat) => acc + cat.minutes, 0)

  if (categories.length === 0) {
    return (
      <SurfacePanel className="overflow-hidden h-full">
        <PanelHeader icon="grid" title="카테고리별 활동 분석" />
        <EmptyState
          spot="empty-calendar"
          compact
          title="분석할 활동 내역이 없습니다"
          description="선택한 기간에 기록된 일정이 있으면 비중을 보여줍니다."
        />
      </SurfacePanel>
    )
  }

  const sortedCategories: SortedCategory[] = categories
    .map((cat) => ({
      ...cat,
      safeColor: normalizeCategoryColor(cat.hex_color),
      percentage: totalMinutes > 0 ? Math.round((cat.minutes / totalMinutes) * 100) : 0,
      hours: Number((cat.minutes / 60).toFixed(1)),
    }))
    .sort((a, b) => b.minutes - a.minutes)

  const topCategories = sortedCategories.slice(0, 4)

  return (
    <SurfacePanel className="overflow-hidden h-full flex flex-col">
      <PanelHeader
        icon="grid"
        title="카테고리별 활동 분석"
        meta={
          <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
            총 {Math.round(totalMinutes / 60)}h
          </Badge>
        }
      />

      <div className="p-4 flex flex-col gap-3 flex-1">
        <SurfaceWell className="p-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">점유율 요약</p>
            <div className="space-y-1.5">
              {topCategories.map((cat) => (
                <div key={cat.id} className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.safeColor }}
                    />
                    <span className="text-ct-body font-medium text-[var(--ct-text-primary)] truncate">
                      {cat.name}
                    </span>
                  </div>
                  <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum shrink-0">
                    {cat.percentage}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="relative size-[120px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sortedCategories}
                  cx="50%"
                  cy="50%"
                  innerRadius={38}
                  outerRadius={56}
                  paddingAngle={2}
                  dataKey="minutes"
                  stroke="none"
                >
                  {sortedCategories.map((entry) => (
                    <Cell key={entry.id} fill={entry.safeColor} />
                  ))}
                </Pie>
                <RechartsTooltip content={<CustomPieTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">합계</span>
              <span className="font-display text-ct-panel font-bold text-[var(--ct-text-primary)] ct-tnum leading-tight">
                {Math.round(totalMinutes / 60)}h
              </span>
            </div>
          </div>
        </SurfaceWell>

        <div className="grid grid-cols-2 gap-2.5">
          {topCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectSubject(cat.id)}
              style={getCategoryTintVars(cat.safeColor)}
              className="group flex flex-col justify-between gap-2 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-3 text-left transition-colors hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
            >
              <div className="flex items-center gap-1.5 min-w-0 w-full">
                <span
                  className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)]"
                  style={{ color: cat.safeColor }}
                >
                  <UiIcon name="folder" size={12} />
                </span>
                <span className="text-ct-control font-semibold text-[var(--ct-text-secondary)] truncate">
                  {cat.name}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2 w-full">
                <span className="font-display text-[22px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum">
                  {cat.percentage}
                  <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ml-0.5">
                    %
                  </span>
                </span>
                <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                  {cat.hours}h · {cat.count}회
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </SurfacePanel>
  )
}
