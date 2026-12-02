'use client'

import { useMemo } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import { useExecutionAnalytics } from '@/hooks/useInsightsQueries'
import { useSharedPeriodStore, getDatesForPreset } from '@/store/useSharedPeriodStore'
import {
  EmptyState,
  HairlineRow,
  MetricCard,
  PanelHeader,
  SurfacePanel,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import SharedPeriodDropdown from './SharedPeriodDropdown'

interface TooltipEntry {
  name?: string
  value?: number | string
  color?: string
  fill?: string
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
      <p className="font-semibold text-[var(--ct-text-muted)] mb-1">{label}</p>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-1.5 ct-tnum">
          <span
            className="size-2 rounded-full shrink-0"
            style={{ backgroundColor: p.color || p.fill }}
          />
          <span className="font-semibold text-[var(--ct-text-primary)]">
            {p.name}: {p.value}
          </span>
        </div>
      ))}
    </div>
  )
}

interface StatusTooltipProps {
  active?: boolean
  payload?: Array<{ payload: { label: string; count: number } }>
}

const StatusTooltip = ({ active, payload }: StatusTooltipProps) => {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-ct-meta font-semibold text-[var(--ct-text-primary)] ct-tnum">
      {d.label}: {d.count}건
    </div>
  )
}

const STATUS_COLORS: Record<string, string> = {
  inbox: 'var(--ct-cat-cobalt)',
  done: 'var(--ct-success)',
  archive: 'var(--ct-cat-violet)',
}

const LIFESPAN_COLORS = [
  'var(--ct-success)',
  'var(--ct-cat-cobalt)',
  'var(--ct-warning)',
  'var(--ct-cat-ochre)',
  'var(--ct-danger)',
] as const

export default function ExecutionTab() {
  const { preset, customRange } = useSharedPeriodStore()
  const { startDate, endDate } = getDatesForPreset(preset, customRange)
  const { data: analytics, isLoading } = useExecutionAnalytics(startDate, endDate)

  const procrastination = useMemo(() => {
    if (!analytics) {
      return {
        color: 'var(--ct-text-muted)',
        label: '-',
        variant: 'neutral' as const,
        tone: 'neutral' as const,
      }
    }
    const idx = analytics.procrastinationIndex
    if (idx <= 20) {
      return {
        color: 'var(--ct-success)',
        label: '우수',
        variant: 'success' as const,
        tone: 'success' as const,
      }
    }
    if (idx <= 40) {
      return {
        color: 'var(--ct-accent)',
        label: '양호',
        variant: 'accent' as const,
        tone: 'accent' as const,
      }
    }
    if (idx <= 60) {
      return {
        color: 'var(--ct-warning)',
        label: '보통',
        variant: 'warning' as const,
        tone: 'warning' as const,
      }
    }
    if (idx <= 80) {
      return {
        color: 'var(--ct-cat-ochre)',
        label: '주의',
        variant: 'warning' as const,
        tone: 'warning' as const,
      }
    }
    return {
      color: 'var(--ct-danger)',
      label: '위험',
      variant: 'danger' as const,
      tone: 'danger' as const,
    }
  }, [analytics])

  if (isLoading) {
    return (
      <SurfacePanel className="flex min-h-[280px] flex-col items-center justify-center gap-2.5 text-[var(--ct-text-muted)]">
        <Loader2 className="size-5 animate-spin text-[var(--ct-accent)]" />
        <p className="text-ct-body font-medium">실행력 데이터를 분석하는 중…</p>
      </SurfacePanel>
    )
  }

  if (!analytics) {
    return (
      <SurfacePanel>
        <EmptyState
          spot="empty-calendar"
          compact
          title="실행력 데이터를 불러올 수 없습니다"
          description="잠시 후 다시 시도해 주세요."
        />
      </SurfacePanel>
    )
  }

  return (
    <div className="space-y-4">
      <SurfacePanel className="p-3 flex items-center justify-between gap-2.5">
        <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
          할 일 생성 · 완료 · 기한 준수 분석
        </span>
        <SharedPeriodDropdown />
      </SurfacePanel>

      {/* Hero KPI 4종 */}
      <section
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        aria-label="실행력 주요 지표"
      >
        <MetricCard
          label="완료율"
          value={
            <span>
              {analytics.completionRate}
              <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                %
              </span>
            </span>
          }
          sub={`${analytics.doneTasks}/${analytics.totalTasks}건 완료`}
          subTone={analytics.completionRate >= 70 ? 'success' : 'neutral'}
          rightSlot={
            <UiIcon name="checkCircle" size={15} className="text-[var(--ct-text-muted)]" />
          }
        />

        <MetricCard
          label="미루기 지수"
          value={
            <span style={{ color: procrastination.color }}>{analytics.procrastinationIndex}</span>
          }
          sub={`평균 ${analytics.avgDaysToComplete}일 소요`}
          subTone={procrastination.tone}
          rightSlot={
            <Badge variant={procrastination.variant} className="whitespace-nowrap shrink-0">
              {procrastination.label}
            </Badge>
          }
        />

        <MetricCard
          label="서브태스크"
          value={
            <span>
              {analytics.subtaskCompletionRate}
              <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                %
              </span>
            </span>
          }
          sub={`${analytics.completedSubtasks}/${analytics.totalSubtasks}건 완료`}
          rightSlot={<UiIcon name="list" size={15} className="text-[var(--ct-text-muted)]" />}
        />

        <MetricCard
          label="기한 준수"
          value={
            <span>
              {analytics.onTimeTasks}
              <span className="ml-0.5 text-ct-control font-semibold text-[var(--ct-text-muted)]">
                건
              </span>
            </span>
          }
          sub={`지연 ${analytics.lateTasks}건 · 미설정 ${analytics.noDeadlineTasks}건`}
          subTone={analytics.lateTasks > 0 ? 'warning' : 'success'}
          rightSlot={<UiIcon name="clock" size={15} className="text-[var(--ct-text-muted)]" />}
        />
      </section>

      {/* 주별 생성 vs 완료 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader icon="insights" title="주별 생성 vs 완료" meta="최근 8주간 할 일 흐름" />
        <div className="p-4">
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.weeklyCompletion}
                margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--ct-border-hairline)" />
                <XAxis
                  dataKey="week"
                  tick={{ fontSize: 13, fill: 'var(--ct-text-muted)', fontWeight: 600 }}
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
                  dataKey="created"
                  name="생성"
                  fill="var(--ct-cat-cobalt)"
                  radius={[4, 4, 0, 0]}
                />
                <Bar dataKey="done" name="완료" fill="var(--ct-success)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-center gap-5 mt-3">
            <div className="flex items-center gap-1.5 text-ct-meta font-medium text-[var(--ct-text-secondary)]">
              <span className="size-2.5 rounded-[3px] bg-[var(--ct-cat-cobalt)]" />
              <span>생성</span>
            </div>
            <div className="flex items-center gap-1.5 text-ct-meta font-medium text-[var(--ct-text-secondary)]">
              <span className="size-2.5 rounded-[3px] bg-[var(--ct-success)]" />
              <span>완료</span>
            </div>
          </div>
        </div>
      </SurfacePanel>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="clock"
            title="할 일 수명 분포"
            meta="생성에서 완료까지 걸리는 일수"
          />
          <div className="p-4 h-[200px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.lifespanDistribution}
                margin={{ top: 6, right: 6, left: -20, bottom: 0 }}
              >
                <XAxis
                  dataKey="bucket"
                  tick={{ fontSize: 13, fill: 'var(--ct-text-muted)', fontWeight: 600 }}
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
                <Bar dataKey="count" name="건수" radius={[5, 5, 0, 0]}>
                  {analytics.lifespanDistribution.map((entry, idx) => (
                    <Cell
                      key={entry.bucket}
                      fill={LIFESPAN_COLORS[idx] || 'var(--ct-text-muted)'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SurfacePanel>

        <SurfacePanel className="overflow-hidden">
          <PanelHeader icon="agenda" title="상태별 분포" meta={`총 ${analytics.totalTasks}건`} />
          <div className="p-4 flex items-center gap-6">
            <div className="relative size-[140px] shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.statusDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={42}
                    outerRadius={64}
                    paddingAngle={3}
                    dataKey="count"
                    stroke="none"
                  >
                    {analytics.statusDistribution.map((entry) => (
                      <Cell
                        key={entry.status}
                        fill={STATUS_COLORS[entry.status] || 'var(--ct-text-muted)'}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<StatusTooltip />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">합계</span>
                <span className="font-display text-ct-panel font-bold text-[var(--ct-text-primary)] ct-tnum">
                  {analytics.totalTasks}
                </span>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              {analytics.statusDistribution.map((s) => (
                <HairlineRow key={s.status}>
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: STATUS_COLORS[s.status] || 'var(--ct-text-muted)',
                      }}
                    />
                    <span className="text-ct-body font-medium text-[var(--ct-text-primary)] truncate">
                      {s.label}
                    </span>
                  </div>
                  <span className="text-ct-body font-bold text-[var(--ct-text-primary)] ct-tnum shrink-0">
                    {s.count}건
                  </span>
                </HairlineRow>
              ))}
            </div>
          </div>
        </SurfacePanel>
      </div>

      {analytics.totalSubtasks > 0 && (
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="checkCircle"
            title="서브태스크 완료 진행"
            meta={
              <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
                {analytics.subtaskCompletionRate}%
              </Badge>
            }
          />
          <div className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex-1 h-2.5 bg-[var(--ct-bg-subtle)] rounded-[var(--ct-radius-pill)] overflow-hidden">
                <div
                  className="h-full bg-[var(--ct-accent)] rounded-[var(--ct-radius-pill)] transition-[width] duration-700 ease-[var(--ct-ease)]"
                  style={{ width: `${analytics.subtaskCompletionRate}%` }}
                />
              </div>
              <span className="text-ct-body font-bold text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap shrink-0">
                {analytics.subtaskCompletionRate}%
              </span>
            </div>

            <div className="flex items-center gap-5 text-ct-meta font-medium text-[var(--ct-text-secondary)] ct-tnum">
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--ct-accent)]" />
                <span>완료 {analytics.completedSubtasks}건</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--ct-border-strong)]" />
                <span>미완료 {analytics.totalSubtasks - analytics.completedSubtasks}건</span>
              </div>
            </div>
          </div>
        </SurfacePanel>
      )}

      {analytics.overdueTasks.length > 0 && (
        <SurfacePanel className="overflow-hidden border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)]">
          <PanelHeader
            icon="alert"
            title="기한 초과 할 일"
            meta={
              <Badge variant="danger" className="ct-tnum whitespace-nowrap shrink-0">
                {analytics.overdueTasks.length}건
              </Badge>
            }
          />
          <div className="px-4 py-1.5">
            {analytics.overdueTasks.map((task) => (
              <HairlineRow key={task.id}>
                <div className="min-w-0 flex-1">
                  <div className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                    {task.title}
                  </div>
                  <div className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                    기한: {format(new Date(task.deadline), 'M월 d일', { locale: ko })}
                  </div>
                </div>
                <Badge variant="danger" className="ct-tnum whitespace-nowrap shrink-0">
                  +{task.daysOverdue}일
                </Badge>
              </HairlineRow>
            ))}
          </div>
        </SurfacePanel>
      )}

      {analytics.totalTasks === 0 && (
        <SurfacePanel>
          <EmptyState
            spot="empty-calendar"
            compact
            title="할 일 데이터가 없습니다"
            description="할 일을 생성하면 실행력 분석이 시작됩니다."
          />
        </SurfacePanel>
      )}
    </div>
  )
}
