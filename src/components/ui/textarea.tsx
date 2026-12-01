import * as React from 'react'

import { cn } from '@/lib/utils'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex field-sizing-content min-h-16 w-full rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3 py-2 text-[13.5px] leading-relaxed text-[var(--ct-text-primary)] transition-[border-color,box-shadow] duration-[120ms] ease-[var(--ct-ease)] outline-none placeholder:text-[var(--ct-text-muted)] focus-visible:border-[var(--ct-accent)] focus-visible:ring-2 focus-visible:ring-[var(--ct-accent-soft)] disabled:cursor-not-allowed disabled:bg-[var(--ct-bg-well)] disabled:opacity-55 aria-invalid:border-[var(--ct-danger)] aria-invalid:ring-2 aria-invalid:ring-[var(--ct-danger-soft)]',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
