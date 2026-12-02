import * as React from 'react'
import { Input as InputPrimitive } from '@base-ui/react/input'

import { cn } from '@/lib/utils'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        'h-9 w-full min-w-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-1 text-ct-body text-[var(--ct-text-primary)] transition-[border-color,box-shadow,background-color] duration-[120ms] ease-[var(--ct-ease)] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-ct-control file:font-medium file:text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus-visible:border-[var(--ct-accent)] focus-visible:ring-2 focus-visible:ring-[var(--ct-accent-soft)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-[var(--ct-bg-well)] disabled:opacity-55 aria-invalid:border-[var(--ct-danger)] aria-invalid:ring-2 aria-invalid:ring-[var(--ct-danger-soft)]',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
