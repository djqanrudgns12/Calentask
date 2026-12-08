'use client'

import { UiIcon } from '@/components/system'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  getAcademicYearMonths,
  type AuditNumberingMode,
  type AuditPeriodScope,
} from '@/lib/instructorAudit'
import { cn } from '@/lib/utils'

interface AuditPeriodControlProps {
  academicYear: number
  availableYears: number[]
  scope: AuditPeriodScope
  selectedMonth: string
  customStart: string
  customEnd: string
  numberingMode: AuditNumberingMode
  onAcademicYearChange: (year: number) => void
  onScopeChange: (scope: AuditPeriodScope) => void
  onSelectedMonthChange: (ym: string) => void
  onCustomRangeChange: (start: string, end: string) => void
  onNumberingModeChange: (mode: AuditNumberingMode) => void
}

const SCOPE_OPTIONS: readonly { id: AuditPeriodScope; label: string }[] = [
  { id: 'year', label: '전체' },
  { id: 'sem1', label: '1학기' },
  { id: 'sem2', label: '2학기' },
  { id: 'month', label: '월별' },
  { id: 'custom', label: '직접 지정' },
]

export function AuditPeriodControl({
  academicYear,
  availableYears,
  scope,
  selectedMonth,
  customStart,
  customEnd,
  numberingMode,
  onAcademicYearChange,
  onScopeChange,
  onSelectedMonthChange,
  onCustomRangeChange,
  onNumberingModeChange,
}: AuditPeriodControlProps) {
  const yearItems = availableYears.map((y) => ({
    value: String(y),
    label: `${y}학년도`,
  }))

  const months = getAcademicYearMonths(academicYear)
  const monthItems = months.map((ym) => {
    const [y, m] = ym.split('-')
    return { value: ym, label: `${y}년 ${Number(m)}월` }
  })
  const activeMonthLabel =
    monthItems.find((m) => m.value === selectedMonth)?.label ?? monthItems[0]?.label ?? ''

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        items={yearItems}
        value={String(academicYear)}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onAcademicYearChange(Number(value))
          }
        }}
      >
        <SelectTrigger size="sm" aria-label="연도 선택" className="min-w-[116px] ct-tnum">
          <span className="inline-flex items-center gap-1.5 truncate">
            <UiIcon name="calendar" size={13} className="text-[var(--ct-accent)]" />
            <SelectValue>{`${academicYear}학년도`}</SelectValue>
          </span>
        </SelectTrigger>
        <SelectContent align="start">
          {yearItems.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div
        role="group"
        aria-label="기간 범위"
        className="inline-flex items-center rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2px] gap-[1px] overflow-x-auto max-w-full"
      >
        {SCOPE_OPTIONS.map((opt) => {
          const active = scope === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onScopeChange(opt.id)}
              className={cn(
                'h-[26px] px-2.5 rounded-[5.5px] text-ct-micro whitespace-nowrap transition-[background-color,color,box-shadow] duration-[120ms]',
                active
                  ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                  : 'font-medium text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {opt.label}
            </button>
          )
        })}
      </div>

      {scope === 'month' && (
        <Select
          items={monthItems}
          value={selectedMonth}
          onValueChange={(value) => {
            if (typeof value === 'string') {
              onSelectedMonthChange(value)
            }
          }}
        >
          <SelectTrigger size="sm" aria-label="월 선택" className="min-w-[116px] ct-tnum">
            <SelectValue>{activeMonthLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent align="start">
            {monthItems.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {scope === 'custom' && (
        <div className="flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 h-8">
          <Input
            type="date"
            aria-label="시작일"
            value={customStart}
            onChange={(e) => onCustomRangeChange(e.target.value, customEnd)}
            className="h-6 w-[126px] border-0 bg-transparent px-1 text-ct-micro ct-tnum shadow-none focus-visible:ring-0"
          />
          <span className="text-ct-micro text-[var(--ct-text-muted)]">~</span>
          <Input
            type="date"
            aria-label="종료일"
            value={customEnd}
            onChange={(e) => onCustomRangeChange(customStart, e.target.value)}
            className="h-6 w-[126px] border-0 bg-transparent px-1 text-ct-micro ct-tnum shadow-none focus-visible:ring-0"
          />
        </div>
      )}

      <div
        role="group"
        aria-label="차시 순번 기준"
        className="inline-flex items-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-[2px] gap-[1px]"
      >
        {(
          [
            { id: 'period', label: '기간별' },
            { id: 'cumulative', label: '누적' },
          ] as const
        ).map((mode) => {
          const active = numberingMode === mode.id
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => onNumberingModeChange(mode.id)}
              className={cn(
                'h-[26px] px-2 rounded-[4.5px] text-ct-micro whitespace-nowrap transition-colors',
                active
                  ? 'bg-[var(--ct-bg-subtle)] font-semibold text-[var(--ct-text-primary)]'
                  : 'font-medium text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {mode.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
