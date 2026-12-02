'use client'

import * as React from 'react'
import { Toggle } from '@base-ui/react/toggle'
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group'

import { cn } from '@/lib/utils'

function ToggleGroup<Value extends string>({
  className,
  ...props
}: ToggleGroupPrimitive.Props<Value>) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-[1px] rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2.5px]',
        className,
      )}
      {...props}
    />
  )
}

function ToggleGroupItem({ className, ...props }: Toggle.Props) {
  return (
    <Toggle
      data-slot="toggle-group-item"
      className={cn(
        'inline-flex h-[27px] shrink-0 items-center justify-center gap-1.5 rounded-[5.5px] px-2.5 text-ct-control-sm font-medium whitespace-nowrap text-[var(--ct-text-secondary)] transition-[background-color,color,box-shadow] duration-[140ms] outline-none select-none hover:text-[var(--ct-text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] data-pressed:bg-[var(--ct-bg-elevated)] data-pressed:font-semibold data-pressed:text-[var(--ct-text-primary)] data-pressed:shadow-[var(--ct-shadow-xs)]',
        className,
      )}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
