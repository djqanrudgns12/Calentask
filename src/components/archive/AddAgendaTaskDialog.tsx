'use client'

import React, { useMemo, useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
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
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DateTimePickerPopover } from '@/components/shared/DateTimePickerPopover'
import { UiIcon } from '@/components/system'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { useAgendaStore, type AgendaTask } from '@/store/useAgendaStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import type { Category } from '@/app/actions/calendar'

interface AddAgendaTaskDialogInnerProps {
  prefillData: Partial<AgendaTask> | null
  categories: Category[]
  onClose: () => void
  onCreate: (task: {
    title: string
    memo?: string | null
    deadline?: string | null
    category_id?: string | null
    subtasks?: string[]
    is_important?: boolean
  }) => Promise<void>
}

function AddAgendaTaskDialogInner({
  prefillData,
  categories,
  onClose,
  onCreate,
}: AddAgendaTaskDialogInnerProps) {
  const [title, setTitle] = useState(prefillData?.title || '')
  const [categoryId, setCategoryId] = useState<string | null>(prefillData?.category_id || null)
  const [deadline, setDeadline] = useState<string | null>(prefillData?.deadline || null)
  const [isImportant, setIsImportant] = useState(prefillData?.is_important || false)
  const [memo, setMemo] = useState(prefillData?.memo || '')
  const [subtasks, setSubtasks] = useState<string[]>([])
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const categoryItems = useMemo(
    () => [
      { value: '__none__', label: '카테고리 없음' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories],
  )

  const handleSave = async () => {
    if (!title.trim()) return
    setIsSaving(true)
    try {
      await onCreate({
        title: title.trim(),
        category_id: categoryId,
        deadline,
        is_important: isImportant,
        memo: memo.trim() || null,
        subtasks: subtasks.length > 0 ? subtasks : undefined,
      })
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddSubtaskSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSubtaskTitle.trim()) return
    setSubtasks((prev) => [...prev, newSubtaskTitle.trim()])
    setNewSubtaskTitle('')
  }

  const handleDeleteSubtask = (index: number) => {
    setSubtasks((prev) => prev.filter((_, i) => i !== index))
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UiIcon name="agenda" size={16} className="text-[var(--ct-accent)]" />
            <span>새 할 일</span>
          </DialogTitle>
          <DialogDescription>
            제목과 마감일, 카테고리, 하위 작업을 설정해 바로 추가하세요.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
          {/* 제목 */}
          <div className="space-y-1.5">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              제목
            </Label>
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 내일 오후 3시 회의 자료 준비"
              className="h-9 text-ct-body font-semibold"
            />
          </div>

          {/* 속성 3열 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                <UiIcon name="tag" size={13} />
                <span>카테고리</span>
              </Label>
              <Select
                items={categoryItems}
                value={categoryId ?? '__none__'}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setCategoryId(value === '__none__' ? null : value)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="카테고리 없음" />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value="__none__">카테고리 없음</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: normalizeCategoryColor(c.hex_color) }}
                        />
                        <span className="truncate">{c.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                <UiIcon name="clock" size={13} />
                <span>마감일</span>
              </Label>
              <DateTimePickerPopover
                date={deadline ? new Date(deadline) : null}
                setDate={(d: Date | null) => setDeadline(d ? d.toISOString() : null)}
                align="start"
              >
                <div className="flex h-9 w-full items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control font-medium hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors cursor-pointer">
                  <span
                    className={cn(
                      'flex-1 truncate text-left ct-tnum',
                      deadline ? 'text-[var(--ct-text-primary)]' : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {deadline
                      ? format(new Date(deadline), 'yy.M.d a h:mm', { locale: ko })
                      : '마감일 설정'}
                  </span>
                </div>
              </DateTimePickerPopover>
            </div>

            <div className="space-y-1.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                <UiIcon name="star" size={13} />
                <span>우선순위</span>
              </Label>
              <Button
                type="button"
                variant={isImportant ? 'secondary' : 'outline'}
                onClick={() => setIsImportant((prev) => !prev)}
                className={cn(
                  'h-9 w-full justify-center whitespace-nowrap',
                  isImportant &&
                    'border-[color-mix(in_srgb,var(--ct-warning)_32%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
                )}
              >
                <UiIcon name="star" size={14} />
                <span>{isImportant ? '중요' : '일반'}</span>
              </Button>
            </div>
          </div>

          {/* 하위 작업 */}
          <div className="space-y-2">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              <UiIcon name="checkCircle" size={13} />
              <span>하위 체크리스트</span>
            </Label>

            {subtasks.length > 0 && (
              <div className="space-y-1.5">
                {subtasks.map((sub, idx) => (
                  <div
                    key={`${sub}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-1.5"
                  >
                    <span className="min-w-0 flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] truncate">
                      {sub}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="하위 작업 삭제"
                      onClick={() => handleDeleteSubtask(idx)}
                      className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                    >
                      <UiIcon name="trash" size={12.5} />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddSubtaskSubmit} className="flex items-center gap-2">
              <Input
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                placeholder="하위 작업 입력 후 엔터..."
                className="flex-1"
              />
              {newSubtaskTitle.trim() && (
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="whitespace-nowrap shrink-0"
                >
                  추가
                </Button>
              )}
            </form>
          </div>

          {/* 메모 */}
          <div className="space-y-1.5">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              <UiIcon name="fileText" size={13} />
              <span>메모</span>
            </Label>
            <Textarea
              rows={3}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="참고사항이나 세부 내용을 적어주세요."
            />
          </div>
        </div>

        <DialogFooter>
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
            type="button"
            variant="default"
            size="sm"
            disabled={isSaving || !title.trim()}
            onClick={() => void handleSave()}
            className="whitespace-nowrap"
          >
            {isSaving ? '저장 중...' : '저장하기'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function AddAgendaTaskDialog() {
  const isAddDialogOpen = useAgendaStore((s) => s.isAddDialogOpen)
  const closeAddDialog = useAgendaStore((s) => s.closeAddDialog)
  const prefillData = useAgendaStore((s) => s.prefillData)
  const addTask = useAgendaStore((s) => s.addTask)
  const { data: categories = [] } = useCategories()

  if (!isAddDialogOpen) return null

  return (
    <AddAgendaTaskDialogInner
      key={JSON.stringify(prefillData ?? {})}
      prefillData={prefillData}
      categories={categories}
      onClose={closeAddDialog}
      onCreate={addTask}
    />
  )
}
