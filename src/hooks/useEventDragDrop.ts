import { useState, useCallback } from 'react'
import { DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { Activity } from '@/app/actions/calendar'
import { moveCalendarEvent } from '@/app/actions/calendarMonth'
import { toZonedYmd } from '@/lib/google/eventTime'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import type { RecurringMoveScope } from '@/types/calendarMonth'

function parseYmdUtcMs(ymd: string): number {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return NaN
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

interface UseEventDragDropProps {
  viewMode: 'monthly' | 'weekly'
  events: Activity[]
  startDateStr: string
  endDateStr: string
}

export interface PendingRecurringDrop {
  draggedEvent: Activity
  newStartIso: string
  newEndIso: string
  previousActivities: Activity[] | undefined
}

export function useEventDragDrop({ viewMode, events, startDateStr, endDateStr }: UseEventDragDropProps) {
  const [activeEvent, setActiveEvent] = useState<Activity | null>(null)
  const [pendingRecurringDrop, setPendingRecurringDrop] = useState<PendingRecurringDrop | null>(null)
  const [isMovingRecurring, setIsMovingRecurring] = useState(false)
  const queryClient = useQueryClient()

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const { active } = event
      const draggedEvent = events.find((e) => e.id === active.id)
      if (draggedEvent) {
        setActiveEvent(draggedEvent)
      }
    },
    [events]
  )

  const executeMove = useCallback(
    async (
      draggedEvent: Activity,
      newStartIso: string,
      newEndIso: string,
      previousActivities: Activity[] | undefined,
      scope?: RecurringMoveScope
    ) => {
      const queryKey = ['activities', startDateStr, endDateStr]
      const isRecurring = Boolean(
        draggedEvent.recurrence_rule || draggedEvent.parent_activity_id || draggedEvent.original_start_time
      )

      if (draggedEvent.isReadOnly) {
        toast.info('읽기 전용 외부 일정은 Calentask에서만 이동됩니다.')
      }

      // 낙관적 업데이트
      queryClient.setQueryData<Activity[]>(queryKey, (old) =>
        old
          ? old.map((e) =>
              e.id === draggedEvent.id ? { ...e, start_time: newStartIso, end_time: newEndIso } : e
            )
          : old
      )

      try {
        await moveCalendarEvent({
          instanceId: draggedEvent.id,
          entityId: draggedEvent.parent_activity_id || parseMasterActivityId(draggedEvent.id),
          source: draggedEvent.calendar_source === 'agenda' ? 'agenda' : 'activity',
          start: newStartIso,
          end: newEndIso,
          allDay: Boolean(draggedEvent.is_all_day),
          recurrenceRule: draggedEvent.recurrence_rule,
          parentActivityId: draggedEvent.parent_activity_id,
          originalStartTime: draggedEvent.original_start_time,
          scope,
        })

        queryClient.invalidateQueries({ queryKey: ['activities'] })
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] })

        if (!isRecurring) {
          toast.success('일정이 이동되었습니다.', {
            action: {
              label: '실행 취소',
              onClick: async () => {
                queryClient.setQueryData(queryKey, previousActivities)
                try {
                  await moveCalendarEvent({
                    instanceId: draggedEvent.id,
                    entityId: draggedEvent.parent_activity_id || parseMasterActivityId(draggedEvent.id),
                    source: draggedEvent.calendar_source === 'agenda' ? 'agenda' : 'activity',
                    start: draggedEvent.start_time,
                    end: draggedEvent.end_time,
                    allDay: Boolean(draggedEvent.is_all_day),
                    recurrenceRule: draggedEvent.recurrence_rule,
                    parentActivityId: draggedEvent.parent_activity_id,
                    originalStartTime: draggedEvent.original_start_time,
                  })
                  queryClient.invalidateQueries({ queryKey: ['activities'] })
                  queryClient.invalidateQueries({ queryKey: ['calendar-month'] })
                  toast.info('이동이 취소되었습니다.')
                } catch {
                  toast.error('실행 취소 중 오류가 발생했습니다.')
                  queryClient.invalidateQueries({ queryKey: ['activities'] })
                  queryClient.invalidateQueries({ queryKey: ['calendar-month'] })
                }
              },
            },
            duration: 4000,
          })
        } else {
          toast.success('반복 일정이 이동되었습니다.')
        }
      } catch {
        queryClient.setQueryData(queryKey, previousActivities)
        toast.error('일정 이동 중 오류가 발생했습니다.')
      }
    },
    [queryClient, startDateStr, endDateStr]
  )

  const handleDragEnd = useCallback(
    async (event: DragEndEvent) => {
      const { active, over, delta } = event
      setActiveEvent(null)

      if (!over || !active) return

      const draggedEvent = events.find((e) => e.id === active.id)
      if (!draggedEvent) return

      const rawOverId = String(over.id)
      const targetYmd = /^\d{4}-\d{2}-\d{2}/.test(rawOverId)
        ? rawOverId.slice(0, 10)
        : toZonedYmd(rawOverId, 'Asia/Seoul')
      const targetMs = parseYmdUtcMs(targetYmd)
      const oldStartYmd = toZonedYmd(draggedEvent.start_time, 'Asia/Seoul')
      const oldStartYmdMs = parseYmdUtcMs(oldStartYmd)
      if (!Number.isFinite(targetMs) || !Number.isFinite(oldStartYmdMs)) return

      const dayDiff = Math.round((targetMs - oldStartYmdMs) / 86_400_000)
      const oldStartMs = Date.parse(draggedEvent.start_time)
      const oldEndMs = Date.parse(draggedEvent.end_time)
      if (!Number.isFinite(oldStartMs) || !Number.isFinite(oldEndMs)) return

      let deltaMinutes = 0
      if (viewMode !== 'monthly') {
        const snapPx = 20
        const snappedDeltaY = Math.round(delta.y / snapPx) * snapPx
        deltaMinutes = (snappedDeltaY / 40) * 60
      }
      if (dayDiff === 0 && deltaMinutes === 0) return

      const shiftMs = dayDiff * 86_400_000 + deltaMinutes * 60_000
      const newStart = new Date(oldStartMs + shiftMs)
      const newEnd = new Date(oldEndMs + shiftMs)

      const queryKey = ['activities', startDateStr, endDateStr]
      const previousActivities = queryClient.getQueryData<Activity[]>(queryKey)
      const isRecurring = Boolean(
        draggedEvent.recurrence_rule || draggedEvent.parent_activity_id || draggedEvent.original_start_time
      )

      if (isRecurring) {
        setPendingRecurringDrop({
          draggedEvent,
          newStartIso: newStart.toISOString(),
          newEndIso: newEnd.toISOString(),
          previousActivities,
        })
        return
      }

      await executeMove(draggedEvent, newStart.toISOString(), newEnd.toISOString(), previousActivities)
    },
    [events, viewMode, queryClient, startDateStr, endDateStr, executeMove]
  )

  const confirmRecurringMove = useCallback(
    async (scope: RecurringMoveScope) => {
      if (!pendingRecurringDrop) return
      setIsMovingRecurring(true)
      try {
        await executeMove(
          pendingRecurringDrop.draggedEvent,
          pendingRecurringDrop.newStartIso,
          pendingRecurringDrop.newEndIso,
          pendingRecurringDrop.previousActivities,
          scope
        )
      } finally {
        setIsMovingRecurring(false)
        setPendingRecurringDrop(null)
      }
    },
    [pendingRecurringDrop, executeMove]
  )

  const cancelRecurringMove = useCallback(() => {
    setPendingRecurringDrop(null)
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveEvent(null)
  }, [])

  return {
    activeEvent,
    handleDragStart,
    handleDragEnd,
    handleDragCancel,
    pendingRecurringDrop,
    isMovingRecurring,
    confirmRecurringMove,
    cancelRecurringMove,
  }
}
