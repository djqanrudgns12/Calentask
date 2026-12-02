'use client'

import React from 'react'
import { differenceInDays, format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { useAgendaStore, type AgendaTask } from '@/store/useAgendaStore'
import { useCategories } from '@/hooks/useCalendarQueries'
import type { Category } from '@/app/actions/calendar'
import { getCategoryBadgeStyle, getCategoryLeftStripStyle } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import { EmptyState, UiIcon, type UiGlyphKey } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { AgendaTaskContextMenu } from '../AgendaTaskContextMenu'

type DeadlineVariant = 'danger' | 'warning' | 'success' | 'accent'

function isTaskUrgent(task: AgendaTask): boolean {
  if (!task.deadline) return false
  const target = new Date(task.deadline)
  target.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return differenceInDays(target, today) <= 3
}

/**
 * 폭포식 분류: 모든 활성 태스크가 하나의 사분면에만 배치된다.
 */
function getMatrixQuadrant(task: AgendaTask): string {
  if (task.status === 'done') return 'done'
  const urgent = isTaskUrgent(task)
  const important = task.is_important
  if (urgent && important) return 'focus'
  if (urgent || important) return 'next'
  return 'later'
}

function getMatrixDeadlineInfo(isoDate: string): { label: string; variant: DeadlineVariant } {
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

interface MatrixCardProps {
  task: AgendaTask
  categories: Category[]
  selectedTaskId?: string | null
  openDetail: (t: AgendaTask) => void
  onAddToCalendar: (t: AgendaTask) => void
  isDone?: boolean
}

function MatrixCard({
  task,
  categories,
  selectedTaskId,
  openDetail,
  onAddToCalendar,
  isDone = false,
}: MatrixCardProps) {
  const updateTask = useAgendaStore((s) => s.updateTask)
  const setTaskStatus = useAgendaStore((s) => s.setTaskStatus)
  const deleteTask = useAgendaStore((s) => s.deleteTask)

  const category = categories.find((c) => c.id === task.category_id)
  const deadlineInfo =
    task.status !== 'done' && task.deadline ? getMatrixDeadlineInfo(task.deadline) : null
  const isSelected = selectedTaskId === task.id

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => openDetail(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          openDetail(task)
        }
      }}
      style={category ? getCategoryLeftStripStyle(category.hex_color) : undefined}
      className={cn(
        'flex items-start gap-2.5 rounded-[var(--ct-radius-card)] border bg-[var(--ct-bg-canvas)] p-3 text-left transition-colors duration-[120ms] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
        category && 'border-l-2',
        isSelected
          ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-hairline)] hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]',
        isDone && 'opacity-70',
      )}
    >
      <button
        type="button"
        aria-label={task.status === 'done' ? '미완료로 되돌리기' : '완료 처리'}
        onClick={(e) => {
          e.stopPropagation()
          void setTaskStatus(task.id, task.status === 'done' ? 'inbox' : 'done')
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

      <div className="min-w-0 flex-1 space-y-1.5">
        <h4
          className={cn(
            'text-ct-body font-semibold leading-snug line-clamp-2',
            isDone
              ? 'line-through text-[var(--ct-text-muted)]'
              : 'text-[var(--ct-text-primary)]',
          )}
        >
          {task.title}
        </h4>

        <div className="flex flex-wrap items-center gap-1.5">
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
          {task.status === 'done' && task.completed_at && (
            <Badge variant="neutral" className="whitespace-nowrap shrink-0 ct-tnum">
              <UiIcon name="checkCircle" size={11} />
              <span>{format(new Date(task.completed_at), 'M/d 완료', { locale: ko })}</span>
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
      </div>

      <div
        className="flex items-center gap-0.5 shrink-0"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {!isDone && (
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
        )}
        <AgendaTaskContextMenu
          status={task.status}
          onEdit={() => openDetail(task)}
          onChangeStatus={(s) => void setTaskStatus(task.id, s)}
          onPermanentDelete={() => void deleteTask(task.id)}
          onAddToCalendar={() => onAddToCalendar(task)}
        />
      </div>
    </div>
  )
}

interface QuadrantConfig {
  id: string
  title: string
  subtitle: string
  icon: UiGlyphKey
  badgeVariant: 'danger' | 'accent' | 'success' | 'neutral'
  iconWrapClass: string
  panelBorderClass: string
  emptyMessage: string
}

const QUADRANT_CONFIGS: readonly QuadrantConfig[] = [
  {
    id: 'focus',
    title: '지금 집중',
    subtitle: '긴급 · 중요',
    icon: 'alert',
    badgeVariant: 'danger',
    iconWrapClass: 'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]',
    panelBorderClass: 'border-[color-mix(in_srgb,var(--ct-danger)_24%,var(--ct-border-hairline))]',
    emptyMessage: '지금 바로 처리할 긴급한 일이 없습니다.',
  },
  {
    id: 'next',
    title: '다음 우선',
    subtitle: '긴급 또는 중요',
    icon: 'clock',
    badgeVariant: 'accent',
    iconWrapClass: 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]',
    panelBorderClass: 'border-[var(--ct-accent-border)]',
    emptyMessage: '다음에 처리할 항목이 없습니다.',
  },
  {
    id: 'later',
    title: '여유 일정',
    subtitle: '일반 · 추후 처리',
    icon: 'calendar',
    badgeVariant: 'success',
    iconWrapClass: 'bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
    panelBorderClass: 'border-[color-mix(in_srgb,var(--ct-success)_24%,var(--ct-border-hairline))]',
    emptyMessage: '여유 있는 항목이 없습니다.',
  },
  {
    id: 'done',
    title: '완료됨',
    subtitle: '마무리된 항목',
    icon: 'checkCircle',
    badgeVariant: 'neutral',
    iconWrapClass: 'bg-[var(--ct-bg-subtle)] text-[var(--ct-text-secondary)]',
    panelBorderClass: 'border-[var(--ct-border-hairline)]',
    emptyMessage: '아직 완료된 항목이 없습니다.',
  },
]

interface AgendaMatrixViewProps {
  openDetail: (t: AgendaTask) => void
  onAddToCalendar: (t: AgendaTask) => void
  tasks?: AgendaTask[]
  selectedTaskId?: string | null
}

export function AgendaMatrixView({
  openDetail,
  onAddToCalendar,
  tasks: tasksProp,
  selectedTaskId,
}: AgendaMatrixViewProps) {
  const storeTasks = useAgendaStore((s) => s.tasks)
  const { data: categories = [] } = useCategories()

  const tasks = tasksProp ?? storeTasks
  const visibleTasks = tasks.filter((t) => t.status !== 'trash' && t.status !== 'archive')

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pb-4 w-full">
      {QUADRANT_CONFIGS.map((config) => {
        const quadrantTasks = visibleTasks.filter((t) => getMatrixQuadrant(t) === config.id)
        const isDone = config.id === 'done'

        return (
          <div
            key={config.id}
            className={cn(
              'flex flex-col rounded-[var(--ct-radius-panel)] border bg-[var(--ct-bg-well)] p-3.5',
              config.panelBorderClass,
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)]',
                    config.iconWrapClass,
                  )}
                >
                  <UiIcon name={config.icon} size={14} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] leading-tight whitespace-nowrap">
                    {config.title}
                  </h3>
                  <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
                    {config.subtitle}
                  </p>
                </div>
              </div>

              <Badge variant={config.badgeVariant} className="whitespace-nowrap shrink-0 ct-tnum">
                {quadrantTasks.length}
              </Badge>
            </div>

            <div className="flex-1 min-h-[150px] max-h-[340px] overflow-y-auto space-y-2">
              {quadrantTasks.length === 0 ? (
                <EmptyState
                  icon={config.icon}
                  compact
                  title={config.emptyMessage}
                  className="py-7"
                />
              ) : (
                quadrantTasks.map((task) => (
                  <MatrixCard
                    key={task.id}
                    task={task}
                    categories={categories}
                    selectedTaskId={selectedTaskId}
                    openDetail={openDetail}
                    onAddToCalendar={onAddToCalendar}
                    isDone={isDone}
                  />
                ))
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
