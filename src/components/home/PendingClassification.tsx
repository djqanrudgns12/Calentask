'use client'

import React, { useState, useCallback, useMemo } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { toast } from 'sonner'
import {
  usePendingActivities,
  useAssignCategoryToPendingActivity,
  useCategories,
  useDeleteActivity,
} from '@/hooks/useCalendarQueries'
import { useCalendarStore } from '@/store/useCalendarStore'
import type { Activity } from '@/app/actions/calendar'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import {
  SurfacePanel,
  PanelHeader,
  HairlineRow,
  ConfirmAlertDialog,
  MacIcon,
  UiIcon,
} from '@/components/system'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface PendingActivityWithMeta {
  id: string
  title?: string | null
  start_time: string
  end_time?: string
  is_all_day?: boolean
  memo?: string | null
  type?: 'EVENT' | 'TASK'
  google_event_id?: string | null
  sourceProvider?: 'google' | 'naver_caldav'
  sourceCalendarName?: string
  isReadOnly?: boolean
}

const INITIAL_PENDING_COUNT = 4

export function PendingClassification() {
  const { data: pendingActivities, isLoading } = usePendingActivities()
  const { data: categories = [] } = useCategories()
  const { mutateAsync: assignCategoryAsync } = useAssignCategoryToPendingActivity()
  const { mutateAsync: deleteActivityAsync, isPending: isDeletingActivity } = useDeleteActivity()
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)

  const [assigningIds, setAssigningIds] = useState<Set<string>>(new Set())
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('')
  const [isBulkAssigning, setIsBulkAssigning] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set())
  const [deletingActivity, setDeletingActivity] = useState<PendingActivityWithMeta | null>(null)

  const categoryItems = useMemo(
    () => categories.map((cat) => ({ value: cat.id, label: cat.name })),
    [categories],
  )

  const handleAssignImmediate = useCallback(
    async (activityId: string, categoryId: string) => {
      if (!categoryId || assigningIds.has(activityId) || isBulkAssigning) return

      setAssigningIds((prev) => new Set(prev).add(activityId))
      try {
        await assignCategoryAsync({ activityId, categoryId })
        toast.success('카테고리가 배정되었습니다. 연동된 캘린더에 반영됩니다')
      } catch {
        toast.error('카테고리 배정에 실패했습니다.')
      } finally {
        setAssigningIds((prev) => {
          const next = new Set(prev)
          next.delete(activityId)
          return next
        })
      }
    },
    [assigningIds, isBulkAssigning, assignCategoryAsync],
  )

  const allItems = useMemo(
    () => (pendingActivities ?? []) as PendingActivityWithMeta[],
    [pendingActivities],
  )

  const visibleItems = useMemo(
    () => allItems.filter((item) => !dismissedIds.has(item.id)),
    [allItems, dismissedIds],
  )

  const displayedItems = isExpanded
    ? visibleItems
    : visibleItems.slice(0, INITIAL_PENDING_COUNT)
  const hiddenCount = Math.max(0, visibleItems.length - INITIAL_PENDING_COUNT)

  const handleBulkAssign = async () => {
    if (!bulkCategoryId || visibleItems.length === 0 || isBulkAssigning) return
    setIsBulkAssigning(true)
    try {
      for (const act of visibleItems) {
        await assignCategoryAsync({ activityId: act.id, categoryId: bulkCategoryId })
      }
      toast.success('카테고리가 배정되었습니다. 연동된 캘린더에 반영됩니다')
      setBulkCategoryId('')
    } catch {
      toast.error('일괄 배정 중 일부 오류가 발생했습니다.')
    } finally {
      setIsBulkAssigning(false)
    }
  }

  const handleDismiss = (activityId: string) => {
    setDismissedIds((prev) => new Set(prev).add(activityId))
    toast('분류 대기 목록에서 숨겼습니다.')
  }

  const handleConfirmDelete = async () => {
    if (!deletingActivity || isDeletingActivity) return
    try {
      await deleteActivityAsync(deletingActivity.id)
      toast.success('일정이 휴지통으로 이동되었습니다.')
      setDeletingActivity(null)
    } catch {
      toast.error('일정 삭제에 실패했습니다.')
    }
  }

  if (isLoading) return null
  if (!pendingActivities || allItems.length === 0) return null

  if (visibleItems.length === 0) {
    return (
      <SurfacePanel className="px-3.5 py-3 flex items-center justify-between gap-2">
        <span className="text-[12.5px] text-[var(--ct-text-muted)] truncate">
          숨긴 분류 대기 일정 {dismissedIds.size}건
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => setDismissedIds(new Set())}
          className="whitespace-nowrap shrink-0"
        >
          다시 표시
        </Button>
      </SurfacePanel>
    )
  }

  return (
    <SurfacePanel className="flex flex-col overflow-hidden">
      <PanelHeader
        icon="sync"
        title="분류 대기 일정"
        meta={`${visibleItems.length}건`}
        actions={
          <Badge variant="warning" className="whitespace-nowrap shrink-0">
            카테고리 필요
          </Badge>
        }
      />

      {/* 상단 일괄 배정 바 */}
      {visibleItems.length > 1 && categories.length > 0 && (
        <div className="flex items-center gap-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2">
          <Select
            items={categoryItems}
            value={bulkCategoryId || null}
            onValueChange={(value) => {
              if (typeof value === 'string') setBulkCategoryId(value)
            }}
            disabled={isBulkAssigning}
          >
            <SelectTrigger size="sm" className="flex-1 min-w-0">
              <SelectValue placeholder="일괄 카테고리 선택..." />
            </SelectTrigger>
            <SelectContent align="start">
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: normalizeCategoryColor(cat.hex_color) }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!bulkCategoryId || isBulkAssigning}
            onClick={() => void handleBulkAssign()}
            className="whitespace-nowrap shrink-0"
          >
            {isBulkAssigning ? '배정 중...' : `전체 배정 (${visibleItems.length})`}
          </Button>
        </div>
      )}

      {/* 대기 일정 목록 */}
      <div className="px-4 py-1">
        {displayedItems.map((activity) => {
          const timeStr = activity.is_all_day
            ? '종일'
            : format(new Date(activity.start_time), 'a h:mm', { locale: ko })
          const dateStr = format(new Date(activity.start_time), 'M월 d일 (E)', { locale: ko })
          const isAssigning = assigningIds.has(activity.id) || isBulkAssigning

          return (
            <HairlineRow key={activity.id} className="flex-col items-stretch gap-2 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0 text-[12px] text-[var(--ct-text-muted)] ct-tnum">
                    <span className="font-semibold text-[var(--ct-accent)] whitespace-nowrap shrink-0">
                      {dateStr} {timeStr}
                    </span>

                    {activity.sourceProvider === 'google' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 min-w-0 max-w-[140px]">
                          <MacIcon kind="google" size={12} />
                          <span className="truncate">{activity.sourceCalendarName || 'Google'}</span>
                        </span>
                      </>
                    )}

                    {activity.sourceProvider === 'naver_caldav' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 min-w-0 max-w-[140px]">
                          <MacIcon kind="naver" size={12} />
                          <span className="truncate">{activity.sourceCalendarName || 'Naver'}</span>
                        </span>
                      </>
                    )}

                    {activity.isReadOnly && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                          <UiIcon name="lock" size={11} />
                          <span>읽기 전용</span>
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="text-[14px] font-semibold text-[var(--ct-text-primary)] leading-snug line-clamp-1">
                    {activity.title || '(제목 없음)'}
                  </h3>
                </div>

                {/* 상시 노출 액션 메뉴 (터치/모바일 100% 접근 가능) */}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${activity.title || '일정'} 작업 메뉴`}
                        className="shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                      />
                    }
                  >
                    <UiIcon name="dots" size={14} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => openEventDetail(activity as unknown as Activity)}
                    >
                      <UiIcon name="eye" size={13} />
                      <span>일정 상세 보기</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDismiss(activity.id)}>
                      <UiIcon name="eyeOff" size={13} />
                      <span>목록에서 숨기기</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      onClick={() => setDeletingActivity(activity)}
                    >
                      <UiIcon name="trash" size={13} />
                      <span>일정 삭제</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* 즉시 카테고리 할당 Select */}
              <Select
                items={categoryItems}
                value={null}
                onValueChange={(value) => {
                  if (typeof value === 'string' && value) {
                    void handleAssignImmediate(activity.id, value)
                  }
                }}
                disabled={isAssigning || categories.length === 0}
              >
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue
                    placeholder={
                      categories.length === 0
                        ? '카테고리를 먼저 추가하세요'
                        : isAssigning
                          ? '카테고리 배정 중...'
                          : '카테고리 선택 시 즉시 배정'
                    }
                  />
                </SelectTrigger>
                <SelectContent align="start">
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: normalizeCategoryColor(cat.hex_color) }}
                        />
                        <span className="truncate">{cat.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </HairlineRow>
          )
        })}

        {hiddenCount > 0 && (
          <div className="border-t border-[var(--ct-border-hairline)] py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="w-full justify-center text-[var(--ct-text-secondary)] ct-tnum whitespace-nowrap"
            >
              <span>{isExpanded ? '접기' : `나머지 ${hiddenCount}건 더보기`}</span>
              <UiIcon name={isExpanded ? 'chevronUp' : 'chevronDown'} size={13} />
            </Button>
          </div>
        )}
      </div>

      <ConfirmAlertDialog
        open={deletingActivity !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingActivity(null)
        }}
        title="이 일정을 삭제할까요?"
        description={
          deletingActivity
            ? `'${deletingActivity.title || '(제목 없음)'}' 일정을 휴지통으로 이동합니다.`
            : '선택한 일정을 휴지통으로 이동합니다.'
        }
        confirmLabel="삭제"
        destructive
        onConfirm={handleConfirmDelete}
      />
    </SurfacePanel>
  )
}
