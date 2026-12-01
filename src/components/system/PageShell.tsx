import * as React from 'react'
import { cn } from '@/lib/utils'
import type { LayoutArchetype } from '@/config/navigation'

interface PageShellProps {
  archetype?: LayoutArchetype
  children: React.ReactNode
  className?: string
  innerClassName?: string
}

const ARCHETYPE_INNER: Record<LayoutArchetype, string> = {
  bento: 'w-full max-w-[1360px] mx-auto px-4 md:px-6 py-4 md:py-5',
  utility: 'w-full max-w-[1160px] mx-auto px-4 md:px-6 py-4 md:py-5',
  full: 'w-full h-full p-2.5 md:p-3.5 flex flex-col min-h-0',
  bleed0: 'w-full h-full flex flex-col min-h-0',
}

export function PageShell({
  archetype = 'bento',
  children,
  className,
  innerClassName,
}: PageShellProps) {
  return (
    <div className={cn('w-full flex-1 min-h-0 overflow-y-auto', className)}>
      <div className={cn(ARCHETYPE_INNER[archetype], innerClassName)}>{children}</div>
    </div>
  )
}
