'use client'

import { startTransition, useState } from 'react'
import type { Category } from '@/app/actions/calendar'
import { useInsightsFilterStore } from '@/store/useInsightsFilterStore'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

export type ActivityTypeFilter = 'ALL' | 'TASK' | 'EVENT'

interface DashboardFilterBarProps {
  categories: Category[]
}

const TYPE_OPTIONS: readonly { value: ActivityTypeFilter; label: string }[] = [
  { value: 'ALL', label: '전체 보기' },
  { value: 'TASK', label: '할 일' },
  { value: 'EVENT', label: '일정' },
]

export default function DashboardFilterBar({ categories }: DashboardFilterBarProps) {
  const activityType = useInsightsFilterStore((state) => state.activityType)
  const setActivityType = useInsightsFilterStore((state) => state.setActivityType)
  const selectedCategoryIds = useInsightsFilterStore((state) => state.selectedCategoryIds)
  const setSelectedCategoryIds = useInsightsFilterStore((state) => state.setSelectedCategoryIds)
  const resetFilter = useInsightsFilterStore((state) => state.resetFilter)

  const [isCategoryOpen, setIsCategoryOpen] = useState(false)

  const toggleCategory = (id: string) => {
    startTransition(() => {
      if (selectedCategoryIds.includes(id)) {
        setSelectedCategoryIds(selectedCategoryIds.filter((catId) => catId !== id))
      } else {
        setSelectedCategoryIds([...selectedCategoryIds, id])
      }
    })
  }

  const hasActiveFilter = activityType !== 'ALL' || selectedCategoryIds.length > 0

  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      <Tabs
        value={activityType}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            startTransition(() => setActivityType(value as ActivityTypeFilter))
          }
        }}
        className="shrink-0"
      >
        <TabsList variant="segmented">
          {TYPE_OPTIONS.map((option) => (
            <TabsTrigger key={option.value} value={option.value}>
              {option.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Popover open={isCategoryOpen} onOpenChange={setIsCategoryOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="whitespace-nowrap shrink-0"
            />
          }
        >
          <UiIcon name="filter" size={12.5} className="text-[var(--ct-text-secondary)]" />
          <span>
            {selectedCategoryIds.length === 0 ? '모든 카테고리' : '카테고리'}
          </span>
          {selectedCategoryIds.length > 0 && (
            <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
              {selectedCategoryIds.length}
            </Badge>
          )}
          <UiIcon name="chevronDown" size={12} className="text-[var(--ct-text-muted)]" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-1.5">
          <div className="max-h-72 overflow-y-auto space-y-0.5">
            <button
              type="button"
              onClick={() => {
                startTransition(() => {
                  setSelectedCategoryIds([])
                })
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-ct-control font-medium transition-colors',
                selectedCategoryIds.length === 0
                  ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                  : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
              )}
            >
              <span className="truncate">모든 카테고리</span>
              {selectedCategoryIds.length === 0 && (
                <UiIcon name="check" size={13.5} className="shrink-0 text-[var(--ct-accent)]" />
              )}
            </button>

            {categories.map((cat) => {
              const isSelected = selectedCategoryIds.includes(cat.id)
              const color = normalizeCategoryColor(cat.hex_color)
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-ct-control font-medium transition-colors',
                    isSelected
                      ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-text-primary)] font-semibold'
                      : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className="size-2.5 rounded-full shrink-0 border border-[var(--ct-border-hairline)]"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  {isSelected && (
                    <UiIcon name="check" size={13.5} className="shrink-0 text-[var(--ct-accent)]" />
                  )}
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>

      {hasActiveFilter && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => startTransition(() => resetFilter())}
          className="whitespace-nowrap shrink-0 text-[var(--ct-text-muted)]"
        >
          <UiIcon name="restore" size={12} />
          <span>초기화</span>
        </Button>
      )}
    </div>
  )
}
