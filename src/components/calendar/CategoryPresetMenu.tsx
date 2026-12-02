'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ConfirmAlertDialog, UiIcon } from '@/components/system'
import { useCalendarStore } from '@/store/useCalendarStore'
import {
  useCategoryPresets,
  useCreateCategoryPreset,
  useUpdateCategoryPreset,
  useDeleteCategoryPreset,
} from '@/hooks/useCalendarQueries'
import type { CategoryPreset } from '@/app/actions/calendar'
import { cn } from '@/lib/utils'

export function CategoryPresetMenu() {
  const activeCategories = useCalendarStore((s) => s.activeCategories)
  const activePresetId = useCalendarStore((s) => s.activePresetId)
  const activePresetName = useCalendarStore((s) => s.activePresetName)
  const setActivePreset = useCalendarStore((s) => s.setActivePreset)
  const setActiveCategories = useCalendarStore((s) => s.setActiveCategories)
  const { data: presets = [], isLoading } = useCategoryPresets()

  const { mutate: createPreset, isPending: isCreating } = useCreateCategoryPreset()
  const { mutate: updatePreset } = useUpdateCategoryPreset()
  const { mutate: deletePreset } = useDeleteCategoryPreset()

  const [isOpen, setIsOpen] = useState(false)
  const [isAdding, setIsAdding] = useState(false)
  const [newPresetName, setNewPresetName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const [presetToDelete, setPresetToDelete] = useState<CategoryPreset | null>(null)

  const handleApplyPreset = (preset: CategoryPreset) => {
    setActiveCategories(preset.category_ids)
    setActivePreset(preset.id, preset.name)
    setIsOpen(false)
  }

  const handleSaveCurrentAsPreset = () => {
    if (!newPresetName.trim()) {
      toast.error('프리셋 이름을 입력해 주세요.')
      return
    }
    if (activeCategories.length === 0) {
      toast.error('현재 선택된 카테고리가 없습니다. 카테고리를 먼저 선택해 주세요.')
      return
    }
    createPreset(
      { name: newPresetName.trim(), categoryIds: activeCategories },
      {
        onSuccess: (newPreset) => {
          setIsAdding(false)
          setNewPresetName('')
          setActivePreset(newPreset.id, newPreset.name)
          toast.success('필터 프리셋을 저장했습니다.')
        },
      }
    )
  }

  const handleStartEdit = (e: React.MouseEvent, preset: CategoryPreset) => {
    e.stopPropagation()
    setEditingId(preset.id)
    setEditingName(preset.name)
  }

  const handleSaveEdit = (e: React.MouseEvent | React.KeyboardEvent, id: string) => {
    e.stopPropagation()
    if (!editingName.trim()) return
    updatePreset(
      { id, name: editingName.trim() },
      {
        onSuccess: () => {
          setEditingId(null)
          if (activePresetId === id) {
            setActivePreset(id, editingName.trim())
          }
        },
      }
    )
  }

  const handleRequestDelete = (e: React.MouseEvent, preset: CategoryPreset) => {
    e.stopPropagation()
    setPresetToDelete(preset)
  }

  const confirmDeletePreset = () => {
    if (!presetToDelete) return
    const target = presetToDelete
    setPresetToDelete(null)
    deletePreset(target.id)
    if (activePresetId === target.id) {
      setActivePreset(null, null)
    }
  }

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-control)] border px-2.5 text-ct-control-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
            activePresetId
              ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
              : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
          )}
        >
          <UiIcon
            name="star"
            size={14}
            className={activePresetId ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-muted)]'}
          />
          <span className="max-w-[120px] truncate">{activePresetName || '프리셋'}</span>
        </PopoverTrigger>

        <PopoverContent className="w-64 p-1.5" align="start" sideOffset={6}>
          <div className="px-2.5 py-1.5 mb-1 border-b border-[var(--ct-border-hairline)]">
            <h4 className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">내 필터 프리셋</h4>
          </div>

          <div className="max-h-60 overflow-y-auto py-0.5 space-y-0.5">
            {isLoading ? (
              <div className="p-4 text-center text-ct-meta text-[var(--ct-text-muted)]">
                불러오는 중...
              </div>
            ) : presets.length === 0 ? (
              <div className="p-4 text-center text-ct-meta text-[var(--ct-text-muted)]">
                저장된 프리셋이 없습니다.
              </div>
            ) : (
              presets.map((preset) => {
                const isActive = activePresetId === preset.id
                return (
                  <div
                    key={preset.id}
                    className={cn(
                      'group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[var(--ct-radius-control)] cursor-pointer transition-colors',
                      isActive
                        ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                        : 'hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)]'
                    )}
                    onClick={() => handleApplyPreset(preset)}
                  >
                    {editingId === preset.id ? (
                      <div
                        className="flex items-center gap-1 w-full"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Input
                          autoFocus
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="h-7 text-ct-control-sm px-2 w-full"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(e, preset.id)
                            if (e.key === 'Escape') setEditingId(null)
                          }}
                        />
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          className="text-[var(--ct-success)] shrink-0"
                          onClick={(e) => handleSaveEdit(e, preset.id)}
                          aria-label="프리셋 이름 저장"
                        >
                          <UiIcon name="check" size={13} />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <UiIcon
                            name="star"
                            size={13.5}
                            className={
                              isActive
                                ? 'text-[var(--ct-accent)]'
                                : 'text-[var(--ct-text-muted)]'
                            }
                          />
                          <span
                            className={cn(
                              'text-ct-control truncate',
                              isActive ? 'font-semibold text-[var(--ct-accent)]' : 'font-medium'
                            )}
                          >
                            {preset.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className="text-[var(--ct-text-muted)] hover:text-[var(--ct-accent)]"
                            onClick={(e) => handleStartEdit(e, preset)}
                            aria-label="프리셋 이름 수정"
                          >
                            <UiIcon name="edit" size={12} />
                          </Button>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                            onClick={(e) => handleRequestDelete(e, preset)}
                            aria-label="프리셋 삭제"
                          >
                            <UiIcon name="trash" size={12} />
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                )
              })
            )}
          </div>

          <div className="pt-1.5 mt-1 border-t border-[var(--ct-border-hairline)]">
            {isAdding ? (
              <div className="flex items-center gap-1.5 px-1 py-1">
                <Input
                  autoFocus
                  placeholder="새 프리셋 이름..."
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  className="h-7 text-ct-control-sm"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveCurrentAsPreset()
                    if (e.key === 'Escape') {
                      setIsAdding(false)
                      setNewPresetName('')
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  className="h-7 shrink-0 whitespace-nowrap"
                  onClick={handleSaveCurrentAsPreset}
                  disabled={isCreating}
                >
                  저장
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-center whitespace-nowrap"
                onClick={() => setIsAdding(true)}
              >
                <UiIcon name="plus" size={13} />
                현재 필터 상태 저장
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>

      <ConfirmAlertDialog
        open={Boolean(presetToDelete)}
        onOpenChange={(open) => {
          if (!open) setPresetToDelete(null)
        }}
        title="프리셋 삭제"
        description={
          presetToDelete ? `'${presetToDelete.name}' 프리셋을 삭제하시겠습니까?` : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={confirmDeletePreset}
      />
    </>
  )
}
