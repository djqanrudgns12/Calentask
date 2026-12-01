'use client'

import * as React from 'react'
import { Switch as SwitchPrimitive } from '@base-ui/react/switch'

import { cn } from '@/lib/utils'

function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'peer inline-flex h-[18px] w-[32px] shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-[var(--ct-border-strong)] p-[2px] transition-colors duration-[150ms] ease-[var(--ct-ease)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-45 data-checked:bg-[var(--ct-accent)]',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-[14px] rounded-full bg-[var(--ct-cta-fg)] shadow-[var(--ct-shadow-xs)] transition-transform duration-[150ms] ease-[var(--ct-ease)] data-unchecked:translate-x-0 data-checked:translate-x-[14px]"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
