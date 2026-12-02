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
import type { AgendaTask, AgendaSubtask, TaskStatus } from '@/store/useAgendaStore'

interface CategoryOption {
  id: string
  name: string
  hex_color?: string
}

interface EditAgendaTaskDialogProps {
  task: AgendaTask | null
  isOpen: boolean
  onClose: () => void
  categories: CategoryOption[]
  onSave: (id: string, updates: Partial<AgendaTask>) => void
  onAddSubtask: (taskId: string, title: string) => void
  onUpdateSubtask: (taskId: string, subtaskId: string, updates: Partial<AgendaSubtask>) => void
  onDeleteSubtask: (taskId: string, subtaskId: string) => void
}

const STATUS_OPTIONS: readonly { value: TaskStatus; label: string }[] = [
  { value: 'inbox', label: '할 일' },
  { value: 'in_progress', label: '진행 중' },
  { value: 'done', label: '완료됨' },
]

// 폼은 대화상자를 열 때(또는 대상 할 일이 바뀔 때, key=task.id) 한 번만 채운다.
// task 객체가 바뀔 때마다 다시 채우면 하위 체크리스트를 바꿀 때 편집 중인 제목·메모가 서버 값으로 되돌아간다.
function EditAgendaTaskDialogInner({
  task,
  onClose,
  categories,
  onSave,
  onAddSubtask,
  onUpdateSubtask,
  onDeleteSubtask,
}: Omit<EditAgendaTaskDialogProps, 'task' | 'isOpen'> & { task: AgendaTask }) {
  const [editForm, setEditForm] = useState<Partial<AgendaTask>>(() => ({
    title: task.title,
    status: task.status,
    category_id: task.category_id,
    deadline: task.deadline,
    is_important: task.is_important,
    memo: task.memo,
  }))
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null)
  const [editSubtaskTitle, setEditSubtaskTitle] = useState('')

  const categoryItems = useMemo(
    () => [
      { value: '__none__', label: '카테고리 없음' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories],
  )

  const handleSave = () => {
    // 하위 체크리스트는 따로 저장된다. 목록을 함께 보내 최신 체크 상태를 덮지 않게 뺀다.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { subtasks, ...fields } = editForm
    const trimmedTitle = (fields.title ?? '').trim()
    onSave(task.id, {
      ...fields,
      title: trimmedTitle || task.title,
    })
    onClose()
  }

  const handleAddSubtaskSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSubtaskTitle.trim()) return
    onAddSubtask(task.id, newSubtaskTitle.trim())
    setNewSubtaskTitle('')
  }

  const currentStatus: TaskStatus = editForm.status ?? task.status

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
            <span>할 일 상세 정보</span>
          </DialogTitle>
          <DialogDescription>
            상태와 마감일, 하위 체크리스트, 메모를 편집합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
          {/* 제목 */}
          <div className="space-y-1.5">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              제목
            </Label>
            <Input
              value={editForm.title ?? ''}
              onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
              className="h-9 text-ct-body font-semibold"
            />
          </div>

          {/* 속성 2x2 그리드 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                <UiIcon name="checkCircle" size={13} />
                <span>상태</span>
              </Label>
              <Select
                items={[...STATUS_OPTIONS]}
                value={currentStatus === 'trash' || currentStatus === 'archive' ? 'inbox' : currentStatus}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setEditForm((prev) => ({ ...prev, status: value as TaskStatus }))
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                <UiIcon name="tag" size={13} />
                <span>카테고리</span>
              </Label>
              <Select
                items={categoryItems}
                value={editForm.category_id ?? '__none__'}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setEditForm((prev) => ({
                      ...prev,
                      category_id: value === '__none__' ? null : value,
                    }))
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
                date={editForm.deadline ? new Date(editForm.deadline) : null}
                setDate={(d: Date | null) =>
                  setEditForm((prev) => ({ ...prev, deadline: d ? d.toISOString() : null }))
                }
                align="start"
              >
                <div className="flex h-9 w-full items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control font-medium hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors cursor-pointer">
                  <span
                    className={cn(
                      'flex-1 truncate text-left ct-tnum',
                      editForm.deadline
                        ? 'text-[var(--ct-text-primary)]'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {editForm.deadline
                      ? format(new Date(editForm.deadline), 'yy.M.d a h:mm', { locale: ko })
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
                variant={editForm.is_important ? 'secondary' : 'outline'}
                onClick={() =>
                  setEditForm((prev) => ({ ...prev, is_important: !prev.is_important }))
                }
                className={cn(
                  'h-9 w-full justify-center whitespace-nowrap',
                  editForm.is_important &&
                    'border-[color-mix(in_srgb,var(--ct-warning)_32%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
                )}
              >
                <UiIcon name="star" size={14} />
                <span>{editForm.is_important ? '중요' : '일반'}</span>
              </Button>
            </div>
          </div>

          {/* 하위 작업 */}
          <div className="space-y-2">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              <UiIcon name="checkCircle" size={13} />
              <span>하위 체크리스트</span>
            </Label>

            <div className="space-y-1.5">
              {task.subtasks?.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    aria-label={`${sub.title} 완료 토글`}
                    onClick={() =>
                      onUpdateSubtask(task.id, sub.id, { is_completed: !sub.is_completed })
                    }
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                      sub.is_completed
                        ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                        : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] text-transparent',
                    )}
                  >
                    <UiIcon name="check" size={10} strokeWidth={2.5} />
                  </button>

                  {editingSubtaskId === sub.id ? (
                    <Input
                      autoFocus
                      value={editSubtaskTitle}
                      onChange={(e) => setEditSubtaskTitle(e.target.value)}
                      onBlur={() => {
                        if (editSubtaskTitle.trim() && editSubtaskTitle.trim() !== sub.title) {
                          onUpdateSubtask(task.id, sub.id, { title: editSubtaskTitle.trim() })
                        }
                        setEditingSubtaskId(null)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (editSubtaskTitle.trim() && editSubtaskTitle.trim() !== sub.title) {
                            onUpdateSubtask(task.id, sub.id, { title: editSubtaskTitle.trim() })
                          }
                          setEditingSubtaskId(null)
                        } else if (e.key === 'Escape') {
                          setEditingSubtaskId(null)
                        }
                      }}
                      className="h-7 flex-1 text-ct-control"
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        setEditingSubtaskId(sub.id)
                        setEditSubtaskTitle(sub.title)
                      }}
                      className={cn(
                        'min-w-0 flex-1 text-ct-body font-medium truncate select-none',
                        sub.is_completed
                          ? 'line-through text-[var(--ct-text-muted)]'
                          : 'text-[var(--ct-text-primary)]',
                      )}
                    >
                      {sub.title}
                    </span>
                  )}

                  {editingSubtaskId !== sub.id && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="하위 작업 수정"
                        onClick={() => {
                          setEditingSubtaskId(sub.id)
                          setEditSubtaskTitle(sub.title)
                        }}
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                      >
                        <UiIcon name="edit" size={12.5} />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="하위 작업 삭제"
                        onClick={() => onDeleteSubtask(task.id, sub.id)}
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                      >
                        <UiIcon name="trash" size={12.5} />
                      </Button>
                    </div>
                  )}
                </div>
              ))}

              <form onSubmit={handleAddSubtaskSubmit} className="flex items-center gap-2 pt-1">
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
          </div>

          {/* 메모 */}
          <div className="space-y-1.5">
            <Label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
              <UiIcon name="fileText" size={13} />
              <span>메모</span>
            </Label>
            <Textarea
              rows={3}
              value={editForm.memo ?? ''}
              onChange={(e) => setEditForm((prev) => ({ ...prev, memo: e.target.value }))}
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
            disabled={!(editForm.title ?? '').trim()}
            onClick={handleSave}
            className="whitespace-nowrap"
          >
            저장하기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function EditAgendaTaskDialog({
  task,
  isOpen,
  onClose,
  categories,
  onSave,
  onAddSubtask,
  onUpdateSubtask,
  onDeleteSubtask,
}: EditAgendaTaskDialogProps) {
  if (!task || !isOpen) return null

  return (
    <EditAgendaTaskDialogInner
      key={task.id}
      task={task}
      onClose={onClose}
      categories={categories}
      onSave={onSave}
      onAddSubtask={onAddSubtask}
      onUpdateSubtask={onUpdateSubtask}
      onDeleteSubtask={onDeleteSubtask}
    />
  )
}
