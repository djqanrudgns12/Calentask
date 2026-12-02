'use client'

/**
 * MobileCategoryBar — 모바일 전용 접이식 카테고리 필터 바
 */

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CategoryPopoverContent } from './GlobalCategoryFilter'
import { CategoryPresetMenu } from './CategoryPresetMenu'

export function MobileCategoryBar() {
  const activeCategories = useCalendarStore((s) => s.activeCategories)
  const setActiveCategories = useCalendarStore((s) => s.setActiveCategories)
  const isCategoryBarExpanded = useCalendarStore((s) => s.isCategoryBarExpanded)
  const setCategoryBarExpanded = useCalendarStore((s) => s.setCategoryBarExpanded)
  const { data: categories = [] } = useCategories()
  const [popoverOpen, setPopoverOpen] = useState(false)

  const activeCategoryObjects = categories.filter((cat) => activeCategories.includes(cat.id))
  const activeCount = activeCategoryObjects.length

  const toggleCategory = (id: string) => {
    const newCats = activeCategories.includes(id)
      ? activeCategories.filter((c) => c !== id)
      : [...activeCategories, id]
    setActiveCategories(newCats)
  }

  return (
    <div className="md:hidden px-1.5 pt-1 pb-1">
      <AnimatePresence initial={false}>
        {!isCategoryBarExpanded ? (
          <motion.div
            key="collapsed"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: 'easeInOut' }}
          >
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setCategoryBarExpanded(true)}
              className="h-8 gap-1.5 whitespace-nowrap shrink-0"
            >
              <UiIcon name="folder" size={13.5} className="text-[var(--ct-text-secondary)]" />
              <span className="text-ct-control-sm">카테고리</span>
              {activeCount > 0 && (
                <Badge variant="accent" className="h-[19px] px-1.5 text-ct-micro ct-tnum whitespace-nowrap shrink-0">
                  {activeCount}
                </Badge>
              )}
              <UiIcon name="chevronDown" size={12.5} className="text-[var(--ct-text-muted)]" />
            </Button>
          </motion.div>
        ) : (
          <motion.div
            key="expanded"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
          >
            <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar touch-pan-x snap-x py-0.5">
              <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                <PopoverTrigger className="inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control-sm font-medium text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] transition-colors whitespace-nowrap shrink-0 snap-start cursor-pointer">
                  <UiIcon name="folder" size={13.5} className="text-[var(--ct-text-secondary)]" />
                  <span>카테고리</span>
                  {activeCount > 0 && (
                    <Badge variant="accent" className="h-[19px] px-1.5 text-ct-micro ct-tnum whitespace-nowrap shrink-0">
                      {activeCount}
                    </Badge>
                  )}
                </PopoverTrigger>
                <PopoverContent className="w-72 p-0 overflow-hidden" align="start" sideOffset={6}>
                  <CategoryPopoverContent />
                </PopoverContent>
              </Popover>

              {activeCategoryObjects.map((cat) => {
                const safeColor = normalizeCategoryColor(cat.hex_color)
                return (
                  <div
                    key={cat.id}
                    style={getCategoryTintVars(safeColor)}
                    className="inline-flex h-8 items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] pl-2 pr-1 text-ct-micro font-medium text-[var(--ct-text-primary)] whitespace-nowrap shrink-0 snap-start"
                  >
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: safeColor }}
                    />
                    <span className="max-w-[96px] truncate">{cat.name}</span>
                    <button
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      aria-label={`${cat.name} 필터 해제`}
                      className="inline-flex size-4 items-center justify-center rounded-[4px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors shrink-0"
                    >
                      <UiIcon name="close" size={11} />
                    </button>
                  </div>
                )
              })}

              <div className="shrink-0 snap-start">
                <CategoryPresetMenu />
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => setCategoryBarExpanded(false)}
                className="h-7 w-7 shrink-0 snap-end"
                title="카테고리 바 접기"
                aria-label="카테고리 바 접기"
              >
                <UiIcon name="chevronUp" size={13} />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
