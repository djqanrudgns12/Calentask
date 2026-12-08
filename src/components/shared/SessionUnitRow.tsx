'use client'

import {
  SESSION_UNIT_OPTIONS,
  formatSessionUnitSummary,
  getMatchedSessionUnitCount,
  getSessionDurationMinutes,
} from '@/lib/templateSessionUnits'
import { cn } from '@/lib/utils'

interface SessionUnitRowProps {
  unitMinutes: number
  durationMinutes: number
  onSelectDuration: (minutes: number) => void
  className?: string
}

export function SessionUnitRow({
  unitMinutes,
  durationMinutes,
  onSelectDuration,
  className,
}: SessionUnitRowProps) {
  const matchedCount = getMatchedSessionUnitCount(durationMinutes, unitMinutes)
  const summary = formatSessionUnitSummary(unitMinutes, matchedCount)

  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2', className)}>
      <div className="flex flex-col min-w-0">
        <span className="text-ct-control font-semibold text-[var(--ct-text-secondary)] flex items-center gap-1.5 whitespace-nowrap shrink-0">
          진행 차시
        </span>
        {summary && (
          <span className="text-ct-micro font-medium text-[var(--ct-text-muted)] ct-tnum leading-tight mt-0.5 whitespace-nowrap">
            {summary}
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label="진행 차시 선택"
        className="inline-flex rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-subtle)] p-0.5"
      >
        {SESSION_UNIT_OPTIONS.map((count) => {
          const minutes = getSessionDurationMinutes(unitMinutes, count)
          const active = matchedCount === count
          return (
            <button
              key={count}
              type="button"
              aria-pressed={active}
              aria-label={`${count}차시 (${minutes}분)`}
              title={`${count}차시 (${minutes}분)`}
              onClick={() => onSelectDuration(minutes)}
              className={cn(
                'rounded-[5px] px-2 sm:px-2.5 py-1 text-ct-micro font-semibold ct-tnum whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                active
                  ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-accent)] shadow-[var(--ct-shadow-xs)]'
                  : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {count}차시
            </button>
          )
        })}
      </div>
    </div>
  )
}
