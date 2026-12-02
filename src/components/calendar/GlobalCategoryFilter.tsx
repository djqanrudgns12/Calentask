'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useCalendarStore } from '@/store/useCalendarStore'
import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
} from '@/hooks/useCalendarQueries'
import { SEQUOIA_CATEGORY_SWATCHES, DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { ConfirmAlertDialog, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'

export function GlobalCategoryFilter() {
  const activeCategories = useCalendarStore((s) => s.activeCategories)
  const setActiveCategories = useCalendarStore((s) => s.setActiveCategories)
  const { data: categories = [] } = useCategories()

  const [open, setOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)

  const toggleCategory = (id: string) => {
    const newCats = activeCategories.includes(id)
      ? activeCategories.filter((c) => c !== id)
      : [...activeCategories, id]
    setActiveCategories(newCats)
  }

  const activeCategoryObjects = categories.filter((cat) => activeCategories.includes(cat.id))

  const MAX_VISIBLE_TAGS = 2
  const showExpandButton = activeCategoryObjects.length > MAX_VISIBLE_TAGS
  const visibleTags = isExpanded
    ? activeCategoryObjects
    : activeCategoryObjects.slice(0, MAX_VISIBLE_TAGS)

  return (
    <div className="flex items-center gap-1.5 min-w-0 max-w-[440px]">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger className="inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control-sm font-medium text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] whitespace-nowrap shrink-0">
          <UiIcon name="folder" size={14.5} className="text-[var(--ct-text-secondary)]" />
          <span className="hidden sm:inline">카테고리</span>
          {activeCategoryObjects.length > 0 && (
            <Badge variant="accent" className="h-[19px] px-1.5 text-ct-micro ct-tnum whitespace-nowrap shrink-0">
              {activeCategoryObjects.length}
            </Badge>
          )}
        </PopoverTrigger>

        <PopoverContent className="w-76 p-0 overflow-hidden" align="start" sideOffset={6}>
          <CategoryPopoverContent />
        </PopoverContent>
      </Popover>

      {activeCategoryObjects.length > 0 && (
        <div className="hidden sm:block h-4 w-px bg-[var(--ct-border-hairline)] shrink-0" />
      )}

      <div className="flex items-center gap-1 min-w-0 overflow-hidden">
        {visibleTags.map((cat) => {
          const safeColor = normalizeCategoryColor(cat.hex_color)
          return (
            <div
              key={cat.id}
              style={getCategoryTintVars(safeColor)}
              className="inline-flex h-7 items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] pl-2 pr-1 text-ct-micro font-medium text-[var(--ct-text-primary)] whitespace-nowrap shrink-0"
            >
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: safeColor }}
              />
              <span className="max-w-[88px] truncate">{cat.name}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  toggleCategory(cat.id)
                }}
                aria-label={`${cat.name} 필터 해제`}
                className="inline-flex size-4 items-center justify-center rounded-[4px] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors shrink-0"
              >
                <UiIcon name="close" size={11} />
              </button>
            </div>
          )
        })}

        {showExpandButton && !isExpanded && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setIsExpanded(true)}
            className="h-7 ct-tnum whitespace-nowrap shrink-0"
          >
            +{activeCategoryObjects.length - MAX_VISIBLE_TAGS}
          </Button>
        )}

        {showExpandButton && isExpanded && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setIsExpanded(false)}
            className="h-7 whitespace-nowrap shrink-0"
          >
            접기
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * 카테고리 팝오버 내부 UI — 공유 컴포넌트
 * GlobalCategoryFilter(PC)와 MobileCategoryBar(모바일) 양쪽에서 재사용됩니다.
 */
export function CategoryPopoverContent() {
  const activeCategories = useCalendarStore((s) => s.activeCategories)
  const setActiveCategories = useCalendarStore((s) => s.setActiveCategories)
  const openEditCategory = useCalendarStore((s) => s.openEditCategory)
  const { data: categories = [] } = useCategories()
  const { mutate: createCategory, isPending: isCreating } = useCreateCategory()
  const { mutate: deleteCategory, isPending: isDeleting } = useDeleteCategory()

  const [newCategoryName, setNewCategoryName] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [pendingDuplicateCreate, setPendingDuplicateCreate] = useState<{
    name: string
    hexColor: string
  } | null>(null)
  const [categoryToDelete, setCategoryToDelete] = useState<{
    id: string
    name: string
  } | null>(null)

  const toggleCategory = (id: string) => {
    const newCats = activeCategories.includes(id)
      ? activeCategories.filter((c) => c !== id)
      : [...activeCategories, id]
    setActiveCategories(newCats)
  }

  const executeCreateCategory = (name: string, hexColor: string) => {
    createCategory(
      { name, hexColor },
      {
        onSuccess: () => {
          setNewCategoryName('')
        },
      }
    )
  }

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newCategoryName.trim()
    if (!trimmed || isCreating) return

    const isNameDuplicate = categories.some((c) => c.name === trimmed)
    if (isNameDuplicate) {
      toast.error('이미 존재하는 카테고리 이름입니다.')
      return
    }

    const usedColors = new Set(
      categories.map((c) => normalizeCategoryColor(c.hex_color).toLowerCase())
    )
    const available = SEQUOIA_CATEGORY_SWATCHES.filter(
      (swatch) => !usedColors.has(swatch.hex.toLowerCase())
    )

    if (available.length > 0) {
      executeCreateCategory(trimmed, available[0].hex)
    } else {
      setPendingDuplicateCreate({ name: trimmed, hexColor: DEFAULT_CATEGORY_HEX })
    }
  }

  const handleRequestDelete = (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation()
    if (isDeleting) return
    setCategoryToDelete({ id, name })
  }

  const confirmDeleteCategory = () => {
    if (!categoryToDelete) return
    const { id } = categoryToDelete
    setCategoryToDelete(null)
    setDeletingId(id)
    deleteCategory(id, {
      onSuccess: () => {
        setActiveCategories(activeCategories.filter((c) => c !== id))
        setDeletingId(null)
      },
      onError: () => setDeletingId(null),
    })
  }

  return (
    <>
      <PopoverHeader className="flex flex-row items-center justify-between border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2.5 space-y-0">
        <PopoverTitle className="flex items-center gap-1.5 text-ct-control font-semibold text-[var(--ct-text-primary)]">
          <UiIcon name="folder" size={15} className="text-[var(--ct-text-secondary)]" />
          <span>카테고리 관리</span>
        </PopoverTitle>
        {categories.length > 0 &&
          (activeCategories.length === categories.length ? (
            <button
              type="button"
              onClick={() => setActiveCategories([])}
              className="text-ct-micro font-semibold text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)] transition-colors whitespace-nowrap shrink-0"
            >
              전체 해제
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveCategories(categories.map((c) => c.id))}
              className="text-ct-micro font-semibold text-[var(--ct-accent)] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
            >
              전체 선택
            </button>
          ))}
      </PopoverHeader>

      <div className="max-h-[280px] overflow-y-auto p-1.5 space-y-0.5 hide-scrollbar bg-[var(--ct-bg-canvas)]">
        {categories.length === 0 ? (
          <div className="py-8 text-center text-ct-meta text-[var(--ct-text-muted)]">
            생성된 카테고리가 없습니다.
          </div>
        ) : (
          categories.map((cat) => {
            const isSelected = activeCategories.includes(cat.id)
            const isCatDeleting = deletingId === cat.id
            const safeColor = normalizeCategoryColor(cat.hex_color)

            return (
              <div
                key={cat.id}
                onClick={() => toggleCategory(cat.id)}
                className={`group relative flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] px-2 py-1.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[var(--ct-accent-soft)]'
                    : 'hover:bg-[var(--ct-bg-hover)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div onClick={(e) => e.stopPropagation()} className="flex items-center">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleCategory(cat.id)}
                      aria-label={`${cat.name} 필터 선택`}
                    />
                  </div>

                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: safeColor }}
                    />
                    <span
                      className={`text-ct-control truncate ${
                        isSelected
                          ? 'font-semibold text-[var(--ct-text-primary)]'
                          : 'font-medium text-[var(--ct-text-primary)]'
                      }`}
                    >
                      {cat.name}
                    </span>
                  </div>
                </div>

                <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                  {cat.id !== 'sys-anniversary' && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        openEditCategory(cat)
                      }}
                      className="text-[var(--ct-text-muted)] hover:text-[var(--ct-accent)]"
                      title="수정"
                      aria-label={`${cat.name} 수정`}
                    >
                      <UiIcon name="edit" size={12.5} />
                    </Button>
                  )}
                  {!cat.is_default && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => handleRequestDelete(e, cat.id, cat.name)}
                      disabled={isDeleting}
                      className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                      title="삭제"
                      aria-label={`${cat.name} 삭제`}
                    >
                      {isCatDeleting ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <UiIcon name="trash" size={12.5} />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-2.5">
        <form onSubmit={handleAddCategorySubmit} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <UiIcon
              name="plus"
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
            />
            <Input
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="새 카테고리 추가..."
              className="pl-7 h-8 text-ct-control-sm"
              disabled={isCreating}
            />
          </div>
          <Button
            type="submit"
            variant="accent"
            size="sm"
            disabled={!newCategoryName.trim() || isCreating}
            className="h-8 whitespace-nowrap shrink-0"
          >
            {isCreating ? <Loader2 className="size-3.5 animate-spin" /> : '추가'}
          </Button>
        </form>
      </div>

      <ConfirmAlertDialog
        open={Boolean(pendingDuplicateCreate)}
        onOpenChange={(open) => {
          if (!open) setPendingDuplicateCreate(null)
        }}
        title="카테고리 색상 중복"
        description="기존 카테고리와 색상이 중복되었습니다. 이대로 등록할까요?"
        confirmLabel="등록"
        onConfirm={() => {
          if (!pendingDuplicateCreate) return
          const payload = pendingDuplicateCreate
          setPendingDuplicateCreate(null)
          executeCreateCategory(payload.name, payload.hexColor)
        }}
      />

      <ConfirmAlertDialog
        open={Boolean(categoryToDelete)}
        onOpenChange={(open) => {
          if (!open) setCategoryToDelete(null)
        }}
        title="카테고리 삭제"
        description={
          categoryToDelete
            ? `'${categoryToDelete.name}' 카테고리를 삭제하시겠습니까? 관련 일정에서 이 카테고리 지정이 해제됩니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={confirmDeleteCategory}
      />
    </>
  )
}
