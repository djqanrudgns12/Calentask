import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 shrink-0 whitespace-nowrap rounded-[5px] border px-2 py-0.5 text-[11.5px] font-semibold leading-tight ct-tnum',
  {
    variants: {
      variant: {
        neutral:
          'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)]',
        accent:
          'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]',
        success:
          'border-transparent bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
        warning:
          'border-transparent bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
        danger:
          'border-transparent bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
)

function Badge({
  className,
  variant = 'neutral',
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
