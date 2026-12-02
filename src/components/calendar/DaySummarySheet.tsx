'use client'

import React, { useMemo } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { motion, AnimatePresence } from 'framer-motion'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import { isEventOnDay } from '@/lib/calendarUtils'
import { getEventPrimaryColor } from '@/lib/eventColor'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'
import { EmptyState, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface DaySummarySheetProps {
  events: Activity[]
  onEventOpen?: (event: Activity) => void
}

const EMPTY_DAY_EVENTS: Activity[] = []

export const DaySummarySheet = React.memo(function DaySummarySheet({
  events,
  onEventOpen,
}: DaySummarySheetProps) {
  const selectedDaySummary = useCalendarStore((s) => s.selectedDaySummary)
  const closeDaySummary = useCalendarStore((s) => s.closeDaySummary)
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)

  const dayEvents = useMemo(
    () =>
      selectedDaySummary
        ? events.filter((e) => isEventOnDay(e, selectedDaySummary))
        : EMPTY_DAY_EVENTS,
    [events, selectedDaySummary],
  )

  const handleAddEvent = () => {
    if (!selectedDaySummary) return
    const date = selectedDaySummary
    closeDaySummary()
    openAddEvent(date)
  }

  return (
    <AnimatePresence>
      {selectedDaySummary && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-[var(--ct-bg-backdrop)] backdrop-blur-sm"
            onClick={closeDaySummary}
          />

          <motion.div
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={0.2}
            onDragEnd={(_e, info) => {
              if (info.offset.y > 100 || info.velocity.y > 500) {
                closeDaySummary()
              }
            }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 260 }}
            className="fixed bottom-0 left-0 right-0 z-[60] flex max-h-[85dvh] flex-col rounded-t-[var(--ct-radius-panel)] border-t border-[var(--ct-border-strong)] bg-[var(--ct-bg-elevated)] shadow-[var(--ct-shadow-modal)] md:bottom-8 md:left-1/2 md:w-[440px] md:-translate-x-1/2 md:rounded-[var(--ct-radius-panel)] md:border"
          >
            {/* 모바일 드래그 핸들 */}
            <div className="flex w-full justify-center pt-2.5 pb-1 md:hidden">
              <div className="h-1 w-10 rounded-full bg-[var(--ct-border-strong)]" />
            </div>

            {/* 헤더 */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--ct-border-hairline)] px-5 py-3.5">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2 className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
                  {format(selectedDaySummary, 'M월 d일')}
                </h2>
                <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] whitespace-nowrap">
                  {format(selectedDaySummary, 'EEEE', { locale: ko })}
                </span>
                <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                  {dayEvents.length}건
                </Badge>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="accent"
                  size="xs"
                  onClick={handleAddEvent}
                  className="whitespace-nowrap shrink-0"
                >
                  <UiIcon name="plus" size={12.5} />
                  새 일정
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={closeDaySummary}
                  aria-label="닫기"
                >
                  <UiIcon name="close" size={15} />
                </Button>
              </div>
            </div>

            {/* 일정 목록 */}
            <div className="flex-1 overflow-y-auto px-4 py-3.5">
              {dayEvents.length === 0 ? (
                <EmptyState
                  spot="empty-calendar"
                  compact
                  title="등록된 일정이 없습니다"
                  description="새로운 일정을 추가해 하루를 계획해 보세요."
                  action={
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleAddEvent}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="plus" size={13.5} />
                      새 일정 추가하기
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-2">
                  {dayEvents.map((event) => {
                    const primaryColor = normalizeCategoryColor(getEventPrimaryColor(event))
                    const firstCat = event.categories?.[0]

                    return (
                      <div
                        key={event.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => (onEventOpen ?? openEventDetail)(event)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            ;(onEventOpen ?? openEventDetail)(event)
                          }
                        }}
                        style={{
                          ...getCategoryTintVars(primaryColor, 'var(--ct-bg-canvas)', 8),
                          ...getCategoryLeftStripStyle(primaryColor),
                        }}
                        className="group flex items-stretch overflow-hidden rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] border-l-[3px] bg-[var(--ct-bg-canvas)] shadow-[var(--ct-shadow-xs)] transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)] cursor-pointer"
                      >
                        <div className="flex min-w-[82px] shrink-0 flex-col justify-center border-r border-[var(--ct-border-hairline)] px-3 py-2.5">
                          <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                            {event.is_all_day
                              ? '종일'
                              : format(new Date(event.start_time), 'HH:mm')}
                          </span>
                        </div>

                        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-3 py-2.5">
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)] group-hover:text-[var(--ct-accent)] transition-colors">
                              {event.title}
                            </span>
                            {firstCat && (
                              <Badge
                                className="whitespace-nowrap shrink-0"
                                style={getCategoryBadgeStyle(firstCat.hex_color)}
                              >
                                {firstCat.name}
                              </Badge>
                            )}
                          </div>
                          {event.memo && (
                            <p className="line-clamp-1 text-ct-meta text-[var(--ct-text-muted)]">
                              {event.memo}
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
})
