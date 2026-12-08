'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { TimeSelect } from '@/components/shared/TimeSelect'
import { SessionUnitRow } from '@/components/shared/SessionUnitRow'
import { getTemplateSessionUnitMinutes } from '@/lib/templateSessionUnits'
import { ConfirmAlertDialog, SurfaceWell, UiIcon } from '@/components/system'
import { SEQUOIA_CATEGORY_SWATCHES, DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { useCategories, useCreateCategory, useDeleteCategory } from '@/hooks/useCalendarQueries'
import {
  useCreateTemplate,
  useUpdateTemplate,
  useCreateActivityFromTemplate,
} from '@/hooks/useInsightsQueries'
import type { ActivityTemplate } from '@/app/actions/insights'

function useKeyboardAwareDialog(isOpen: boolean) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const vv = window.visualViewport
    if (!vv) return
    const el = dialogRef.current
    const handleResize = () => {
      if (!el) return
      const viewportHeight = vv.height
      const maxH = viewportHeight * 0.9
      el.style.maxHeight = `${maxH}px`
      const centerY = vv.offsetTop + viewportHeight / 2
      el.style.top = `${centerY}px`
    }
    handleResize()
    vv.addEventListener('resize', handleResize)
    vv.addEventListener('scroll', handleResize)
    return () => {
      vv.removeEventListener('resize', handleResize)
      vv.removeEventListener('scroll', handleResize)
      if (el) {
        el.style.maxHeight = ''
        el.style.top = ''
      }
    }
  }, [isOpen])

  const handleFocusScroll = useCallback((e: React.FocusEvent) => {
    const target = e.target as HTMLElement
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      setTimeout(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 300)
    }
  }, [])

  return { dialogRef, scrollRef, handleFocusScroll }
}

interface TemplateFormDialogProps {
  isOpen: boolean
  onClose: () => void
  editingTemplate?: ActivityTemplate | null
  mode?: 'manage' | 'quick-add'
  onQuickAddSuccess?: () => void
  defaultCustomUnitEnabled?: boolean
}

function getRoundedNow() {
  const now = new Date()
  const minutes = Math.ceil(now.getMinutes() / 10) * 10
  now.setMinutes(minutes)
  return format(now, 'HH:mm')
}

interface TemplateFormDialogInnerProps {
  onClose: () => void
  editingTemplate?: ActivityTemplate | null
  mode: 'manage' | 'quick-add'
  onQuickAddSuccess?: () => void
  defaultCustomUnitEnabled?: boolean
}

function TemplateFormDialogInner({
  onClose,
  editingTemplate,
  mode,
  onQuickAddSuccess,
  defaultCustomUnitEnabled = false,
}: TemplateFormDialogInnerProps) {
  const { dialogRef, scrollRef, handleFocusScroll } = useKeyboardAwareDialog(true)

  const [title, setTitle] = useState(() => editingTemplate?.title ?? '')
  const [categoryIds, setCategoryIds] = useState<string[]>(() =>
    editingTemplate
      ? editingTemplate.category_ids ||
        (editingTemplate.category_id ? [editingTemplate.category_id] : [])
      : [],
  )
  const [durationMinutes, setDurationMinutes] = useState<number>(
    () => editingTemplate?.duration_minutes ?? 60,
  )
  const [customColor, setCustomColor] = useState<string | null>(
    () => editingTemplate?.hex_color || null,
  )
  const [memo, setMemo] = useState(() => editingTemplate?.memo ?? '')
  const [defaultStartTime, setDefaultStartTime] = useState(
    () => editingTemplate?.default_start_time ?? '',
  )
  const [customUnitEnabled, setCustomUnitEnabled] = useState(
    () => editingTemplate?.custom_unit_enabled ?? defaultCustomUnitEnabled,
  )
  const [customUnitMinutes, setCustomUnitMinutes] = useState(
    () => editingTemplate?.custom_unit_minutes ?? 60,
  )
  const sessionUnitMinutes = getTemplateSessionUnitMinutes({
    custom_unit_enabled: customUnitEnabled,
    custom_unit_minutes: customUnitMinutes,
  })

  const [isAddingCategory, setIsAddingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [pendingDuplicateCategory, setPendingDuplicateCategory] = useState<{
    name: string
    hexColor: string
  } | null>(null)
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState<{
    id: string
    name: string
  } | null>(null)

  const { data: allCategories = [] } = useCategories()
  const categories = allCategories.filter((c) => c.user_id !== 'system')
  const { mutate: createCategory } = useCreateCategory()
  const { mutate: deleteCategory } = useDeleteCategory()
  const { mutate: createTemplate, isPending: isCreating } = useCreateTemplate()
  const { mutate: updateTemplate, isPending: isUpdating } = useUpdateTemplate()
  const { mutate: createActivity, isPending: isCreatingActivity } =
    useCreateActivityFromTemplate()

  const [startDate, setStartDate] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [quickAddStartTime, setQuickAddStartTime] = useState(() =>
    mode === 'quick-add'
      ? editingTemplate?.default_start_time || getRoundedNow()
      : getRoundedNow(),
  )

  const getColorStripBackground = () => {
    if (customColor) {
      const safe = normalizeCategoryColor(customColor)
      return safe
    }

    const validCategoryIds = categoryIds.filter((id) =>
      categories.some((c) => c.id === id),
    )
    if (validCategoryIds.length === 0) return 'var(--ct-bg-subtle)'

    const colors = validCategoryIds.map((id) => {
      const cat = categories.find((c) => c.id === id)
      return normalizeCategoryColor(cat?.hex_color)
    })

    if (colors.length === 1) return colors[0]

    const step = 100 / colors.length
    const stops = colors.map((c, i) => `${c} ${i * step}%, ${c} ${(i + 1) * step}%`)
    return `linear-gradient(to right, ${stops.join(', ')})`
  }

  const executeCreateCategory = (name: string, hexColor: string) => {
    createCategory(
      { name, hexColor },
      {
        onSuccess: (data) => {
          if (data) {
            setCategoryIds((prev) => [...prev, data.id])
          }
          setIsAddingCategory(false)
          setNewCategoryName('')
        },
        onError: (err) => {
          toast.error(`카테고리 추가에 실패했습니다: ${err.message}`)
        },
      },
    )
  }

  const handleAddCategorySubmit = () => {
    const trimmed = newCategoryName.trim()
    if (!trimmed) return

    const isNameDuplicate = categories.some((c) => c.name === trimmed)
    if (isNameDuplicate) {
      toast.error('이미 존재하는 카테고리 이름입니다.')
      return
    }

    const usedColors = categories.map((c) => normalizeCategoryColor(c.hex_color).toLowerCase())
    const availableSwatches = SEQUOIA_CATEGORY_SWATCHES.filter(
      (s) => !usedColors.includes(s.hex.toLowerCase()),
    )

    if (availableSwatches.length > 0) {
      executeCreateCategory(trimmed, availableSwatches[0].hex)
    } else {
      setPendingDuplicateCategory({ name: trimmed, hexColor: DEFAULT_CATEGORY_HEX })
    }
  }

  const adjustDuration = (amount: number) => {
    setDurationMinutes((prev) => Math.max(0, prev + amount))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const validCategoryIds = categoryIds.filter((id) =>
      categories.some((c) => c.id === id),
    )

    if (validCategoryIds.length === 0) {
      toast.error('카테고리를 하나 이상 선택해 주세요.')
      return
    }

    const safeUnitMinutes = Math.max(1, customUnitMinutes || 60)

    const payload = {
      title,
      category_id: validCategoryIds[0],
      category_ids: validCategoryIds,
      duration_minutes: durationMinutes,
      hex_color: customColor || undefined,
      memo: memo || undefined,
      default_start_time:
        mode === 'quick-add' ? quickAddStartTime : defaultStartTime || undefined,
      custom_unit_enabled: customUnitEnabled,
      custom_unit_minutes: customUnitEnabled ? safeUnitMinutes : 60,
    }

    const handleQuickAdd = (templateId: string) => {
      if (mode !== 'quick-add') return

      const customDate = new Date(`${startDate}T${quickAddStartTime}:00`)
      createActivity(
        { templateId, customDate, durationMinutes },
        {
          onSuccess: () => {
            onQuickAddSuccess?.()
            onClose()
          },
          onError: (err) => toast.error(`일정 추가에 실패했습니다: ${err.message}`),
        },
      )
    }

    if (editingTemplate) {
      updateTemplate(
        { id: editingTemplate.id, payload },
        {
          onSuccess: () => {
            if (mode === 'quick-add') {
              handleQuickAdd(editingTemplate.id)
            } else {
              toast.success('템플릿을 수정했습니다.')
              onClose()
            }
          },
          onError: (err) => toast.error(`템플릿 수정에 실패했습니다: ${err.message}`),
        },
      )
    } else {
      createTemplate(payload, {
        onSuccess: (data) => {
          if (mode === 'quick-add' && data?.id) {
            handleQuickAdd(data.id)
          } else {
            toast.success('새 템플릿을 저장했습니다.')
            onClose()
          }
        },
        onError: (err) => toast.error(`템플릿 저장에 실패했습니다: ${err.message}`),
      })
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()} modal>
        <DialogContent
          ref={dialogRef}
          className="sm:max-w-[460px] p-0 overflow-hidden flex flex-col gap-0"
        >
          <DialogHeader className="px-5 py-4 pr-12 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shrink-0">
            <DialogTitle>{editingTemplate ? '템플릿 수정' : '새 템플릿 만들기'}</DialogTitle>
            <DialogDescription className="sr-only">일정 등록 템플릿 폼</DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSubmit}
            className="flex flex-col min-h-0 flex-1 overflow-hidden"
          >
            <div
              ref={scrollRef}
              onFocusCapture={handleFocusScroll}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4 space-y-4"
            >
              {mode === 'quick-add' && (
                <SurfaceWell className="p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-ct-control font-semibold text-[var(--ct-accent)] flex items-center gap-1">
                        <UiIcon name="calendar" size={12.5} />
                        <span>진행 일자</span>
                      </Label>
                      <Input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="h-9 text-ct-body font-semibold ct-tnum"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-ct-control font-semibold text-[var(--ct-accent)] flex items-center gap-1">
                        <UiIcon name="clock" size={12.5} />
                        <span>시작 시각</span>
                      </Label>
                      <TimeSelect
                        value={quickAddStartTime}
                        onChange={setQuickAddStartTime}
                        required
                        aria-label="시작 시각"
                      />
                    </div>
                  </div>
                  {sessionUnitMinutes !== null && (
                    <div className="pt-2.5 border-t border-[var(--ct-border-hairline)]">
                      <SessionUnitRow
                        unitMinutes={sessionUnitMinutes}
                        durationMinutes={durationMinutes}
                        onSelectDuration={setDurationMinutes}
                      />
                    </div>
                  )}
                </SurfaceWell>
              )}

              {/* 제목 */}
              <div className="space-y-1.5">
                <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  템플릿 이름
                </Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="예: 기초학력 강사, 집중 코딩"
                  className="h-10 text-ct-body font-semibold"
                  required
                />
              </div>

              {/* 카테고리 선택 */}
              <div className="space-y-2">
                <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  카테고리 선택
                </Label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {categories.map((cat) => {
                    const isSelected = categoryIds.includes(cat.id)
                    const safeColor = normalizeCategoryColor(cat.hex_color)
                    return (
                      <div
                        key={cat.id}
                        style={getCategoryTintVars(safeColor)}
                        className={cn(
                          'group/cat inline-flex items-center rounded-[var(--ct-radius-pill)] border transition-colors',
                          isSelected
                            ? 'border-[var(--item-color)] bg-[var(--item-bg-soft)]'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setCategoryIds((prev) =>
                              prev.includes(cat.id)
                                ? prev.filter((id) => id !== cat.id)
                                : [...prev, cat.id],
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap cursor-pointer outline-none"
                        >
                          <span
                            className="size-2 rounded-full shrink-0"
                            style={{ backgroundColor: safeColor }}
                          />
                          <span>{cat.name}</span>
                          {isSelected && (
                            <UiIcon name="check" size={12} className="text-[var(--item-color)]" />
                          )}
                        </button>
                        {!isSelected && !cat.is_default && (
                          <button
                            type="button"
                            aria-label={`${cat.name} 카테고리 삭제`}
                            onClick={() =>
                              setDeleteCategoryTarget({ id: cat.id, name: cat.name })
                            }
                            className="mr-1 inline-flex size-5 items-center justify-center rounded-full text-[var(--ct-text-muted)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)] transition-colors cursor-pointer"
                          >
                            <UiIcon name="trash" size={11} />
                          </button>
                        )}
                      </div>
                    )
                  })}

                  {isAddingCategory ? (
                    <div className="flex items-center gap-1">
                      <Input
                        autoFocus
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            handleAddCategorySubmit()
                          }
                        }}
                        className="w-32 h-8 text-ct-control-sm rounded-[var(--ct-radius-pill)] px-2.5"
                        placeholder="이름…"
                      />
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        onClick={handleAddCategorySubmit}
                      >
                        추가
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="카테고리 추가 취소"
                        onClick={() => {
                          setIsAddingCategory(false)
                          setNewCategoryName('')
                        }}
                      >
                        <UiIcon name="close" size={13} />
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setIsAddingCategory(true)}
                      className="rounded-[var(--ct-radius-pill)] border-dashed whitespace-nowrap"
                    >
                      <UiIcon name="plus" size={12} />
                      <span>카테고리 추가</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* 색상 지정 */}
              <SurfaceWell className="p-3.5 space-y-3">
                <div
                  className="h-2 w-full rounded-[var(--ct-radius-pill)]"
                  style={{ background: getColorStripBackground() }}
                />
                <div className="flex items-center gap-3">
                  <span className="text-ct-control font-medium text-[var(--ct-text-muted)] shrink-0 whitespace-nowrap">
                    색상 지정
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {SEQUOIA_CATEGORY_SWATCHES.map((swatch) => {
                      const active = customColor?.toLowerCase() === swatch.hex.toLowerCase()
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          title={swatch.label}
                          aria-label={swatch.label}
                          onClick={() =>
                            setCustomColor(active ? null : swatch.hex)
                          }
                          className={cn(
                            'size-6 rounded-full transition-transform hover:scale-110 cursor-pointer outline-none',
                            active &&
                              'ring-2 ring-[var(--ct-accent)] ring-offset-2 ring-offset-[var(--ct-bg-well)]',
                          )}
                          style={{ backgroundColor: swatch.hex }}
                        />
                      )
                    })}
                  </div>
                </div>
              </SurfaceWell>

              {/* 기본 소요시간 */}
              <SurfaceWell className="p-3.5 space-y-2.5">
                <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  기본 소요시간
                </Label>
                <div className="flex items-center justify-center gap-3 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => adjustDuration(-15)}
                    className="ct-tnum whitespace-nowrap"
                  >
                    -15
                  </Button>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      value={durationMinutes || ''}
                      onChange={(e) => setDurationMinutes(parseInt(e.target.value, 10) || 0)}
                      className="w-20 text-center font-bold text-ct-body h-9 ct-tnum"
                    />
                    <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                      분
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => adjustDuration(15)}
                    className="ct-tnum whitespace-nowrap"
                  >
                    +15
                  </Button>
                </div>
                {mode !== 'quick-add' && sessionUnitMinutes !== null && (
                  <div className="pt-2.5 border-t border-[var(--ct-border-hairline)]">
                    <SessionUnitRow
                      unitMinutes={sessionUnitMinutes}
                      durationMinutes={durationMinutes}
                      onSelectDuration={setDurationMinutes}
                    />
                  </div>
                )}
              </SurfaceWell>

              {/* 고정 시간(차시) 단위 */}
              <SurfaceWell className="p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <Label
                    htmlFor="custom-unit-switch"
                    className="text-ct-control font-semibold text-[var(--ct-text-primary)] cursor-pointer"
                  >
                    고정 시간(차시) 단위로 계산하기
                  </Label>
                  <Switch
                    id="custom-unit-switch"
                    checked={customUnitEnabled}
                    onCheckedChange={setCustomUnitEnabled}
                  />
                </div>
                {customUnitEnabled ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-2.5">
                      <span className="text-ct-meta font-medium text-[var(--ct-text-secondary)] shrink-0">
                        1차시 =
                      </span>
                      <Input
                        type="number"
                        value={customUnitMinutes || ''}
                        onChange={(e) =>
                          setCustomUnitMinutes(parseInt(e.target.value, 10) || 0)
                        }
                        className="w-20 text-center font-bold text-ct-body h-9 ct-tnum"
                        min={1}
                      />
                      <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                        분
                      </span>
                    </div>
                    <p className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                      예: {customUnitMinutes || 60}분 = 1차시 → {(customUnitMinutes || 60) * 2}분
                      활동 = 2차시로 집계됩니다 (잔여 분 버림).
                    </p>
                  </div>
                ) : (
                  <p className="text-ct-meta text-[var(--ct-text-muted)]">
                    활성화하면 설정한 분 수를 1차시로 환산해 통계에 표시합니다.
                  </p>
                )}
              </SurfaceWell>

              {/* 기본 시작 시각 */}
              {mode !== 'quick-add' && (
                <div className="space-y-1.5">
                  <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                    기본 시작 시각 (선택)
                  </Label>
                  <div className="flex items-center gap-2">
                    <TimeSelect
                      value={defaultStartTime}
                      onChange={setDefaultStartTime}
                      aria-label="기본 시작 시각"
                      className="flex-1"
                    />
                    {defaultStartTime && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setDefaultStartTime('')}
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] whitespace-nowrap shrink-0"
                      >
                        초기화
                      </Button>
                    )}
                  </div>
                  <p className="text-ct-meta text-[var(--ct-text-muted)]">
                    설정 시 빠른 일정 등록에서 이 시각이 자동으로 채워집니다.
                  </p>
                </div>
              )}

              {/* 메모 */}
              <div className="space-y-1.5">
                <Label className="text-ct-control text-[var(--ct-text-secondary)]">
                  메모 (선택)
                </Label>
                <Textarea
                  rows={3}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="일정에 대한 상세 내용을 입력하세요…"
                />
              </div>
            </div>

            <DialogFooter className="mx-0 mb-0 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="whitespace-nowrap"
              >
                취소
              </Button>
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={isCreating || isUpdating || isCreatingActivity}
                className="whitespace-nowrap"
              >
                {isCreating || isUpdating || isCreatingActivity
                  ? '저장 중…'
                  : mode === 'quick-add'
                    ? '설정 저장 및 캘린더에 추가'
                    : editingTemplate
                      ? '수정 완료'
                      : '템플릿 저장'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmAlertDialog
        open={Boolean(pendingDuplicateCategory)}
        onOpenChange={(open) => {
          if (!open) setPendingDuplicateCategory(null)
        }}
        title="색상 중복 확인"
        description="기존 카테고리와 색상이 중복됩니다. 기본 색상으로 이 카테고리를 등록할까요?"
        confirmLabel="등록"
        onConfirm={() => {
          if (!pendingDuplicateCategory) return
          const target = pendingDuplicateCategory
          setPendingDuplicateCategory(null)
          executeCreateCategory(target.name, target.hexColor)
        }}
      />

      <ConfirmAlertDialog
        open={Boolean(deleteCategoryTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteCategoryTarget(null)
        }}
        title="카테고리 삭제"
        description={
          deleteCategoryTarget
            ? `'${deleteCategoryTarget.name}' 카테고리를 삭제하시겠습니까? 이 카테고리에 연결된 일정의 카테고리 정보가 해제됩니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (!deleteCategoryTarget) return
          const targetId = deleteCategoryTarget.id
          setDeleteCategoryTarget(null)
          setCategoryIds((prev) => prev.filter((id) => id !== targetId))
          deleteCategory(targetId)
        }}
      />
    </>
  )
}

export function TemplateFormDialog({
  isOpen,
  onClose,
  editingTemplate,
  mode = 'manage',
  onQuickAddSuccess,
  defaultCustomUnitEnabled = false,
}: TemplateFormDialogProps) {
  if (!isOpen) return null

  return (
    <TemplateFormDialogInner
      key={`${editingTemplate?.id ?? 'new'}-${mode}`}
      onClose={onClose}
      editingTemplate={editingTemplate}
      mode={mode}
      onQuickAddSuccess={onQuickAddSuccess}
      defaultCustomUnitEnabled={defaultCustomUnitEnabled}
    />
  )
}
