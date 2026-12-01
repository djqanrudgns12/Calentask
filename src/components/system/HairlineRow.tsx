import * as React from 'react'
import { cn } from '@/lib/utils'

interface HairlineRowProps extends React.ComponentProps<'div'> {
  active?: boolean
}

export function HairlineRow({ active = false, className, ...props }: HairlineRowProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-2.5 border-b border-[var(--ct-border-hairline)] py-2.5 last:border-b-0 transition-colors duration-[120ms]',
        active && 'rounded-[8px] border-b-transparent bg-[var(--ct-bg-well)] px-2.5 -mx-2.5',
        className,
      )}
      {...props}
    />
  )
}
