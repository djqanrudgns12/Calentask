'use client'

import * as React from 'react'
import { Command as CommandPrimitive } from 'cmdk'
import { CheckIcon, SearchIcon } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        'flex size-full flex-col overflow-hidden rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)]',
        className,
      )}
      {...props}
    />
  )
}

function CommandDialog({
  title = '빠른 검색',
  description = '명령어 또는 항목을 검색합니다.',
  children,
  className,
  showCloseButton = false,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, 'children'> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  children: React.ReactNode
}) {
  return (
    <Dialog {...props}>
      <DialogHeader className="sr-only">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogContent
        className={cn(
          'top-[18vh] translate-y-0 overflow-hidden p-0 sm:max-w-[520px] gap-0',
          className,
        )}
        showCloseButton={showCloseButton}
      >
        {children}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div
      data-slot="command-input-wrapper"
      className="flex h-11 items-center gap-2.5 border-b border-[var(--ct-border-hairline)] px-3.5"
    >
      <SearchIcon className="size-4 shrink-0 text-[var(--ct-text-muted)]" strokeWidth={1.6} />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          'w-full bg-transparent text-[13.5px] font-medium text-[var(--ct-text-primary)] outline-none placeholder:text-[var(--ct-text-muted)] disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
      <kbd className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--ct-bg-subtle)] text-[var(--ct-text-muted)] shrink-0 whitespace-nowrap">
        ESC
      </kbd>
    </div>
  )
}

function CommandList({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.List>) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn('max-h-[340px] scroll-py-1 overflow-x-hidden overflow-y-auto p-1.5 outline-none', className)}
      {...props}
    />
  )
}

function CommandEmpty({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn('py-8 text-center text-[12.5px] text-[var(--ct-text-muted)]', className)}
      {...props}
    />
  )
}

function CommandGroup({ className, ...props }: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        'overflow-hidden py-1 text-[var(--ct-text-primary)] **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:py-1 **:[[cmdk-group-heading]]:text-[12px] **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:text-[var(--ct-text-muted)]',
        className,
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn('my-1 h-px bg-[var(--ct-border-hairline)]', className)}
      {...props}
    />
  )
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        'group/command-item relative flex cursor-default items-center gap-2.5 rounded-[var(--ct-radius-control)] px-2.5 py-2 text-[13.5px] font-medium text-[var(--ct-text-primary)] outline-none select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-45 data-selected:bg-[var(--ct-accent-soft)] data-selected:text-[var(--ct-accent)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
        className,
      )}
      {...props}
    >
      {children}
      <CheckIcon className="ml-auto size-3.5 opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        'ml-auto font-mono text-[11.5px] font-medium text-[var(--ct-text-muted)] shrink-0 whitespace-nowrap group-data-selected/command-item:text-[var(--ct-accent)]',
        className,
      )}
      {...props}
    />
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
