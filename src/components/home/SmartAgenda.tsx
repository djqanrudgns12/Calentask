'use client'

import React, { useState, useMemo, useCallback, useRef } from 'react'
import { format, parseISO, isValid } from 'date-fns'
import { useShallow } from 'zustand/react/shallow'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import {
  SurfacePanel,
  PanelHeader,
  HairlineRow,
  EmptyState,
  ConfirmAlertDialog,
  UiIcon,
} from '@/components/system'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EditAgendaTaskDialog } from '../archive/EditAgendaTaskDialog'

const INITIAL_DISPLAY_COUNT = 5

export const SmartAgenda = React.memo(function SmartAgenda() {
  const {
    tasks,
    addTask,
    setTaskStatus,
    updateTask,
    deleteTask,
    addSubtask,
    updateSubtask,
    deleteSubtask,
  } = useAgendaStore(
    useShallow((s) => ({
      tasks: s.tasks,
      addTask: s.addTask,
      setTaskStatus: s.setTaskStatus,
      updateTask: s.updateTask,
      deleteTask: s.deleteTask,
      addSubtask: s.addSubtask,
      updateSubtask: s.updateSubtask,
      deleteSubtask: s.deleteSubtask,
    })),
  )
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const { data: categories = [] } = useCategories()

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [isExpanded, setIsExpanded] = useState(false)
  const [newTaskTitle, setNewTaskTitle] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  // 활성 할 일 (완료/삭제 제외) → 기한별 정렬(루프 밖에서 오늘 자정·기한 ms를 1회 계산)
  const activeTasks = useMemo(() => {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayStartMs = todayStart.getTime()

    const ranked = tasks
      .filter((t) => t.status !== 'trash' && t.status !== 'done')
      .map((task) => {
        if (!task.deadline) {
          return { task, score: 4, deadlineMs: 0 }
        }
        const deadlineMs = Date.parse(task.deadline)
        if (!Number.isFinite(deadlineMs)) {
          return { task, score: 4, deadlineMs: 0 }
        }
        const target = new Date(deadlineMs)
        target.setHours(0, 0, 0, 0)
        const targetMs = target.getTime()
        const score = targetMs < todayStartMs ? 1 : targetMs === todayStartMs ? 2 : 3
        return { task, score, deadlineMs }
      })

    ranked.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      if (a.task.deadline && b.task.deadline) {
        return a.deadlineMs - b.deadlineMs
      }
      return 0
    })

    return ranked.map((entry) => entry.task)
  }, [tasks])

  const displayedTasks = isExpanded ? activeTasks : activeTasks.slice(0, INITIAL_DISPLAY_COUNT)
  const remainingCount = activeTasks.length - INITIAL_DISPLAY_COUNT

  const handleComplete = useCallback(
    async (id: string) => {
      await setTaskStatus(id, 'done')
    },
    [setTaskStatus],
  )

  const handleAddTask = useCallback(async () => {
    if (!newTaskTitle.trim()) return
    setIsAdding(true)
    try {
      await addTask({ title: newTaskTitle.trim() })
      setNewTaskTitle('')
    } finally {
      setIsAdding(false)
    }
  }, [newTaskTitle, addTask])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void handleAddTask()
    }
  }

  const renderDeadlineBadge = (deadline: string | null) => {
    if (!deadline) {
      return (
        <Badge variant="neutral" className="whitespace-nowrap shrink-0">
          <UiIcon name="calendar" size={11} />
          <span>기한 없음</span>
        </Badge>
      )
    }

    const d = parseISO(deadline)
    if (!isValid(d)) return null

    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const target = new Date(d)
    target.setHours(0, 0, 0, 0)

    if (target < now) {
      return (
        <Badge variant="danger" className="whitespace-nowrap shrink-0">
          <UiIcon name="alert" size={11} />
          <span>기한 경과</span>
        </Badge>
      )
    }

    if (target.getTime() === now.getTime()) {
      return (
        <Badge variant="accent" className="whitespace-nowrap shrink-0">
          <UiIcon name="clock" size={11} />
          <span>오늘 마감</span>
        </Badge>
      )
    }

    return (
      <Badge variant="neutral" className="whitespace-nowrap shrink-0 ct-tnum">
        <UiIcon name="clock" size={11} />
        <span>{format(d, 'M/d')}</span>
      </Badge>
    )
  }

  const deletingTask = deletingTaskId ? tasks.find((t) => t.id === deletingTaskId) : null

  return (
    <SurfacePanel className="flex flex-col overflow-hidden">
      <PanelHeader
        icon="agenda"
        title="할 일"
        meta={activeTasks.length > 0 ? `${activeTasks.length}개 남음` : '완료'}
        actions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setViewMode('archive_agenda')}
            className="whitespace-nowrap shrink-0"
          >
            <span>전체 보기</span>
            <UiIcon name="chevronRight" size={12.5} />
          </Button>
        }
      />

      {/* 할 일 목록 */}
      <div className="max-h-[340px] overflow-y-auto px-4 py-1">
        {activeTasks.length === 0 ? (
          <EmptyState
            icon="checkCircle"
            compact
            title="할 일을 모두 완료했어요"
            description="아래 입력창에서 새 할 일을 빠르게 추가할 수 있습니다."
          />
        ) : (
          <div>
            {displayedTasks.map((task) => (
              <HairlineRow key={task.id} className="items-start py-2.5">
                <button
                  type="button"
                  onClick={() => void handleComplete(task.id)}
                  aria-label={`${task.title} 완료 처리`}
                  className="mt-[3px] flex size-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] text-transparent transition-colors hover:border-[var(--ct-accent)] hover:text-[var(--ct-accent)]"
                >
                  <UiIcon name="check" size={11} strokeWidth={2.3} />
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedTaskId(task.id)}
                  className="min-w-0 flex-1 text-left space-y-1.5 outline-none"
                >
                  <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] leading-snug line-clamp-2">
                    {task.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renderDeadlineBadge(task.deadline)}
                    {task.is_important && (
                      <Badge variant="warning" className="whitespace-nowrap shrink-0">
                        <UiIcon name="star" size={11} />
                        <span>중요</span>
                      </Badge>
                    )}
                  </div>
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`${task.title} 메뉴`}
                        className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                      />
                    }
                  >
                    <UiIcon name="dots" size={14} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setSelectedTaskId(task.id)}>
                      <UiIcon name="edit" size={13} />
                      <span>상세 수정</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void handleComplete(task.id)}>
                      <UiIcon name="checkCircle" size={13} />
                      <span>완료 처리</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      destructive
                      onClick={() => setDeletingTaskId(task.id)}
                    >
                      <UiIcon name="trash" size={13} />
                      <span>삭제</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </HairlineRow>
            ))}
          </div>
        )}

        {remainingCount > 0 && (
          <div className="pt-1 pb-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="w-full justify-center whitespace-nowrap ct-tnum"
            >
              <span>{isExpanded ? '접기' : `더보기 (+${remainingCount})`}</span>
              <UiIcon name={isExpanded ? 'chevronUp' : 'chevronDown'} size={12} />
            </Button>
          </div>
        )}
      </div>

      {/* 빠른 추가 입력 */}
      <div className="border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <Input
            type="text"
            ref={inputRef}
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="할 일을 빠르게 추가..."
            className="flex-1"
            disabled={isAdding}
          />
          {newTaskTitle.trim() && (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void handleAddTask()}
              disabled={isAdding}
              className="whitespace-nowrap shrink-0"
            >
              추가
            </Button>
          )}
        </div>
      </div>

      <EditAgendaTaskDialog
        task={tasks.find((t) => t.id === selectedTaskId) || null}
        isOpen={!!selectedTaskId}
        onClose={() => setSelectedTaskId(null)}
        categories={categories}
        onSave={updateTask}
        onAddSubtask={addSubtask}
        onUpdateSubtask={updateSubtask}
        onDeleteSubtask={deleteSubtask}
      />

      <ConfirmAlertDialog
        open={deletingTaskId !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingTaskId(null)
        }}
        title="이 할 일을 삭제할까요?"
        description={
          deletingTask
            ? `'${deletingTask.title}' 항목을 영구 삭제합니다. 이 작업은 되돌릴 수 없습니다.`
            : '삭제한 항목은 되돌릴 수 없습니다.'
        }
        confirmLabel="삭제"
        destructive
        onConfirm={async () => {
          if (!deletingTaskId) return
          await deleteTask(deletingTaskId)
          setDeletingTaskId(null)
        }}
      />
    </SurfacePanel>
  )
})
