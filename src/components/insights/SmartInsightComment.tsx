'use client'

import React, { useMemo } from 'react'
import { startOfDay, subDays } from 'date-fns'
import { Flame } from 'lucide-react'
import type { Activity } from '@/app/actions/calendar'
import { SurfacePanel, SurfaceWell, UiIcon, type UiGlyphKey } from '@/components/system'
import { Badge } from '@/components/ui/badge'

interface SmartInsightCommentProps {
  activities: Activity[]
  prevActivities?: Activity[]
}

type InsightTone = 'neutral' | 'accent' | 'success' | 'warning'

interface InsightItem {
  icon: UiGlyphKey
  badgeLabel: string
  tone: InsightTone
  title: string
  description: string
}

const TONE_ICON_WRAP: Record<InsightTone, string> = {
  neutral: 'bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] border-[var(--ct-border-hairline)]',
  accent: 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] border-[var(--ct-accent-border)]',
  success: 'bg-[var(--ct-success-soft)] text-[var(--ct-success)] border-transparent',
  warning: 'bg-[var(--ct-warning-soft)] text-[var(--ct-warning)] border-transparent',
}

const SmartInsightComment = React.memo(function SmartInsightComment({
  activities,
  prevActivities,
}: SmartInsightCommentProps) {
  const insight = useMemo(() => {
    if (!activities || activities.length === 0) {
      return {
        icon: 'sparkles' as UiGlyphKey,
        badgeLabel: '시작 안내',
        tone: 'neutral' as InsightTone,
        title: '첫 기록을 시작해 볼까요?',
        description:
          '현재 선택된 기간에 활동 내역이 없습니다. 새로운 목표와 일정을 추가해 보세요.',
        streak: 0,
      }
    }

    const today = startOfDay(new Date())
    const uniqueDays = Array.from(
      new Set(activities.map((act) => startOfDay(new Date(act.start_time)).getTime())),
    ).sort((a, b) => b - a)

    let currentStreak = 0
    let checkDate = today.getTime()

    if (uniqueDays[0] !== checkDate) {
      checkDate = subDays(today, 1).getTime()
    }

    for (const day of uniqueDays) {
      if (day === checkDate) {
        currentStreak++
        checkDate = subDays(new Date(checkDate), 1).getTime()
      } else if (day < checkDate) {
        break
      }
    }

    const categoryMinutes: Record<string, { name: string; mins: number }> = {}
    let totalMins = 0
    let taskCount = 0
    let eventCount = 0

    activities.forEach((act) => {
      const start = new Date(act.start_time).getTime()
      const end = new Date(act.end_time).getTime()
      const mins = (end - start) / 60000
      totalMins += mins

      if (act.type === 'TASK') taskCount++
      if (act.type === 'EVENT') eventCount++

      if (act.categories && act.categories.length > 0) {
        const cat = act.categories[0]
        if (!categoryMinutes[cat.id]) {
          categoryMinutes[cat.id] = { name: cat.name, mins: 0 }
        }
        categoryMinutes[cat.id].mins += mins
      }
    })

    const topCategory = Object.values(categoryMinutes).sort((a, b) => b.mins - a.mins)[0]
    const totalHours = Math.round(totalMins / 60)
    const options: InsightItem[] = []

    if (prevActivities && prevActivities.length > 0) {
      let prevTotalMins = 0
      prevActivities.forEach((act) => {
        prevTotalMins +=
          (new Date(act.end_time).getTime() - new Date(act.start_time).getTime()) / 60000
      })

      const diffMins = totalMins - prevTotalMins
      const growthRate = prevTotalMins > 0 ? Math.round((diffMins / prevTotalMins) * 100) : 0

      if (growthRate >= 15 && topCategory) {
        const share = totalMins > 0 ? Math.round((topCategory.mins / totalMins) * 100) : 0
        options.push({
          icon: 'insights',
          badgeLabel: '몰입 상승',
          tone: 'accent',
          title: `이전 기간 대비 ${growthRate}% 몰입 상승`,
          description: `지난 기간보다 투입 시간이 ${growthRate}% 증가했습니다. '${topCategory.name}'에 전체 시간의 ${share}%를 집중했습니다.`,
        })
      }
    }

    if (currentStreak >= 3) {
      options.push({
        icon: 'checkCircle',
        badgeLabel: '연속 달성',
        tone: 'warning',
        title: `${currentStreak}일 연속 기록 달성 중`,
        description: '매일 꾸준히 활동을 기록하며 안정적인 리듬을 유지하고 있습니다.',
      })
    }

    if (topCategory && totalMins > 0 && topCategory.mins / totalMins > 0.5) {
      options.push({
        icon: 'sparkles',
        badgeLabel: '핵심 집중',
        tone: 'accent',
        title: `'${topCategory.name}' 집중 비중 과반`,
        description: `전체 시간의 절반 이상을 '${topCategory.name}'에 투자하며 높은 집중도를 보였습니다.`,
      })
    }

    if (taskCount > eventCount * 2 && taskCount > 5) {
      options.push({
        icon: 'checkCircle',
        badgeLabel: '실행 중심',
        tone: 'success',
        title: `완료한 할 일 ${taskCount}건 달성`,
        description: '단순 일정보다 할 일 실행 비중이 높아 높은 생산성을 기록했습니다.',
      })
    }

    if (totalHours > 20) {
      options.push({
        icon: 'clock',
        badgeLabel: '누적 기록',
        tone: 'accent',
        title: `총 ${totalHours}시간의 활동 기록`,
        description: '선택한 기간 동안 많은 시간을 밀도 있게 채웠습니다.',
      })
    }

    if (options.length === 0) {
      options.push({
        icon: 'sparkles',
        badgeLabel: '활동 요약',
        tone: 'accent',
        title: '꾸준한 기록이 쌓이고 있습니다',
        description: `총 ${totalHours}시간 동안 ${activities.length}건의 일정을 소화했습니다.`,
      })
    }

    const selected = options[activities.length % options.length]
    return { ...selected, streak: currentStreak }
  }, [activities, prevActivities])

  return (
    <div className="flex flex-col md:flex-row gap-3 h-full">
      <SurfacePanel className="flex-1 min-w-0 p-4 flex flex-col justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex size-8 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border ${TONE_ICON_WRAP[insight.tone]}`}
          >
            <UiIcon name={insight.icon} size={15} />
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h3 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] truncate">
              {insight.title}
            </h3>
            <Badge variant={insight.tone} className="whitespace-nowrap shrink-0">
              {insight.badgeLabel}
            </Badge>
          </div>
        </div>
        <p className="text-ct-body leading-relaxed text-[var(--ct-text-secondary)]">
          {insight.description}
        </p>
      </SurfacePanel>

      <SurfaceWell className="shrink-0 w-full md:w-36 px-4 py-3.5 flex flex-row md:flex-col items-center justify-between md:justify-center gap-2 text-center">
        <div className="flex items-center gap-1.5 md:flex-col md:gap-1">
          <div
            className={`flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] ${
              insight.streak > 0
                ? 'bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
                : 'bg-[var(--ct-bg-subtle)] text-[var(--ct-text-muted)]'
            }`}
          >
            <Flame size={15} strokeWidth={1.7} />
          </div>
          <span className="text-ct-meta font-semibold uppercase tracking-[0.04em] text-[var(--ct-text-muted)] whitespace-nowrap">
            연속 기록
          </span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="font-display text-ct-kpi leading-none font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] ct-tnum">
            {insight.streak}
          </span>
          <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">일</span>
        </div>
      </SurfaceWell>
    </div>
  )
})

export default SmartInsightComment
