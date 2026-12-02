'use client'

import React, { useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import confetti from 'canvas-confetti'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { parseNLPDate } from '@/lib/nlp'
import { cn } from '@/lib/utils'
import { useArchiveStore } from '@/store/useArchiveStore'
import { PinPadOverlay } from '@/components/archive/PinPadOverlay'
import type { Database } from '@/types/supabase'
import {
  EmptyState,
  PageShell,
  PanelHeader,
  SurfacePanel,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface Task {
  id: string
  title: string
  status: 'inbox' | 'today'
  completed: boolean
  date: Date | null
  hasTime?: boolean
}

type StoreAgendaRow = Database['public']['Tables']['agenda_tasks']['Row']

interface DroppableContainerProps {
  id: 'inbox' | 'today'
  title: string
  icon: UiGlyphKey
  count: number
  isAccent?: boolean
  children: React.ReactNode
}

function DroppableContainer({
  id,
  title,
  icon,
  count,
  isAccent = false,
  children,
}: DroppableContainerProps) {
  const { setNodeRef, isOver } = useDroppable({ id })

  return (
    <SurfacePanel
      ref={setNodeRef}
      className={cn(
        'flex flex-col h-full overflow-hidden transition-colors duration-[120ms]',
        isAccent && 'bg-[var(--ct-bg-well)]',
        isOver && 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]',
      )}
    >
      <PanelHeader
        icon={icon}
        title={title}
        meta={`${count}개`}
        actions={
          isAccent ? (
            <Badge variant="accent" className="whitespace-nowrap shrink-0">
              오늘 집중
            </Badge>
          ) : undefined
        }
      />
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">{children}</div>
    </SurfacePanel>
  )
}

function DraggableTask({ task, onToggle }: { task: Task; onToggle: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: task,
  })

  const style: React.CSSProperties | undefined = transform
    ? {
        transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
        zIndex: isDragging ? 50 : 1,
      }
    : undefined

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center gap-3 rounded-[var(--ct-radius-card)] border bg-[var(--ct-bg-canvas)] p-3 transition-colors duration-[120ms] cursor-grab active:cursor-grabbing',
        isDragging
          ? 'border-[var(--ct-accent-border)] shadow-[var(--ct-shadow-popover)] opacity-90'
          : 'border-[var(--ct-border-hairline)] hover:border-[var(--ct-border-strong)]',
        task.completed && 'opacity-55',
      )}
    >
      <button
        type="button"
        aria-label={task.completed ? '미완료로 변경' : '완료 처리'}
        onClick={() => onToggle(task.id)}
        className={cn(
          'flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
          task.completed
            ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
            : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] text-transparent hover:border-[var(--ct-accent)] hover:text-[var(--ct-accent)]',
        )}
      >
        <UiIcon name="check" size={11} strokeWidth={2.3} />
      </button>

      <div className="flex-1 min-w-0 space-y-1" {...listeners} {...attributes}>
        <p
          className={cn(
            'text-ct-body font-semibold truncate',
            task.completed
              ? 'line-through text-[var(--ct-text-muted)]'
              : 'text-[var(--ct-text-primary)]',
          )}
        >
          {task.title}
        </p>
        {task.date && !task.completed && (
          <Badge variant="accent" className="whitespace-nowrap shrink-0 ct-tnum">
            <UiIcon name="calendar" size={11} />
            <span>{format(task.date, 'M/d a h:mm', { locale: ko })}</span>
          </Badge>
        )}
      </div>

      <div
        className="shrink-0 text-[var(--ct-text-muted)] cursor-grab"
        aria-label="순서 및 열 이동"
        {...listeners}
        {...attributes}
      >
        <UiIcon name="grip" size={14} />
      </div>
    </div>
  )
}

export default function AgendaPage() {
  return (
    <PinPadOverlay>
      <AgendaPageContent />
    </PinPadOverlay>
  )
}

function AgendaPageContent() {
  const [tasks, setTasks] = useState<Task[]>([
    { id: '1', title: '장보기 목록 정리', status: 'inbox', completed: false, date: null },
    { id: '2', title: '기획안 초안 작성', status: 'inbox', completed: false, date: null },
    {
      id: '3',
      title: '팀 주간 싱크 미팅',
      status: 'today',
      completed: false,
      date: new Date(),
      hasTime: true,
    },
  ])
  const [inputValue, setInputValue] = useState('')
  const [parsedData, setParsedData] = useState<{
    title: string
    date: Date | null
    hasTime: boolean
  }>({ title: '', date: null, hasTime: false })

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  )

  const setOptimisticAgendaTasks = useArchiveStore((s) => s.setOptimisticAgendaTasks)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setInputValue(val)
    setParsedData(parseNLPDate(val))
  }

  const syncTasks = (newTasks: Task[]) => {
    setTasks(newTasks)
    const nowIso = new Date().toISOString()
    const mapped: StoreAgendaRow[] = newTasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.completed ? 'done' : t.status,
      completed_at: t.completed ? nowIso : null,
      created_at: nowIso,
      deleted_at: null,
      description: null,
      expected_duration_minutes: null,
      linked_event_id: null,
      priority: null,
      source_note_id: null,
      updated_at: nowIso,
      user_id: '',
    }))
    setOptimisticAgendaTasks(mapped)
  }

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsedData.title.trim()) return

    syncTasks([
      {
        id: Date.now().toString(),
        title: parsedData.title,
        status: parsedData.date ? 'today' : 'inbox',
        completed: false,
        date: parsedData.date,
        hasTime: parsedData.hasTime,
      },
      ...tasks,
    ])

    setInputValue('')
    setParsedData({ title: '', date: null, hasTime: false })
  }

  const handleToggle = (id: string) => {
    const newTasks = [...tasks]
    const taskIndex = newTasks.findIndex((t) => t.id === id)
    if (taskIndex === -1) return

    const isCompleting = !newTasks[taskIndex].completed
    newTasks[taskIndex] = { ...newTasks[taskIndex], completed: isCompleting }

    if (isCompleting) {
      if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
        window.navigator.vibrate(50)
      }
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.8 },
        colors: ['#3b74d4', '#2e8b6e', '#c97a2b'],
      })
    }
    syncTasks(newTasks)
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over) return

    if (active.id !== over.id) {
      const newTasks = [...tasks]
      const taskIndex = newTasks.findIndex((t) => t.id === active.id)
      if (taskIndex !== -1) {
        newTasks[taskIndex] = {
          ...newTasks[taskIndex],
          status: over.id as 'inbox' | 'today',
        }
        syncTasks(newTasks)
      }
    }
  }

  const inboxTasks = tasks.filter((t) => t.status === 'inbox')
  const todayTasks = tasks.filter((t) => t.status === 'today')

  return (
    <PageShell
      archetype="utility"
      className="h-full bg-[var(--ct-bg-canvas)]"
      innerClassName="flex flex-col min-h-full gap-5"
    >
      {/* 헤더 & 자연어 빠른 입력 */}
      <header className="space-y-3">
        <div className="space-y-1">
          <h1 className="font-display text-ct-page font-bold tracking-[-0.025em] text-[var(--ct-text-primary)]">
            할 일 정리
          </h1>
          <p className="text-ct-control text-[var(--ct-text-secondary)]">
            할 일을 입력하고 대기 목록과 오늘 집중 영역 사이를 드래그해 정리하세요.
          </p>
        </div>

        <form onSubmit={handleAddTask} className="flex flex-wrap items-center gap-2 max-w-3xl">
          <div className="relative flex-1 min-w-[240px]">
            <UiIcon
              name="plus"
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
            />
            <Input
              type="text"
              value={inputValue}
              onChange={handleInputChange}
              placeholder="예: '내일 오후 2시 팀 미팅 준비'"
              className="h-10 pl-9 text-ct-body font-medium"
            />
          </div>

          {parsedData.date && (
            <Badge variant="accent" className="whitespace-nowrap shrink-0 ct-tnum">
              <UiIcon name="clock" size={12} />
              <span>{format(parsedData.date, 'M/d a h:mm', { locale: ko })}</span>
            </Badge>
          )}

          <Button
            type="submit"
            variant="default"
            size="default"
            disabled={!parsedData.title.trim()}
            className="whitespace-nowrap shrink-0"
          >
            추가
          </Button>
        </form>
      </header>

      {/* 드래그 앤 드롭 2컬럼 */}
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 flex-1 min-h-[360px]">
          <DroppableContainer id="inbox" title="대기 목록" icon="agenda" count={inboxTasks.length}>
            {inboxTasks.length === 0 ? (
              <EmptyState
                icon="agenda"
                compact
                title="대기 중인 할 일이 없습니다"
                description="상단 입력창에서 새 할 일을 추가해 보세요."
              />
            ) : (
              inboxTasks.map((task) => (
                <DraggableTask key={task.id} task={task} onToggle={handleToggle} />
              ))
            )}
          </DroppableContainer>

          <DroppableContainer
            id="today"
            title="오늘 집중"
            icon="calendar"
            count={todayTasks.length}
            isAccent
          >
            {todayTasks.length === 0 ? (
              <EmptyState
                icon="calendar"
                compact
                title="오늘 집중할 항목이 없습니다"
                description="대기 목록의 할 일을 이쪽으로 끌어다 놓으세요."
              />
            ) : (
              todayTasks.map((task) => (
                <DraggableTask key={task.id} task={task} onToggle={handleToggle} />
              ))
            )}
          </DroppableContainer>
        </div>
      </DndContext>
    </PageShell>
  )
}
