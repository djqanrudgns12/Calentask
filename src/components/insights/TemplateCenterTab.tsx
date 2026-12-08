'use client'

import { useState, useMemo } from 'react'
import dynamic from 'next/dynamic'
import { formatDistanceToNow } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Medal, TrendingDown, TrendingUp, Trophy } from 'lucide-react'
import { toast } from 'sonner'
import { useAllTemplatesSummary, useDeleteTemplate } from '@/hooks/useInsightsQueries'
import { useSharedPeriodStore, getDatesForPreset } from '@/store/useSharedPeriodStore'
import type { ActivityTemplate } from '@/app/actions/insights'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import {
  ConfirmAlertDialog,
  EmptyState,
  PageShell,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import SharedPeriodDropdown from './SharedPeriodDropdown'
import { TemplateSparkline } from './TemplateSparkline'

const LazyTemplateFormDialog = dynamic(
  () => import('./TemplateFormDialog').then((m) => m.TemplateFormDialog),
  { ssr: false },
)
const LazyTemplateAnalyticsModal = dynamic(
  () => import('./TemplateAnalyticsModal').then((m) => m.TemplateAnalyticsModal),
  { ssr: false },
)

export default function TemplateCenterTab() {
  const { preset, customRange, isLoaded } = useSharedPeriodStore()
  const {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    trendType,
    currentLabel,
    prevLabel,
  } = getDatesForPreset(preset, customRange)

  const {
    data: summaries = [],
    isLoading,
    error,
    isFetching,
    isPlaceholderData,
  } = useAllTemplatesSummary(
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    trendType,
  )
  const { mutate: deleteTemplate } = useDeleteTemplate()

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<ActivityTemplate | null>(null)
  const [analyticsTemplateId, setAnalyticsTemplateId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(
    null,
  )

  const ranked = useMemo(
    () => [...summaries].sort((a, b) => b.currentMonthHours - a.currentMonthHours),
    [summaries],
  )

  const totalMonthHours = useMemo(
    () => ranked.reduce((acc, s) => acc + s.currentMonthHours, 0),
    [ranked],
  )

  const handleCreateNew = () => {
    setEditingTemplate(null)
    setIsFormOpen(true)
  }

  const handleEdit = (summary: (typeof summaries)[0]) => {
    const catIds = summary.categoryIds || []
    setEditingTemplate({
      id: summary.templateId,
      title: summary.title,
      category_id: catIds[0] || '',
      category_ids: catIds,
      duration_minutes: summary.templateDurationMinutes,
      hex_color: summary.hexColor,
      default_start_time: summary.templateStartTime,
      custom_unit_enabled: summary.customUnitEnabled,
      custom_unit_minutes: summary.customUnitMinutes,
    } as ActivityTemplate)
    setIsFormOpen(true)
  }

  const getMedalIcon = (idx: number) => {
    if (idx === 0) return <Trophy size={13} className="text-[var(--ct-warning)] shrink-0" />
    if (idx === 1) return <Medal size={13} className="text-[var(--ct-text-secondary)] shrink-0" />
    if (idx === 2) return <Medal size={13} className="text-[var(--ct-cat-ochre)] shrink-0" />
    return null
  }

  const getChangePercent = (current: number, prev: number) => {
    if (prev === 0) return current > 0 ? 100 : 0
    return Math.round(((current - prev) / prev) * 100)
  }

  const formatMinutesText = (mins: number) => {
    if (mins === 0) return '0분'
    if (mins >= 60) {
      const h = Math.floor(mins / 60)
      const m = mins % 60
      return m > 0 ? `${h}시간 ${m}분` : `${h}시간`
    }
    return `${mins}분`
  }

  const renderTimePrimary = (mins: number) => {
    if (mins === 0) {
      return (
        <>
          <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum">
            0
          </span>
          <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ml-0.5">
            분
          </span>
        </>
      )
    }
    if (mins >= 60) {
      const h = Math.floor(mins / 60)
      const m = mins % 60
      return (
        <>
          <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum">
            {h}
          </span>
          <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ml-0.5">
            시간
          </span>
          {m > 0 && (
            <>
              <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum ml-1.5">
                {m}
              </span>
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ml-0.5">
                분
              </span>
            </>
          )}
        </>
      )
    }
    return (
      <>
        <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum">
          {mins}
        </span>
        <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ml-0.5">
          분
        </span>
      </>
    )
  }

  const analyticsTemplate = summaries.find((s) => s.templateId === analyticsTemplateId)

  if (error && !summaries.length) {
    return (
      <PageShell archetype="bento" className="min-h-full">
        <SurfaceWell
          role="alert"
          className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] p-4 text-ct-body font-medium text-[var(--ct-danger)]"
        >
          템플릿 통계를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
        </SurfaceWell>
      </PageShell>
    )
  }

  if (!isLoaded || isLoading) {
    return (
      <PageShell archetype="bento" className="min-h-full">
        <div className="space-y-4 animate-pulse">
          <div className="h-12 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          <div className="h-24 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-64 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]"
              />
            ))}
          </div>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell
      archetype="bento"
      className="min-h-full"
      innerClassName="flex flex-col gap-4 pb-10"
    >
      <div aria-busy={isFetching} className="flex flex-col gap-4">
      {/* 상단 헤더 */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-display text-ct-page leading-[1.2] font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] truncate">
              루틴 템플릿
            </h1>
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              {ranked.length}개
            </Badge>
          </div>
          <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
            자주 반복하는 일정 템플릿의 누적 투입 시간과 차시 통계를 관리합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <SharedPeriodDropdown />
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleCreateNew}
            className="whitespace-nowrap shrink-0"
          >
            <UiIcon name="plus" size={13.5} />
            <span>새 템플릿 추가</span>
          </Button>
        </div>
      </header>

      {error && (
        <SurfaceWell
          role="alert"
          className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] px-3.5 py-2.5 text-ct-meta font-medium text-[var(--ct-danger)]"
        >
          템플릿 통계를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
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

      {/* 랭킹 요약 바 */}
      {ranked.length > 0 && totalMonthHours > 0 && (
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="templates"
            title={`${currentLabel} 템플릿 랭킹`}
            meta={
              <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                총 {totalMonthHours.toFixed(1)}시간
              </Badge>
            }
          />
          <div className="p-4 space-y-3.5">
            <TooltipProvider delay={100}>
              <div className="flex h-3 rounded-[var(--ct-radius-pill)] overflow-hidden bg-[var(--ct-bg-subtle)] gap-px">
                {ranked
                  .filter((s) => s.currentMonthHours > 0)
                  .map((s) => {
                    const safeColor = normalizeCategoryColor(s.hexColor)
                    const pct = Math.round((s.currentMonthHours / totalMonthHours) * 100)
                    return (
                      <Tooltip key={s.templateId}>
                        <TooltipTrigger
                          render={
                            <button
                              type="button"
                              onClick={() => setAnalyticsTemplateId(s.templateId)}
                              aria-label={`${s.title} ${s.currentMonthHours}시간 (${pct}%)`}
                              className="h-full transition-opacity hover:opacity-85 cursor-pointer outline-none"
                              style={{
                                width: `${Math.max((s.currentMonthHours / totalMonthHours) * 100, 2)}%`,
                                backgroundColor: safeColor,
                              }}
                            />
                          }
                        />
                        <TooltipContent>
                          {s.title} · {s.currentMonthHours}h ({pct}%)
                        </TooltipContent>
                      </Tooltip>
                    )
                  })}
              </div>
            </TooltipProvider>

            <div className="flex items-center gap-2 flex-wrap">
              {ranked.slice(0, 3).map((s, idx) => {
                const safeColor = normalizeCategoryColor(s.hexColor)
                return (
                  <span
                    key={s.templateId}
                    style={getCategoryBadgeStyle(safeColor)}
                    className="inline-flex items-center gap-1.5 rounded-[var(--ct-radius-control)] border px-2 py-1 text-ct-control-sm font-semibold whitespace-nowrap shrink-0 ct-tnum"
                  >
                    {getMedalIcon(idx)}
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: safeColor }}
                    />
                    <span className="max-w-[140px] truncate">{s.title}</span>
                    <span>{s.currentMonthHours}h</span>
                  </span>
                )
              })}
            </div>
          </div>
        </SurfacePanel>
      )}

      {/* 템플릿 카드 그리드 */}
      {ranked.length === 0 ? (
        <SurfacePanel>
          <EmptyState
            spot="empty-calendar"
            compact
            title="등록된 루틴 템플릿이 없습니다"
            description="첫 번째 템플릿을 만들어 반복 일정과 투입 시간을 추적해 보세요."
            action={
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleCreateNew}
                className="whitespace-nowrap"
              >
                <UiIcon name="plus" size={13} />
                <span>첫 템플릿 만들기</span>
              </Button>
            }
          />
        </SurfacePanel>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {ranked.map((summary) => {
            const changePercent = getChangePercent(
              summary.currentMonthHours,
              summary.prevMonthHours,
            )
            const isPositive = changePercent > 0
            const isNeutral = changePercent === 0
            const safeColor = normalizeCategoryColor(summary.hexColor)
            const catNames = summary.categoryNames.length > 0 ? summary.categoryNames : ['미분류']

            return (
              <SurfacePanel
                key={summary.templateId}
                style={getCategoryLeftStripStyle(safeColor)}
                className="overflow-hidden border-l-[3px] flex flex-col justify-between"
              >
                <PanelHeader
                  title={summary.title}
                  meta={
                    summary.customUnitEnabled ? (
                      <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
                        {summary.customUnitMinutes}분/1차시
                      </Badge>
                    ) : undefined
                  }
                  actions={
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`${summary.title} 메뉴`}
                            className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                          />
                        }
                      >
                        <UiIcon name="dots" size={14} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => handleEdit(summary)}>
                          <UiIcon name="edit" size={13} />
                          <span>편집</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          destructive
                          onClick={() =>
                            setDeleteTarget({
                              id: summary.templateId,
                              title: summary.title,
                            })
                          }
                        >
                          <UiIcon name="trash" size={13} />
                          <span>삭제</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  }
                />

                <div className="p-4 flex flex-col gap-3.5 flex-1">
                  {/* 카테고리 배지 */}
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {catNames.map((catName, idx) => (
                      <span
                        key={`${catName}-${idx}`}
                        style={getCategoryBadgeStyle(safeColor)}
                        className="inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-ct-micro font-semibold max-w-[140px] truncate whitespace-nowrap shrink-0"
                      >
                        <span
                          className="size-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: safeColor }}
                        />
                        <span className="truncate">{catName}</span>
                      </span>
                    ))}
                  </div>

                  {/* 현재/이전 기간 통계 */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        {currentLabel}
                      </span>
                      {preset !== 'all' && !isNeutral && (
                        <Badge
                          variant={isPositive ? 'success' : 'danger'}
                          className="ct-tnum whitespace-nowrap shrink-0"
                        >
                          {isPositive ? (
                            <TrendingUp size={10.5} />
                          ) : (
                            <TrendingDown size={10.5} />
                          )}
                          {Math.abs(changePercent)}%
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      {summary.customUnitEnabled ? (
                        <>
                          <span className="font-display text-[24px] leading-none font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] ct-tnum">
                            {summary.currentMonthUnits}
                          </span>
                          <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                            차시
                          </span>
                          <span className="text-ct-meta text-[var(--ct-text-muted)]">/</span>
                          <span className="text-ct-meta font-medium text-[var(--ct-text-secondary)] ct-tnum">
                            {formatMinutesText(summary.currentMonthMinutes)}
                          </span>
                        </>
                      ) : (
                        <>
                          {renderTimePrimary(summary.currentMonthMinutes)}
                          <span className="text-ct-meta text-[var(--ct-text-muted)] ml-0.5">
                            /
                          </span>
                          <span className="text-ct-meta font-medium text-[var(--ct-text-secondary)] ct-tnum">
                            {summary.currentMonthCount}회
                          </span>
                        </>
                      )}
                    </div>

                    {preset !== 'all' && (
                      <SurfaceWell className="inline-flex items-baseline gap-1.5 px-2.5 py-1 text-ct-meta ct-tnum w-fit">
                        <span className="font-medium text-[var(--ct-text-muted)]">
                          {prevLabel}:
                        </span>
                        {summary.customUnitEnabled ? (
                          <>
                            <span className="font-semibold text-[var(--ct-text-primary)]">
                              {summary.prevMonthUnits}차시
                            </span>
                            <span className="text-[var(--ct-text-muted)]">/</span>
                            <span className="font-medium text-[var(--ct-text-secondary)]">
                              {formatMinutesText(summary.prevMonthMinutes)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-semibold text-[var(--ct-text-primary)]">
                              {formatMinutesText(summary.prevMonthMinutes)}
                            </span>
                            <span className="text-[var(--ct-text-muted)]">/</span>
                            <span className="font-semibold text-[var(--ct-text-primary)]">
                              {summary.prevMonthCount}회
                            </span>
                          </>
                        )}
                      </SurfaceWell>
                    )}
                  </div>

                  {/* 스파크라인 */}
                  <SurfaceWell className="h-[46px] w-full px-2 py-1">
                    <TemplateSparkline
                      id={summary.templateId}
                      color={safeColor}
                      values={
                        summary.customUnitEnabled
                          ? summary.dailyTrendUnits.map((point) => point.units)
                          : summary.dailyTrend.map((point) => point.minutes)
                      }
                    />
                  </SurfaceWell>

                  {/* 총 누적 & 마지막 수행 */}
                  <div className="space-y-1 text-ct-meta ct-tnum">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <UiIcon
                        name="insights"
                        size={12.5}
                        className="text-[var(--ct-text-muted)] shrink-0"
                      />
                      <span className="font-medium text-[var(--ct-text-muted)] shrink-0">
                        총 누적:
                      </span>
                      {summary.customUnitEnabled ? (
                        <span className="font-semibold text-[var(--ct-text-primary)] truncate">
                          {summary.totalUnits}차시 · {formatMinutesText(summary.totalMinutes)}
                        </span>
                      ) : (
                        <span className="font-semibold text-[var(--ct-text-primary)] truncate">
                          {formatMinutesText(summary.totalMinutes)} · {summary.totalCount}회
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <UiIcon
                        name="calendar"
                        size={12.5}
                        className="text-[var(--ct-text-muted)] shrink-0"
                      />
                      <span className="font-medium text-[var(--ct-text-muted)] shrink-0">
                        마지막 수행:
                      </span>
                      <span className="font-semibold text-[var(--ct-text-primary)] truncate">
                        {summary.lastPerformedAt
                          ? formatDistanceToNow(new Date(summary.lastPerformedAt), {
                              addSuffix: true,
                              locale: ko,
                            })
                          : '기록 없음'}
                      </span>
                    </div>
                  </div>

                  {/* 상세 통계 버튼 */}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAnalyticsTemplateId(summary.templateId)}
                    className="w-full mt-auto whitespace-nowrap"
                  >
                    <UiIcon name="insights" size={13.5} />
                    <span>상세 통계 보기</span>
                  </Button>
                </div>
              </SurfacePanel>
            )
          })}
        </div>
      )}

      {/* 폼 다이얼로그 */}
      {isFormOpen && (
        <LazyTemplateFormDialog
          isOpen={isFormOpen}
          onClose={() => setIsFormOpen(false)}
          editingTemplate={editingTemplate}
        />
      )}

      {/* 상세 통계 중앙 모달 (DEF-09: customUnitEnabled & customUnitMinutes 전달) */}
      {analyticsTemplateId && (
        <LazyTemplateAnalyticsModal
          key={analyticsTemplateId}
          templateId={analyticsTemplateId}
          templateTitle={analyticsTemplate?.title || ''}
          templateColor={analyticsTemplate?.hexColor || ''}
          customUnitEnabled={analyticsTemplate?.customUnitEnabled}
          customUnitMinutes={analyticsTemplate?.customUnitMinutes}
          onClose={() => setAnalyticsTemplateId(null)}
        />
      )}

      {/* DEF-12: 삭제 확인 다이얼로그 */}
      <ConfirmAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="템플릿 삭제"
        description={
          deleteTarget
            ? `'${deleteTarget.title}' 템플릿을 삭제하시겠습니까?`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (!deleteTarget) return
          const id = deleteTarget.id
          setDeleteTarget(null)
          deleteTemplate(id)
          toast.success('템플릿을 삭제했습니다.')
        }}
      />
      </div>
    </PageShell>
  )
}
