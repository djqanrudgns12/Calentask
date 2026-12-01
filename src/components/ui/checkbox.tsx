'use client'

import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { CheckIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'peer relative flex size-[15px] shrink-0 items-center justify-center rounded-[4px] border border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] transition-colors duration-[120ms] outline-none after:absolute after:-inset-x-2 after:-inset-y-2 focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-45 data-checked:border-[var(--ct-accent)] data-checked:bg-[var(--ct-accent)] data-checked:text-[var(--ct-accent-fg)]',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3"
      >
        <CheckIcon strokeWidth={2.4} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
