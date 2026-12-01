'use client'

import React, { useMemo } from 'react'
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  Cell,
} from 'recharts'
import type { Activity } from '@/app/actions/calendar'
import { EmptyState, PanelHeader, SurfacePanel } from '@/components/system'

interface ActivityPunchCardProps {
  activities: Activity[]
}

interface PunchPoint {
  dayIdx: number
  dayName: string
  hour: number
  value: number
  displayY: number
  hourDisplay: string
}

interface PunchTooltipProps {
  active?: boolean
  payload?: Array<{ payload: PunchPoint }>
}

function CustomTooltip({ active, payload }: PunchTooltipProps) {
  if (!active || !payload?.length) return null
  const data = payload[0].payload
  return (
    <div className="rounded-[var(--ct-radius-card)] ct-elevated px-3 py-2 text-[12.5px]">
      <p className="font-semibold text-[var(--ct-text-primary)] ct-tnum">
        {data.dayName}요일 {data.hour}시
      </p>
      <p className="font-semibold text-[var(--ct-accent)] ct-tnum">집중도 {data.value}</p>
    </div>
  )
}

const ActivityPunchCard = React.memo(function ActivityPunchCard({
  activities,
}: ActivityPunchCardProps) {
  const punchCardData = useMemo(() => {
    const data: { dayIdx: number; dayName: string; hour: number; value: number }[] = []
    const days = ['일', '월', '화', '수', '목', '금', '토']

    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 24; h++) {
        data.push({
          dayIdx: d,
          dayName: days[d],
          hour: h,
          value: 0,
        })
      }
    }

    activities.forEach((act) => {
      if (act.is_all_day) return

      const start = new Date(act.start_time)
      const end = new Date(act.end_time)
      const current = new Date(start)

      let iterations = 0
      while (current < end && iterations < 24) {
        const h = current.getHours()
        const d = current.getDay()
        const idx = d * 24 + h
        if (idx >= 0 && idx < data.length) {
          data[idx].value += 1
        }
        current.setHours(current.getHours() + 1)
        iterations++
      }
    })

    const displayOrder = [1, 2, 3, 4, 5, 6, 0]
    const orderedData: PunchPoint[] = []

    displayOrder.forEach((dayIdx, displayY) => {
      for (let h = 0; h < 24; h++) {
        const item = data.find((d) => d.dayIdx === dayIdx && d.hour === h)
        if (item && item.value > 0) {
          orderedData.push({
            ...item,
            displayY: 6 - displayY,
            hourDisplay: `${h}시`,
          })
        }
      }
    })

    return orderedData
  }, [activities])

  const yTickFormatter = (val: number) => {
    const days = ['일', '토', '금', '목', '수', '화', '월']
    return days[val] || ''
  }

  const xTickFormatter = (val: number) => {
    if (val % 3 === 0) return `${val}시`
    return ''
  }

  return (
    <SurfacePanel className="overflow-hidden h-[320px] flex flex-col">
      <PanelHeader icon="clock" title="주 활동 시간대" meta="요일 · 시간대 몰입 분포" />

      <div className="flex-1 w-full p-3 pl-0">
        {punchCardData.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
              <XAxis
                type="number"
                dataKey="hour"
                domain={[0, 23]}
                tickCount={24}
                tickFormatter={xTickFormatter}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: 'var(--ct-text-muted)', fontWeight: 600 }}
              />
              <YAxis
                type="number"
                dataKey="displayY"
                domain={[0, 6]}
                tickCount={7}
                tickFormatter={yTickFormatter}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: 'var(--ct-text-muted)', fontWeight: 600 }}
                width={38}
              />
              <ZAxis type="number" dataKey="value" range={[24, 360]} />
              <RechartsTooltip
                cursor={{ strokeDasharray: '3 3', stroke: 'var(--ct-border-strong)' }}
                content={<CustomTooltip />}
              />
              <Scatter data={punchCardData} fill="var(--ct-accent)">
                {punchCardData.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill="var(--ct-accent)"
                    fillOpacity={Math.min(0.32 + entry.value * 0.12, 0.92)}
                  />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        ) : (
          <EmptyState
            icon="clock"
            compact
            title="표시할 시간대 데이터가 없습니다"
            className="h-full"
          />
        )}
      </div>
    </SurfacePanel>
  )
})

export default ActivityPunchCard
