'use client'

import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import {
  X,
  Pencil,
  Trash2,
  Clock,
  AlignLeft,
  Sparkles,
  RefreshCw,
  MoreVertical,
  Lock,
  AlertTriangle,
  Unlink,
  Link2,
} from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import { getCalendarEventDetail } from '@/app/actions/calendarMonth'
import {
  detachActivityLinkAction,
  forceSyncActivityV2Action,
  reattachActivityLinkAction,
  type ActivitySyncLinkDTO,
} from '@/app/actions/syncIntegrations'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useActivitySyncLinks } from '@/hooks/useCalendarQueries'
import { getEventPrimaryColor } from '@/lib/eventColor'
import { parseMasterActivityId } from '@/lib/sync/rrule'
import { useAgendaStore } from '@/store/useAgendaStore'
import { useCalendarStore } from '@/store/useCalendarStore'

function ProviderMiniBadge({ provider }: { provider: 'google' | 'naver_caldav' }) {
  if (provider === 'naver_caldav') {
    return (
      <span
        className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] bg-[#03C75A] text-white text-[10px] font-black shrink-0"
        aria-label="Naver"
      >
        N
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] bg-blue-600 text-white text-[10px] font-black shrink-0"
      aria-label="Google"
    >
      G
    </span>
  )
}

function linkStateBadge(link: ActivitySyncLinkDTO, optimisticPending: boolean) {
  if (optimisticPending || link.outboxPending || link.syncState === 'pending') {
    return { label: '대기 중', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
  }
  if (link.readOnly) {
    return { label: '읽기 전용', cls: 'bg-slate-100 text-slate-700 border-slate-200' }
  }
  switch (link.syncState) {
    case 'synced':
      return { label: '동기화됨', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' }
    case 'error':
      return { label: '오류', cls: 'bg-rose-100 text-rose-800 border-rose-200' }
    case 'conflict':
      return { label: '확인 필요', cls: 'bg-orange-100 text-orange-800 border-orange-200' }
    case 'detached':
      return { label: '분리됨', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
    case 'remote_deleted':
      return { label: '원격 삭제됨', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
    default:
      return { label: '미연결', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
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
  const primaryColor = event ? getEventPrimaryColor(event) : '#ffffff'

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
  } = useActivitySyncLinks(event?.id, Boolean(event && isNativeActivity && !isSummaryLoading && event.type !== 'TASK'))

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
    <>
      <div
        className="fixed inset-0 z-[70] bg-slate-900/10 backdrop-blur-[2px] transition-opacity"
        onClick={closeEventDetail}
      />

      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 pointer-events-none">
        <div className="bg-card/95 backdrop-blur-xl rounded-2xl w-full max-w-sm max-h-[85dvh] shadow-[0_12px_40px_rgba(0,0,0,0.12)] border border-transparent/60 pointer-events-auto flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
          {/* Header (고정) */}
          <div className="flex items-start justify-between px-5 pt-5 pb-3 shrink-0 border-b border-border/30">
            <div className="flex-1 min-w-0 pr-3">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-bold text-foreground leading-tight break-words">
                  {event.title}
                </h2>
                {isReadOnlyEvent && !isAcademic && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                    <Lock className="w-3 h-3" />
                    읽기 전용
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {event.categories && event.categories.length > 0 ? (
                  event.categories.map((tag) => (
                    <span
                      key={tag.id}
                      className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white shadow-sm break-keep"
                      style={{ backgroundColor: tag.hex_color || primaryColor }}
                    >
                      {tag.name}
                    </span>
                  ))
                ) : (
                  <span
                    className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white shadow-sm uppercase"
                    style={{ backgroundColor: primaryColor }}
                  >
                    {event.type}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={closeEventDetail}
              className="p-1.5 rounded-full text-muted-foreground hover:bg-muted transition-colors shrink-0"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Content Body (스크롤) */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            {isReadOnlyEvent && !isAcademic && (
              <div className="rounded-xl bg-amber-50/90 border border-amber-200/80 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  읽기 전용 외부 캘린더 일정입니다. 수정·삭제는 Calentask에만 반영되며 원격 변경 시 덮어쓰일 수 있습니다.
                </span>
              </div>
            )}

            {/* Time */}
            <div className="flex items-start gap-3">
              <Clock className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
              <div className="flex flex-col">
                <span className="text-[15px] font-medium text-foreground">
                  {format(new Date(event.start_time), 'M월 d일 (E)', { locale: ko })}
                </span>
                <span className="text-sm text-muted-foreground">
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

            {/* Memo */}
            {isSummaryLoading ? (
              <div className="flex items-start gap-3">
                <AlignLeft className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
                <div className="flex-1 space-y-2 rounded-xl bg-muted/40 p-3">
                  {detailTimeoutOrError ? (
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>상세·동기화 정보를 불러오지 못했습니다</span>
                      <button
                        type="button"
                        onClick={handleRetryDetailLoad}
                        disabled={isRetryingDetail}
                        className="px-2.5 py-1 rounded-md bg-primary text-primary-foreground text-[11px] font-semibold shrink-0 disabled:opacity-50"
                      >
                        {isRetryingDetail ? '불러오는 중...' : '다시 시도'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="h-3.5 w-3/4 rounded bg-muted animate-pulse" />
                      <div className="h-3.5 w-1/2 rounded bg-muted animate-pulse" />
                    </>
                  )}
                </div>
              </div>
            ) : (
              event.memo && (
                <div className="flex items-start gap-3">
                  <AlignLeft className="w-5 h-5 text-muted-foreground shrink-0 mt-0.5" />
                  <div className="flex-1 bg-background rounded-xl p-3">
                    <p className="text-[14px] text-foreground whitespace-pre-wrap leading-relaxed break-words">
                      {event.memo}
                    </p>
                  </div>
                </div>
              )
            )}

            {/* Sync Status (2줄 컴팩트 진단) */}
            {isNativeActivity && (
              <div className="pt-1">
                {event.type === 'TASK' ? (
                  <p className="text-xs text-muted-foreground px-1">
                    할 일(TASK)은 외부 캘린더에 동기화되지 않습니다.
                  </p>
                ) : isSummaryLoading || isLinksLoading ? (
                  <div className="space-y-2 rounded-xl border border-border/50 p-3">
                    <div className="h-4 w-2/3 rounded bg-muted animate-pulse" />
                    <div className="h-3 w-1/2 rounded bg-muted animate-pulse" />
                  </div>
                ) : syncLinks.length === 0 ? (
                  <p className="text-xs text-muted-foreground px-1">
                    연동된 외부 캘린더가 없습니다.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {syncLinks.slice(0, 2).map((link) => {
                      const isRowSyncing = Boolean(syncingConnIds[link.connectionId])
                      const badge = linkStateBadge(link, isRowSyncing)
                      return (
                        <div
                          key={link.connectionId}
                          className="rounded-xl border border-border/70 bg-muted/25 px-3 py-2 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <ProviderMiniBadge provider={link.provider} />
                              <span className="text-xs font-semibold text-foreground truncate">
                                {link.calendarName}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 text-[10px] font-bold rounded border shrink-0 ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleSingleResend(link.connectionId, link.provider)}
                                disabled={isRowSyncing || link.readOnly || link.connectionStatus === 'needs_reauth'}
                                title="이 캘린더로 다시 보내기"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md bg-background hover:bg-muted border border-border/70 text-foreground transition-colors disabled:opacity-45"
                              >
                                <RefreshCw className={`w-3 h-3 ${isRowSyncing ? 'animate-spin' : ''}`} />
                                재전송
                              </button>

                              {link.syncState !== 'unlinked' && (
                                <Popover>
                                  <PopoverTrigger
                                    render={
                                      <button
                                        type="button"
                                        className="p-1 rounded-md hover:bg-muted text-muted-foreground"
                                        aria-label="연동 메뉴"
                                      >
                                        <MoreVertical className="w-3.5 h-3.5" />
                                      </button>
                                    }
                                  />
                                  <PopoverContent align="end" className="w-44 p-1 z-[110]">
                                    <button
                                      type="button"
                                      onClick={() => void handleToggleDetach(link)}
                                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium rounded-md hover:bg-muted text-left"
                                    >
                                      {link.syncState === 'detached' ? (
                                        <>
                                          <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                                          다시 연결하기
                                        </>
                                      ) : (
                                        <>
                                          <Unlink className="w-3.5 h-3.5 text-rose-600" />
                                          이 일정만 연동 끊기
                                        </>
                                      )}
                                    </button>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-muted-foreground pl-5">
                            <span className="truncate">
                              {link.lastError
                                ? link.lastError
                                : link.lastSyncedAt
                                  ? `마지막 동기화: ${format(new Date(link.lastSyncedAt), 'M/d HH:mm')}`
                                  : '아직 동기화 기록 없음'}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Footer (고정) */}
          {isAcademic ? (
            <div className="flex flex-col gap-2 px-5 py-4 border-t border-border/50 bg-slate-50/50 shrink-0">
              <div className="text-[11px] font-bold text-muted-foreground flex items-center gap-1.5 px-1">
                <span className="text-teal-500">🎓</span>
                학사일정 시트에서 가져온 항목입니다. 수정/삭제는 데이터 관리에서 하세요.
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  onClick={() => {
                    closeEventDetail()
                    setViewMode('academic_data')
                  }}
                  className="px-4 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 shadow-sm rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Pencil className="w-4 h-4" />
                  데이터 관리로 이동
                </button>
              </div>
            </div>
          ) : isNativeActivity ? (
            <div className="flex flex-col gap-3 px-5 py-4 border-t border-border/50 bg-slate-50/50 shrink-0">
              <div className="text-[11px] font-bold text-muted-foreground flex items-center gap-1.5 px-1">
                <span className="text-amber-500">💡</span>
                세부 입력 폼과 데드라인 등은 아젠다에서 직접 조정해주세요!
              </div>
              <div className="flex items-center justify-between">
                <button
                  onClick={handleSendToAgenda}
                  className="px-3.5 py-2 text-sm font-semibold text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors flex items-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  아젠다로 보내기
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={handleDelete}
                    className="px-3.5 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 rounded-lg transition-colors flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    삭제
                  </button>
                  <button
                    onClick={handleEdit}
                    disabled={isSummaryLoading}
                    title={isSummaryLoading ? '상세 정보를 불러오는 중입니다' : '일정 편집'}
                    className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 shadow-sm rounded-lg transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Pencil className="w-4 h-4" />
                    {isSummaryLoading ? '불러오는 중' : '편집'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 border-t border-border/50 bg-muted/30 px-5 py-4 shrink-0">
              <button
                onClick={() => {
                  closeEventDetail()
                  setViewMode(eventSource === 'agenda' ? 'archive_agenda' : 'anniversary')
                }}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
              >
                {eventSource === 'agenda' ? '아젠다에서 관리' : '기념일에서 관리'}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
