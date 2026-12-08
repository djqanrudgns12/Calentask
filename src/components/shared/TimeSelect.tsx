'use client'

import React, { useMemo, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { UiIcon } from '@/components/system'
import {
  TIME_RANGE_BLOCKS,
  formatTypingDraft,
  getCurrentTime24,
  getSlotsForBlock,
  getTimeRangeBlockIndex,
  isValidTime24,
  normalizeTimeInput,
  setTimeMinute,
  stepTimeMinutes,
} from '@/lib/timeSelect'
import { cn } from '@/lib/utils'

interface TimeSelectProps {
  value: string
  onChange: (time: string) => void
  disabled?: boolean
  className?: string
  required?: boolean
  id?: string
  placeholder?: string
  'aria-label'?: string
}

const MINUTE_CHIPS = [0, 15, 30, 45] as const

export function TimeSelect({
  value,
  onChange,
  disabled = false,
  className = '',
  required,
  id,
  placeholder = 'HH:mm',
  'aria-label': ariaLabel,
}: TimeSelectProps) {
  const [open, setOpen] = useState(false)
  const [draftValue, setDraftValue] = useState<string | null>(null)
  const [activeBlock, setActiveBlock] = useState(() => getTimeRangeBlockIndex(value))

  const inputRef = useRef<HTMLInputElement>(null)
  const justFocusedRef = useRef(false)

  const displayValue = isValidTime24(value) ? value : ''
  const inputValue = draftValue ?? displayValue

  const slots = useMemo(() => getSlotsForBlock(activeBlock), [activeBlock])
  const currentMinute = isValidTime24(value) ? Number(value.slice(3, 5)) : null

  const commitDraft = () => {
    if (draftValue === null) return
    const trimmed = draftValue.trim()
    if (trimmed === '') {
      if (!required) {
        onChange('')
      }
      setDraftValue(null)
      return
    }
    const normalized = normalizeTimeInput(trimmed)
    if (normalized) {
      onChange(normalized)
    }
    setDraftValue(null)
  }

  const handleStep = (deltaMinutes: number) => {
    const next = stepTimeMinutes(value, deltaMinutes)
    onChange(next)
    setDraftValue(null)
    setActiveBlock(getTimeRangeBlockIndex(next))
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (disabled) return
        if (nextOpen) {
          commitDraft()
          setActiveBlock(getTimeRangeBlockIndex(value))
        }
        setOpen(nextOpen)
      }}
    >
      <div
        className={cn(
          'relative w-full flex items-stretch bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-control)] transition-all focus-within:border-[var(--ct-accent)] focus-within:ring-2 focus-within:ring-[var(--ct-accent-soft)] overflow-hidden h-9',
          disabled && 'opacity-50 cursor-not-allowed',
          className,
        )}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          maxLength={5}
          value={inputValue}
          placeholder={placeholder}
          aria-label={ariaLabel}
          disabled={disabled}
          required={required}
          onFocus={(e) => {
            if (open) setOpen(false)
            justFocusedRef.current = true
            e.currentTarget.select()
          }}
          onMouseUp={(e) => {
            if (justFocusedRef.current) {
              e.preventDefault()
              justFocusedRef.current = false
            }
          }}
          onChange={(e) => {
            setDraftValue(formatTypingDraft(e.target.value, inputValue))
          }}
          onBlur={() => {
            justFocusedRef.current = false
            commitDraft()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitDraft()
              inputRef.current?.blur()
            } else if (e.key === 'Escape') {
              setDraftValue(null)
              inputRef.current?.blur()
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              const base =
                (draftValue !== null ? normalizeTimeInput(draftValue) : null) ??
                (isValidTime24(value) ? value : '09:00')
              const next = stepTimeMinutes(base, 15)
              onChange(next)
              setDraftValue(null)
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (e.altKey) {
                commitDraft()
                setActiveBlock(getTimeRangeBlockIndex(value))
                setOpen(true)
              } else {
                const base =
                  (draftValue !== null ? normalizeTimeInput(draftValue) : null) ??
                  (isValidTime24(value) ? value : '09:00')
                const next = stepTimeMinutes(base, -15)
                onChange(next)
                setDraftValue(null)
              }
            }
          }}
          className="flex-1 min-w-0 h-full pl-2.5 pr-1 bg-transparent font-mono text-ct-control-sm font-semibold text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] ct-tnum focus:outline-none"
        />

        <PopoverTrigger
          render={
            <button
              type="button"
              disabled={disabled}
              aria-label="빠른 시간 선택"
              aria-expanded={open}
              className={cn(
                'shrink-0 w-9 sm:w-8 h-full flex items-center justify-center gap-0.5 border-l border-[var(--ct-border-hairline)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ct-accent)]',
                open
                  ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                  : 'bg-[var(--ct-bg-well)]/60 text-[var(--ct-text-muted)] hover:bg-[var(--ct-accent-soft)] hover:text-[var(--ct-accent)]',
              )}
            >
              <UiIcon name="clock" size={12.5} />
              <UiIcon
                name="chevronDown"
                size={10.5}
                className={cn('transition-transform duration-150', open && 'rotate-180')}
              />
            </button>
          }
        />
      </div>

      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="w-[min(284px,calc(100vw-24px))] p-0 overflow-hidden rounded-[14px] z-[200]"
      >
        {/* 1) 상단 헤더 */}
        <div className="bg-[var(--ct-bg-well)] px-3 py-2.5 border-b border-[var(--ct-border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="size-6 rounded-lg bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] flex items-center justify-center shrink-0">
              <UiIcon name="clock" size={13} />
            </span>
            <span className="font-mono text-ct-control font-bold text-[var(--ct-text-primary)] ct-tnum">
              {displayValue || '--:--'}
            </span>
          </div>

          <div className="rounded-full bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] p-0.5 flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => handleStep(-15)}
              className="px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold text-[var(--ct-text-secondary)] ct-tnum hover:bg-[var(--ct-accent-soft)] hover:text-[var(--ct-accent)] transition-colors active:scale-95"
            >
              -15
            </button>
            <button
              type="button"
              onClick={() => handleStep(15)}
              className="px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold text-[var(--ct-text-secondary)] ct-tnum hover:bg-[var(--ct-accent-soft)] hover:text-[var(--ct-accent)] transition-colors active:scale-95"
            >
              +15
            </button>
          </div>
        </div>

        {/* 2) 4구간 24시간 탭 */}
        <div className="px-3 pt-2.5 pb-1.5">
          <div className="grid grid-cols-4 gap-1 rounded-[10px] bg-[var(--ct-bg-subtle)] p-1">
            {TIME_RANGE_BLOCKS.map((block) => {
              const isActive = activeBlock === block.id
              return (
                <button
                  key={block.id}
                  type="button"
                  onClick={() => setActiveBlock(block.id)}
                  className={cn(
                    'flex items-center justify-center gap-1 py-1.5 px-1 rounded-[7px] transition-all whitespace-nowrap',
                    isActive
                      ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-accent)] shadow-[var(--ct-shadow-xs)]'
                      : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                  )}
                >
                  <UiIcon name={block.icon} size={11} className="shrink-0" />
                  <span className="font-mono text-[11px] font-semibold ct-tnum">
                    {block.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 3) 3x4 시간 알약 그리드 */}
        <div className="px-3 py-2 grid grid-cols-3 gap-1.5">
          {slots.map((slot) => {
            const isSelected = displayValue === slot
            return (
              <button
                key={slot}
                type="button"
                data-time={slot}
                data-active={isSelected}
                onClick={() => {
                  onChange(slot)
                  setDraftValue(null)
                  setOpen(false)
                }}
                className={cn(
                  'h-9 sm:h-8 rounded-[9px] font-mono text-ct-control-sm ct-tnum border transition-all whitespace-nowrap',
                  isSelected
                    ? 'bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] border-transparent font-bold shadow-[0_2px_8px_-2px_rgba(0,113,227,0.45)]'
                    : 'bg-[var(--ct-bg-well)]/70 border-[var(--ct-border-hairline)] text-[var(--ct-text-primary)] font-medium hover:bg-[var(--ct-accent-soft)] hover:border-[var(--ct-accent-border)] hover:text-[var(--ct-accent)] active:scale-[0.97]',
                )}
              >
                {slot}
              </button>
            )
          })}
        </div>

        {/* 4) 하단 분 맞춤 & 지금 바 */}
        <div className="px-3 py-2 bg-[var(--ct-bg-well)] border-t border-[var(--ct-border-hairline)] flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            {MINUTE_CHIPS.map((min) => {
              const isActiveMin = currentMinute === min
              const label = `:${String(min).padStart(2, '0')}`
              return (
                <button
                  key={min}
                  type="button"
                  onClick={() => {
                    onChange(setTimeMinute(value, min))
                    setDraftValue(null)
                    setOpen(false)
                  }}
                  className={cn(
                    'px-2 py-1 rounded-full font-mono text-[11px] font-semibold ct-tnum transition-colors whitespace-nowrap',
                    isActiveMin
                      ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                      : 'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
                  )}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              onChange(getCurrentTime24())
              setDraftValue(null)
              setOpen(false)
            }}
            className="px-2.5 py-1 rounded-full bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] text-[11px] font-semibold text-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)] hover:border-[var(--ct-accent-border)] transition-colors whitespace-nowrap shrink-0 active:scale-95"
          >
            지금
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
