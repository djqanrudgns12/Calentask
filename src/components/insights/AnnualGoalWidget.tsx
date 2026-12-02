'use client'

import { useMemo } from 'react'
import { Trophy } from 'lucide-react'
import { SurfacePanel } from '@/components/system'
import { Badge } from '@/components/ui/badge'

export default function AnnualGoalWidget({
  progressData,
}: {
  progressData?: { hours: number; percent: number }
}) {
  const GOAL_HOURS = 1000

  const progress = useMemo(() => {
    if (!progressData) return { hours: 0, percent: 0 }
    return progressData
  }, [progressData])

  const clampedPercent = Math.max(0, Math.min(100, progress.percent))
  const circumference = 263.89

  return (
    <SurfacePanel className="p-4 flex items-center justify-between gap-4 w-full h-full min-h-[120px]">
      <div className="min-w-0 flex flex-col gap-1.5">
        <Badge variant="accent" className="w-fit whitespace-nowrap shrink-0">
          <Trophy size={12} />
          <span>연간 목표</span>
        </Badge>
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="font-display text-ct-kpi leading-none font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] ct-tnum">
            {progress.hours.toLocaleString()}
          </span>
          <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
            / {GOAL_HOURS.toLocaleString()} h
          </span>
        </div>
      </div>

      <div className="relative size-16 flex items-center justify-center shrink-0">
        <svg className="size-full -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="transparent"
            stroke="var(--ct-bg-subtle)"
            strokeWidth="8"
          />
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="transparent"
            stroke="var(--ct-accent)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - (circumference * clampedPercent) / 100}
            className="transition-[stroke-dashoffset] duration-700 ease-[var(--ct-ease)]"
          />
        </svg>
        <span className="absolute text-ct-control-sm font-bold text-[var(--ct-accent)] ct-tnum">
          {progress.percent}%
        </span>
      </div>
    </SurfacePanel>
  )
}
