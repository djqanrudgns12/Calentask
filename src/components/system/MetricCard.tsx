import * as React from 'react'
import { cn } from '@/lib/utils'

interface MetricCardProps {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
  subTone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'
  rightSlot?: React.ReactNode
  className?: string
}

const TONE_CLASS: Record<NonNullable<MetricCardProps['subTone']>, string> = {
  neutral: 'text-[var(--ct-text-muted)]',
  accent: 'text-[var(--ct-accent)] font-semibold',
  success: 'text-[var(--ct-success)] font-semibold',
  warning: 'text-[var(--ct-warning)] font-semibold',
  danger: 'text-[var(--ct-danger)] font-semibold',
}

export function MetricCard({
  label,
  value,
  sub,
  subTone = 'neutral',
  rightSlot,
  className,
}: MetricCardProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-4 py-3.5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[length:var(--ct-fs-meta)] font-medium text-[var(--ct-text-muted)]">
          {label}
        </span>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
      <div className="mt-1 font-display text-[clamp(24px,2.1vw,28px)] leading-[1.12] font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] whitespace-nowrap ct-tnum">
        {value}
      </div>
      {sub && (
        <div
          className={cn(
            'mt-1 truncate text-[length:var(--ct-fs-meta)] leading-snug ct-tnum',
            TONE_CLASS[subTone],
          )}
        >
          {sub}
        </div>
      )}
    </div>
  )
}
