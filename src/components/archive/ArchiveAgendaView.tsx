'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { format, differenceInDays } from 'date-fns'
import { ko } from 'date-fns/locale'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { parseNLPDate } from '@/lib/nlp'
import { DateTimePickerPopover } from '@/components/shared/DateTimePickerPopover'
import { useShallow } from 'zustand/react/shallow'
import {
  useAgendaStore,
  type AgendaSubtask,
  type AgendaTask,
  type AgendaViewMode,
  type TaskStatus,
} from '@/store/useAgendaStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import type { Category } from '@/app/actions/calendar'
import { useCalendarStore } from '@/store/useCalendarStore'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import {
  ConfirmAlertDialog,
  EmptyState,
  HairlineRow,
  InspectorSplit,
  PageShell,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AgendaTaskContextMenu } from './AgendaTaskContextMenu'
import { AgendaKanbanView } from './agenda/AgendaKanbanView'
import { AgendaMatrixView } from './agenda/AgendaMatrixView'

type DeadlineVariant = 'danger' | 'warning' | 'success' | 'accent'

function getDeadlineInfo(isoDate: string): { label: string; variant: DeadlineVariant } {
  const date = new Date(isoDate)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)
  const diffDays = differenceInDays(target, today)

  if (diffDays < 0) return { label: '기한 지남', variant: 'danger' }
  if (diffDays === 0) return { label: '오늘 마감', variant: 'danger' }
  if (diffDays <= 3) return { label: `D-${diffDays}`, variant: 'warning' }
  if (diffDays <= 6) return { label: `D-${diffDays}`, variant: 'success' }
  return { label: `D-${diffDays}`, variant: 'accent' }
}

const STATUS_TABS: readonly { id: TaskStatus; label: string }[] = [
  { id: 'inbox', label: '할 일' },
  { id: 'done', label: '완료' },
  { id: 'trash', label: '휴지통' },
]

const STATUS_OPTIONS: readonly { value: TaskStatus; label: string }[] = [
  { value: 'inbox', label: '할 일' },
  { value: 'in_progress', label: '진행 중' },
  { value: 'done', label: '완료됨' },
  { value: 'trash', label: '휴지통' },
]

interface TaskInspectorPanelProps {
  task: AgendaTask
  categories: Category[]
  onClose: () => void
  onSave: (id: string, updates: Partial<AgendaTask>) => Promise<void>
  onChangeStatus: (id: string, status: TaskStatus) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onAddSubtask: (taskId: string, title: string) => Promise<void>
  onUpdateSubtask: (
    taskId: string,
    subtaskId: string,
    updates: Partial<AgendaSubtask>,
  ) => Promise<void>
  onDeleteSubtask: (taskId: string, subtaskId: string) => Promise<void>
  onAddToCalendar: (task: AgendaTask) => void
}

function TaskInspectorPanel({
  task,
  categories,
  onClose,
  onSave,
  onChangeStatus,
  onDelete,
  onAddSubtask,
  onUpdateSubtask,
  onDeleteSubtask,
  onAddToCalendar,
}: TaskInspectorPanelProps) {
  const [title, setTitle] = useState(task.title)
  const [status, setStatus] = useState<TaskStatus>(task.status)
  const [categoryId, setCategoryId] = useState<string | null>(task.category_id)
  const [deadline, setDeadline] = useState<string | null>(task.deadline)
  const [isImportant, setIsImportant] = useState(task.is_important)
  const [memo, setMemo] = useState(task.memo ?? '')
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null)
  const [editSubtaskTitle, setEditSubtaskTitle] = useState('')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const categoryItems = useMemo(
    () => [
      { value: '__none__', label: '카테고리 없음' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories],
  )

  const handleSave = async () => {
    const trimmed = title.trim()
    if (!trimmed) return
    setIsSaving(true)
    try {
      await onSave(task.id, {
        title: trimmed,
        status,
        category_id: categoryId,
        deadline,
        is_important: isImportant,
        memo: memo.trim() || null,
      })
      toast.success('할 일 정보가 저장되었습니다.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddSubtaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSubtaskTitle.trim()) return
    await onAddSubtask(task.id, newSubtaskTitle.trim())
    setNewSubtaskTitle('')
  }

  const completedSubtaskCount = task.subtasks?.filter((s) => s.is_completed).length ?? 0
  const totalSubtaskCount = task.subtasks?.length ?? 0

  return (
    <SurfacePanel className="flex flex-col overflow-hidden">
      <PanelHeader
        icon="agenda"
        title="상세 인스펙터"
        actions={
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="삭제"
              onClick={() => setConfirmDeleteOpen(true)}
              className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
            >
              <UiIcon name="trash" size={13} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="선택 해제"
              onClick={onClose}
              className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
            >
              <UiIcon name="close" size={13} />
            </Button>
          </div>
        }
      />

      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
        {/* 제목 */}
        <div className="space-y-1.5">
          <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">제목</Label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="font-semibold text-ct-body"
          />
        </div>

        {/* 상태 + 중요도 */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
              상태
            </Label>
            <Select
              items={[...STATUS_OPTIONS]}
              value={status === 'archive' ? 'inbox' : status}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  const next = value as TaskStatus
                  setStatus(next)
                  void onChangeStatus(task.id, next)
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full">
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
            <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
              우선순위
            </Label>
            <Button
              type="button"
              size="sm"
              variant={isImportant ? 'secondary' : 'outline'}
              onClick={() => setIsImportant((prev) => !prev)}
              className={cn(
                'w-full justify-center whitespace-nowrap',
                isImportant &&
                  'border-[color-mix(in_srgb,var(--ct-warning)_32%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
              )}
            >
              <UiIcon name="star" size={13.5} />
              <span>{isImportant ? '중요' : '일반'}</span>
            </Button>
          </div>
        </div>

        {/* 카테고리 + 마감일 */}
        <div className="space-y-2.5">
          <div className="space-y-1.5">
            <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
              카테고리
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
              <SelectTrigger size="sm" className="w-full">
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
            <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
              마감일
            </Label>
            <DateTimePickerPopover
              date={deadline ? new Date(deadline) : null}
              setDate={(d: Date | null) => setDeadline(d ? d.toISOString() : null)}
              align="start"
            >
              <div className="flex h-8 w-full items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control-sm font-medium hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors cursor-pointer">
                <UiIcon name="clock" size={13} className="text-[var(--ct-text-muted)]" />
                <span
                  className={cn(
                    'flex-1 truncate text-left ct-tnum',
                    deadline ? 'text-[var(--ct-text-primary)]' : 'text-[var(--ct-text-muted)]',
                  )}
                >
                  {deadline
                    ? format(new Date(deadline), 'yyyy.M.d a h:mm', { locale: ko })
                    : '마감일 설정'}
                </span>
              </div>
            </DateTimePickerPopover>
          </div>
        </div>

        {/* 캘린더 등록 액션 */}
        {status !== 'trash' && (
          <div className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3 py-2">
            <div className="min-w-0">
              <p className="text-ct-control font-semibold text-[var(--ct-text-primary)] truncate">
                {task.is_calendar_registered ? '캘린더에 등록된 할 일' : '캘린더 일정 연동'}
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
                {task.is_calendar_registered
                  ? '홈 타임라인과 달력에 표시됩니다.'
                  : '시간 블록 일정으로 달력에 등록합니다.'}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onAddToCalendar(task)}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="calendarPlus" size={12.5} />
              <span>{task.is_calendar_registered ? '일정 보기' : '등록'}</span>
            </Button>
          </div>
        )}

        {/* 하위 체크리스트 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
              하위 체크리스트
            </Label>
            {totalSubtaskCount > 0 && (
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ct-tnum">
                {completedSubtaskCount}/{totalSubtaskCount}
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            {task.subtasks?.map((sub) => (
              <div
                key={sub.id}
                className="flex items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-1.5"
              >
                <Checkbox
                  checked={sub.is_completed}
                  onCheckedChange={() =>
                    void onUpdateSubtask(task.id, sub.id, { is_completed: !sub.is_completed })
                  }
                  aria-label={`${sub.title} 완료 토글`}
                />

                {editingSubtaskId === sub.id ? (
                  <Input
                    autoFocus
                    value={editSubtaskTitle}
                    onChange={(e) => setEditSubtaskTitle(e.target.value)}
                    onBlur={() => {
                      if (editSubtaskTitle.trim() && editSubtaskTitle.trim() !== sub.title) {
                        void onUpdateSubtask(task.id, sub.id, { title: editSubtaskTitle.trim() })
                      }
                      setEditingSubtaskId(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (editSubtaskTitle.trim() && editSubtaskTitle.trim() !== sub.title) {
                          void onUpdateSubtask(task.id, sub.id, { title: editSubtaskTitle.trim() })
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
                    className={cn(
                      'min-w-0 flex-1 text-ct-control font-medium truncate',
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
                      <UiIcon name="edit" size={12} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="하위 작업 삭제"
                      onClick={() => void onDeleteSubtask(task.id, sub.id)}
                      className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                    >
                      <UiIcon name="trash" size={12} />
                    </Button>
                  </div>
                )}
              </div>
            ))}

            <form onSubmit={(e) => void handleAddSubtaskSubmit(e)} className="flex items-center gap-1.5">
              <Input
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                placeholder="하위 작업 추가 후 엔터..."
                className="h-8 flex-1 text-ct-control"
              />
              {newSubtaskTitle.trim() && (
                <Button
                  type="submit"
                  variant="outline"
                  size="xs"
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
          <Label className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">메모</Label>
          <Textarea
            rows={3}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="참고사항을 남겨주세요."
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2.5 shrink-0">
        <Button
          type="button"
          variant="default"
          size="sm"
          disabled={isSaving || !title.trim()}
          onClick={() => void handleSave()}
          className="w-full whitespace-nowrap"
        >
          {isSaving ? '저장 중...' : '변경사항 저장'}
        </Button>
      </div>

      <ConfirmAlertDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={task.status === 'trash' ? '항목을 영구 삭제할까요?' : '휴지통으로 이동할까요?'}
        description={
          task.status === 'trash'
            ? `'${task.title}' 항목을 영구 삭제합니다. 복구할 수 없습니다.`
            : `'${task.title}' 항목을 휴지통으로 이동합니다.`
        }
        confirmLabel={task.status === 'trash' ? '영구 삭제' : '이동'}
        destructive
        onConfirm={async () => {
          if (task.status === 'trash') {
            await onDelete(task.id)
          } else {
            await onChangeStatus(task.id, 'trash')
          }
          onClose()
        }}
      />
    </SurfacePanel>
  )
}

export function ArchiveAgendaView() {
  const [activeTab, setActiveTab] = useState<TaskStatus>('inbox')
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set())
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(new Set())
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null)
  const [editSubtaskTitle, setEditSubtaskTitle] = useState<string>('')
  const [newSubtaskTitles, setNewSubtaskTitles] = useState<Record<string, string>>({})

  // 상단 필터 상태
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [onlyImportant, setOnlyImportant] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  // 인스펙터 및 모바일 Sheet 상태
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false)

  // Quick Add 상태
  const [inputValue, setInputValue] = useState('')
  const [parsedData, setParsedData] = useState<{
    title: string
    date: Date | null
    hasTime: boolean
  }>({ title: '', date: null, hasTime: false })
  const [isQuickAddExpanded, setIsQuickAddExpanded] = useState(false)
  const [quickSubtasks, setQuickSubtasks] = useState<string[]>([])
  const [quickSubtaskInput, setQuickSubtaskInput] = useState('')
  const [quickCategoryId, setQuickCategoryId] = useState<string | null>(null)
  const [quickMemo, setQuickMemo] = useState('')
  const [showTitleError, setShowTitleError] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const {
    tasks,
    fetchTasks,
    isInitialized,
    addTask,
    updateTask,
    setTaskStatus,
    addSubtask,
    updateSubtask,
    deleteSubtask,
    deleteTask,
    viewMode,
    setViewMode,
    openAddDialog,
  } = useAgendaStore(
    useShallow((s) => ({
      tasks: s.tasks,
      fetchTasks: s.fetchTasks,
      isInitialized: s.isInitialized,
      addTask: s.addTask,
      updateTask: s.updateTask,
      setTaskStatus: s.setTaskStatus,
      addSubtask: s.addSubtask,
      updateSubtask: s.updateSubtask,
      deleteSubtask: s.deleteSubtask,
      deleteTask: s.deleteTask,
      viewMode: s.viewMode,
      setViewMode: s.setViewMode,
      openAddDialog: s.openAddDialog,
    })),
  )
  const { data: categories = [] } = useCategories()
  const openAddEventWithPrefill = useCalendarStore((s) => s.openAddEventWithPrefill)

  useEffect(() => {
    if (!isInitialized) {
      void fetchTasks()
    }
  }, [isInitialized, fetchTasks])

  // 데스크톱(>=1024px)으로 전환 시 모바일 Sheet 강제 닫기 (오버레이 차단 방지)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileInspectorOpen(false)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const handleAddToCalendar = (task: AgendaTask) => {
    openAddEventWithPrefill(task.id, {
      title: task.title,
      memo: task.memo || '',
      ...(task.category_id && { category_ids: [task.category_id] }),
      ...(task.deadline && { start_time: task.deadline }),
    })
  }

  const openDetail = (task: AgendaTask) => {
    setSelectedTaskId(task.id)
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches) {
      setMobileInspectorOpen(true)
    }
  }

  const toggleTaskExpansion = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setExpandedTasks((prev) => {
      const next = new Set(prev)
      if (next.has(taskId)) next.delete(taskId)
      else next.add(taskId)
      return next
    })
  }

  const handleQuickAddSubtask = (taskId: string, e: React.FormEvent) => {
    e.preventDefault()
    const title = newSubtaskTitles[taskId]?.trim()
    if (title) {
      void addSubtask(taskId, title)
      setNewSubtaskTitles((prev) => ({ ...prev, [taskId]: '' }))
    }
  }

  const handleTabChange = (tabId: TaskStatus) => {
    setActiveTab(tabId)
    setSelectedTaskIds(new Set())
  }

  // 공통 필터 (검색 + 카테고리 + 중요 여부)
  const commonFilteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return tasks.filter((t) => {
      if (categoryFilter === '__none__' && t.category_id !== null) return false
      if (categoryFilter !== 'all' && categoryFilter !== '__none__' && t.category_id !== categoryFilter) {
        return false
      }
      if (onlyImportant && !t.is_important) return false
      if (q && !t.title.toLowerCase().includes(q) && !(t.memo ?? '').toLowerCase().includes(q)) {
        return false
      }
      return true
    })
  }, [tasks, categoryFilter, onlyImportant, searchQuery])

  const filteredTasks = useMemo(() => {
    return commonFilteredTasks.filter((t) => {
      if (activeTab === 'inbox') return t.status === 'inbox' || t.status === 'in_progress'
      return t.status === activeTab
    })
  }, [commonFilteredTasks, activeTab])

  const tabCounts = useMemo(() => {
    let inbox = 0
    let done = 0
    let trash = 0
    let inProgress = 0
    let important = 0
    for (const t of tasks) {
      if (t.status === 'inbox') inbox += 1
      else if (t.status === 'in_progress') {
        inbox += 1
        inProgress += 1
      } else if (t.status === 'done') done += 1
      else if (t.status === 'trash') trash += 1
      if (t.status !== 'trash' && t.status !== 'done' && t.is_important) important += 1
    }
    return { inbox, done, trash, inProgress, important }
  }, [tasks])

  const handleSelectAll = () => {
    if (selectedTaskIds.size === filteredTasks.length) {
      setSelectedTaskIds(new Set())
    } else {
      setSelectedTaskIds(new Set(filteredTasks.map((t) => t.id)))
    }
  }

  const toggleTaskSelection = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const newSet = new Set(selectedTaskIds)
    if (newSet.has(id)) newSet.delete(id)
    else newSet.add(id)
    setSelectedTaskIds(newSet)
  }

  const handleBulkDeleteConfirm = async () => {
    for (const id of selectedTaskIds) {
      await deleteTask(id)
    }
    setSelectedTaskIds(new Set())
    setBulkDeleteConfirmOpen(false)
  }

  const handleBulkRestore = () => {
    selectedTaskIds.forEach((id) => void setTaskStatus(id, 'inbox'))
    setSelectedTaskIds(new Set())
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setInputValue(val)
    setParsedData(parseNLPDate(val))
    if (showTitleError) setShowTitleError(false)
  }

  const handleAddTask = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!parsedData.title.trim()) {
      setShowTitleError(true)
      inputRef.current?.focus()
      return
    }

    void addTask({
      title: parsedData.title,
      memo: quickMemo.trim() || null,
      deadline: parsedData.date ? parsedData.date.toISOString() : null,
      category_id: quickCategoryId,
      subtasks: quickSubtasks.length > 0 ? quickSubtasks : undefined,
    })

    setInputValue('')
    setParsedData({ title: '', date: null, hasTime: false })
    setIsQuickAddExpanded(false)
    setQuickSubtasks([])
    setQuickCategoryId(null)
    setQuickMemo('')
    setShowTitleError(false)
  }

  const handleQuickSubtaskKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      if (quickSubtaskInput.trim()) {
        setQuickSubtasks((prev) => [...prev, quickSubtaskInput.trim()])
        setQuickSubtaskInput('')
      }
    }
  }

  const handleMainInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleAddTask()
    }
  }

  const selectedTaskData = tasks.find((t) => t.id === selectedTaskId) ?? null

  const categoryFilterItems = useMemo(
    () => [
      { value: 'all', label: '전체 카테고리' },
      { value: '__none__', label: '미분류' },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories],
  )

  const mainContent = (
    <div className="flex flex-col gap-3.5 min-w-0">
      {/* 빠른 추가 카드 */}
      <SurfacePanel
        className={cn(
          'p-3 transition-colors',
          showTitleError && 'border-[var(--ct-danger)]',
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <UiIcon
              name="plus"
              size={15}
              className="text-[var(--ct-text-muted)] shrink-0"
            />
            <Input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={handleInputChange}
              onKeyDown={handleMainInputKeyDown}
              aria-invalid={showTitleError}
              placeholder="예: '내일 오후 3시 팀 미팅 준비'"
              className="flex-1 font-medium"
            />
          </div>

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            {parsedData.date && !isQuickAddExpanded && (
              <Badge variant="accent" className="whitespace-nowrap shrink-0 ct-tnum">
                <UiIcon name="clock" size={11} />
                <span>{format(parsedData.date, 'M/d a h:mm', { locale: ko })}</span>
              </Badge>
            )}
            <Button
              type="button"
              variant={isQuickAddExpanded ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setIsQuickAddExpanded((prev) => !prev)}
              className="whitespace-nowrap shrink-0"
            >
              {isQuickAddExpanded ? '접기' : '옵션'}
            </Button>
            {inputValue.trim() && (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => handleAddTask()}
                className="whitespace-nowrap shrink-0"
              >
                추가
              </Button>
            )}
          </div>
        </div>

        {isQuickAddExpanded && (
          <div className="mt-3 pt-3 border-t border-[var(--ct-border-hairline)] space-y-3">
            {/* 카테고리 선택 */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] shrink-0 w-[80px] whitespace-nowrap pt-1">
                카테고리
              </span>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const isSelected = quickCategoryId === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setQuickCategoryId(isSelected ? null : cat.id)}
                      style={isSelected ? getCategoryBadgeStyle(cat.hex_color) : undefined}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-[var(--ct-radius-pill)] border px-2.5 py-1 text-ct-micro font-semibold whitespace-nowrap shrink-0 transition-colors',
                        !isSelected &&
                          'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                      )}
                    >
                      <span
                        className="size-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: normalizeCategoryColor(cat.hex_color) }}
                      />
                      <span>{cat.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 마감일 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] shrink-0 w-[80px] whitespace-nowrap">
                마감일
              </span>
              <DateTimePickerPopover
                date={parsedData.date}
                setDate={(d: Date | null) =>
                  setParsedData((prev) => ({ ...prev, date: d, hasTime: true }))
                }
                align="start"
              >
                <div className="inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control-sm font-medium hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] transition-colors cursor-pointer">
                  <UiIcon name="clock" size={13} className="text-[var(--ct-text-muted)]" />
                  <span
                    className={cn(
                      'whitespace-nowrap ct-tnum',
                      parsedData.date
                        ? 'text-[var(--ct-text-primary)]'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {parsedData.date
                      ? format(parsedData.date, 'yyyy년 M월 d일 a h:mm', { locale: ko })
                      : '마감일 설정'}
                  </span>
                </div>
              </DateTimePickerPopover>
            </div>

            {/* 하위 작업 */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] shrink-0 w-[80px] whitespace-nowrap pt-1.5">
                체크리스트
              </span>
              <div className="flex-1 space-y-1.5">
                {quickSubtasks.map((st, idx) => (
                  <div
                    key={`${st}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-1.5"
                  >
                    <span className="min-w-0 flex-1 text-ct-control font-medium text-[var(--ct-text-primary)] truncate">
                      {st}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="하위 작업 삭제"
                      onClick={() =>
                        setQuickSubtasks((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                    >
                      <UiIcon name="trash" size={12.5} />
                    </Button>
                  </div>
                ))}
                <Input
                  type="text"
                  value={quickSubtaskInput}
                  onChange={(e) => setQuickSubtaskInput(e.target.value)}
                  onKeyDown={handleQuickSubtaskKeyDown}
                  placeholder="하위 작업을 입력하고 엔터..."
                  className="h-8 text-ct-control"
                />
              </div>
            </div>

            {/* 메모 */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3">
              <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] shrink-0 w-[80px] whitespace-nowrap pt-1.5">
                메모
              </span>
              <Textarea
                rows={2}
                value={quickMemo}
                onChange={(e) => setQuickMemo(e.target.value)}
                placeholder="추가 메모를 입력하세요..."
                className="flex-1 text-ct-control"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsQuickAddExpanded(false)}
                className="whitespace-nowrap"
              >
                취소
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => handleAddTask()}
                className="whitespace-nowrap"
              >
                추가하기
              </Button>
            </div>
          </div>
        )}
      </SurfacePanel>

      {/* 목록 뷰 */}
      {viewMode === 'list' && (
        <div className="space-y-3">
          {/* 휴지통 일괄 제어 바 */}
          {activeTab === 'trash' && filteredTasks.length > 0 && (
            <SurfaceWell className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleSelectAll}
                className="whitespace-nowrap shrink-0"
              >
                {selectedTaskIds.size === filteredTasks.length ? '선택 해제' : '전체 선택'}
              </Button>

              {selectedTaskIds.size > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={handleBulkRestore}
                    className="whitespace-nowrap shrink-0"
                  >
                    선택 복구 ({selectedTaskIds.size})
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    onClick={() => setBulkDeleteConfirmOpen(true)}
                    className="whitespace-nowrap shrink-0"
                  >
                    영구 삭제
                  </Button>
                </div>
              )}
            </SurfaceWell>
          )}

          {/* 할 일 리스트 */}
          <SurfacePanel className="overflow-hidden">
            <PanelHeader
              icon="agenda"
              title={
                activeTab === 'done'
                  ? '완료된 할 일'
                  : activeTab === 'trash'
                    ? '휴지통'
                    : '진행 중인 할 일'
              }
              meta={`${filteredTasks.length}개`}
            />

            {filteredTasks.length === 0 ? (
              <EmptyState
                icon="checkCircle"
                title="해당하는 할 일이 없습니다"
                description={
                  activeTab === 'inbox'
                    ? '상단 입력창에서 새 할 일을 빠르게 추가해 보세요.'
                    : '조건에 맞는 항목이 비어 있습니다.'
                }
              />
            ) : (
              <div className="px-3.5 py-1">
                {filteredTasks.map((task) => {
                  const category = categories.find((c) => c.id === task.category_id)
                  const deadlineInfo =
                    task.status !== 'done' && task.deadline
                      ? getDeadlineInfo(task.deadline)
                      : null
                  const isSelected = selectedTaskId === task.id
                  const isExpanded = expandedTasks.has(task.id)

                  return (
                    <div
                      key={task.id}
                      className="border-b border-[var(--ct-border-hairline)] last:border-b-0"
                    >
                      <HairlineRow
                        active={isSelected}
                        role="button"
                        tabIndex={0}
                        onClick={() => openDetail(task)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openDetail(task)
                          }
                        }}
                        style={
                          category ? getCategoryLeftStripStyle(category.hex_color) : undefined
                        }
                        className={cn(
                          'items-start py-3 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
                          category && 'border-l-2 pl-2.5',
                          !isSelected && 'hover:bg-[var(--ct-bg-hover)] rounded-[var(--ct-radius-control)] px-2 -mx-2',
                        )}
                      >
                        {/* 체크박스 / 완료 토글 */}
                        {activeTab === 'trash' ? (
                          <div
                            className="pt-0.5 shrink-0"
                            onClick={(e) => toggleTaskSelection(task.id, e)}
                          >
                            <Checkbox
                              checked={selectedTaskIds.has(task.id)}
                              aria-label={`${task.title} 선택`}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={task.status === 'done' ? '미완료로 변경' : '완료 처리'}
                            onClick={(e) => {
                              e.stopPropagation()
                              void setTaskStatus(
                                task.id,
                                task.status === 'done' ? 'inbox' : 'done',
                              )
                            }}
                            className={cn(
                              'mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
                              task.status === 'done'
                                ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                                : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] text-transparent hover:border-[var(--ct-accent)] hover:text-[var(--ct-accent)]',
                            )}
                          >
                            <UiIcon name="check" size={11} strokeWidth={2.3} />
                          </button>
                        )}

                        {/* 본문 */}
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <button
                              type="button"
                              aria-label={task.is_important ? '중요 해제' : '중요 표시'}
                              onClick={(e) => {
                                e.stopPropagation()
                                void updateTask(task.id, { is_important: !task.is_important })
                              }}
                              className={cn(
                                'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] transition-colors',
                                task.is_important
                                  ? 'text-[var(--ct-warning)]'
                                  : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-warning)]',
                              )}
                            >
                              <UiIcon name="star" size={13} />
                            </button>

                            <h3
                              className={cn(
                                'min-w-0 flex-1 text-ct-body font-semibold leading-snug line-clamp-2',
                                task.status === 'done'
                                  ? 'line-through text-[var(--ct-text-muted)]'
                                  : 'text-[var(--ct-text-primary)]',
                              )}
                            >
                              {task.title}
                            </h3>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {task.status === 'in_progress' && (
                              <Badge variant="accent" className="whitespace-nowrap shrink-0">
                                진행 중
                              </Badge>
                            )}

                            {category && (
                              <span
                                style={getCategoryBadgeStyle(category.hex_color)}
                                className="inline-flex items-center rounded-[5px] border px-2 py-0.5 text-ct-micro font-semibold leading-tight max-w-[130px] truncate whitespace-nowrap shrink-0"
                              >
                                {category.name}
                              </span>
                            )}

                            {deadlineInfo && (
                              <Badge
                                variant={deadlineInfo.variant}
                                className="whitespace-nowrap shrink-0 ct-tnum"
                              >
                                <UiIcon name="calendar" size={11.5} />
                                <span>{deadlineInfo.label}</span>
                              </Badge>
                            )}

                            {task.status === 'done' && task.completed_at && (
                              <Badge variant="neutral" className="whitespace-nowrap shrink-0 ct-tnum">
                                <UiIcon name="checkCircle" size={11.5} />
                                <span>
                                  {format(new Date(task.completed_at), 'M월 d일 완료', {
                                    locale: ko,
                                  })}
                                </span>
                              </Badge>
                            )}

                            {task.memo && (
                              <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                                <UiIcon name="fileText" size={11.5} />
                                <span>메모</span>
                              </Badge>
                            )}

                            {task.is_calendar_registered && (
                              <Badge variant="accent" className="whitespace-nowrap shrink-0">
                                <UiIcon name="calendar" size={11.5} />
                                <span>캘린더 등록</span>
                              </Badge>
                            )}

                            {task.subtasks && task.subtasks.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={(e) => toggleTaskExpansion(task.id, e)}
                                className="h-6 px-2 text-ct-micro whitespace-nowrap shrink-0 ct-tnum"
                              >
                                <UiIcon name="checkCircle" size={11} />
                                <span>
                                  {task.subtasks.filter((s) => s.is_completed).length}/
                                  {task.subtasks.length}
                                </span>
                                <UiIcon
                                  name={isExpanded ? 'chevronDown' : 'chevronRight'}
                                  size={11}
                                />
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* 상시 노출 메뉴 */}
                        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <AgendaTaskContextMenu
                            status={task.status}
                            onEdit={() => openDetail(task)}
                            onChangeStatus={(s) => void setTaskStatus(task.id, s)}
                            onPermanentDelete={() => void deleteTask(task.id)}
                            onAddToCalendar={() => handleAddToCalendar(task)}
                          />
                        </div>
                      </HairlineRow>

                      {/* 하위 체크리스트 아코디언 */}
                      {isExpanded && (
                        <div className="pl-7 pr-2 pb-3 space-y-1.5">
                          {task.subtasks?.map((sub) => (
                            <div
                              key={sub.id}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-1.5"
                            >
                              <Checkbox
                                checked={sub.is_completed}
                                onCheckedChange={() =>
                                  void updateSubtask(task.id, sub.id, {
                                    is_completed: !sub.is_completed,
                                  })
                                }
                                aria-label={`${sub.title} 완료 토글`}
                              />

                              {editingSubtaskId === sub.id ? (
                                <div className="flex-1 flex items-center gap-1.5">
                                  <Input
                                    autoFocus
                                    value={editSubtaskTitle}
                                    onChange={(e) => setEditSubtaskTitle(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault()
                                        if (editSubtaskTitle.trim()) {
                                          void updateSubtask(task.id, sub.id, {
                                            title: editSubtaskTitle.trim(),
                                          })
                                        }
                                        setEditingSubtaskId(null)
                                      } else if (e.key === 'Escape') {
                                        setEditingSubtaskId(null)
                                      }
                                    }}
                                    className="h-7 flex-1 text-ct-control"
                                  />
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="default"
                                    onClick={() => {
                                      if (editSubtaskTitle.trim()) {
                                        void updateSubtask(task.id, sub.id, {
                                          title: editSubtaskTitle.trim(),
                                        })
                                      }
                                      setEditingSubtaskId(null)
                                    }}
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    저장
                                  </Button>
                                </div>
                              ) : (
                                <span
                                  className={cn(
                                    'min-w-0 flex-1 text-ct-control font-medium truncate',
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
                                    <UiIcon name="edit" size={12} />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="하위 작업 삭제"
                                    onClick={() => void deleteSubtask(task.id, sub.id)}
                                    className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
                                  >
                                    <UiIcon name="trash" size={12} />
                                  </Button>
                                </div>
                              )}
                            </div>
                          ))}

                          <form
                            onSubmit={(e) => handleQuickAddSubtask(task.id, e)}
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1.5"
                          >
                            <Input
                              value={newSubtaskTitles[task.id] || ''}
                              onChange={(e) =>
                                setNewSubtaskTitles((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                              placeholder="하위 작업 추가 후 엔터..."
                              className="h-8 flex-1 text-ct-control"
                            />
                            {newSubtaskTitles[task.id]?.trim() && (
                              <Button
                                type="submit"
                                variant="outline"
                                size="xs"
                                className="whitespace-nowrap shrink-0"
                              >
                                추가
                              </Button>
                            )}
                          </form>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </SurfacePanel>
        </div>
      )}

      {/* 보드 뷰 */}
      {viewMode === 'kanban' && (
        <AgendaKanbanView
          openDetail={openDetail}
          onAddToCalendar={handleAddToCalendar}
          tasks={commonFilteredTasks}
          selectedTaskId={selectedTaskId}
        />
      )}

      {/* 매트릭스 뷰 */}
      {viewMode === 'matrix' && (
        <AgendaMatrixView
          openDetail={openDetail}
          onAddToCalendar={handleAddToCalendar}
          tasks={commonFilteredTasks}
          selectedTaskId={selectedTaskId}
        />
      )}
    </div>
  )

  const inspectorContent = selectedTaskData ? (
    <TaskInspectorPanel
      key={selectedTaskData.id}
      task={selectedTaskData}
      categories={categories}
      onClose={() => {
        setSelectedTaskId(null)
        setMobileInspectorOpen(false)
      }}
      onSave={updateTask}
      onChangeStatus={setTaskStatus}
      onDelete={deleteTask}
      onAddSubtask={addSubtask}
      onUpdateSubtask={updateSubtask}
      onDeleteSubtask={deleteSubtask}
      onAddToCalendar={handleAddToCalendar}
    />
  ) : (
    <SurfacePanel className="overflow-hidden">
      <PanelHeader icon="agenda" title="상세 인스펙터" />
      <div className="p-3.5 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <SurfaceWell className="px-3 py-2.5">
            <p className="text-ct-meta font-medium text-[var(--ct-text-muted)]">진행 중</p>
            <p className="mt-0.5 font-display text-[20px] font-bold text-[var(--ct-text-primary)] ct-tnum">
              {tabCounts.inProgress}
            </p>
          </SurfaceWell>
          <SurfaceWell className="px-3 py-2.5">
            <p className="text-ct-meta font-medium text-[var(--ct-text-muted)]">중요 항목</p>
            <p className="mt-0.5 font-display text-[20px] font-bold text-[var(--ct-warning)] ct-tnum">
              {tabCounts.important}
            </p>
          </SurfaceWell>
        </div>
        <EmptyState
          icon="agenda"
          compact
          title="할 일을 선택하세요"
          description="목록·보드·매트릭스에서 항목을 누르면 마감일, 하위 작업, 메모를 바로 수정할 수 있습니다."
        />
      </div>
    </SurfacePanel>
  )

  return (
    <PageShell
      archetype="utility"
      className="flex-1 min-h-0"
      innerClassName="flex flex-col min-h-full gap-4"
    >
      {/* 상단 헤더 + 뷰 모드 세그먼트 */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="font-display text-ct-page font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] whitespace-nowrap">
            할 일
          </h1>
          <Badge variant="neutral" className="whitespace-nowrap shrink-0 ct-tnum">
            남은 항목 {tabCounts.inbox}개
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Tabs
            value={viewMode}
            onValueChange={(value) => {
              if (typeof value === 'string') setViewMode(value as AgendaViewMode)
            }}
          >
            <TabsList variant="segmented">
              <TabsTrigger value="list">
                <UiIcon name="list" size={13} />
                <span>목록</span>
              </TabsTrigger>
              <TabsTrigger value="kanban">
                <UiIcon name="columns" size={13} />
                <span>보드</span>
              </TabsTrigger>
              <TabsTrigger value="matrix">
                <UiIcon name="grid" size={13} />
                <span>매트릭스</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => openAddDialog()}
            className="whitespace-nowrap shrink-0"
          >
            <UiIcon name="plus" size={13} />
            <span>상세 추가</span>
          </Button>
        </div>
      </header>

      {/* 상단 필터 바 */}
      <SurfaceWell className="p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {viewMode === 'list' && (
            <Tabs
              value={activeTab}
              onValueChange={(value) => {
                if (typeof value === 'string') handleTabChange(value as TaskStatus)
              }}
            >
              <TabsList variant="segmented">
                {STATUS_TABS.map((tab) => {
                  const count =
                    tab.id === 'inbox'
                      ? tabCounts.inbox
                      : tab.id === 'done'
                        ? tabCounts.done
                        : tabCounts.trash
                  return (
                    <TabsTrigger key={tab.id} value={tab.id} className="whitespace-nowrap shrink-0">
                      <span>{tab.label}</span>
                      <span className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
                        {count}
                      </span>
                    </TabsTrigger>
                  )
                })}
              </TabsList>
            </Tabs>
          )}

          <Select
            items={categoryFilterItems}
            value={categoryFilter}
            onValueChange={(value) => {
              if (typeof value === 'string') setCategoryFilter(value)
            }}
          >
            <SelectTrigger size="sm" className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="all">전체 카테고리</SelectItem>
              <SelectItem value="__none__">미분류</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: normalizeCategoryColor(cat.hex_color) }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            variant={onlyImportant ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setOnlyImportant((prev) => !prev)}
            className={cn(
              'whitespace-nowrap shrink-0',
              onlyImportant &&
                'border-[color-mix(in_srgb,var(--ct-warning)_32%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
            )}
          >
            <UiIcon name="star" size={12} />
            <span>중요만</span>
          </Button>
        </div>

        <div className="relative w-full sm:w-[190px]">
          <UiIcon
            name="search"
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="할 일 검색..."
            className="h-8 pl-7.5 text-ct-control-sm"
          />
        </div>
      </SurfaceWell>

      {/* 2컬럼 인스펙터 분할 (≥1024px) + 모바일 Sheet 폴백 (<1024px) */}
      <InspectorSplit
        main={mainContent}
        inspector={inspectorContent}
        inspectorTitle={selectedTaskData ? selectedTaskData.title : '할 일 상세'}
        inspectorOpenMobile={mobileInspectorOpen && !!selectedTaskData}
        onInspectorOpenMobileChange={(open) => {
          setMobileInspectorOpen(open)
          if (!open) setSelectedTaskId(null)
        }}
        inspectorWidthClass="lg:grid-cols-[minmax(0,1.3fr)_350px]"
      />

      <ConfirmAlertDialog
        open={bulkDeleteConfirmOpen}
        onOpenChange={setBulkDeleteConfirmOpen}
        title="선택한 항목을 영구 삭제할까요?"
        description={`선택한 ${selectedTaskIds.size}개 항목을 영구 삭제합니다. 이 작업은 되돌릴 수 없습니다.`}
        confirmLabel="영구 삭제"
        destructive
        onConfirm={handleBulkDeleteConfirm}
      />
    </PageShell>
  )
}
