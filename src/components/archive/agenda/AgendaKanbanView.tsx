'use client'

import React from 'react'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { differenceInDays } from 'date-fns'
import { useAgendaStore, type AgendaTask, type TaskStatus } from '@/store/useAgendaStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import type { Category } from '@/app/actions/calendar'
import { getCategoryBadgeStyle, getCategoryLeftStripStyle } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { EmptyState, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { AgendaTaskContextMenu } from '../AgendaTaskContextMenu'

type DeadlineVariant = 'danger' | 'warning' | 'success' | 'accent'

function getKanbanDeadlineInfo(isoDate: string): { label: string; variant: DeadlineVariant } {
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

interface KanbanCardProps {
  task: AgendaTask
  id: string
  categories: Category[]
  selectedTaskId?: string | null
  openDetail: (t: AgendaTask) => void
  onAddToCalendar: (t: AgendaTask) => void
}

function KanbanCard({
  task,
  id,
  categories,
  selectedTaskId,
  openDetail,
  onAddToCalendar,
}: KanbanCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  })
  const updateTask = useAgendaStore((s) => s.updateTask)
  const setTaskStatus = useAgendaStore((s) => s.setTaskStatus)
  const deleteTask = useAgendaStore((s) => s.deleteTask)

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : 1,
    ...(categories.find((c) => c.id === task.category_id)
      ? getCategoryLeftStripStyle(categories.find((c) => c.id === task.category_id)?.hex_color)
      : {}),
  }

  const category = categories.find((c) => c.id === task.category_id)
  const deadlineInfo =
    task.status !== 'done' && task.deadline ? getKanbanDeadlineInfo(task.deadline) : null
  const isSelected = selectedTaskId === task.id

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => openDetail(task)}
      className={cn(
        'rounded-[var(--ct-radius-card)] border bg-[var(--ct-bg-canvas)] p-3 shadow-[var(--ct-shadow-xs)] transition-colors duration-[120ms] cursor-grab active:cursor-grabbing',
        category && 'border-l-2',
        isSelected
          ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-hairline)] hover:border-[var(--ct-border-strong)]',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h4
          className={cn(
            'min-w-0 flex-1 text-ct-body font-semibold leading-snug line-clamp-2',
            task.status === 'done'
              ? 'line-through text-[var(--ct-text-muted)]'
              : 'text-[var(--ct-text-primary)]',
          )}
        >
          {task.title}
        </h4>

        <div
          className="flex items-center gap-0.5 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label={task.is_important ? '중요 해제' : '중요 표시'}
            onClick={(e) => {
              e.stopPropagation()
              void updateTask(task.id, { is_important: !task.is_important })
            }}
            className={cn(
              'inline-flex size-6 items-center justify-center rounded-[var(--ct-radius-control)] transition-colors',
              task.is_important
                ? 'text-[var(--ct-warning)] bg-[var(--ct-warning-soft)]'
                : 'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-warning)]',
            )}
          >
            <UiIcon name="star" size={13} />
          </button>

          <AgendaTaskContextMenu
            status={task.status}
            onEdit={() => openDetail(task)}
            onChangeStatus={(s) => void setTaskStatus(task.id, s)}
            onPermanentDelete={() => void deleteTask(task.id)}
            onAddToCalendar={() => onAddToCalendar(task)}
          />
        </div>
      </div>

      {(category || deadlineInfo || (task.subtasks && task.subtasks.length > 0)) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {category && (
            <span
              style={getCategoryBadgeStyle(category.hex_color)}
              className="inline-flex items-center rounded-[5px] border px-2 py-0.5 text-ct-micro font-semibold leading-tight max-w-[120px] truncate whitespace-nowrap shrink-0"
            >
              {category.name}
            </span>
          )}
          {deadlineInfo && (
            <Badge variant={deadlineInfo.variant} className="whitespace-nowrap shrink-0 ct-tnum">
              <UiIcon name="clock" size={11} />
              <span>{deadlineInfo.label}</span>
            </Badge>
          )}
          {task.subtasks && task.subtasks.length > 0 && (
            <Badge variant="neutral" className="whitespace-nowrap shrink-0 ct-tnum">
              <UiIcon name="checkCircle" size={11} />
              <span>
                {task.subtasks.filter((s) => s.is_completed).length}/{task.subtasks.length}
              </span>
            </Badge>
          )}
        </div>
      )}
    </div>
  )
}

interface KanbanColumnProps {
  id: string
  title: string
  badgeVariant: 'neutral' | 'accent' | 'success'
  tasks: AgendaTask[]
  categories: Category[]
  selectedTaskId?: string | null
  openDetail: (t: AgendaTask) => void
  onAddToCalendar: (t: AgendaTask) => void
}

function KanbanColumn({
  id,
  title,
  badgeVariant,
  tasks,
  categories,
  selectedTaskId,
  openDetail,
  onAddToCalendar,
}: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col w-full sm:min-w-[225px] sm:flex-1 rounded-[var(--ct-radius-panel)] border p-3 transition-colors duration-[120ms]',
        isOver
          ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]',
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-3 px-0.5">
        <h3 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
          {title}
        </h3>
        <Badge variant={badgeVariant} className="whitespace-nowrap shrink-0 ct-tnum">
          {tasks.length}
        </Badge>
      </div>

      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="flex-1 min-h-[180px] space-y-2">
          {tasks.length === 0 ? (
            <EmptyState
              icon="agenda"
              compact
              title="비어 있음"
              description="항목을 이 열로 옮길 수 있습니다."
              className="py-8"
            />
          ) : (
            tasks.map((task) => (
              <KanbanCard
                key={task.id}
                id={task.id}
                task={task}
                categories={categories}
                selectedTaskId={selectedTaskId}
                openDetail={openDetail}
                onAddToCalendar={onAddToCalendar}
              />
            ))
          )}
        </div>
      </SortableContext>
    </div>
  )
}

interface AgendaKanbanViewProps {
  openDetail: (t: AgendaTask) => void
  onAddToCalendar: (t: AgendaTask) => void
  tasks?: AgendaTask[]
  selectedTaskId?: string | null
}

const KANBAN_COLUMNS: readonly {
  id: TaskStatus
  title: string
  badgeVariant: 'neutral' | 'accent' | 'success'
}[] = [
  { id: 'inbox', title: '할 일', badgeVariant: 'neutral' },
  { id: 'in_progress', title: '진행 중', badgeVariant: 'accent' },
  { id: 'done', title: '완료', badgeVariant: 'success' },
]

export function AgendaKanbanView({
  openDetail,
  onAddToCalendar,
  tasks: tasksProp,
  selectedTaskId,
}: AgendaKanbanViewProps) {
  const storeTasks = useAgendaStore((s) => s.tasks)
  const setTaskStatus = useAgendaStore((s) => s.setTaskStatus)
  const { data: categories = [] } = useCategories()
  const [activeId, setActiveId] = React.useState<string | null>(null)

  const tasks = tasksProp ?? storeTasks

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  )

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id))
  }

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    const { active, over } = event
    if (!over) return

    const activeTaskId = String(active.id)
    const overId = String(over.id)

    if (KANBAN_COLUMNS.some((c) => c.id === overId)) {
      void setTaskStatus(activeTaskId, overId as TaskStatus)
      return
    }

    const overTask = tasks.find((t) => t.id === overId)
    const draggedTask = tasks.find((t) => t.id === activeTaskId)
    if (overTask && draggedTask && overTask.status !== draggedTask.status) {
      void setTaskStatus(activeTaskId, overTask.status)
    }
  }

  const activeTask = tasks.find((t) => t.id === activeId)

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex flex-col sm:flex-row sm:overflow-x-auto gap-3.5 pb-4 w-full">
        {KANBAN_COLUMNS.map((col) => (
          <KanbanColumn
            key={col.id}
            id={col.id}
            title={col.title}
            badgeVariant={col.badgeVariant}
            tasks={tasks.filter((t) => t.status === col.id)}
            categories={categories}
            selectedTaskId={selectedTaskId}
            openDetail={openDetail}
            onAddToCalendar={onAddToCalendar}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTask ? (
          <div className="opacity-95 shadow-[var(--ct-shadow-popover)]">
            <KanbanCard
              id={activeTask.id}
              task={activeTask}
              categories={categories}
              openDetail={() => {}}
              onAddToCalendar={() => {}}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}
