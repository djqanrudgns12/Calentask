'use client'

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@/lib/utils'

interface Props {
  id: string
  children: React.ReactNode
}

export function SortableItem({ id, children }: Props) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={cn(
        'h-full rounded-[var(--ct-radius-panel)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
        isDragging ? 'relative z-10 opacity-80 shadow-[var(--ct-shadow-popover)]' : 'relative z-0',
      )}
    >
      {children}
    </div>
  )
}
