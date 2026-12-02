'use client'

import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ConfirmAlertDialog, UiIcon } from '@/components/system'
import { SEQUOIA_CATEGORY_SWATCHES, DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useUpdateCategory, useCategories } from '@/hooks/useCalendarQueries'

export function EditCategoryDialog() {
  const editingCategory = useCalendarStore((s) => s.editingCategory)
  const closeEditCategory = useCalendarStore((s) => s.closeEditCategory)
  const { mutate: updateCategory, isPending } = useUpdateCategory()
  const { data: categories = [] } = useCategories()

  const [name, setName] = useState('')
  const [hexColor, setHexColor] = useState<string>(DEFAULT_CATEGORY_HEX)
  const [confirmDuplicateOpen, setConfirmDuplicateOpen] = useState(false)

  useEffect(() => {
    if (editingCategory) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(editingCategory.name)
      setHexColor(normalizeCategoryColor(editingCategory.hex_color))
      setConfirmDuplicateOpen(false)
    }
  }, [editingCategory])

  const executeUpdate = () => {
    if (!editingCategory || !name.trim()) return
    updateCategory(
      {
        id: editingCategory.id,
        name: name.trim(),
        hexColor,
      },
      {
        onSuccess: () => {
          closeEditCategory()
        },
      }
    )
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingCategory || !name.trim()) return

    const trimmedName = name.trim()
    const isNameDuplicate = categories.some(
      (c) => c.id !== editingCategory.id && c.name === trimmedName
    )
    if (isNameDuplicate) {
      toast.error('이미 존재하는 카테고리 이름입니다.')
      return
    }

    const normalizedNext = normalizeCategoryColor(hexColor).toLowerCase()
    const isColorDuplicate = categories.some(
      (c) =>
        c.id !== editingCategory.id &&
        normalizeCategoryColor(c.hex_color).toLowerCase() === normalizedNext
    )
    if (isColorDuplicate) {
      setConfirmDuplicateOpen(true)
      return
    }

    executeUpdate()
  }

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setConfirmDuplicateOpen(false)
      closeEditCategory()
    }
  }

  const hasCustomLegacyColor =
    Boolean(hexColor) &&
    !SEQUOIA_CATEGORY_SWATCHES.some(
      (s) => s.hex.toLowerCase() === normalizeCategoryColor(hexColor).toLowerCase()
    )

  return (
    <>
      <Dialog open={Boolean(editingCategory)} onOpenChange={handleOpenChange} modal>
        <DialogContent className="sm:max-w-[400px]" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>카테고리 수정</DialogTitle>
            <DialogDescription className="sr-only">
              카테고리의 이름과 색상을 수정합니다.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label
                htmlFor="category-name"
                className="text-ct-control font-semibold text-[var(--ct-text-primary)]"
              >
                카테고리 이름
              </Label>
              <Input
                id="category-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="카테고리 이름을 입력하세요"
                required
              />
            </div>

            <div className="space-y-2.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                색상 지정
              </Label>
              <div className="flex flex-wrap items-center gap-2.5">
                {SEQUOIA_CATEGORY_SWATCHES.map((swatch) => {
                  const selected =
                    normalizeCategoryColor(hexColor).toLowerCase() === swatch.hex.toLowerCase()
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setHexColor(swatch.hex)}
                      title={swatch.label}
                      aria-label={swatch.label}
                      className={`size-6 rounded-full flex items-center justify-center transition-transform hover:scale-105 ${
                        selected
                          ? 'ring-2 ring-offset-2 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-elevated)] scale-105'
                          : ''
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    >
                      {selected && (
                        <UiIcon name="check" size={12} className="text-[var(--ct-accent-fg)]" />
                      )}
                    </button>
                  )
                })}
                {hasCustomLegacyColor && (
                  <button
                    type="button"
                    onClick={() => setHexColor(hexColor)}
                    title="현재 색상"
                    aria-label="현재 색상"
                    className="size-6 rounded-full flex items-center justify-center ring-2 ring-offset-2 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-elevated)]"
                    style={{ backgroundColor: normalizeCategoryColor(hexColor) }}
                  >
                    <UiIcon name="check" size={12} className="text-[var(--ct-accent-fg)]" />
                  </button>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeEditCategory}
                className="whitespace-nowrap shrink-0"
              >
                취소
              </Button>
              <Button
                type="submit"
                variant="accent"
                disabled={isPending || !name.trim()}
                className="whitespace-nowrap shrink-0"
              >
                {isPending ? '저장 중...' : '저장'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmAlertDialog
        open={confirmDuplicateOpen}
        onOpenChange={setConfirmDuplicateOpen}
        title="카테고리 색상 중복"
        description="기존 카테고리와 색상이 중복되었습니다. 이대로 수정할까요?"
        confirmLabel="수정"
        onConfirm={() => {
          setConfirmDuplicateOpen(false)
          executeUpdate()
        }}
      />
    </>
  )
}
