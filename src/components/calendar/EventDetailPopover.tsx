'use client'

import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { getCalendarEventDetail } from '@/app/actions/calendarMonth'
import {
  detachActivityLinkAction,
  forceSyncActivityV2Action,
  reattachActivityLinkAction,
  type ActivitySyncLinkDTO,
} from '@/app/actions/syncIntegrations'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SurfaceWell, UiIcon } from '@/components/system'
import { useActivitySyncLinks } from '@/hooks/useCalendarQueries'
import { getEventPrimaryColor } from '@/lib/eventColor'
import { getCategoryBadgeStyle, normalizeCategoryColor } from '@/lib/colorTokens'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore } from '@/store/useCalendarStore'

function ProviderMiniBadge({ provider }: { provider: 'google' | 'naver_caldav' }) {
  if (provider === 'naver_caldav') {
    return (
      <span
        className="inline-flex size-5 items-center justify-center rounded-[4px] border border-[var(--ct-success)]/25 bg-[var(--ct-success-soft)] text-ct-micro leading-none font-bold text-[var(--ct-success)] shrink-0 whitespace-nowrap"
        aria-label="Naver"
      >
        N
      </span>
    )
  }
  return (
    <span
      className="inline-flex size-5 items-center justify-center rounded-[4px] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro leading-none font-bold text-[var(--ct-accent)] shrink-0 whitespace-nowrap"
      aria-label="Google"
    >
      G
    </span>
  )
}

function linkStateBadge(
  link: ActivitySyncLinkDTO,
  optimisticPending: boolean
): { label: string; variant: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' } {
  if (optimisticPending || link.outboxPending || link.syncState === 'pending') {
    return { label: '대기 중', variant: 'warning' }
  }
  if (link.readOnly) {
    return { label: '읽기 전용', variant: 'neutral' }
  }
  switch (link.syncState) {
    case 'synced':
      return { label: '동기화됨', variant: 'success' }
    case 'error':
      return { label: '오류', variant: 'danger' }
    case 'conflict':
      return { label: '확인 필요', variant: 'warning' }
    case 'detached':
      return { label: '분리됨', variant: 'neutral' }
    case 'remote_deleted':
      return { label: '원격 삭제됨', variant: 'danger' }
    default:
      return { label: '미연결', variant: 'neutral' }
  }
}

export function EventDetailPopover() {
  const selectedEventDetail = useCalendarStore((s) => s.selectedEventDetail)
  const closeEventDetail = useCalendarStore((s) => s.closeEventDetail)
  const openEventDetail = useCalendarStore((s) => s.openEventDetail)
  const openEditEvent = useCalendarStore((s) => s.openEditEvent)
  const openDeleteConfirm = useCalendarStore((s) => s.openDeleteConfirm)
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const openAddDialog = useAgendaStore((state) => state.openAddDialog)
  const queryClient = useQueryClient()

  const event = selectedEventDetail
  const primaryColor = normalizeCategoryColor(event ? getEventPrimaryColor(event) : null)

  const [timeoutForEventKey, setTimeoutForEventKey] = useState<string | null>(null)
  const [failedRetryForKey, setFailedRetryForKey] = useState<string | null>(null)
  const [isRetryingDetail, setIsRetryingDetail] = useState(false)
  const [syncingConnIds, setSyncingConnIds] = useState<Record<string, boolean>>({})

  const isSummaryLoading = Boolean(event?.calendar_is_summary)
  const summaryKey = event ? `${event.id}:${isSummaryLoading ? '1' : '0'}` : ''
  const detailTimeoutOrError = Boolean(
    isSummaryLoading &&
      (event?.calendar_detail_error ||
        timeoutForEventKey === summaryKey ||
        failedRetryForKey === summaryKey)
  )
  const eventSource =
    event?.calendar_source ?? (event?.id.startsWith('academic:') ? 'academic' : 'activity')
  const isAcademic = eventSource === 'academic'
  const isNativeActivity = eventSource === 'activity'
  const rootId = event ? parseMasterActivityId(event.parent_activity_id || event.id) : ''

  useEffect(() => {
    if (!isSummaryLoading || !summaryKey) return
    const timer = setTimeout(() => {
      setTimeoutForEventKey(summaryKey)
    }, 5000)
    return () => clearTimeout(timer)
  }, [isSummaryLoading, summaryKey])

  const {
    data: syncLinks = [],
    isLoading: isLinksLoading,
    refetch: refetchLinks,
  } = useActivitySyncLinks(
    event?.id,
    Boolean(event && isNativeActivity && !isSummaryLoading && event.type !== 'TASK')
  )

  const handleRetryDetailLoad = async () => {
    if (!event) return
    setIsRetryingDetail(true)
    setFailedRetryForKey(null)
    setTimeoutForEventKey(null)
    try {
      const entityId = event.calendar_entity_id || rootId
      const detail = await getCalendarEventDetail(
        eventSource,
        entityId,
        event.original_start_time ?? event.start_time
      )
      if (!detail) {
        setFailedRetryForKey(summaryKey)
        toast.error('일정 상세 정보를 찾지 못했습니다.')
        return
      }
      openEventDetail({
        ...detail,
        id: event.id,
        calendar_source: eventSource,
        calendar_entity_id: entityId,
        calendar_is_summary: false,
      })
    } catch {
      setFailedRetryForKey(summaryKey)
      toast.error('상세 정보를 다시 불러오지 못했습니다.')
    } finally {
      setIsRetryingDetail(false)
    }
  }

  const handleEdit = () => {
    if (!event || isSummaryLoading) return
    closeEventDetail()
    openEditEvent(event)
  }

  const handleDelete = () => {
    if (!event) return
    closeEventDetail()
    openDeleteConfirm(event.id, event)
  }

  const handleSendToAgenda = () => {
    if (!event) return
    closeEventDetail()
    openAddDialog({
      title: event.title,
      memo: event.memo,
      deadline: event.start_time,
      category_id: event.categories?.[0]?.id || null,
    })
  }

  const handleSingleResend = async (connectionId: string, provider: 'google' | 'naver_caldav') => {
    if (!event) return
    setSyncingConnIds((prev) => ({ ...prev, [connectionId]: true }))
    const providerName = provider === 'naver_caldav' ? '네이버 캘린더' : 'Google 캘린더'
    try {
      const res = await forceSyncActivityV2Action(
        rootId,
        connectionId === 'legacy-google' ? undefined : connectionId
      )
      if (res.ok) {
        toast.success(`${providerName}에 다시 보냈습니다.`)
      } else {
        toast.error(res.error || `${providerName} 재전송에 실패했습니다.`)
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['activitySyncLinks', rootId] }),
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] }),
      ])
      await refetchLinks()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '재전송 중 오류가 발생했습니다.')
    } finally {
      setSyncingConnIds((prev) => ({ ...prev, [connectionId]: false }))
    }
  }

  const handleToggleDetach = async (link: ActivitySyncLinkDTO) => {
    const isDetached = link.syncState === 'detached'
    try {
      if (isDetached) {
        await reattachActivityLinkAction(link.connectionId, rootId)
        toast.success('이 일정을 다시 연동 대기열에 올렸습니다.')
      } else {
        await detachActivityLinkAction(link.connectionId, rootId)
        toast.success('이 일정만 해당 캘린더와 연동을 끊었습니다.')
      }
      await queryClient.invalidateQueries({ queryKey: ['activitySyncLinks', rootId] })
      await refetchLinks()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '요청 처리에 실패했습니다.')
    }
  }

  if (!event) return null

  const isReadOnlyEvent = Boolean(event.isReadOnly || syncLinks.some((l) => l.readOnly))

  return (
    <Dialog
      open={Boolean(event)}
      onOpenChange={(open) => {
        if (!open) closeEventDetail()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="w-full max-w-sm p-0 gap-0 overflow-hidden"
      >
        {/* 헤더 */}
        <DialogHeader className="flex flex-row items-start justify-between gap-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-5 pt-4 pb-3.5 shrink-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <DialogTitle className="font-display text-ct-toolbar font-bold text-[var(--ct-text-primary)] leading-snug break-words">
                {event.title}
              </DialogTitle>
              {isReadOnlyEvent && !isAcademic && (
                <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                  <UiIcon name="lock" size={11} />
                  읽기 전용
                </Badge>
              )}
            </div>
            <DialogDescription className="sr-only">선택한 일정의 상세 정보</DialogDescription>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {event.categories && event.categories.length > 0 ? (
                event.categories.map((tag) => (
                  <Badge
                    key={tag.id}
                    className="whitespace-nowrap shrink-0"
                    style={getCategoryBadgeStyle(tag.hex_color || primaryColor)}
                  >
                    {tag.name}
                  </Badge>
                ))
              ) : (
                <Badge
                  className="whitespace-nowrap shrink-0"
                  style={getCategoryBadgeStyle(primaryColor)}
                >
                  {event.type}
                </Badge>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={closeEventDetail}
            aria-label="닫기"
            className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)] shrink-0"
          >
            <UiIcon name="close" size={15} />
          </Button>
        </DialogHeader>

        {/* 본문 */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4 bg-[var(--ct-bg-elevated)]">
          {isReadOnlyEvent && !isAcademic && (
            <div className="flex items-start gap-2 rounded-[var(--ct-radius-card)] border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] px-3 py-2 text-ct-meta text-[var(--ct-warning)]">
              <UiIcon name="alert" size={14} className="shrink-0 mt-0.5" />
              <span>
                읽기 전용 외부 캘린더 일정입니다. 수정·삭제는 Calentask에만 반영되며 원격 변경 시 덮어쓰일 수 있습니다.
              </span>
            </div>
          )}

          {/* 시간 */}
          <div className="flex items-start gap-3">
            <UiIcon
              name="clock"
              size={16}
              className="mt-0.5 shrink-0 text-[var(--ct-text-muted)]"
            />
            <div className="flex flex-col min-w-0">
              <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum">
                {format(new Date(event.start_time), 'M월 d일 (E)', { locale: ko })}
              </span>
              <span className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                {event.is_all_day
                  ? '종일'
                  : `${format(new Date(event.start_time), 'a h:mm', { locale: ko })} - ${format(
                      new Date(event.end_time),
                      'a h:mm',
                      { locale: ko }
                    )}`}
              </span>
            </div>
          </div>

          {/* 장소 */}
          {!isSummaryLoading && event.location && (
            <div className="flex items-start gap-3">
              <UiIcon
                name="mapPin"
                size={16}
                className="mt-0.5 shrink-0 text-[var(--ct-text-muted)]"
              />
              <span className="text-ct-control font-medium text-[var(--ct-text-primary)] break-words min-w-0">
                {event.location}
              </span>
            </div>
          )}

          {/* 메모 */}
          {isSummaryLoading ? (
            <div className="flex items-start gap-3">
              <UiIcon
                name="fileText"
                size={16}
                className="mt-0.5 shrink-0 text-[var(--ct-text-muted)]"
              />
              <SurfaceWell className="flex-1 space-y-2 p-3">
                {detailTimeoutOrError ? (
                  <div className="flex items-center justify-between gap-2 text-ct-meta text-[var(--ct-text-muted)]">
                    <span>상세·동기화 정보를 불러오지 못했습니다</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      onClick={handleRetryDetailLoad}
                      disabled={isRetryingDetail}
                      className="whitespace-nowrap shrink-0"
                    >
                      {isRetryingDetail ? '불러오는 중...' : '다시 시도'}
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="h-3.5 w-3/4 rounded bg-[var(--ct-bg-subtle)] animate-pulse" />
                    <div className="h-3.5 w-1/2 rounded bg-[var(--ct-bg-subtle)] animate-pulse" />
                  </>
                )}
              </SurfaceWell>
            </div>
          ) : (
            event.memo && (
              <div className="flex items-start gap-3">
                <UiIcon
                  name="fileText"
                  size={16}
                  className="mt-0.5 shrink-0 text-[var(--ct-text-muted)]"
                />
                <SurfaceWell className="flex-1 p-3">
                  <p className="text-ct-control text-[var(--ct-text-primary)] whitespace-pre-wrap leading-relaxed break-words">
                    {event.memo}
                  </p>
                </SurfaceWell>
              </div>
            )
          )}

          {/* 동기화 상태 */}
          {isNativeActivity && (
            <div className="pt-0.5">
              {event.type === 'TASK' ? (
                <p className="px-1 text-ct-meta text-[var(--ct-text-muted)]">
                  할 일(TASK)은 외부 캘린더에 동기화되지 않습니다.
                </p>
              ) : isSummaryLoading || isLinksLoading ? (
                <SurfaceWell className="space-y-2 p-3">
                  <div className="h-4 w-2/3 rounded bg-[var(--ct-bg-subtle)] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[var(--ct-bg-subtle)] animate-pulse" />
                </SurfaceWell>
              ) : syncLinks.length === 0 ? (
                <p className="px-1 text-ct-meta text-[var(--ct-text-muted)]">
                  연동된 외부 캘린더가 없습니다.
                </p>
              ) : (
                <div className="space-y-2">
                  {syncLinks.map((link) => {
                    const isRowSyncing = Boolean(syncingConnIds[link.connectionId])
                    const badge = linkStateBadge(link, isRowSyncing)
                    return (
                      <SurfaceWell key={link.connectionId} className="px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <ProviderMiniBadge provider={link.provider} />
                            <span className="text-ct-control-sm font-semibold text-[var(--ct-text-primary)] truncate">
                              {link.calendarName}
                            </span>
                            <Badge variant={badge.variant} className="whitespace-nowrap shrink-0">
                              {badge.label}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() =>
                                void handleSingleResend(link.connectionId, link.provider)
                              }
                              disabled={
                                isRowSyncing ||
                                link.readOnly ||
                                link.connectionStatus === 'needs_reauth'
                              }
                              title="이 캘린더로 다시 보내기"
                              className="whitespace-nowrap shrink-0"
                            >
                              <UiIcon
                                name="refresh"
                                size={11.5}
                                className={isRowSyncing ? 'animate-spin' : ''}
                              />
                              재전송
                            </Button>

                            {link.syncState !== 'unlinked' && (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label="연동 메뉴"
                                    />
                                  }
                                >
                                  <UiIcon name="dots" size={13.5} />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="z-[110] w-44">
                                  <DropdownMenuItem
                                    destructive={link.syncState !== 'detached'}
                                    onClick={() => void handleToggleDetach(link)}
                                  >
                                    {link.syncState === 'detached' ? (
                                      <>
                                        <UiIcon
                                          name="sync"
                                          size={13.5}
                                          className="text-[var(--ct-success)]"
                                        />
                                        <span>다시 연결하기</span>
                                      </>
                                    ) : (
                                      <>
                                        <UiIcon name="close" size={13.5} />
                                        <span>이 일정만 연동 끊기</span>
                                      </>
                                    )}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-ct-micro text-[var(--ct-text-muted)] pl-5 ct-tnum">
                          <span className="truncate">
                            {link.lastError
                              ? link.lastError
                              : link.lastSyncedAt
                                ? `마지막 동기화: ${format(new Date(link.lastSyncedAt), 'M/d HH:mm')}`
                                : '아직 동기화 기록 없음'}
                          </span>
                        </div>
                      </SurfaceWell>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 푸터 */}
        {isAcademic ? (
          <div className="flex flex-col gap-2.5 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3.5 shrink-0">
            <div className="flex items-center gap-1.5 px-0.5 text-ct-meta font-medium text-[var(--ct-text-muted)]">
              <UiIcon name="school" size={14} className="text-[var(--ct-accent)] shrink-0" />
              <span>학사일정 시트에서 가져온 항목입니다. 수정·삭제는 데이터 관리에서 하세요.</span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => {
                  closeEventDetail()
                  setViewMode('academic_data')
                }}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="edit" size={13.5} />
                데이터 관리로 이동
              </Button>
            </div>
          </div>
        ) : isNativeActivity ? (
          <div className="flex flex-col gap-2.5 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3.5 shrink-0">
            <div className="flex items-center gap-1.5 px-0.5 text-ct-meta font-medium text-[var(--ct-text-muted)]">
              <UiIcon name="sparkles" size={13.5} className="text-[var(--ct-accent)] shrink-0" />
              <span>세부 입력 폼과 데드라인은 아젠다에서 직접 조정할 수 있습니다.</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSendToAgenda}
                className="text-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)] whitespace-nowrap shrink-0"
              >
                <UiIcon name="sparkles" size={13.5} />
                아젠다로 보내기
              </Button>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleDelete}
                  className="whitespace-nowrap shrink-0"
                >
                  <UiIcon name="trash" size={13.5} />
                  삭제
                </Button>
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={handleEdit}
                  disabled={isSummaryLoading}
                  title={isSummaryLoading ? '상세 정보를 불러오는 중입니다' : '일정 편집'}
                  className="whitespace-nowrap shrink-0"
                >
                  <UiIcon name="edit" size={13.5} />
                  {isSummaryLoading ? '불러오는 중' : '편집'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3.5 shrink-0">
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => {
                closeEventDetail()
                setViewMode(eventSource === 'agenda' ? 'archive_agenda' : 'anniversary')
              }}
              className="whitespace-nowrap shrink-0"
            >
              {eventSource === 'agenda' ? '아젠다에서 관리' : '기념일에서 관리'}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
