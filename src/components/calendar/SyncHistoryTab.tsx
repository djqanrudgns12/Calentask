'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import {
  getSyncedActivitiesTreeAction,
  getCleanedSyncTimelineAction,
  cleanupSyncHistoryAction,
} from '@/app/actions/calendar'
import {
  bulkLinkActionV2,
  getSyncHistoryV2Action,
} from '@/app/actions/syncIntegrations'
import { cn } from '@/lib/utils'
import {
  ConfirmAlertDialog,
  EmptyState,
  MacIcon,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UI_GLYPH_MAP,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { createClient } from '@/lib/supabase/client'
import type { LinkSyncState, ProviderId } from '@/lib/sync/types'

interface LinkActivityItem {
  key: string // `${connectionId}:${id}`
  connectionId: string
  provider: ProviderId
  id: string
  title: string
  startTime: string
  remoteEventId: string | null
  syncState: LinkSyncState | 'unlinked'
  readOnly: boolean
  lastError: string | null
}

interface CategoryNode {
  categoryName: string
  activities: LinkActivityItem[]
}

interface CalendarGroupNode {
  connectionId: string
  provider: ProviderId
  calendarName: string
  calendarColor: string
  categories: Record<string, CategoryNode>
}

interface TimelineLog {
  id: string
  syncedAt: string
  icon: string
  type: string
  provider?: ProviderId
  title: string
  message: string
  isError: boolean
  rawAction: string
}

function resolveTimelineIcon(raw?: string): UiGlyphKey {
  if (raw && raw in UI_GLYPH_MAP) {
    return raw as UiGlyphKey
  }
  return 'refresh'
}

function stateBadgeMeta(
  state: LinkSyncState | 'unlinked',
  readOnly: boolean,
): { label: string; variant: 'neutral' | 'success' | 'warning' | 'danger' } {
  if (readOnly) {
    return { label: 'READ ONLY', variant: 'neutral' }
  }
  switch (state) {
    case 'synced':
      return { label: 'SYNCED', variant: 'success' }
    case 'pending':
      return { label: 'PENDING', variant: 'warning' }
    case 'error':
      return { label: 'ERROR', variant: 'danger' }
    case 'conflict':
      return { label: 'CONFLICT', variant: 'warning' }
    case 'detached':
      return { label: 'DETACHED', variant: 'neutral' }
    case 'remote_deleted':
      return { label: 'DELETED', variant: 'danger' }
    default:
      return { label: 'UNLINKED', variant: 'neutral' }
  }
}

function rawLogToTimeline(log: Record<string, unknown>): TimelineLog {
  const action = String(log.action || 'UPDATED')
  const titleText = String(log.activity_title || '동기화 이벤트')
  const isError = action === 'ERROR' || log.status === 'FAILED'
  let icon: UiGlyphKey = 'refresh'
  let title = titleText
  let message = String(log.error_message || '')

  if (action === 'BATCH_SYNC') {
    icon = 'sparkles'
    title = '일괄 동기화 완료'
    if (!message) message = titleText
  } else if (action === 'CREATED') {
    icon = 'plus'
    title = `새로운 연동: ${titleText}`
  } else if (action === 'DELETED') {
    icon = 'trash'
    title = `연동 해제: ${titleText}`
  } else if (isError) {
    icon = 'alert'
    title = `연동 실패: ${titleText}`
  }

  return {
    id: String(log.id),
    syncedAt: String(log.synced_at || new Date().toISOString()),
    icon,
    type: action,
    provider: (log.provider as ProviderId | undefined) || 'google',
    title,
    message,
    isError,
    rawAction: action,
  }
}

export interface SyncHistoryTabProps {
  initialProvider?: 'ALL' | ProviderId
  initialLinkFilter?: 'all' | 'synced' | 'attention' | 'pending' | 'detached'
}

export function SyncHistoryTab({
  initialProvider = 'ALL',
  initialLinkFilter = 'all',
}: SyncHistoryTabProps = {}) {
  const [tree, setTree] = useState<Record<string, CalendarGroupNode>>({})
  const [timeline, setTimeline] = useState<TimelineLog[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [providerFilter, setProviderFilter] = useState<'ALL' | ProviderId>(initialProvider)
  const [linkFilter, setLinkFilter] = useState<
    'all' | 'synced' | 'attention' | 'pending' | 'detached'
  >(initialLinkFilter)
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileTab, setMobileTab] = useState<'tree' | 'timeline'>('tree')

  const [expandedCals, setExpandedCals] = useState<Set<string>>(new Set())
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set())
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [isProcessing, setIsProcessing] = useState(false)

  const [confirmState, setConfirmState] = useState<{
    title: string
    desc: string
    confirmLabel?: string
    onConfirm: () => Promise<void>
  } | null>(null)

  const [selectedItem, setSelectedItem] = useState<{
    activity: LinkActivityItem
    calName: string
    catName: string
  } | null>(null)

  const fetchData = useCallback(async () => {
    setRefreshing(true)
    try {
      const v2Res = await getSyncHistoryV2Action({
        provider: providerFilter,
        linkState: linkFilter,
      })

      if (v2Res.isV2 && v2Res.tree) {
        const nextTree = v2Res.tree as Record<string, CalendarGroupNode>
        setTree(nextTree)
        setTimeline(
          (v2Res.history || []).map((row) =>
            rawLogToTimeline(row as Record<string, unknown>),
          ),
        )
        const cals = Object.keys(nextTree)
        if (cals.length > 0) {
          setExpandedCals((prev) => (prev.size > 0 ? prev : new Set([cals[0]])))
          const cats = Object.keys(nextTree[cals[0]].categories)
          if (cats.length > 0) {
            setExpandedCats((prev) =>
              prev.size > 0 ? prev : new Set([`${cals[0]}_${cats[0]}`]),
            )
          }
        }
      } else {
        // Legacy v1 폴백
        const [treeData, timelineData] = await Promise.all([
          getSyncedActivitiesTreeAction(),
          getCleanedSyncTimelineAction(),
        ])
        type LegacyTreeAct = {
          id: string
          title: string
          startTime: string
          googleEventId?: string | null
        }
        type LegacyTreeCategory = { categoryName: string; activities?: LegacyTreeAct[] }
        type LegacyTreeCalendar = {
          calendarName: string
          categories: Record<string, LegacyTreeCategory>
        }

        const normalized: Record<string, CalendarGroupNode> = {}
        for (const [calId, calGroup] of Object.entries(
          treeData as Record<string, LegacyTreeCalendar>,
        )) {
          const cats: Record<string, CategoryNode> = {}
          for (const [catId, catGroup] of Object.entries(calGroup.categories)) {
            cats[catId] = {
              categoryName: catGroup.categoryName,
              activities: (catGroup.activities || []).map((a) => ({
                key: `legacy-google:${a.id}`,
                connectionId: 'legacy-google',
                provider: 'google' as ProviderId,
                id: a.id,
                title: a.title,
                startTime: a.startTime,
                remoteEventId: a.googleEventId || null,
                syncState: a.googleEventId ? ('synced' as LinkSyncState) : 'unlinked',
                readOnly: false,
                lastError: null,
              })),
            }
          }
          normalized[calId] = {
            connectionId: 'legacy-google',
            provider: 'google',
            calendarName: calGroup.calendarName,
            calendarColor: '#3b74d4',
            categories: cats,
          }
        }
        setTree(normalized)
        setTimeline(timelineData as TimelineLog[])
        const cals = Object.keys(normalized)
        if (cals.length > 0) {
          setExpandedCals((prev) => (prev.size > 0 ? prev : new Set([cals[0]])))
          const cats = Object.keys(normalized[cals[0]].categories)
          if (cats.length > 0) {
            setExpandedCats((prev) =>
              prev.size > 0 ? prev : new Set([`${cals[0]}_${cats[0]}`]),
            )
          }
        }
      }
    } catch (error) {
      console.error('Failed to fetch history data:', error)
      toast.error('동기화 이력을 불러오지 못했습니다.')
    } finally {
      setNowMs(Date.now())
      setRefreshing(false)
    }
  }, [providerFilter, linkFilter])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchData()
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchData])

  // `sync_history` 500ms 디바운스 구독
  useEffect(() => {
    const supabase = createClient()
    let timer: ReturnType<typeof setTimeout> | null = null
    const channel = supabase
      .channel('sync_history_stream')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_history' }, () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => {
          void fetchData()
        }, 500)
      })
      .subscribe()

    return () => {
      if (timer) clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
  }, [fetchData])

  const selectedItems = useMemo(() => {
    return Array.from(selectedKeys).map((k) => {
      const idx = k.indexOf(':')
      return {
        connectionId: k.slice(0, idx),
        activityId: k.slice(idx + 1),
      }
    })
  }, [selectedKeys])

  const handleToggleCal = (calId: string) => {
    setExpandedCals((prev) => {
      const next = new Set(prev)
      if (next.has(calId)) next.delete(calId)
      else next.add(calId)
      return next
    })
  }

  const handleToggleCat = (key: string) => {
    setExpandedCats((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const toggleSelection = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const runBulkAction = async (action: 'resend' | 'detach' | 'delete_remote') => {
    if (selectedItems.length === 0 || isProcessing) return
    setIsProcessing(true)
    try {
      const res = await bulkLinkActionV2(selectedItems, action)
      if ((action === 'delete_remote' || action === 'resend') && res.skippedReadOnly > 0) {
        toast.info(
          action === 'resend'
            ? `읽기 전용 일정 ${res.skippedReadOnly}건은 재전송에서 제외되었습니다.`
            : `읽기 전용 일정 ${res.skippedReadOnly}건은 원격 삭제에서 제외되었습니다.`,
        )
      }
      toast.success(
        action === 'resend'
          ? `${res.processed}건을 재전송했습니다.`
          : action === 'detach'
            ? `${res.processed}건의 연동을 해제했습니다.`
            : `${res.processed}건을 외부 캘린더에서 삭제했습니다.`,
      )
      setSelectedKeys(new Set())
      await fetchData()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '일괄 작업에 실패했습니다.')
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCleanupTimeline = () => {
    setConfirmState({
      title: '오래된 로그 정리',
      desc: '6개월 이상 경과한 로깅 기록을 모두 정리하시겠습니까? 실제 동기화된 일정에는 영향을 주지 않습니다.',
      confirmLabel: '정리하기',
      onConfirm: async () => {
        setIsProcessing(true)
        try {
          await cleanupSyncHistoryAction()
          toast.success('오래된 동기화 로그를 정리했습니다.')
          await fetchData()
        } catch {
          toast.error('로그 정리에 실패했습니다.')
        } finally {
          setIsProcessing(false)
        }
      },
    })
  }

  const filteredTree = useMemo(() => {
    if (!searchQuery.trim()) return tree
    const query = searchQuery.toLowerCase()
    const result: Record<string, CalendarGroupNode> = {}
    for (const [calId, calGroup] of Object.entries(tree)) {
      const filteredCats: Record<string, CategoryNode> = {}
      let hasMatch = false
      for (const [catId, catGroup] of Object.entries(calGroup.categories)) {
        const matchedActs = catGroup.activities.filter((a) =>
          a.title.toLowerCase().includes(query),
        )
        const catMatch = catGroup.categoryName.toLowerCase().includes(query)
        if (matchedActs.length > 0 || catMatch) {
          filteredCats[catId] = {
            ...catGroup,
            activities: catMatch ? catGroup.activities : matchedActs,
          }
          hasMatch = true
        }
      }
      if (hasMatch) {
        result[calId] = { ...calGroup, categories: filteredCats }
      }
    }
    return result
  }, [tree, searchQuery])

  const totalSynced = Object.values(tree).reduce(
    (acc, cal) =>
      acc + Object.values(cal.categories).reduce((s, c) => s + c.activities.length, 0),
    0,
  )
  const thisWeekLogs = timeline.filter(
    (t) => Date.parse(t.syncedAt) > nowMs - 7 * 24 * 60 * 60 * 1000,
  ).length
  const errorLogs = timeline.filter((t) => t.isError).length

  const groupedTimeline = useMemo(() => {
    const groups: Record<string, TimelineLog[]> = {}
    const todayStr = new Date(nowMs).toDateString()
    const yesterdayStr = new Date(nowMs - 86400000).toDateString()
    for (const log of timeline) {
      const d = new Date(log.syncedAt)
      const isToday = todayStr === d.toDateString()
      const isYesterday = yesterdayStr === d.toDateString()
      let dateKey = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`
      if (isToday) dateKey = '오늘'
      else if (isYesterday) dateKey = '어제'
      if (!groups[dateKey]) groups[dateKey] = []
      groups[dateKey].push(log)
    }
    return groups
  }, [timeline, nowMs])

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full bg-[var(--ct-bg-canvas)] relative overflow-hidden">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center px-4 py-3 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] shrink-0 gap-3">
        <div className="min-w-0">
          <h2 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] flex items-center gap-2">
            <UiIcon name="sync" size={15} className="text-[var(--ct-accent)]" />
            <span className="truncate">외부 연동 히스토리 센터</span>
          </h2>
          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
            <Badge variant="success" className="whitespace-nowrap shrink-0">링크 {totalSynced}건</Badge>
            <Badge variant="accent" className="whitespace-nowrap shrink-0">금주 기록 {thisWeekLogs}건</Badge>
            {errorLogs > 0 && (
              <Badge variant="danger" className="whitespace-nowrap shrink-0">오류 {errorLogs}건</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-end md:self-auto">
          <Tabs
            value={providerFilter}
            onValueChange={(v) => {
              if (v === 'ALL' || v === 'google' || v === 'naver_caldav') {
                setProviderFilter(v)
              }
            }}
          >
            <TabsList variant="segmented">
              <TabsTrigger value="ALL" className="whitespace-nowrap shrink-0">
                전체
              </TabsTrigger>
              <TabsTrigger value="google" className="whitespace-nowrap shrink-0">
                Google
              </TabsTrigger>
              <TabsTrigger value="naver_caldav" className="whitespace-nowrap shrink-0">
                Naver
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchData()}
            disabled={refreshing}
            className="whitespace-nowrap shrink-0"
          >
            <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />
            <span className="hidden md:inline">새로고침</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={handleCleanupTimeline}
            disabled={isProcessing}
            className="whitespace-nowrap shrink-0"
          >
            <UiIcon name="trash" size={13} />
            <span className="hidden md:inline">로그 정리</span>
          </Button>
        </div>
      </div>

      {/* Mobile Tab Toggle */}
      <div className="md:hidden flex p-2 bg-[var(--ct-bg-well)] border-b border-[var(--ct-border-hairline)] shrink-0">
        <Tabs
          value={mobileTab}
          onValueChange={(v) => {
            if (v === 'tree' || v === 'timeline') setMobileTab(v)
          }}
          className="w-full"
        >
          <TabsList variant="segmented" className="grid w-full grid-cols-2">
            <TabsTrigger value="tree" className="whitespace-nowrap shrink-0">
              <UiIcon name="folder" size={13} />
              연동된 일정
            </TabsTrigger>
            <TabsTrigger value="timeline" className="whitespace-nowrap shrink-0">
              <UiIcon name="clock" size={13} />
              라이브 타임라인
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* 2-Column Main Content */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Left Panel: Sync Tree */}
        <div
          className={cn(
            'w-full md:w-[58%] flex flex-col min-h-0 border-r border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]',
            mobileTab === 'tree' ? 'flex' : 'hidden md:flex',
          )}
        >
          <div className="p-3 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] shrink-0 space-y-2">
            <div className="relative">
              <UiIcon
                name="search"
                size={14}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="일정 이름 또는 카테고리 검색…"
                className="pl-8"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  ['all', '전체'],
                  ['synced', '정상'],
                  ['attention', '오류·충돌'],
                  ['pending', '대기'],
                  ['detached', '분리됨'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLinkFilter(val)}
                  className={cn(
                    'rounded-[var(--ct-radius-pill)] border px-2.5 py-0.5 text-ct-control-sm font-semibold transition-colors whitespace-nowrap shrink-0',
                    linkFilter === val
                      ? 'border-transparent bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)]'
                      : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 pb-28 md:pb-16">
            {Object.keys(filteredTree).length === 0 ? (
              <EmptyState
                compact
                icon="folder"
                title="조건에 맞는 연동 일정이 없습니다"
                description="필터 조건을 바꾸거나 검색어를 지워 보세요."
              />
            ) : (
              Object.entries(filteredTree).map(([calId, calGroup]) => {
                const isCalExpanded = expandedCals.has(calId)
                const calActCount = Object.values(calGroup.categories).reduce(
                  (sum, c) => sum + c.activities.length,
                  0,
                )

                return (
                  <SurfacePanel key={calId} className="overflow-hidden">
                    <button
                      type="button"
                      className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-[var(--ct-bg-hover)] transition-colors gap-2"
                      onClick={() => handleToggleCal(calId)}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <UiIcon
                          name="chevronRight"
                          size={14}
                          className={cn(
                            'text-[var(--ct-text-muted)] transition-transform duration-150 shrink-0',
                            isCalExpanded && 'rotate-90',
                          )}
                        />
                        <MacIcon
                          kind={calGroup.provider === 'naver_caldav' ? 'naver' : 'google'}
                          size={20}
                          alt={calGroup.provider}
                        />
                        <h4 className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)]">
                          {calGroup.calendarName}
                        </h4>
                      </div>
                      <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                        {calActCount}건
                      </Badge>
                    </button>

                    <AnimatePresence>
                      {isCalExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]"
                        >
                          <div className="p-2 space-y-1.5">
                            {Object.entries(calGroup.categories).map(([catId, catGroup]) => {
                              const catKey = `${calId}_${catId}`
                              const isCatExpanded = expandedCats.has(catKey)
                              return (
                                <SurfacePanel key={catKey} className="overflow-hidden">
                                  <button
                                    type="button"
                                    className="w-full flex items-center justify-between px-2.5 py-2 text-left hover:bg-[var(--ct-bg-hover)] transition-colors gap-2"
                                    onClick={() => handleToggleCat(catKey)}
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                      <UiIcon
                                        name="chevronRight"
                                        size={13}
                                        className={cn(
                                          'text-[var(--ct-text-muted)] transition-transform duration-150 shrink-0',
                                          isCatExpanded && 'rotate-90',
                                        )}
                                      />
                                      <UiIcon
                                        name="folder"
                                        size={13}
                                        className="text-[var(--ct-success)] shrink-0"
                                      />
                                      <h5 className="min-w-0 truncate text-ct-control font-semibold text-[var(--ct-text-primary)]">
                                        {catGroup.categoryName}
                                      </h5>
                                    </div>
                                    <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                                      {catGroup.activities.length}건
                                    </span>
                                  </button>

                                  {isCatExpanded && (
                                    <div className="border-t border-[var(--ct-border-hairline)] p-1.5 space-y-1">
                                      {catGroup.activities.map((act) => {
                                        const badge = stateBadgeMeta(act.syncState, act.readOnly)
                                        const isChecked = selectedKeys.has(act.key)
                                        return (
                                          <div
                                            key={act.key}
                                            className={cn(
                                              'flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--ct-radius-control)] border transition-colors cursor-pointer',
                                              isChecked
                                                ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                                                : 'border-transparent hover:bg-[var(--ct-bg-hover)]',
                                            )}
                                            onClick={() =>
                                              setSelectedItem({
                                                activity: act,
                                                calName: calGroup.calendarName,
                                                catName: catGroup.categoryName,
                                              })
                                            }
                                          >
                                            <div
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                toggleSelection(act.key)
                                              }}
                                              className="p-1 -m-1 shrink-0"
                                            >
                                              <Checkbox checked={isChecked} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate flex items-center gap-1 min-w-0">
                                                {act.readOnly && (
                                                  <UiIcon
                                                    name="lock"
                                                    size={12}
                                                    className="text-[var(--ct-text-muted)] shrink-0"
                                                  />
                                                )}
                                                <span className="truncate">{act.title}</span>
                                              </p>
                                              <div className="flex items-center gap-1 mt-0.5 text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                                                <UiIcon name="clock" size={12} />
                                                <span>
                                                  {new Date(act.startTime).toLocaleString('ko-KR', {
                                                    month: 'numeric',
                                                    day: 'numeric',
                                                    hour: 'numeric',
                                                    minute: 'numeric',
                                                  })}
                                                </span>
                                              </div>
                                            </div>
                                            <Badge
                                              variant={badge.variant}
                                              className="whitespace-nowrap shrink-0"
                                            >
                                              {badge.label}
                                            </Badge>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}
                                </SurfacePanel>
                              )
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </SurfacePanel>
                )
              })
            )}
          </div>
        </div>

        {/* Right Panel: Live Timeline */}
        <div
          className={cn(
            'w-full md:w-[42%] flex flex-col min-h-0 bg-[var(--ct-bg-well)]',
            mobileTab === 'timeline' ? 'flex' : 'hidden md:flex',
          )}
        >
          <PanelHeader
            icon="clock"
            title="라이브 타임라인"
            meta={`${timeline.length}건`}
            className="bg-[var(--ct-bg-canvas)]"
          />

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 pb-24 md:pb-6">
            {Object.keys(groupedTimeline).length === 0 ? (
              <EmptyState
                compact
                icon="clock"
                title="최근 동기화 기록이 없습니다"
                description="연동 작업이 실행되면 이곳에 시간순으로 기록됩니다."
              />
            ) : (
              Object.entries(groupedTimeline).map(([date, logs]) => (
                <div key={date} className="space-y-1.5">
                  <h4 className="text-ct-control-sm font-semibold text-[var(--ct-text-muted)] px-1 ct-tnum">
                    {date}
                  </h4>
                  <div className="space-y-1.5">
                    {logs.map((log) => (
                      <SurfacePanel
                        key={log.id}
                        className={cn(
                          'flex gap-2.5 p-2.5',
                          log.isError && 'border-[var(--ct-danger)]/30 bg-[var(--ct-danger-soft)]',
                        )}
                      >
                        <div className="size-7 rounded-full border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] flex items-center justify-center shrink-0 text-[var(--ct-text-secondary)]">
                          <UiIcon
                            name={resolveTimelineIcon(log.icon)}
                            size={13}
                            className={log.isError ? 'text-[var(--ct-danger)]' : undefined}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MacIcon
                              kind={log.provider === 'naver_caldav' ? 'naver' : 'google'}
                              size={16}
                              alt={log.provider || 'google'}
                            />
                            <h5
                              className={cn(
                                'text-ct-body font-semibold min-w-0 truncate',
                                log.isError
                                  ? 'text-[var(--ct-danger)]'
                                  : 'text-[var(--ct-text-primary)]',
                              )}
                            >
                              {log.title}
                            </h5>
                          </div>
                          {log.message && (
                            <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5 line-clamp-2 break-words">
                              {log.message}
                            </p>
                          )}
                          <p className="text-ct-meta text-[var(--ct-text-muted)] font-medium mt-1 ct-tnum">
                            {new Date(log.syncedAt).toLocaleTimeString('ko-KR', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </p>
                        </div>
                      </SurfacePanel>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Floating Bulk Action Bar */}
        <AnimatePresence>
          {selectedKeys.size > 0 && (
            <motion.div
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              className="absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] sm:w-auto sm:max-w-none md:min-w-[320px]"
            >
              <div className="ct-modal-surface rounded-[var(--ct-radius-panel)] p-2.5 flex flex-col md:flex-row items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 px-1 w-full md:w-auto justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="accent" className="ct-tnum whitespace-nowrap shrink-0">
                      {selectedKeys.size}건
                    </Badge>
                    <span className="text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                      선택됨
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setSelectedKeys(new Set())}
                    aria-label="선택 해제"
                  >
                    <UiIcon name="close" size={14} />
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 w-full md:w-auto flex-wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    disabled={isProcessing}
                    onClick={() => void runBulkAction('resend')}
                    className="flex-1 md:flex-none whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="upload" size={13} />
                    다시 보내기
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isProcessing}
                    onClick={() =>
                      setConfirmState({
                        title: '연동만 해제',
                        desc: `선택한 ${selectedKeys.size}건의 외부 캘린더 연동을 해제합니다. 외부 캘린더와 Calentask 일정 자체는 유지됩니다.`,
                        confirmLabel: '연동 해제',
                        onConfirm: () => runBulkAction('detach'),
                      })
                    }
                    className="flex-1 md:flex-none whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="close" size={13} />
                    연동 해제
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isProcessing}
                    onClick={() =>
                      setConfirmState({
                        title: '외부 캘린더에서 삭제',
                        desc: `선택한 ${selectedKeys.size}건의 일정을 외부 캘린더(Google/Naver)에서 삭제합니다. 읽기 전용 일정은 자동 제외됩니다.`,
                        confirmLabel: '원격 삭제',
                        onConfirm: () => runBulkAction('delete_remote'),
                      })
                    }
                    className="flex-1 md:flex-none whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="trash" size={13} />
                    원격 삭제
                  </Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Detail Drawer */}
        <AnimatePresence>
          {selectedItem && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm z-40"
                onClick={() => setSelectedItem(null)}
              />
              <motion.div
                initial={{ opacity: 0, x: 32 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 32 }}
                className="fixed top-0 right-0 w-full md:w-[400px] h-full bg-[var(--ct-bg-elevated)] shadow-[var(--ct-shadow-modal)] z-50 flex flex-col border-l border-[var(--ct-border-strong)] overflow-hidden"
              >
                <PanelHeader
                  icon="fileText"
                  title="일정 상세 연동 정보"
                  actions={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setSelectedItem(null)}
                      aria-label="상세 창 닫기"
                    >
                      <UiIcon name="close" size={15} />
                    </Button>
                  }
                />

                <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
                  <SurfaceWell className="p-3.5 space-y-2">
                    <h2 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] break-words">
                      {selectedItem.activity.title}
                    </h2>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge
                        variant={
                          stateBadgeMeta(
                            selectedItem.activity.syncState,
                            selectedItem.activity.readOnly,
                          ).variant
                        }
                      >
                        {
                          stateBadgeMeta(
                            selectedItem.activity.syncState,
                            selectedItem.activity.readOnly,
                          ).label
                        }
                      </Badge>
                      <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                        {selectedItem.activity.provider === 'naver_caldav'
                          ? 'Naver CalDAV'
                          : 'Google Calendar'}
                      </span>
                    </div>
                    {selectedItem.activity.lastError && (
                      <p
                        className={cn(
                          'text-ct-meta p-2.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)]',
                          selectedItem.activity.readOnly
                            ? 'text-[var(--ct-text-secondary)] bg-[var(--ct-bg-well)]'
                            : 'text-[var(--ct-danger)] bg-[var(--ct-danger-soft)]',
                        )}
                      >
                        {selectedItem.activity.lastError}
                      </p>
                    )}
                  </SurfaceWell>

                  <SurfacePanel className="p-3.5 space-y-2.5 text-ct-body">
                    <div className="flex items-center gap-2 min-w-0">
                      <UiIcon name="calendar" size={14} className="text-[var(--ct-accent)]" />
                      <span className="font-semibold text-[var(--ct-text-primary)] truncate">
                        {selectedItem.calName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <UiIcon name="folder" size={14} className="text-[var(--ct-success)]" />
                      <span className="font-medium text-[var(--ct-text-secondary)] truncate">
                        {selectedItem.catName}
                      </span>
                    </div>
                    {selectedItem.activity.remoteEventId && (
                      <div className="pt-2 border-t border-[var(--ct-border-hairline)] flex items-center justify-between gap-2 text-ct-meta">
                        <span className="text-[var(--ct-text-muted)] font-medium shrink-0">
                          Remote ID
                        </span>
                        <span className="font-mono text-[var(--ct-text-secondary)] truncate max-w-[200px]">
                          {selectedItem.activity.remoteEventId}
                        </span>
                      </div>
                    )}
                  </SurfacePanel>

                  <div className="space-y-2">
                    <Button
                      type="button"
                      className="w-full whitespace-nowrap shrink-0"
                      disabled={isProcessing || selectedItem.activity.readOnly}
                      title={
                        selectedItem.activity.readOnly
                          ? '읽기 전용 일정은 외부 캘린더로 보낼 수 없습니다.'
                          : undefined
                      }
                      onClick={async () => {
                        setIsProcessing(true)
                        try {
                          await bulkLinkActionV2(
                            [
                              {
                                connectionId: selectedItem.activity.connectionId,
                                activityId: selectedItem.activity.id,
                              },
                            ],
                            'resend',
                          )
                          toast.success('이 일정을 다시 보냈습니다.')
                          await fetchData()
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : '다시 보내기에 실패했습니다.')
                        } finally {
                          setIsProcessing(false)
                        }
                      }}
                    >
                      <UiIcon name="refresh" size={14} />
                      다시 보내기
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isProcessing}
                        className="whitespace-nowrap shrink-0"
                        onClick={async () => {
                          setIsProcessing(true)
                          try {
                            await bulkLinkActionV2(
                              [
                                {
                                  connectionId: selectedItem.activity.connectionId,
                                  activityId: selectedItem.activity.id,
                                },
                              ],
                              'detach',
                            )
                            toast.success('연동만 해제했습니다.')
                            setSelectedItem(null)
                            await fetchData()
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : '연동 해제에 실패했습니다.')
                          } finally {
                            setIsProcessing(false)
                          }
                        }}
                      >
                        <UiIcon name="close" size={14} />
                        연동 해제
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={isProcessing || selectedItem.activity.readOnly}
                        className="whitespace-nowrap shrink-0"
                        onClick={() => {
                          setConfirmState({
                            title: '외부 캘린더에서 삭제',
                            desc: '이 일정을 연결된 외부 캘린더에서 삭제할까요? Calentask 일정은 남습니다.',
                            confirmLabel: '원격 삭제',
                            onConfirm: async () => {
                              setIsProcessing(true)
                              try {
                                await bulkLinkActionV2(
                                  [
                                    {
                                      connectionId: selectedItem.activity.connectionId,
                                      activityId: selectedItem.activity.id,
                                    },
                                  ],
                                  'delete_remote',
                                )
                                toast.success('외부 캘린더에서 삭제했습니다.')
                                setSelectedItem(null)
                                await fetchData()
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : '원격 삭제에 실패했습니다.')
                              } finally {
                                setIsProcessing(false)
                              }
                            },
                          })
                        }}
                      >
                        <UiIcon name="trash" size={14} />
                        원격 삭제
                      </Button>
                    </div>
                  </div>

                  <SurfaceWell className="p-3 text-ct-meta text-[var(--ct-text-muted)] flex items-start gap-2">
                    <UiIcon name="alert" size={14} className="shrink-0 mt-0.5" />
                    <span>
                      위 작업은 Calentask 내부 일정 데이터 자체를 삭제하지 않으며 연동 상태만
                      조정합니다.
                    </span>
                  </SurfaceWell>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* 확인 Dialog */}
      <ConfirmAlertDialog
        open={Boolean(confirmState)}
        onOpenChange={(open) => {
          if (!open) setConfirmState(null)
        }}
        title={confirmState?.title || ''}
        description={confirmState?.desc}
        confirmLabel={confirmState?.confirmLabel || '확인'}
        destructive
        onConfirm={async () => {
          if (!confirmState) return
          const fn = confirmState.onConfirm
          setConfirmState(null)
          await fn()
        }}
      />
    </div>
  )
}
