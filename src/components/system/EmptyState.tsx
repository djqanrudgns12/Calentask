import * as React from 'react'
import { cn } from '@/lib/utils'
import { SpotIllustration, type SpotName } from './SpotIllustration'
import { UiIcon } from './UiIcon'
import type { UiGlyphKey } from './icons'

interface EmptyStateProps {
  spot?: SpotName
  icon?: UiGlyphKey
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
  compact?: boolean
}

export function EmptyState({
  spot,
  icon,
  title,
  description,
  action,
  className,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-2.5 py-8 px-4' : 'gap-3 py-12 px-6',
        className,
      )}
    >
      {spot ? (
        <SpotIllustration name={spot} size={compact ? 56 : 72} />
      ) : (
        icon && (
          <div className="flex size-10 items-center justify-center rounded-[10px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]">
            <UiIcon name={icon} size={18} />
          </div>
        )
      )}
      <div className="max-w-[300px] space-y-1">
        <p className="text-[length:var(--ct-fs-body)] font-semibold text-[var(--ct-text-primary)] [text-wrap:balance]">
          {title}
        </p>
        {description && (
          <p className="text-[length:var(--ct-fs-meta)] leading-relaxed text-[var(--ct-text-muted)] [text-wrap:pretty]">
            {description}
          </p>
        )}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
