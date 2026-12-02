'use client'

import React, { useMemo } from 'react'
import { eachDayOfInterval, format, getDay, startOfDay, subDays } from 'date-fns'
import { ko } from 'date-fns/locale'
import type { Activity } from '@/app/actions/calendar'
import { useCalendarStore } from '@/store/useCalendarStore'
import { PanelHeader, SurfacePanel } from '@/components/system'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'

interface ActivityHeatmapProps {
  activities: Activity[]
}

const LEGEND_STEPS = [
  'var(--ct-bg-subtle)',
  'color-mix(in srgb, var(--ct-accent) 24%, var(--ct-bg-subtle))',
  'color-mix(in srgb, var(--ct-accent) 50%, var(--ct-bg-subtle))',
  'color-mix(in srgb, var(--ct-accent) 75%, var(--ct-bg-subtle))',
  'var(--ct-accent)',
] as const

const getHeatColor = (minutes: number) => {
  if (minutes < 0) return 'transparent'
  if (minutes === 0) return LEGEND_STEPS[0]
  if (minutes < 30) return LEGEND_STEPS[1]
  if (minutes < 120) return LEGEND_STEPS[2]
  if (minutes < 240) return LEGEND_STEPS[3]
  return LEGEND_STEPS[4]
}

const ActivityHeatmap = React.memo(function ActivityHeatmap({ activities }: ActivityHeatmapProps) {
  const openAddEvent = useCalendarStore((state) => state.openAddEvent)

  const weeks = useMemo(() => {
    const today = startOfDay(new Date())
    const startDate = subDays(today, 140)
    const days = eachDayOfInterval({ start: startDate, end: today })

    const dayMap = new Map<number, number>()
    activities.forEach((act) => {
      const actStart = startOfDay(new Date(act.start_time)).getTime()
      const mins = (new Date(act.end_time).getTime() - new Date(act.start_time).getTime()) / 60000
      dayMap.set(actStart, (dayMap.get(actStart) || 0) + mins)
    })

    const heatmapData = days.map((day) => ({
      date: day,
      minutes: dayMap.get(day.getTime()) || 0,
    }))

    const groupedWeeks: (typeof heatmapData)[] = []
    let currentWeek: typeof heatmapData = []

    heatmapData.forEach((dayData) => {
      if (currentWeek.length === 0 && getDay(dayData.date) !== 0) {
        const padCount = getDay(dayData.date)
        for (let i = 0; i < padCount; i++) {
          currentWeek.push({ date: subDays(dayData.date, padCount - i), minutes: -1 })
        }
      }
      currentWeek.push(dayData)
      if (currentWeek.length === 7) {
        groupedWeeks.push(currentWeek)
        currentWeek = []
      }
    })
    if (currentWeek.length > 0) {
      groupedWeeks.push(currentWeek)
    }

    return groupedWeeks
  }, [activities])

  return (
    <SurfacePanel className="overflow-hidden h-full flex flex-col">
      <PanelHeader
        icon="calendar"
        title="활동 잔디밭"
        meta="최근 20주"
        actions={
          <div className="flex items-center gap-1.5 text-ct-meta font-medium text-[var(--ct-text-muted)] shrink-0 whitespace-nowrap">
            <span>적음</span>
            <div className="flex gap-1">
              {LEGEND_STEPS.map((bg, i) => (
                <span
                  key={i}
                  className="size-2.5 rounded-[2.5px] border border-[var(--ct-border-hairline)]"
                  style={{ backgroundColor: bg }}
                />
              ))}
            </div>
            <span>많음</span>
          </div>
        }
      />

      <div className="p-4 overflow-x-auto hide-scrollbar overscroll-x-contain touch-pan-x flex-1 flex items-center">
        <TooltipProvider delay={120}>
          <div className="flex gap-1.5 min-w-max">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1.5">
                {week.map((dayData, dIdx) =>
                  dayData.minutes < 0 ? (
                    <div key={dIdx} className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Tooltip key={dIdx}>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            onClick={() => openAddEvent(dayData.date)}
                            aria-label={`${format(dayData.date, 'M월 d일', { locale: ko })} ${
                              dayData.minutes > 0
                                ? `${Math.round((dayData.minutes / 60) * 10) / 10}시간`
                                : '기록 없음'
                            }`}
                            className="size-3.5 rounded-[3px] transition-transform duration-150 hover:scale-125 focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] outline-none cursor-pointer"
                            style={{ backgroundColor: getHeatColor(dayData.minutes) }}
                          />
                        }
                      />
                      <TooltipContent>
                        {format(dayData.date, 'M월 d일', { locale: ko })} ·{' '}
                        {dayData.minutes > 0
                          ? `${Math.round((dayData.minutes / 60) * 10) / 10}시간`
                          : '기록 없음'}{' '}
                        (클릭해 추가)
                      </TooltipContent>
                    </Tooltip>
                  ),
                )}
              </div>
            ))}
          </div>
        </TooltipProvider>
      </div>
    </SurfacePanel>
  )
})

export default ActivityHeatmap
