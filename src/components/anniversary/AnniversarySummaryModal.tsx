'use client'

import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Calendar, Heart, Gift, Star, Banknote } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { UiIcon } from '@/components/system'
import { DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { getCategoryBadgeStyle, normalizeCategoryColor } from '@/lib/colorTokens'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { OverlayEvent } from '@/utils/anniversaryCalculator'

export function AnniversarySummaryModal({
  open,
  onOpenChange,
  event,
  daysLeft,
  isToday,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  event: OverlayEvent
  daysLeft: number
  isToday: boolean
}) {
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const themeColor = normalizeCategoryColor(event.hex_color || DEFAULT_CATEGORY_HEX)
  const badgeStyle = getCategoryBadgeStyle(themeColor)

  let Icon = Calendar
  const lowerHex = themeColor.toLowerCase()
  if (lowerHex === '#9f1239' || lowerHex === '#c94a5a') Icon = Heart
  else if (lowerHex === '#b45309' || lowerHex === '#c97a2b') Icon = Gift
  else if (lowerHex === '#047857' || lowerHex === '#2e8b6e') Icon = Banknote
  else if (lowerHex === '#0369a1' || lowerHex === '#1d7a8c') Icon = Star

  const handleGoToSettings = () => {
    onOpenChange(false)
    setViewMode('anniversary')
  }

  const formattedDate = format(new Date(event.start_time), 'yyyy년 M월 d일 (EEEE)', {
    locale: ko,
  })
  const dDayLabel = isToday ? 'D-Day' : `D-${daysLeft}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[380px]">
        <DialogHeader className="sr-only">
          <DialogTitle>기념일 요약</DialogTitle>
          <DialogDescription>선택한 기념일의 상세 정보입니다.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center text-center pt-2 pb-1 gap-4">
          <div
            className="flex size-14 items-center justify-center rounded-[var(--ct-radius-panel)] border"
            style={badgeStyle}
          >
            <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </div>

          <span
            className="inline-flex items-center rounded-[var(--ct-radius-pill)] border px-3.5 py-1 font-display text-[18px] font-bold tracking-[-0.02em] ct-tnum whitespace-nowrap shrink-0"
            style={
              isToday
                ? {
                    backgroundColor: themeColor,
                    color: 'var(--ct-accent-fg)',
                    borderColor: 'transparent',
                  }
                : badgeStyle
            }
          >
            {dDayLabel}
          </span>

          <div className="space-y-1 w-full min-w-0">
            <h2 className="text-ct-toolbar font-semibold text-[var(--ct-text-primary)] leading-snug break-words">
              {event.title}
            </h2>
            <p className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
              {formattedDate}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            onClick={handleGoToSettings}
            className="w-full whitespace-nowrap shrink-0"
          >
            <UiIcon name="settings" size={14} />
            기념일 설정으로 이동
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
