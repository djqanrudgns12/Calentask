'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { RecurringMoveScope } from '@/types/calendarMonth'

interface RecurringMoveScopeDialogProps {
  open: boolean
  scope: RecurringMoveScope
  onScopeChange: (scope: RecurringMoveScope) => void
  isMoving: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function RecurringMoveScopeDialog({
  open,
  scope,
  onScopeChange,
  isMoving,
  onCancel,
  onConfirm,
}: RecurringMoveScopeDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isMoving) onCancel()
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>반복 일정 이동 범위</DialogTitle>
          <DialogDescription>이동할 반복 회차의 범위를 선택해 주세요.</DialogDescription>
        </DialogHeader>
        <fieldset className="grid gap-2" disabled={isMoving}>
          {([
            ['THIS_EVENT', '이 회차만', '선택한 일정 한 건만 이동합니다.'],
            ['THIS_AND_FOLLOWING', '이후 일정', '이 회차부터 이후 반복 일정을 이동합니다.'],
            ['ALL_EVENTS', '전체 일정', '반복 일정 전체에 새 시간을 적용합니다.'],
          ] as const).map(([value, label, description]) => (
            <label
              key={value}
              className="flex cursor-pointer items-start gap-3 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3 transition-colors hover:bg-[var(--ct-bg-hover)] has-[:checked]:border-[var(--ct-accent-border)] has-[:checked]:bg-[var(--ct-accent-soft)]"
            >
              <input
                type="radio"
                name="recurring-move-scope"
                value={value}
                checked={scope === value}
                onChange={() => onScopeChange(value)}
                className="mt-0.5 accent-[var(--ct-accent)]"
              />
              <span className="min-w-0">
                <span className="block text-ct-body font-semibold text-[var(--ct-text-primary)]">{label}</span>
                <span className="mt-0.5 block text-ct-meta text-[var(--ct-text-muted)]">{description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isMoving}
            onClick={onCancel}
            className="whitespace-nowrap shrink-0"
          >
            취소
          </Button>
          <Button
            type="button"
            variant="accent"
            disabled={isMoving}
            onClick={onConfirm}
            className="whitespace-nowrap shrink-0"
          >
            {isMoving ? '이동 중…' : '이동'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
