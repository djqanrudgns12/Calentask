'use client'

import React, { useState } from 'react'
import {
  format,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  isSameMonth,
  isSameDay,
  setHours,
  setMinutes,
  getHours,
  getMinutes,
  addDays,
  nextFriday,
  isBefore,
  startOfDay,
} from 'date-fns'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { UiIcon } from '@/components/system'
import { cn } from '@/lib/utils'
import { useCalendarStore } from '@/store/useCalendarStore'

interface DateTimePickerPopoverProps {
  date: Date | null
  setDate: (date: Date | null) => void
  children: React.ReactNode
  align?: 'center' | 'end' | 'start'
}

export function DateTimePickerPopover({
  date,
  setDate,
  children,
  align = 'center',
}: DateTimePickerPopoverProps) {
  const [open, setOpen] = useState(false)
  const [currentMonth, setCurrentMonth] = useState(() => date || new Date())
  const [selectedDate, setSelectedDate] = useState<Date | null>(date)
  const [hour, setHour] = useState(date ? (getHours(date) % 12 || 12).toString() : '12')
  const [minute, setMinute] = useState(
    date ? getMinutes(date).toString().padStart(2, '0') : '00',
  )
  const [ampm, setAmpm] = useState<'AM' | 'PM'>(
    date ? (getHours(date) >= 12 ? 'PM' : 'AM') : 'PM',
  )

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const initDate = date || new Date()
      setCurrentMonth(initDate)
      setSelectedDate(date)
      setHour((getHours(initDate) % 12 || 12).toString())
      setMinute(getMinutes(initDate).toString().padStart(2, '0'))
      setAmpm(getHours(initDate) >= 12 ? 'PM' : 'AM')
    }
    setOpen(nextOpen)
  }

  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const showSaturdayBlue = useCalendarStore((s) => s.showSaturdayBlue)

  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(monthStart)
  const startDate = startOfWeek(monthStart, { weekStartsOn })
  const endDate = endOfWeek(monthEnd, { weekStartsOn })

  const days: Date[] = []
  let day = startDate
  while (day <= endDate) {
    days.push(day)
    day = addDays(day, 1)
  }

  const handleApply = () => {
    if (!selectedDate) {
      setDate(null)
      setOpen(false)
      return
    }
    let h = parseInt(hour, 10)
    if (isNaN(h)) h = 12
    if (ampm === 'PM' && h < 12) h += 12
    if (ampm === 'AM' && h === 12) h = 0

    let m = parseInt(minute, 10)
    if (isNaN(m)) m = 0

    let finalDate = setHours(selectedDate, h)
    finalDate = setMinutes(finalDate, m)
    setDate(finalDate)
    setOpen(false)
  }

  const applyPreset = (presetFn: () => Date) => {
    const d = presetFn()
    setSelectedDate(d)
    setCurrentMonth(d)
    setHour((getHours(d) % 12 || 12).toString())
    setMinute(getMinutes(d).toString().padStart(2, '0'))
    setAmpm(getHours(d) >= 12 ? 'PM' : 'AM')
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger className="outline-none">{children}</PopoverTrigger>

      <PopoverContent className="w-[320px] p-0 overflow-hidden" align={align} sideOffset={8}>
        <div className="flex flex-col">
          <div className="bg-[var(--ct-bg-well)] p-3 border-b border-[var(--ct-border-hairline)] flex flex-col gap-2">
            <div className="text-ct-control-sm font-semibold text-[var(--ct-text-muted)]">빠른 선택</div>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => applyPreset(() => setHours(setMinutes(new Date(), 0), 18))}
              >
                오늘 18:00
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  applyPreset(() => setHours(setMinutes(addDays(new Date(), 1), 0), 9))
                }
              >
                내일 09:00
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() =>
                  applyPreset(() => setHours(setMinutes(nextFriday(new Date()), 0), 18))
                }
              >
                금요일 18:00
              </Button>
            </div>
          </div>

          <div className="p-4">
            <div className="flex justify-between items-center mb-3">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
              >
                <UiIcon name="chevronLeft" size={14} />
              </Button>
              <h3 className="font-display text-ct-panel font-semibold text-[var(--ct-text-primary)] ct-tnum">
                {format(currentMonth, 'yyyy년 M월')}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
              >
                <UiIcon name="chevronRight" size={14} />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-1 mb-2 text-center">
              {(weekStartsOn === 1
                ? ['월', '화', '수', '목', '금', '토', '일']
                : ['일', '월', '화', '수', '목', '금', '토']
              ).map((d) => (
                <div
                  key={d}
                  className={cn(
                    'text-ct-micro font-semibold mb-1',
                    d === '일'
                      ? 'text-[var(--ct-danger)]'
                      : d === '토' && showSaturdayBlue
                        ? 'text-[var(--ct-accent)]'
                        : 'text-[var(--ct-text-muted)]',
                  )}
                >
                  {d}
                </div>
              ))}
              {days.map((d, i) => {
                const isSelected = selectedDate && isSameDay(d, selectedDate)
                const isCurrentMonth = isSameMonth(d, currentMonth)
                const isToday = isSameDay(d, new Date())
                const isPast = isBefore(d, startOfDay(new Date()))

                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedDate(d)}
                    className={cn(
                      'size-8 rounded-full flex items-center justify-center text-ct-control font-semibold mx-auto transition-colors ct-tnum',
                      !isCurrentMonth && 'opacity-40 text-[var(--ct-text-muted)]',
                      isCurrentMonth &&
                        !isSelected &&
                        !isPast &&
                        'text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                      isCurrentMonth &&
                        isPast &&
                        !isSelected &&
                        'text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)]',
                      isSelected && 'bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] font-bold',
                      isToday && !isSelected && 'ring-1 ring-[var(--ct-accent)] text-[var(--ct-accent)]',
                    )}
                  >
                    {format(d, 'd')}
                  </button>
                )
              })}
            </div>

            <div className="h-px bg-[var(--ct-border-hairline)] my-3" />

            <div className="flex items-center justify-center gap-2.5">
              <UiIcon name="clock" size={14} className="text-[var(--ct-text-muted)]" />
              <div className="flex items-center gap-1 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] px-2 py-1 border border-[var(--ct-border-hairline)]">
                <input
                  type="text"
                  value={hour}
                  onChange={(e) => setHour(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
                  className="w-8 text-center bg-transparent outline-none text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum"
                  placeholder="12"
                />
                <span className="text-[var(--ct-text-muted)] font-semibold">:</span>
                <input
                  type="text"
                  value={minute}
                  onChange={(e) => setMinute(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
                  className="w-8 text-center bg-transparent outline-none text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum"
                  placeholder="00"
                />
              </div>
              <div className="flex h-8 rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2px]">
                {(['AM', 'PM'] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setAmpm(period)}
                    className={cn(
                      'px-2.5 h-7 text-ct-micro font-semibold rounded-[5.5px] transition-colors whitespace-nowrap',
                      ampm === period
                        ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                        : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                    )}
                  >
                    {period === 'AM' ? '오전' : '오후'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2 mt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => {
                  setDate(null)
                  setOpen(false)
                }}
              >
                초기화
              </Button>
              <Button type="button" variant="default" size="sm" className="flex-1" onClick={handleApply}>
                <UiIcon name="check" size={13} />
                <span>적용</span>
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
