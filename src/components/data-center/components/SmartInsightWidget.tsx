'use client'

import type { Activity, Category } from '@/app/actions/calendar'
import { MetricCard, UiIcon } from '@/components/system'

interface SmartInsightWidgetProps {
  categories: Category[] | null
  getUsageCount: (id: string) => number
  activities?: Activity[]
  totalUsageCount?: number
}

export function SmartInsightWidget({
  categories,
  getUsageCount,
  activities = [],
  totalUsageCount,
}: SmartInsightWidgetProps) {
  if (!categories || categories.length === 0) return null

  const totalCategories = categories.length

  const totalLinked =
    typeof totalUsageCount === 'number'
      ? totalUsageCount
      : activities.filter((a) => a.categories && a.categories.length > 0).length

  // 실제 연결 수 기준 최다 활동 카테고리 산출
  let hotCategory: Category | null = null
  let maxCount = 0
  for (const cat of categories) {
    const count = getUsageCount(cat.id)
    if (count > maxCount) {
      maxCount = count
      hotCategory = cat
    }
  }

  // 이번 달 활성 일정 실측 집계
  const now = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()

  let thisMonthCount = 0
  let thisMonthCategorized = 0
  for (const act of activities) {
    if (act.deleted_at) continue
    const startMs = new Date(act.start_time).getTime()
    if (Number.isNaN(startMs) || startMs < monthStart || startMs >= monthEnd) continue
    thisMonthCount += 1
    if (act.categories && act.categories.length > 0) {
      thisMonthCategorized += 1
    }
  }

  const hotShare = totalLinked > 0 && maxCount > 0 ? Math.round((maxCount / totalLinked) * 100) : 0
  const uncategorizedThisMonth = Math.max(0, thisMonthCount - thisMonthCategorized)

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <MetricCard
        label="전체 카테고리"
        value={`${totalCategories}개`}
        sub={`분류된 일정 ${totalLinked}건`}
        subTone="neutral"
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-accent)]">
            <UiIcon name="tags" size={14} />
          </span>
        }
      />

      <MetricCard
        label="가장 활발한 카테고리"
        value={
          hotCategory && maxCount > 0 ? (
            <span className="block truncate">{hotCategory.name}</span>
          ) : (
            '기록 없음'
          )
        }
        sub={
          hotCategory && maxCount > 0
            ? `${maxCount}건 · 전체의 ${hotShare}%`
            : '연결된 일정이 없습니다'
        }
        subTone={hotCategory && maxCount > 0 ? 'accent' : 'neutral'}
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-warning)]">
            <UiIcon name="sparkles" size={14} />
          </span>
        }
      />

      <MetricCard
        label="이번 달 활성 일정"
        value={`${thisMonthCount}건`}
        sub={
          thisMonthCount > 0
            ? `카테고리 지정 ${thisMonthCategorized}건 · 미분류 ${uncategorizedThisMonth}건`
            : '이번 달 등록된 일정이 없습니다'
        }
        subTone={thisMonthCount > 0 ? 'success' : 'neutral'}
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-success)]">
            <UiIcon name="calendar" size={14} />
          </span>
        }
      />
    </div>
  )
}
