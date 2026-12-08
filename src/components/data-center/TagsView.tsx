'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTagsManagement } from '@/hooks/useTagsManagement'
import { useDeleteCategory } from '@/hooks/useCalendarQueries'
import { useCalendarStore } from '@/store/useCalendarStore'
import { DEFAULT_CATEGORY_HEX, SEQUOIA_CATEGORY_SWATCHES } from '@/config/palette'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { SYS_ANNIVERSARY_CATEGORY } from '@/lib/systemCategories'
import { cn } from '@/lib/utils'
import {
  ConfirmAlertDialog,
  EmptyState,
  InspectorSplit,
  PageShell,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SmartInsightWidget } from './components/SmartInsightWidget'
import { CategoryDetailPanel } from './components/CategoryDetailPanel'

export function TagsView() {
  const {
    categories,
    isCategoriesLoading,
    allActivities,
    thisMonthStats,
    isOverviewLoading,
    isOverviewError,
    refetchOverview,
    newCatName,
    setNewCatName,
    newCatColor,
    setNewCatColor,
    handleCreate,
    isCreating,
    getUsageCount,
    getTotalUsageCount,
  } = useTagsManagement()

  const deleteCategory = useDeleteCategory()
  const openEditCategory = useCalendarStore((s) => s.openEditCategory)

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)

  // 초기 기본 색상을 Sequoia 팔레트 기본값으로 정합
  useEffect(() => {
    const isInPalette = SEQUOIA_CATEGORY_SWATCHES.some(
      (s) => s.hex.toLowerCase() === newCatColor.toLowerCase(),
    )
    if (!isInPalette) {
      setNewCatColor(DEFAULT_CATEGORY_HEX)
    }
  }, [newCatColor, setNewCatColor])

  const selectedCategory = useMemo(
    () => categories?.find((c) => c.id === selectedCategoryId) || null,
    [categories, selectedCategoryId],
  )

  const selectedActivities = useMemo(() => {
    if (!selectedCategory) return []
    return (
      allActivities?.filter((a) => a.categories?.some((c) => c.id === selectedCategory.id)) || []
    )
  }, [allActivities, selectedCategory])

  const totalUsage = getTotalUsageCount()
  const isOverviewUnavailable = isOverviewLoading || isOverviewError

  const selectCategory = (catId: string) => {
    setSelectedCategoryId(catId)
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setMobileInspectorOpen(true)
    }
  }

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    deleteCategory.mutate(target.id, {
      onSuccess: () => {
        if (selectedCategoryId === target.id) {
          setSelectedCategoryId(null)
          setMobileInspectorOpen(false)
        }
        toast.success(`'${target.name}' 카테고리를 삭제했습니다.`)
      },
      onError: () => {
        toast.error('카테고리 삭제에 실패했습니다.')
      },
    })
  }

  return (
    <PageShell archetype="bento" innerClassName="flex flex-col gap-4 pb-10">
      {/* 상단 실측 요약 KPI */}
      <SmartInsightWidget
        categories={categories || null}
        getUsageCount={getUsageCount}
        activities={allActivities || []}
        totalUsageCount={totalUsage}
        thisMonthStats={thisMonthStats}
        isLoading={isOverviewLoading}
        isError={isOverviewError}
        onRetry={() => void refetchOverview()}
      />

      {isOverviewError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--ct-radius-panel)] border border-[color-mix(in_srgb,var(--ct-danger)_35%,transparent)] bg-[var(--ct-danger-soft)] px-4 py-2.5 text-ct-body text-[var(--ct-danger)]">
          <div className="flex items-center gap-2">
            <UiIcon name="alert" size={15} />
            <span>카테고리 사용량 지표를 불러오지 못했습니다.</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void refetchOverview()}
            className="whitespace-nowrap shrink-0"
          >
            다시 시도
          </Button>
        </div>
      )}

      {/* 메인 좌우 스플릿 */}
      <InspectorSplit
        inspectorTitle={selectedCategory ? selectedCategory.name : '카테고리 상세 정보'}
        inspectorOpenMobile={mobileInspectorOpen}
        onInspectorOpenMobileChange={setMobileInspectorOpen}
        inspectorWidthClass="lg:grid-cols-[minmax(0,1fr)_380px]"
        main={
          <div className="flex flex-col gap-4 min-w-0">
            {/* 새 카테고리 만들기 */}
            <SurfacePanel className="overflow-hidden">
              <PanelHeader icon="plus" title="새 카테고리 만들기" />
              <div className="p-4 space-y-3.5">
                <div className="flex items-center gap-2">
                  <Input
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="카테고리 이름을 입력하세요 (예: 사이드프로젝트)"
                    className="flex-1"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreate()
                    }}
                  />
                  <Button
                    type="button"
                    onClick={handleCreate}
                    disabled={isCreating || !newCatName.trim()}
                    className="whitespace-nowrap shrink-0"
                  >
                    {isCreating ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <UiIcon name="plus" size={14} />
                    )}
                    추가
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <span className="text-ct-control font-medium text-[var(--ct-text-muted)] mr-1 whitespace-nowrap shrink-0">
                    색상
                  </span>
                  {SEQUOIA_CATEGORY_SWATCHES.map((swatch) => {
                    const active = newCatColor.toLowerCase() === swatch.hex.toLowerCase()
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        aria-label={`${swatch.label} 색상 선택`}
                        title={swatch.label}
                        onClick={() => setNewCatColor(swatch.hex)}
                        className={cn(
                          'size-6 rounded-full border border-[var(--ct-border-strong)] transition-transform duration-[120ms] shrink-0',
                          active
                            ? 'scale-110 ring-2 ring-[var(--ct-accent)] ring-offset-2 ring-offset-[var(--ct-bg-canvas)]'
                            : 'hover:scale-105',
                        )}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    )
                  })}
                </div>
              </div>
            </SurfacePanel>

            {/* 생성된 카테고리 관리 */}
            <SurfacePanel className="overflow-hidden flex-1 flex flex-col">
              <PanelHeader
                icon="tags"
                title="생성된 카테고리 관리"
                meta={
                  <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                    {categories?.length ?? 0}개
                  </Badge>
                }
              />

              <div className="p-4">
                {isCategoriesLoading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-ct-body text-[var(--ct-text-muted)]">
                    <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
                    카테고리를 불러오는 중…
                  </div>
                ) : categories && categories.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {categories.map((cat) => {
                      const usageCount = getUsageCount(cat.id)
                      const sharePercent =
                        !isOverviewUnavailable && totalUsage > 0
                          ? Math.round((usageCount / totalUsage) * 100)
                          : 0
                      const isSelected = selectedCategoryId === cat.id
                      const isSystemCategory = cat.id === SYS_ANNIVERSARY_CATEGORY.id
                      const safeHex = normalizeCategoryColor(cat.hex_color)
                      const tintVars = getCategoryTintVars(safeHex)

                      return (
                        <SurfaceWell
                          key={cat.id}
                          role="button"
                          tabIndex={0}
                          style={tintVars}
                          onClick={() => selectCategory(cat.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              selectCategory(cat.id)
                            }
                          }}
                          className={cn(
                            'p-3.5 text-left transition-colors duration-[120ms] cursor-pointer flex flex-col justify-between gap-3',
                            isSelected
                              ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                              : 'hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span
                                className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                                style={{ backgroundColor: safeHex }}
                              />
                              <span className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)]">
                                {cat.name}
                              </span>
                              <Badge variant={isSelected ? 'accent' : 'neutral'} className="ct-tnum">
                                {isOverviewUnavailable ? '—' : usageCount}
                              </Badge>
                            </div>

                            {!isSystemCategory && (
                              <div className="flex items-center gap-1 shrink-0">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`${cat.name} 수정`}
                                  title="수정"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    openEditCategory(cat)
                                  }}
                                >
                                  <UiIcon name="edit" size={13} />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`${cat.name} 삭제`}
                                  title="삭제"
                                  disabled={deleteCategory.isPending}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setDeleteTarget({ id: cat.id, name: cat.name })
                                  }}
                                  className="hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                                >
                                  <UiIcon name="trash" size={13} />
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[var(--ct-bg-subtle)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{ width: `${sharePercent}%`, backgroundColor: safeHex }}
                              />
                            </div>
                            <span className="w-12 text-right text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum shrink-0">
                              {isOverviewUnavailable ? '—' : `${sharePercent}%`}
                            </span>
                          </div>
                        </SurfaceWell>
                      )
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon="tags"
                    title="생성된 카테고리가 없습니다"
                    description="위에서 새로운 카테고리를 추가해 보세요."
                  />
                )}
              </div>
            </SurfacePanel>
          </div>
        }
        inspector={
          <CategoryDetailPanel
            category={selectedCategory}
            usageCount={selectedCategory ? getUsageCount(selectedCategory.id) : 0}
            activities={selectedActivities}
            onEdit={
              selectedCategory && selectedCategory.id !== SYS_ANNIVERSARY_CATEGORY.id
                ? (cat) => openEditCategory(cat)
                : undefined
            }
            isLoading={isOverviewLoading}
            isError={isOverviewError}
            onRetry={() => void refetchOverview()}
          />
        }
      />

      <ConfirmAlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="카테고리 삭제"
        description={
          deleteTarget
            ? `'${deleteTarget.name}' 카테고리를 삭제할까요? 이 카테고리가 지정된 일정에서 카테고리 연결만 해제되며 일정은 유지됩니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={handleConfirmDelete}
      />
    </PageShell>
  )
}
