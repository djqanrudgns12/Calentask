'use client'

import React, { useState } from 'react'
import type { TaskStatus } from '@/store/useAgendaStore'
import { ConfirmAlertDialog, UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface AgendaTaskContextMenuProps {
  status: TaskStatus
  onEdit: () => void
  onChangeStatus: (status: TaskStatus) => void
  onPermanentDelete?: () => void
  onAddToCalendar?: () => void
}

export function AgendaTaskContextMenu({
  status,
  onEdit,
  onChangeStatus,
  onPermanentDelete,
  onAddToCalendar,
}: AgendaTaskContextMenuProps) {
  const [confirmPermanentDeleteOpen, setConfirmPermanentDeleteOpen] = useState(false)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="할 일 작업 메뉴"
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
            />
          }
        >
          <UiIcon name="dots" size={14} />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onClick={onEdit}>
            <UiIcon name="edit" size={13} />
            <span>상세 수정하기</span>
          </DropdownMenuItem>

          {status === 'trash' && (
            <DropdownMenuItem onClick={() => onChangeStatus('inbox')}>
              <UiIcon name="restore" size={13} />
              <span>할 일로 복구</span>
            </DropdownMenuItem>
          )}

          {onAddToCalendar && status !== 'trash' && (
            <DropdownMenuItem onClick={onAddToCalendar}>
              <UiIcon name="calendarPlus" size={13} />
              <span>캘린더에 등록</span>
            </DropdownMenuItem>
          )}

          {status !== 'in_progress' && status !== 'trash' && (
            <DropdownMenuItem onClick={() => onChangeStatus('in_progress')}>
              <UiIcon name="clock" size={13} />
              <span>진행 중으로 이동</span>
            </DropdownMenuItem>
          )}

          {status !== 'done' && status !== 'trash' && (
            <DropdownMenuItem onClick={() => onChangeStatus('done')}>
              <UiIcon name="checkCircle" size={13} />
              <span>완료 처리</span>
            </DropdownMenuItem>
          )}

          {status === 'done' && (
            <DropdownMenuItem onClick={() => onChangeStatus('inbox')}>
              <UiIcon name="restore" size={13} />
              <span>대기 상태로 되돌리기</span>
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />

          {status !== 'trash' && (
            <DropdownMenuItem destructive onClick={() => onChangeStatus('trash')}>
              <UiIcon name="trash" size={13} />
              <span>휴지통으로 이동</span>
            </DropdownMenuItem>
          )}

          {status === 'trash' && onPermanentDelete && (
            <DropdownMenuItem
              destructive
              onClick={() => setConfirmPermanentDeleteOpen(true)}
            >
              <UiIcon name="trash" size={13} />
              <span>영구 삭제</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmAlertDialog
        open={confirmPermanentDeleteOpen}
        onOpenChange={setConfirmPermanentDeleteOpen}
        title="항목을 영구 삭제할까요?"
        description="영구 삭제된 할 일은 복구할 수 없습니다."
        confirmLabel="영구 삭제"
        destructive
        onConfirm={() => {
          onPermanentDelete?.()
        }}
      />
    </>
  )
}
