'use client'

import { useMemo } from 'react'
import { differenceInDays, format, startOfDay } from 'date-fns'
import { useSharedPeriodStore, getDatesForPreset } from '@/store/useSharedPeriodStore'
import { SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'

export default function DDayWidget() {
  const { preset, customRange } = useSharedPeriodStore()
  const { startDate } = getDatesForPreset(preset, customRange)

  const ddayInfo = useMemo(() => {
    if (preset !== 'custom' || !customRange.start || customRange.start !== customRange.end) {
      return null
    }

    const targetDate = new Date(startDate)
    const today = startOfDay(new Date())
    const target = startOfDay(targetDate)
    const diff = differenceInDays(target, today)

    if (diff === 0) {
      return {
        targetDate,
        text: 'D-Day',
        label: '오늘',
        variant: 'danger' as const,
        iconBg: 'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]',
      }
    }
    if (diff > 0) {
      return {
        targetDate,
        text: `D-${diff}`,
        label: `${diff}일 남음`,
        variant: 'accent' as const,
        iconBg: 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]',
      }
    }
    return {
      targetDate,
      text: `D+${Math.abs(diff)}`,
      label: `${Math.abs(diff)}일 지남`,
      variant: 'success' as const,
      iconBg: 'bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
    }
  }, [preset, customRange, startDate])

  if (!ddayInfo) return null

  return (
    <SurfacePanel className="p-4 flex items-center justify-between gap-4 w-full h-full min-h-[120px]">
      <div className="min-w-0 flex flex-col gap-1">
        <Badge variant={ddayInfo.variant} className="w-fit whitespace-nowrap shrink-0">
          <UiIcon name="anniversary" size={12} />
          <span>목표일 카운트다운</span>
        </Badge>
        <div className="font-display text-[26px] leading-none font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] ct-tnum mt-0.5">
          {ddayInfo.text}
        </div>
        <div className="text-[12.5px] font-medium text-[var(--ct-text-muted)] ct-tnum truncate">
          {format(ddayInfo.targetDate, 'yyyy년 M월 d일')}
        </div>
      </div>

      <div
        className={`flex min-w-[72px] h-16 shrink-0 flex-col items-center justify-center rounded-[var(--ct-radius-card)] px-2.5 text-center ${ddayInfo.iconBg}`}
      >
        <UiIcon name="clock" size={18} />
        <span className="mt-1 text-[11.5px] font-semibold whitespace-nowrap ct-tnum">
          {ddayInfo.label}
        </span>
      </div>
    </SurfacePanel>
  )
}
