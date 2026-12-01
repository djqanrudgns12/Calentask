import * as React from 'react'
import { cn } from '@/lib/utils'

export function SurfacePanel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]',
        className,
      )}
      {...props}
    />
  )
}

export function SurfaceWell({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]',
        className,
      )}
      {...props}
    />
  )
}
