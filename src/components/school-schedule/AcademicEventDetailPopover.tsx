'use client'

import { format, parseISO } from 'date-fns'
import { ko } from 'date-fns/locale'
import type { Activity } from '@/app/actions/calendar'
import { useCalendarStore } from '@/store/useCalendarStore'
import {
  getCategoryBadgeStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SurfaceWell, UiIcon } from '@/components/system'

interface AcademicEventDetailPopoverProps {
  event: Activity
  onClose: () => void
}

export function AcademicEventDetailPopover({ event, onClose }: AcademicEventDetailPopoverProps) {
  const openAddEventWithPrefill = useCalendarStore((s) => s.openAddEventWithPrefill)

  const startDate = parseISO(event.start_time)
  const endDate = parseISO(event.end_time)
  const isSameDay = startDate.toDateString() === endDate.toDateString()

  const dateText = isSameDay
    ? format(startDate, 'yyyy.MM.dd (E)', { locale: ko })
    : `${format(startDate, 'yyyy.MM.dd (E)', { locale: ko })} ~ ${format(endDate, 'yyyy.MM.dd (E)', { locale: ko })}`

  const memoLines = event.memo ? event.memo.split('\n').filter((line) => line.trim()) : []

  const primaryHex = normalizeCategoryColor(
    event.hex_color || event.categories?.[0]?.hex_color,
  )
  const tintVars = getCategoryTintVars(primaryHex, 'var(--ct-bg-canvas)', 10)
  const categoryBadgeStyle = getCategoryBadgeStyle(primaryHex)
  const categoryLabel = event.categories?.[0]?.name || '학사일정'

  const handleAddToCalendar = () => {
    const startIso = event.start_time.includes('T')
      ? event.start_time
      : `${event.start_time}T00:00:00`
    const endIso = event.end_time.includes('T')
      ? event.end_time
      : `${event.end_time}T23:59:59`

    openAddEventWithPrefill('', {
      title: event.title,
      start_time: startIso,
      end_time: endIso,
      is_all_day: event.is_all_day ?? true,
      memo: event.memo || '',
    })
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-sm p-0 overflow-hidden gap-0">
        {/* 상단 컬러 헤더 */}
        <div
          style={{ ...tintVars, backgroundColor: 'var(--item-bg-soft)' }}
          className="relative border-b border-[var(--ct-border-hairline)] px-5 py-4 pr-11"
        >
          <div
            className="absolute inset-y-0 left-0 w-[3.5px]"
            style={{ backgroundColor: primaryHex }}
            aria-hidden="true"
          />
          <DialogHeader className="gap-1.5">
            <div className="flex items-center gap-2">
              <Badge style={categoryBadgeStyle} className="whitespace-nowrap shrink-0">
                {categoryLabel}
              </Badge>
            </div>
            <DialogTitle className="font-display text-ct-panel font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] leading-snug">
              {event.title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              학사일정 상세 정보 및 내 캘린더 등록
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* 본문 */}
        <div className="p-5 space-y-3">
          <SurfaceWell className="p-3 flex items-start gap-2.5">
            <UiIcon
              name="calendar"
              size={15.5}
              className="mt-0.5 text-[var(--ct-text-secondary)] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                {dateText}
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                {event.is_all_day ? '하루 종일' : '시간 지정'}
              </p>
            </div>
          </SurfaceWell>

          {memoLines.length > 0 && (
            <SurfaceWell className="p-3 space-y-1.5">
              {memoLines.map((line, idx) => (
                <div key={idx} className="flex items-start gap-2 text-ct-control text-[var(--ct-text-secondary)]">
                  <UiIcon
                    name={line.includes('대상:') ? 'user' : line.includes('비고:') ? 'pin' : 'fileText'}
                    size={13.5}
                    className="mt-0.5 text-[var(--ct-text-muted)] shrink-0"
                  />
                  <span className="min-w-0 flex-1 leading-relaxed">{line}</span>
                </div>
              ))}
            </SurfaceWell>
          )}
        </div>

        {/* 푸터 액션 */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3">
          <Button
            type="button"
            variant="accent"
            size="sm"
            onClick={handleAddToCalendar}
            className="flex-1 whitespace-nowrap"
          >
            <UiIcon name="calendarPlus" size={14} />
            내 캘린더에 추가
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="whitespace-nowrap shrink-0"
          >
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
