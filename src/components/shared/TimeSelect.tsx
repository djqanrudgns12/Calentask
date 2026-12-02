'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { UiIcon } from '@/components/system'
import { cn } from '@/lib/utils'

interface TimeSelectProps {
  value: string
  onChange: (time: string) => void
  disabled?: boolean
  className?: string
  required?: boolean
}

export function TimeSelect({
  value,
  onChange,
  disabled,
  className = '',
  required,
}: TimeSelectProps) {
  const [open, setOpen] = useState(false)
  const [draftValue, setDraftValue] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const inputValue = draftValue ?? value

  const timeOptions = useMemo(() => {
    const options: string[] = []
    for (let h = 0; h < 24; h++) {
      const hourStr = h.toString().padStart(2, '0')
      options.push(`${hourStr}:00`)
      options.push(`${hourStr}:30`)
    }
    return options
  }, [])

  useEffect(() => {
    if (!open || !scrollRef.current) return
    const timer = setTimeout(() => {
      // 10ms 안에 닫히면 목록이 사라진다. 그때는 아무것도 하지 않는다.
      const list = scrollRef.current
      if (!list) return
      let closestEl: HTMLElement | null = null
      let minDiff = Infinity
      const [vH, vM] = (value || '00:00').split(':').map(Number)
      const vTotal = (isNaN(vH) ? 0 : vH) * 60 + (isNaN(vM) ? 0 : vM)

      list.querySelectorAll<HTMLElement>('[data-time]').forEach((item) => {
        const t = item.dataset.time
        if (t) {
          const [h, m] = t.split(':').map(Number)
          const diff = Math.abs(h * 60 + m - vTotal)
          if (diff < minDiff) {
            minDiff = diff
            closestEl = item
          }
        }
      })

      if (closestEl) {
        ;(closestEl as HTMLElement).scrollIntoView({ block: 'center' })
      }
    }, 10)
    // 닫히거나 값이 바뀌면 걸어 둔 스크롤 예약을 지운다.
    return () => clearTimeout(timer)
  }, [open, value])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setDraftValue(null)
      }}
    >
      <PopoverTrigger
        render={
          <div
            className={cn(
              'relative w-full flex items-center bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] transition-colors focus-within:border-[var(--ct-accent)] focus-within:ring-2 focus-within:ring-[var(--ct-accent-soft)] overflow-hidden h-9',
              disabled && 'opacity-50 cursor-not-allowed',
              className,
            )}
            onClick={() => {
              if (!disabled) inputRef.current?.focus()
            }}
          >
            <UiIcon
              name="clock"
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)] pointer-events-none"
            />
            <input
              ref={inputRef}
              type="time"
              value={inputValue}
              onChange={(e) => {
                setDraftValue(e.target.value)
                if (e.target.value) onChange(e.target.value)
              }}
              onBlur={() => setDraftValue(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  setDraftValue(null)
                  setOpen(false)
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setOpen(true)
                }
              }}
              disabled={disabled}
              required={required}
              className="w-full h-full pl-8 pr-2 bg-transparent font-mono text-ct-body font-medium text-[var(--ct-text-primary)] ct-tnum focus:outline-none [&::-webkit-calendar-picker-indicator]:hidden"
            />
          </div>
        }
      />
      <PopoverContent align="start" className="w-[156px] p-1 z-[200]">
        <div ref={scrollRef} className="max-h-[220px] overflow-y-auto overscroll-contain">
          <div className="flex flex-col gap-0.5">
            {timeOptions.map((time) => {
              const isSelected = value === time
              return (
                <button
                  key={time}
                  type="button"
                  data-time={time}
                  data-active={isSelected}
                  onClick={() => {
                    onChange(time)
                    setDraftValue(null)
                    setOpen(false)
                  }}
                  className={cn(
                    'px-2.5 py-1.5 font-mono text-ct-control ct-tnum rounded-[var(--ct-radius-control)] text-left transition-colors whitespace-nowrap',
                    isSelected
                      ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                      : 'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                  )}
                >
                  {time}
                </button>
              )
            })}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
