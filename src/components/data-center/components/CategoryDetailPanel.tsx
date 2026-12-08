'use client'

import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import type { Activity, Category } from '@/app/actions/calendar'
import {
  EmptyState,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  normalizeCategoryColor,
} from '@/lib/colorTokens'

interface CategoryDetailPanelProps {
  category: Category | null
  usageCount: number
  activities?: Activity[]
  onEdit?: (category: Category) => void
  isLoading?: boolean
  isError?: boolean
  onRetry?: () => void
}

function getActivityTypeBadge(activity: Activity): {
  label: string
  variant: 'neutral' | 'warning' | 'accent'
} {
  if (activity.id.startsWith('anniversary:') || activity.calendar_source === 'anniversary') {
    return { label: '기념일', variant: 'neutral' }
  }
  if (activity.type === 'TASK') {
    return { label: '할 일', variant: 'warning' }
  }
  return { label: '일정', variant: 'accent' }
}

export function CategoryDetailPanel({
  category,
  usageCount,
  activities = [],
  onEdit,
  isLoading = false,
  isError = false,
  onRetry,
}: CategoryDetailPanelProps) {
  if (!category) {
    return (
      <SurfacePanel className="h-full flex flex-col justify-center">
        <EmptyState
          icon="folder"
          title="카테고리 상세 뷰"
          description="좌측에서 카테고리를 선택하여 할당된 세부 일정과 통계를 확인하세요."
        />
      </SurfacePanel>
    )
  }

  const safeColor = normalizeCategoryColor(category.hex_color)
  const badgeStyle = getCategoryBadgeStyle(safeColor)
  const sortedActivities = [...activities].sort(
    (a, b) => new Date(b.start_time).getTime() - new Date(a.start_time).getTime(),
  )

  return (
    <SurfacePanel className="h-full flex flex-col overflow-hidden">
      <PanelHeader
        icon="tags"
        title={category.name}
        meta={isLoading || isError ? '—' : `${usageCount}건`}
        actions={
          onEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onEdit(category)}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="edit" size={13} />
              편집
            </Button>
          ) : undefined
        }
      />

      {/* 선택된 카테고리 요약 웰 */}
      <div className="p-3.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="size-3.5 rounded-full border border-[var(--ct-border-strong)] shrink-0"
              style={{ backgroundColor: safeColor }}
            />
            <span className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)]">
              {category.name}
            </span>
          </div>
          <span
            className="inline-flex items-center shrink-0 whitespace-nowrap rounded-[5px] border px-2 py-0.5 text-ct-micro font-semibold ct-tnum"
            style={badgeStyle}
          >
            {isLoading ? '불러오는 중…' : isError ? '집계 실패' : `총 ${usageCount}건 연결됨`}
          </span>
        </div>
      </div>

      {/* 연결된 일정 타임라인 */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-ct-control-sm font-semibold text-[var(--ct-text-muted)]">
          <UiIcon name="calendar" size={13.5} />
          <span>연결된 일정 및 할 일 목록</span>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-ct-body text-[var(--ct-text-muted)]">
            <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
            연결된 일정을 불러오는 중…
          </div>
        ) : isError ? (
          <EmptyState
            compact
            icon="alert"
            title="연결된 일정을 불러오지 못했습니다"
            description="잠시 후 다시 시도해 주세요."
            action={
              onRetry ? (
                <Button type="button" variant="outline" size="xs" onClick={onRetry}>
                  다시 시도
                </Button>
              ) : undefined
            }
          />
        ) : sortedActivities.length > 0 ? (
          <div className="space-y-2">
            {sortedActivities.map((activity) => {
              const stripStyle = getCategoryLeftStripStyle(activity.hex_color || safeColor)
              const typeBadge = getActivityTypeBadge(activity)
              const startDate = new Date(activity.start_time)
              const formattedDate = Number.isNaN(startDate.getTime())
                ? activity.start_time.slice(0, 10)
                : format(startDate, activity.is_all_day ? 'yyyy.MM.dd' : 'yyyy.MM.dd HH:mm', {
                    locale: ko,
                  })

              return (
                <SurfaceWell
                  key={activity.id}
                  style={stripStyle}
                  className="border-l-[3px] px-3 py-2.5 transition-colors hover:bg-[var(--ct-bg-hover)]"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge
                          variant={typeBadge.variant}
                          className="whitespace-nowrap shrink-0"
                        >
                          {typeBadge.label}
                        </Badge>
                        {activity.recurrence_rule && (
                          <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                            반복
                          </Badge>
                        )}
                        <h5 className="min-w-0 flex-1 truncate text-ct-body font-semibold text-[var(--ct-text-primary)]">
                          {activity.title}
                        </h5>
                      </div>

                      {activity.memo && (
                        <p className="text-ct-meta text-[var(--ct-text-secondary)] line-clamp-2 leading-relaxed">
                          {activity.memo}
                        </p>
                      )}

                      <div className="flex items-center gap-1.5 text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum">
                        <UiIcon name="clock" size={12.5} />
                        <span>{formattedDate}</span>
                      </div>
                    </div>
                  </div>
                </SurfaceWell>
              )
            })}
          </div>
        ) : (
          <EmptyState
            compact
            icon="calendar"
            title="연결된 일정이 없습니다"
            description="캘린더나 홈 대시보드에서 이 카테고리를 일정에 지정해 보세요."
          />
        )}
      </div>
    </SurfacePanel>
  )
}
