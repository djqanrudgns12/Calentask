'use client'

import { Button } from '@/components/ui/button'
import { UiIcon } from '@/components/system'
import { useCalendarStore } from '@/store/useCalendarStore'

export function QuickActions() {
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  return (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      <Button
        type="button"
        variant="default"
        size="sm"
        onClick={() => openAddEvent(new Date())}
        className="whitespace-nowrap shrink-0"
      >
        <UiIcon name="plus" size={13} />
        <span>새 일정</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setViewMode('archive_agenda')}
        className="whitespace-nowrap shrink-0"
      >
        <UiIcon name="plus" size={13} />
        <span>새 할 일</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setViewMode('archive_notes')}
        className="whitespace-nowrap shrink-0"
      >
        <UiIcon name="notes" size={13} />
        <span>새 노트</span>
      </Button>
    </div>
  )
}
