'use client'

import { useState } from 'react'
import { useUpcomingAnniversary } from '@/hooks/useUpcomingAnniversary'
import { Heart, Calendar, Gift, Star, Banknote } from 'lucide-react'
import { DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { getCategoryBadgeStyle, normalizeCategoryColor } from '@/lib/colorTokens'
import { AnniversarySummaryModal } from './AnniversarySummaryModal'

export interface UpcomingAnniversaryWidgetProps {
  compact?: boolean
}

export function UpcomingAnniversaryWidget({ compact = false }: UpcomingAnniversaryWidgetProps) {
  const { data, isLoading } = useUpcomingAnniversary()
  const [isModalOpen, setIsModalOpen] = useState(false)

  if (isLoading || !data) return null

  const { event, daysLeft, isToday } = data
  const themeColor = normalizeCategoryColor(event.hex_color || DEFAULT_CATEGORY_HEX)
  const badgeStyle = getCategoryBadgeStyle(themeColor)

  // D-Day 텍스트 포맷팅
  const dDayText = isToday ? 'D-Day' : `D-${daysLeft}`

  // 프리셋에 따른 아이콘 매핑
  let Icon = Calendar
  if (themeColor.toLowerCase() === '#9f1239' || themeColor.toLowerCase() === '#c94a5a') Icon = Heart
  else if (themeColor.toLowerCase() === '#b45309' || themeColor.toLowerCase() === '#c97a2b') Icon = Gift
  else if (themeColor.toLowerCase() === '#047857' || themeColor.toLowerCase() === '#2e8b6e') Icon = Banknote
  else if (themeColor.toLowerCase() === '#0369a1' || themeColor.toLowerCase() === '#1d7a8c') Icon = Star

  const todayBadgeStyle = {
    backgroundColor: themeColor,
    color: 'var(--ct-accent-fg)',
    borderColor: 'transparent',
  }

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          title={`${event.title} · ${dDayText}`}
          className="flex w-full items-center justify-between gap-2 min-w-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[var(--ct-bg-hover)] cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border"
              style={badgeStyle}
            >
              <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 truncate text-ct-control-sm font-medium text-[var(--ct-text-primary)]">
              {event.title}
            </span>
          </span>
          <span
            className="shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-ct-micro font-semibold ct-tnum leading-none"
            style={isToday ? todayBadgeStyle : badgeStyle}
          >
            {dDayText}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="mx-4 mt-4 mb-2 w-[calc(100%-2rem)] text-left relative group cursor-pointer overflow-hidden rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shadow-[var(--ct-shadow-xs)] transition-all duration-150 hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]"
          title={event.title}
        >
          <div className="p-3.5 flex items-center justify-between gap-3 min-w-0">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div
                className="w-10 h-10 shrink-0 rounded-[var(--ct-radius-card)] flex items-center justify-center border"
                style={badgeStyle}
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] truncate">
                  다가오는 기념일
                </span>
                <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate leading-snug">
                  {event.title}
                </span>
              </div>
            </div>

            <div
              className="px-2.5 py-1 shrink-0 rounded-full font-semibold text-ct-micro whitespace-nowrap ct-tnum border"
              style={isToday ? todayBadgeStyle : badgeStyle}
            >
              {dDayText}
            </div>
          </div>
        </button>
      )}

      <AnniversarySummaryModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        event={event}
        daysLeft={daysLeft}
        isToday={isToday}
      />
    </>
  );
}
