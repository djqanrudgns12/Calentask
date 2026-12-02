'use client'

import { useSharedPeriodStore, type PeriodPreset } from '@/store/useSharedPeriodStore'
import { cn } from '@/lib/utils'
import { UiIcon } from '@/components/system'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface SharedPeriodDropdownProps {
  className?: string
}

const PERIOD_OPTIONS: readonly { value: PeriodPreset; label: string }[] = [
  { value: 'this_month', label: '이번 달' },
  { value: 'semester1', label: '1학기' },
  { value: 'semester2', label: '2학기' },
  { value: 'this_year', label: '올해' },
  { value: 'all', label: '전체' },
  { value: 'custom', label: '직접 선택 (캘린더)' },
]

export default function SharedPeriodDropdown({ className = '' }: SharedPeriodDropdownProps) {
  const { preset, setPreset, customRange, setCustomRange } = useSharedPeriodStore()
  const activeLabel =
    PERIOD_OPTIONS.find((item) => item.value === preset)?.label ?? '이번 달'

  return (
    <div className={cn('flex flex-wrap items-center justify-end gap-2', className)}>
      {preset === 'custom' && (
        <div className="flex items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 py-1 shrink-0">
          <Input
            type="date"
            aria-label="시작일"
            value={customRange.start}
            onChange={(e) => setCustomRange(e.target.value, customRange.end)}
            className="h-7 w-[136px] border-0 bg-transparent px-1 text-ct-control-sm ct-tnum shadow-none focus-visible:ring-0"
          />
          <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">~</span>
          <Input
            type="date"
            aria-label="종료일"
            value={customRange.end}
            onChange={(e) => setCustomRange(customRange.start, e.target.value)}
            className="h-7 w-[136px] border-0 bg-transparent px-1 text-ct-control-sm ct-tnum shadow-none focus-visible:ring-0"
          />
        </div>
      )}

      <Select
        items={PERIOD_OPTIONS}
        value={preset}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            setPreset(value as PeriodPreset)
          }
        }}
      >
        <SelectTrigger size="sm" aria-label="조회 기간" className="min-w-[136px]">
          <span className="inline-flex items-center gap-1.5 truncate">
            <UiIcon name="calendar" size={12.5} className="text-[var(--ct-accent)]" />
            <SelectValue>{activeLabel}</SelectValue>
          </span>
        </SelectTrigger>
        <SelectContent align="end">
          {PERIOD_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
