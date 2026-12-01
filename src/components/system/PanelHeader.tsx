import * as React from 'react'
import { cn } from '@/lib/utils'
import { UiIcon } from './UiIcon'
import type { UiGlyphKey } from './icons'

interface PanelHeaderProps {
  icon?: UiGlyphKey
  title: string
  meta?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}

/**
 * 전 화면 공통 42px 패널 헤더 (Anti-Wrap Lock 내장)
 */
export function PanelHeader({ icon, title, meta, actions, className }: PanelHeaderProps) {
  return (
    <div
      className={cn(
        'flex h-[var(--ct-panel-header-height)] shrink-0 items-center justify-between gap-2 border-b border-[var(--ct-border-hairline)] px-4',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {icon && <UiIcon name={icon} size={15} className="text-[var(--ct-text-secondary)]" />}
        <h2 className="truncate text-[length:var(--ct-fs-panel)] font-semibold tracking-[-0.01em] text-[var(--ct-text-primary)] whitespace-nowrap">
          {title}
        </h2>
        {meta !== undefined && meta !== null && (
          <span className="shrink-0 whitespace-nowrap text-[length:var(--ct-fs-meta)] font-medium text-[var(--ct-text-muted)] ct-tnum">
            {meta}
          </span>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  )
}
