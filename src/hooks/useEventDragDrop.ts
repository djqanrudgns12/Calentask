import { useState, useCallback } from 'react'
import { DragEndEvent, DragStartEvent } from '@dnd-kit/core'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns'
import type { Activity } from '@/app/actions/calendar'
import { moveCalendarEvent } from '@/app/actions/calendarMonth'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import type { RecurringMoveScope } from '@/types/calendarMonth'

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

      let newStart: Date
      let newEnd: Date

      if (viewMode === 'monthly') {
        const targetDate = new Date(String(over.id))
        if (isNaN(targetDate.getTime())) return
        const oldStart = new Date(draggedEvent.start_time)
        const oldEnd = new Date(draggedEvent.end_time)
        const dayDiff = differenceInCalendarDays(targetDate, startOfDay(oldStart))
        if (dayDiff === 0) return
        newStart = addDays(oldStart, dayDiff)
        newEnd = addDays(oldEnd, dayDiff)
      } else {
        const targetDate = new Date(String(over.id))
        if (isNaN(targetDate.getTime())) return
        const oldStart = new Date(draggedEvent.start_time)
        const oldEnd = new Date(draggedEvent.end_time)
        const dayDiff = differenceInCalendarDays(targetDate, startOfDay(oldStart))

        const snapPx = 20
        const snappedDeltaY = Math.round(delta.y / snapPx) * snapPx
        const deltaMinutes = (snappedDeltaY / 40) * 60
        if (dayDiff === 0 && deltaMinutes === 0) return

        newStart = addDays(new Date(oldStart.getTime() + deltaMinutes * 60000), dayDiff)
        newEnd = addDays(new Date(oldEnd.getTime() + deltaMinutes * 60000), dayDiff)
      }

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
