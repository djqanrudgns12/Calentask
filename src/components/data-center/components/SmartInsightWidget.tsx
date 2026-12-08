'use client'

import type { Activity, Category } from '@/app/actions/calendar'
import type { CategoryOverviewMonthStats } from '@/lib/categoryOverview'
import { MetricCard, UiIcon } from '@/components/system'

interface SmartInsightWidgetProps {
  categories: Category[] | null
  getUsageCount: (id: string) => number
  activities?: Activity[]
  totalUsageCount?: number
  thisMonthStats?: CategoryOverviewMonthStats | null
  isLoading?: boolean
  isError?: boolean
  onRetry?: () => void
}

export function SmartInsightWidget({
  categories,
  getUsageCount,
  activities = [],
  totalUsageCount,
  thisMonthStats,
  isLoading = false,
  isError = false,
  onRetry,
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

  // 이번 달 활성 일정 실측 집계 (서버 집계 우선, 폴백 유지)
  let thisMonthCount = thisMonthStats?.total ?? 0
  let thisMonthCategorized = thisMonthStats?.categorized ?? 0
  let uncategorizedThisMonth = thisMonthStats?.uncategorized ?? 0

  if (!thisMonthStats) {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()

    thisMonthCount = 0
    thisMonthCategorized = 0
    for (const act of activities) {
      if (act.deleted_at) continue
      const startMs = new Date(act.start_time).getTime()
      if (Number.isNaN(startMs) || startMs < monthStart || startMs >= monthEnd) continue
      thisMonthCount += 1
      if (act.categories && act.categories.length > 0) {
        thisMonthCategorized += 1
      }
    }
    uncategorizedThisMonth = Math.max(0, thisMonthCount - thisMonthCategorized)
  }

  const hotShare = totalLinked > 0 && maxCount > 0 ? Math.round((maxCount / totalLinked) * 100) : 0

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <MetricCard
        label="전체 카테고리"
        value={`${totalCategories}개`}
        sub={
          isLoading
            ? '분류된 일정 불러오는 중…'
            : isError
              ? '일정 집계를 불러오지 못했습니다'
              : `분류된 일정 ${totalLinked}건`
        }
        subTone={isError ? 'danger' : 'neutral'}
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-accent)]">
            <UiIcon name="tags" size={15} />
          </span>
        }
      />

      <MetricCard
        label="가장 활발한 카테고리"
        value={
          isLoading ? (
            '—'
          ) : isError ? (
            '불러오기 실패'
          ) : hotCategory && maxCount > 0 ? (
            <span className="block truncate">{hotCategory.name}</span>
          ) : (
            '기록 없음'
          )
        }
        sub={
          isLoading
            ? '카테고리 사용량을 계산하는 중…'
            : isError
              ? '카테고리 통계를 확인하지 못했습니다'
              : hotCategory && maxCount > 0
                ? `${maxCount}건 · 전체의 ${hotShare}%`
                : '연결된 일정이 없습니다'
        }
        subTone={isError ? 'danger' : !isLoading && hotCategory && maxCount > 0 ? 'accent' : 'neutral'}
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-warning)]">
            <UiIcon name="sparkles" size={15} />
          </span>
        }
      />

      <MetricCard
        label="이번 달 활성 일정"
        value={isLoading ? '—' : isError ? '불러오기 실패' : `${thisMonthCount}건`}
        sub={
          isLoading
            ? '이번 달 일정을 불러오는 중…'
            : isError
              ? onRetry ? (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="underline underline-offset-2 hover:opacity-80 cursor-pointer"
                  >
                    다시 시도
                  </button>
                ) : (
                  '이번 달 집계를 불러오지 못했습니다'
                )
              : thisMonthCount > 0
                ? `카테고리 지정 ${thisMonthCategorized}건 · 미분류 ${uncategorizedThisMonth}건`
                : '이번 달 등록된 일정이 없습니다'
        }
        subTone={isError ? 'danger' : !isLoading && thisMonthCount > 0 ? 'success' : 'neutral'}
        rightSlot={
          <span className="inline-flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-success)]">
            <UiIcon name="calendar" size={15} />
          </span>
        }
      />
    </div>
  )
}
