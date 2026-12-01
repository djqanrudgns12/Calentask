'use client'

import { useState } from 'react'
import { AlertTriangle, Lock, RefreshCcw } from 'lucide-react'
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
import { useDeleteActivity, useDeleteRecurringActivity } from '@/hooks/useCalendarQueries'
import { toZonedYmd } from '@/lib/google/eventTime'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore } from '@/store/useCalendarStore'

export function DeleteConfirmDialog() {
  const deletingEventId = useCalendarStore((s) => s.deletingEventId)
  const deletingEvent = useCalendarStore((s) => s.deletingEvent)
  const closeDeleteConfirm = useCalendarStore((s) => s.closeDeleteConfirm)
  const { mutate: deleteActivity, isPending } = useDeleteActivity()
  const { mutateAsync: deleteRecurring, isPending: isRecurringDeleting } =
    useDeleteRecurringActivity()

  const updateAgendaTask = useAgendaStore((state) => state.updateTask)
  const agendaTasks = useAgendaStore((state) => state.tasks)
  const [isAgendaDeleting, setIsAgendaDeleting] = useState(false)
  const [deleteMode, setDeleteMode] = useState<'THIS_EVENT' | 'THIS_AND_FOLLOWING' | 'ALL_EVENTS'>(
    'THIS_EVENT'
  )

  const isRecurring = Boolean(
    deletingEvent && (deletingEvent.recurrence_rule || deletingEvent.parent_activity_id)
  )
  const isReadOnly = Boolean(deletingEvent?.isReadOnly && deletingEvent.calendar_source !== 'academic')

  const isFirstOccurrence = Boolean(
    isRecurring &&
      deletingEvent &&
      !deletingEvent.parent_activity_id &&
      toZonedYmd(deletingEvent.start_time, 'Asia/Seoul') ===
        toZonedYmd(deletingEvent.original_start_time || deletingEvent.start_time, 'Asia/Seoul') &&
      !deletingEventId?.includes('_')
  )

  const handleDelete = async () => {
    if (!deletingEventId) return
    const isAgendaTask = agendaTasks.some((t) => t.id === deletingEventId)

    if (isAgendaTask) {
      setIsAgendaDeleting(true)
      try {
        await updateAgendaTask(deletingEventId, { status: 'trash', is_calendar_registered: false })
        closeDeleteConfirm()
      } finally {
        setIsAgendaDeleting(false)
      }
      return
    }

    if (isRecurring) {
      try {
        const realId = parseMasterActivityId(deletingEventId)
        const origStartTime = deletingEvent?.original_start_time || deletingEvent!.start_time
        await deleteRecurring({
          activityId: realId,
          editMode: deleteMode,
          originalStartTime: origStartTime,
        })
        toast.success(
          deleteMode === 'THIS_EVENT'
            ? '이 회차만 삭제되었습니다.'
            : deleteMode === 'THIS_AND_FOLLOWING'
              ? '이후 모든 일정이 삭제되었습니다.'
              : '모든 반복 일정이 휴지통으로 이동되었습니다.'
        )
        closeDeleteConfirm()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : '삭제에 실패했습니다.')
      }
      return
    }

    deleteActivity(deletingEventId, {
      onSuccess: () => {
        closeDeleteConfirm()
      },
    })
  }

  const isDeleting = isPending || isAgendaDeleting || isRecurringDeleting

  return (
    <Dialog
      open={Boolean(deletingEventId)}
      onOpenChange={(open) => {
        if (!open) {
          closeDeleteConfirm()
          setDeleteMode('THIS_EVENT')
        }
      }}
    >
      <DialogContent className="sm:max-w-[420px] border-none shadow-2xl rounded-2xl bg-card">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
            일정 삭제
            {isReadOnly && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                <Lock className="w-3 h-3" />
                읽기 전용
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground pt-2">
            {isRecurring ? (
              '반복 일정입니다. 삭제 범위를 선택해주세요.'
            ) : (
              <>
                이 일정을 삭제하시겠습니까?
                <br />
                삭제된 일정은 데이터 허브의 휴지통에서 복원할 수 있습니다.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {isReadOnly && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              읽기 전용 외부 캘린더 일정입니다. 삭제는 Calentask에만 반영되며 외부 캘린더에서 다시 불러올 수 있습니다.
            </span>
          </div>
        )}

        {isRecurring && (
          <div className="flex flex-col gap-2 mt-2">
            {[
              {
                value: 'THIS_EVENT' as const,
                label: '이 회차만 삭제',
                desc: '선택한 회차만 휴지통에 보관하지 않고 즉시 제외하며, 연동된 외부 캘린더에서도 해당 회차만 제외됩니다.',
              },
              {
                value: 'THIS_AND_FOLLOWING' as const,
                label: '이후 모든 일정 삭제',
                desc: isFirstOccurrence
                  ? "첫 번째 회차이므로 '모든 일정 삭제'로 적용되어 전체가 휴지통으로 이동합니다."
                  : '이 회차부터 이후 반복과 예외 기록을 모두 중단·정리합니다.',
              },
              {
                value: 'ALL_EVENTS' as const,
                label: '모든 일정 삭제',
                desc: '반복 시리즈 전체를 휴지통으로 이동하며, 연동된 외부 캘린더에서도 삭제됩니다.',
              },
            ].map((opt) => (
              <label
                key={opt.value}
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                  deleteMode === opt.value
                    ? 'bg-red-50 border-red-200 shadow-sm'
                    : 'bg-transparent border-transparent hover:bg-red-50/50'
                }`}
              >
                <input
                  type="radio"
                  name="deleteMode"
                  value={opt.value}
                  checked={deleteMode === opt.value}
                  onChange={() => setDeleteMode(opt.value)}
                  className="mt-0.5 accent-red-500"
                />
                <div className="flex flex-col">
                  <span className="text-[13px] font-bold text-foreground flex items-center gap-1.5">
                    {opt.value !== 'THIS_EVENT' && <RefreshCcw className="w-3 h-3 text-red-400" />}
                    {opt.label}
                  </span>
                  <span className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</span>
                </div>
              </label>
            ))}
          </div>
        )}

        <DialogFooter className="mt-6 flex gap-2 sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              closeDeleteConfirm()
              setDeleteMode('THIS_EVENT')
            }}
            className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-full px-5"
          >
            취소
          </Button>
          <Button
            type="button"
            disabled={isDeleting}
            onClick={handleDelete}
            className="bg-red-500 hover:bg-red-600 text-white rounded-full px-6 shadow-sm shadow-red-200 transition-all active:scale-95"
          >
            {isDeleting ? '삭제 중...' : '삭제'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
