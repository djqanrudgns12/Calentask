'use client'

import { useState, useRef, useEffect } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { UiIcon } from '@/components/system'
import { useCalendarStore } from '@/store/useCalendarStore'
import { setYear, setMonth, getYear, getMonth } from 'date-fns'

interface DatePickerPopoverProps {
  children: React.ReactNode
}

export function DatePickerPopover({ children }: DatePickerPopoverProps) {
  const currentDate = useCalendarStore((s) => s.currentDate)
  const viewMode = useCalendarStore((s) => s.viewMode)
  const setCurrentDate = useCalendarStore((s) => s.setCurrentDate)
  const semesterYear = useCalendarStore((s) => s.semesterYear)
  const semesterTerm = useCalendarStore((s) => s.semesterTerm)
  const setSemesterYear = useCalendarStore((s) => s.setSemesterYear)
  const setSemesterTerm = useCalendarStore((s) => s.setSemesterTerm)

  const [open, setOpen] = useState(false)

  const currentY = viewMode === 'semester' ? semesterYear : getYear(currentDate)
  const currentM = viewMode === 'semester' ? null : getMonth(currentDate)

  const [selectedYear, setSelectedYear] = useState(currentY)
  const yearScrollRef = useRef<HTMLDivElement>(null)

  // 팝업이 열릴 때 선택된 연도를 현재 캘린더 연도로 동기화 및 자동 스크롤
  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedYear(currentY)
      setTimeout(() => {
        if (yearScrollRef.current) {
          const activeEl = yearScrollRef.current.querySelector('.active-year') as HTMLElement | null
          if (activeEl) {
            activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' })
          }
        }
      }, 50)
    }
  }, [open, currentY])

  const years = Array.from({ length: 41 }, (_, i) => currentY - 20 + i)

  const handleMonthSelect = (monthIndex: number) => {
    const newDate = setMonth(setYear(currentDate, selectedYear), monthIndex)
    setCurrentDate(newDate)
    setOpen(false)
  }

  const handleSemesterSelect = (term: 1 | 2) => {
    setSemesterYear(selectedYear)
    setSemesterTerm(term)
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="group inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-control)] px-2 transition-colors hover:bg-[var(--ct-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] cursor-pointer whitespace-nowrap shrink-0">
        <h2 className="font-display text-ct-panel sm:text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
          {children}
        </h2>
        <UiIcon
          name="chevronDown"
          size={15}
          className="text-[var(--ct-text-muted)] transition-colors group-hover:text-[var(--ct-text-primary)] shrink-0"
        />
      </PopoverTrigger>

      <PopoverContent className="w-[312px] p-0 overflow-hidden" align="center" sideOffset={6}>
        <div className="flex h-[276px]">
          {/* 좌측: 연도 스크롤 */}
          <div
            ref={yearScrollRef}
            className="w-1/3 border-r border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] overflow-y-auto hide-scrollbar py-1.5"
          >
            {years.map((y) => {
              const isSelected = selectedYear === y
              return (
                <button
                  key={y}
                  type="button"
                  onClick={() => setSelectedYear(y)}
                  className={`w-full py-2 text-center text-ct-control-sm ct-tnum whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'active-year bg-[var(--ct-accent-soft)] font-semibold text-[var(--ct-accent)]'
                      : 'font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
                  }`}
                >
                  {y}년
                </button>
              )
            })}
          </div>

          {/* 우측: 월 / 학기 그리드 */}
          <div className="w-2/3 p-3 bg-[var(--ct-bg-canvas)] flex flex-col justify-center">
            {viewMode === 'semester' ? (
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSemesterSelect(1)}
                  className={`py-4 px-3 rounded-[var(--ct-radius-card)] border text-ct-control font-semibold ct-tnum whitespace-nowrap transition-colors ${
                    selectedYear === semesterYear && semesterTerm === 1
                      ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] shadow-[var(--ct-shadow-xs)]'
                      : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]'
                  }`}
                >
                  1학기 (3월~8월)
                </button>
                <button
                  type="button"
                  onClick={() => handleSemesterSelect(2)}
                  className={`py-4 px-3 rounded-[var(--ct-radius-card)] border text-ct-control font-semibold ct-tnum whitespace-nowrap transition-colors ${
                    selectedYear === semesterYear && semesterTerm === 2
                      ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] shadow-[var(--ct-shadow-xs)]'
                      : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]'
                  }`}
                >
                  2학기 (9월~2월)
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 h-full">
                {Array.from({ length: 12 }, (_, i) => {
                  const isActive = selectedYear === currentY && currentM === i
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleMonthSelect(i)}
                      className={`rounded-[var(--ct-radius-control)] border text-ct-control-sm font-semibold ct-tnum whitespace-nowrap transition-colors ${
                        isActive
                          ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] shadow-[var(--ct-shadow-xs)]'
                          : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]'
                      }`}
                    >
                      {i + 1}월
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
