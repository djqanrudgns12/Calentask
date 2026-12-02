import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border border-transparent bg-clip-padding text-ct-control font-semibold whitespace-nowrap transition-[background-color,border-color,color,opacity,transform] duration-[120ms] ease-[var(--ct-ease)] outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] focus-visible:ring-offset-1 active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] hover:opacity-90',
        accent:
          'bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] hover:opacity-90',
        outline:
          'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)] aria-expanded:bg-[var(--ct-bg-hover)]',
        secondary:
          'bg-[var(--ct-bg-subtle)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-active-row)] aria-expanded:bg-[var(--ct-bg-active-row)]',
        ghost:
          'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] aria-expanded:bg-[var(--ct-bg-hover)]',
        destructive:
          'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] border-[color-mix(in_srgb,var(--ct-danger)_24%,transparent)] hover:opacity-90',
        link: 'text-[var(--ct-accent)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 gap-1.5 px-3.5 text-ct-control',
        xs: 'h-7 gap-1 px-2 text-ct-micro',
        sm: 'h-8 gap-1.5 px-2.5 text-ct-control-sm',
        lg: 'h-10 gap-2 px-4 text-ct-body',
        icon: 'size-9 px-0',
        'icon-xs': 'size-7 px-0',
        'icon-sm': 'size-8 px-0',
        'icon-lg': 'size-10 px-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
