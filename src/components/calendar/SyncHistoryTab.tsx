'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'
import {
  RefreshCw,
  Trash2,
  Calendar as CalendarIcon,
  Clock,
  ChevronRight,
  FolderTree,
  X,
  Search,
  Link2Off,
  AlertCircle,
  Lock,
  Send,
} from 'lucide-react'
import {
  getSyncedActivitiesTreeAction,
  getCleanedSyncTimelineAction,
  cleanupSyncHistoryAction,
} from '@/app/actions/calendar'
import {
  bulkLinkActionV2,
  getSyncHistoryV2Action,
} from '@/app/actions/syncIntegrations'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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

function stateBadgeMeta(state: LinkSyncState | 'unlinked', readOnly: boolean) {
  if (readOnly) {
    return { label: 'READ ONLY', cls: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-500' }
  }
  switch (state) {
    case 'synced':
      return { label: 'SYNCED', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' }
    case 'pending':
      return { label: 'PENDING', cls: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' }
    case 'error':
      return { label: 'ERROR', cls: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500' }
    case 'conflict':
      return { label: 'CONFLICT', cls: 'bg-orange-50 text-orange-700 border-orange-200', dot: 'bg-orange-500' }
    case 'detached':
      return { label: 'DETACHED', cls: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' }
    case 'remote_deleted':
      return { label: 'DELETED', cls: 'bg-rose-50 text-rose-600 border-rose-200', dot: 'bg-rose-400' }
    default:
      return { label: 'UNLINKED', cls: 'bg-slate-50 text-slate-500 border-slate-200', dot: 'bg-slate-400' }
  }
}

function rawLogToTimeline(log: Record<string, unknown>): TimelineLog {
  const action = String(log.action || 'UPDATED')
  const titleText = String(log.activity_title || '동기화 이벤트')
  const isError = action === 'ERROR' || log.status === 'FAILED'
  let icon = '🔄'
  let title = titleText
  let message = String(log.error_message || '')

  if (action === 'BATCH_SYNC') {
    icon = '✨'
    title = '일괄 동기화 완료'
    if (!message) message = titleText
  } else if (action === 'CREATED') {
    icon = '➕'
    title = `새로운 연동: ${titleText}`
  } else if (action === 'DELETED') {
    icon = '🗑️'
    title = `연동 해제: ${titleText}`
  } else if (isError) {
    icon = '❌'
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

export function SyncHistoryTab() {
  const [tree, setTree] = useState<Record<string, CalendarGroupNode>>({})
  const [timeline, setTimeline] = useState<TimelineLog[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const [providerFilter, setProviderFilter] = useState<'ALL' | ProviderId>('ALL')
  const [linkFilter, setLinkFilter] = useState<'all' | 'synced' | 'attention' | 'pending' | 'detached'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [mobileTab, setMobileTab] = useState<'tree' | 'timeline'>('tree')

  const [expandedCals, setExpandedCals] = useState<Set<string>>(new Set())
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set())
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [isProcessing, setIsProcessing] = useState(false)

  const [confirmState, setConfirmState] = useState<{
    title: string
    desc: string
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
        setTimeline((v2Res.history || []).map((row) => rawLogToTimeline(row as Record<string, unknown>)))
        const cals = Object.keys(nextTree)
        if (cals.length > 0 && expandedCals.size === 0) {
          setExpandedCals(new Set([cals[0]]))
          const cats = Object.keys(nextTree[cals[0]].categories)
          if (cats.length > 0) setExpandedCats(new Set([`${cals[0]}_${cats[0]}`]))
        }
      } else {
        // Legacy v1 폴백
        const [treeData, timelineData] = await Promise.all([
          getSyncedActivitiesTreeAction(),
          getCleanedSyncTimelineAction(),
        ])
        type LegacyTreeAct = { id: string; title: string; startTime: string; googleEventId?: string | null }
        type LegacyTreeCategory = { categoryName: string; activities?: LegacyTreeAct[] }
        type LegacyTreeCalendar = { calendarName: string; categories: Record<string, LegacyTreeCategory> }

        const normalized: Record<string, CalendarGroupNode> = {}
        for (const [calId, calGroup] of Object.entries(treeData as Record<string, LegacyTreeCalendar>)) {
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
            calendarColor: '#3B82F6',
            categories: cats,
          }
        }
        setTree(normalized)
        setTimeline(timelineData as TimelineLog[])
        const cals = Object.keys(normalized)
        if (cals.length > 0 && expandedCals.size === 0) {
          setExpandedCals(new Set([cals[0]]))
          const cats = Object.keys(normalized[cals[0]].categories)
          if (cats.length > 0) setExpandedCats(new Set([`${cals[0]}_${cats[0]}`]))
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

  // raw `activities` 무디바운스 구독 제거 -> `sync_history` 500ms 디바운스만 유지 (8.7)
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
      if (action === 'delete_remote' && res.skippedReadOnly > 0) {
        toast.info(`읽기 전용 일정 ${res.skippedReadOnly}건은 원격 삭제에서 제외되었습니다.`)
      }
      toast.success(
        action === 'resend'
          ? `${res.processed}건을 재전송했습니다.`
          : action === 'detach'
            ? `${res.processed}건의 연동을 해제했습니다.`
            : `${res.processed}건을 외부 캘린더에서 삭제했습니다.`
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
        const matchedActs = catGroup.activities.filter((a) => a.title.toLowerCase().includes(query))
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
    (acc, cal) => acc + Object.values(cal.categories).reduce((s, c) => s + c.activities.length, 0),
    0
  )
  const thisWeekLogs = timeline.filter(
    (t) => Date.parse(t.syncedAt) > nowMs - 7 * 24 * 60 * 60 * 1000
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
    <div className="flex flex-col flex-1 min-h-0 h-full bg-slate-50/50 relative overflow-hidden">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center p-4 md:p-5 border-b border-slate-200/60 bg-white/70 backdrop-blur-xl shrink-0 gap-3">
        <div>
          <h2 className="text-lg md:text-xl font-extrabold text-slate-800 tracking-tight flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-100 to-purple-100 flex items-center justify-center border border-white/50">
              <RefreshCw className="w-4 h-4 text-indigo-600" />
            </span>
            외부 연동 히스토리 센터
          </h2>
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs font-medium">
            <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-100">
              링크 {totalSynced}건
            </span>
            <span className="text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-100">
              금주 기록 {thisWeekLogs}건
            </span>
            {errorLogs > 0 && (
              <span className="text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-full border border-rose-100">
                오류 {errorLogs}건
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-end md:self-auto">
          <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs">
            {([
              ['ALL', '전체'],
              ['google', 'Google'],
              ['naver_caldav', 'Naver'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setProviderFilter(val)}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  providerFilter === val ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button variant="outline" size="sm" onClick={() => void fetchData()} disabled={refreshing} className="h-8">
            <RefreshCw className={`w-3.5 h-3.5 md:mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">새로고침</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCleanupTimeline}
            disabled={isProcessing}
            className="text-rose-600 hover:bg-rose-50 h-8"
          >
            <Trash2 className="w-3.5 h-3.5 md:mr-1.5" />
            <span className="hidden md:inline">로그 정리</span>
          </Button>
        </div>
      </div>

      {/* Mobile Tab Toggle */}
      <div className="md:hidden flex p-2.5 bg-white/70 border-b border-slate-200/60 shrink-0">
        <div className="flex bg-slate-100 p-1 rounded-xl w-full">
          <button
            className={`flex-1 py-1.5 text-xs font-extrabold rounded-lg transition-all ${
              mobileTab === 'tree' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500'
            }`}
            onClick={() => setMobileTab('tree')}
          >
            🌲 연동된 일정
          </button>
          <button
            className={`flex-1 py-1.5 text-xs font-extrabold rounded-lg transition-all ${
              mobileTab === 'timeline' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500'
            }`}
            onClick={() => setMobileTab('timeline')}
          >
            ⚡ 라이브 타임라인
          </button>
        </div>
      </div>

      {/* 2-Column Main Content (단일 스크롤) */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Left Panel: Sync Tree */}
        <div className={`w-full md:w-[58%] flex flex-col min-h-0 border-r border-slate-200/60 bg-white/40 ${mobileTab === 'tree' ? 'flex' : 'hidden md:flex'}`}>
          <div className="p-3 border-b border-slate-200/50 bg-white/60 shrink-0 space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="일정 이름 또는 카테고리 검색..."
                className="pl-9 h-9 bg-white border-slate-200 rounded-xl text-sm"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {([
                ['all', '전체'],
                ['synced', '정상'],
                ['attention', '오류·충돌'],
                ['pending', '대기'],
                ['detached', '분리됨'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setLinkFilter(val)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${
                    linkFilter === val
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-4 space-y-3 pb-28 md:pb-16">
            {Object.keys(filteredTree).length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 text-slate-400">
                <FolderTree className="w-10 h-10 mb-2 opacity-30" />
                <p className="text-sm font-bold">조건에 맞는 연동 일정이 없습니다.</p>
              </div>
            ) : (
              Object.entries(filteredTree).map(([calId, calGroup]) => {
                const isCalExpanded = expandedCals.has(calId)
                const calActCount = Object.values(calGroup.categories).reduce(
                  (sum, c) => sum + c.activities.length,
                  0
                )

                return (
                  <div key={calId} className="bg-white/90 border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm">
                    <div
                      className="flex items-center justify-between p-3.5 cursor-pointer hover:bg-slate-50/80 transition-colors"
                      onClick={() => handleToggleCal(calId)}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChevronRight className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${isCalExpanded ? 'rotate-90' : ''}`} />
                        <span
                          className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-white text-[11px] font-black shrink-0 ${
                            calGroup.provider === 'naver_caldav' ? 'bg-[#03C75A]' : 'bg-blue-600'
                          }`}
                        >
                          {calGroup.provider === 'naver_caldav' ? 'N' : 'G'}
                        </span>
                        <h4 className="font-extrabold text-sm text-slate-800 truncate">{calGroup.calendarName}</h4>
                      </div>
                      <span className="text-xs font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md shrink-0">
                        {calActCount}건
                      </span>
                    </div>

                    <AnimatePresence>
                      {isCalExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden border-t border-slate-100"
                        >
                          <div className="p-2.5 space-y-2 bg-slate-50/50">
                            {Object.entries(calGroup.categories).map(([catId, catGroup]) => {
                              const catKey = `${calId}_${catId}`
                              const isCatExpanded = expandedCats.has(catKey)
                              return (
                                <div key={catKey} className="rounded-xl bg-white/80 border border-slate-200/50 overflow-hidden">
                                  <div
                                    className="flex items-center justify-between p-2.5 hover:bg-slate-100/70 cursor-pointer"
                                    onClick={() => handleToggleCat(catKey)}
                                  >
                                    <div className="flex items-center gap-2">
                                      <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isCatExpanded ? 'rotate-90' : ''}`} />
                                      <FolderTree className="w-3.5 h-3.5 text-emerald-500" />
                                      <h5 className="font-bold text-xs text-slate-700">{catGroup.categoryName}</h5>
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-400">{catGroup.activities.length}건</span>
                                  </div>

                                  {isCatExpanded && (
                                    <div className="px-2 pb-2 space-y-1.5">
                                      {catGroup.activities.map((act) => {
                                        const badge = stateBadgeMeta(act.syncState, act.readOnly)
                                        return (
                                          <div
                                            key={act.key}
                                            className={`group flex items-center gap-3 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                              selectedKeys.has(act.key)
                                                ? 'bg-indigo-50/80 border-indigo-200'
                                                : 'bg-white border-slate-100 hover:border-slate-300'
                                            }`}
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
                                              className="p-1.5 -m-1.5 rounded-full hover:bg-slate-100 shrink-0"
                                            >
                                              <Checkbox checked={selectedKeys.has(act.key)} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                              <p className="text-xs md:text-sm font-bold text-slate-800 truncate flex items-center gap-1">
                                                {act.readOnly && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                                                <span className="truncate">{act.title}</span>
                                              </p>
                                              <div className="flex items-center gap-1.5 mt-0.5">
                                                <Clock className="w-3 h-3 text-slate-400" />
                                                <span className="text-[11px] text-slate-500">
                                                  {new Date(act.startTime).toLocaleString('ko-KR', {
                                                    month: 'numeric',
                                                    day: 'numeric',
                                                    hour: 'numeric',
                                                    minute: 'numeric',
                                                  })}
                                                </span>
                                              </div>
                                            </div>
                                            <span
                                              className={`flex items-center text-[10px] font-bold px-2 py-1 rounded-md border shrink-0 ${badge.cls}`}
                                            >
                                              <span className={`w-1.5 h-1.5 rounded-full mr-1 ${badge.dot}`} />
                                              {badge.label}
                                            </span>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Right Panel: Live Timeline */}
        <div className={`w-full md:w-[42%] flex flex-col min-h-0 bg-slate-50/30 ${mobileTab === 'timeline' ? 'flex' : 'hidden md:flex'}`}>
          <div className="p-3.5 border-b border-slate-200/50 bg-white/60 shrink-0 flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-500" />
            <h3 className="font-extrabold text-slate-800 text-sm">라이브 타임라인</h3>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-4 space-y-5 pb-24 md:pb-6">
            {Object.keys(groupedTimeline).length === 0 ? (
              <div className="text-center text-slate-400 mt-10 font-bold text-sm">최근 동기화 기록이 없습니다.</div>
            ) : (
              Object.entries(groupedTimeline).map(([date, logs]) => (
                <div key={date}>
                  <h4 className="text-[11px] font-extrabold text-slate-400 mb-2.5 px-1 flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                    {date}
                  </h4>
                  <div className="space-y-2">
                    {logs.map((log) => (
                      <div
                        key={log.id}
                        className={`flex gap-2.5 p-3 rounded-xl border bg-white/90 ${
                          log.isError ? 'border-rose-200 bg-rose-50/50' : 'border-slate-100'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-slate-100 text-sm">
                          {log.icon}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-[9px] font-black px-1 py-0.5 rounded text-white ${
                                log.provider === 'naver_caldav' ? 'bg-[#03C75A]' : 'bg-blue-600'
                              }`}
                            >
                              {log.provider === 'naver_caldav' ? 'N' : 'G'}
                            </span>
                            <h5 className={`text-xs font-extrabold truncate ${log.isError ? 'text-rose-800' : 'text-slate-800'}`}>
                              {log.title}
                            </h5>
                          </div>
                          {log.message && (
                            <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 break-words">{log.message}</p>
                          )}
                          <p className="text-[10px] text-slate-400 font-bold mt-1">
                            {new Date(log.syncedAt).toLocaleTimeString('ko-KR', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>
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
              initial={{ y: 80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 80, opacity: 0 }}
              className="absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] md:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[94%] md:w-auto min-w-[320px]"
            >
              <div className="bg-slate-900/95 backdrop-blur-xl border border-slate-700 p-2.5 rounded-2xl shadow-2xl flex flex-col md:flex-row items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 px-1 w-full md:w-auto justify-between">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-indigo-500 text-white text-xs font-extrabold">
                      {selectedKeys.size}
                    </span>
                    <span className="text-xs font-bold text-slate-200">선택됨</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="p-1 text-slate-400 hover:text-white rounded-full"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5 w-full md:w-auto flex-wrap">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={isProcessing}
                    onClick={() => void runBulkAction('resend')}
                    className="flex-1 md:flex-none text-xs h-8"
                  >
                    <Send className="w-3.5 h-3.5 mr-1" />
                    다시 보내기
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isProcessing}
                    onClick={() =>
                      setConfirmState({
                        title: '연동만 해제',
                        desc: `선택한 ${selectedKeys.size}건의 외부 캘린더 연동을 해제합니다. 외부 캘린더와 Calentask 일정 자체는 유지됩니다.`,
                        onConfirm: () => runBulkAction('detach'),
                      })
                    }
                    className="flex-1 md:flex-none text-slate-200 hover:text-white hover:bg-slate-800 text-xs h-8"
                  >
                    <Link2Off className="w-3.5 h-3.5 mr-1" />
                    연동 해제
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={isProcessing}
                    onClick={() =>
                      setConfirmState({
                        title: '외부 캘린더에서 삭제',
                        desc: `선택한 ${selectedKeys.size}건의 일정을 외부 캘린더(Google/Naver)에서 삭제합니다. 읽기 전용 일정은 자동 제외됩니다.`,
                        onConfirm: () => runBulkAction('delete_remote'),
                      })
                    }
                    className="flex-1 md:flex-none text-xs h-8"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                    원격 삭제
                  </Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Detail Drawer (h-full 단일 스크롤 보장) */}
        <AnimatePresence>
          {selectedItem && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40"
                onClick={() => setSelectedItem(null)}
              />
              <motion.div
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 40 }}
                className="fixed top-0 right-0 w-full md:w-[420px] h-full bg-white shadow-2xl z-50 flex flex-col border-l border-slate-200 overflow-hidden"
              >
                <div className="p-5 flex items-center justify-between border-b border-slate-100 shrink-0">
                  <h3 className="font-extrabold text-base text-slate-800">일정 상세 연동 정보</h3>
                  <button
                    onClick={() => setSelectedItem(null)}
                    className="p-2 rounded-full hover:bg-slate-100 text-slate-400"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2">
                    <h2 className="text-lg font-extrabold text-slate-900 break-words">
                      {selectedItem.activity.title}
                    </h2>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-md border ${
                          stateBadgeMeta(selectedItem.activity.syncState, selectedItem.activity.readOnly).cls
                        }`}
                      >
                        {stateBadgeMeta(selectedItem.activity.syncState, selectedItem.activity.readOnly).label}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        {selectedItem.activity.provider === 'naver_caldav' ? 'Naver CalDAV' : 'Google Calendar'}
                      </span>
                    </div>
                    {selectedItem.activity.lastError && (
                      <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg border border-rose-100">
                        {selectedItem.activity.lastError}
                      </p>
                    )}
                  </div>

                  <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3 text-sm">
                    <div className="flex items-center gap-2.5">
                      <CalendarIcon className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span className="font-bold text-slate-800 truncate">{selectedItem.calName}</span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <FolderTree className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span className="font-semibold text-slate-700 truncate">{selectedItem.catName}</span>
                    </div>
                    {selectedItem.activity.remoteEventId && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 font-semibold">Remote ID</span>
                        <span className="font-mono text-slate-600 truncate max-w-[200px]">
                          {selectedItem.activity.remoteEventId}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Button
                      className="w-full"
                      disabled={isProcessing}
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
                            'resend'
                          )
                          toast.success('이 일정을 다시 보냈습니다.')
                          await fetchData()
                        } finally {
                          setIsProcessing(false)
                        }
                      }}
                    >
                      <RefreshCw className="w-4 h-4 mr-2" />
                      다시 보내기
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        disabled={isProcessing}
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
                              'detach'
                            )
                            toast.success('연동만 해제했습니다.')
                            setSelectedItem(null)
                            await fetchData()
                          } finally {
                            setIsProcessing(false)
                          }
                        }}
                      >
                        <Link2Off className="w-4 h-4 mr-1.5" />
                        연동 해제
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={isProcessing || selectedItem.activity.readOnly}
                        onClick={() => {
                          setConfirmState({
                            title: '외부 캘린더에서 삭제',
                            desc: '이 일정을 연결된 외부 캘린더에서 삭제할까요? Calentask 일정은 남습니다.',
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
                                  'delete_remote'
                                )
                                toast.success('외부 캘린더에서 삭제했습니다.')
                                setSelectedItem(null)
                                await fetchData()
                              } finally {
                                setIsProcessing(false)
                              }
                            },
                          })
                        }}
                      >
                        <Trash2 className="w-4 h-4 mr-1.5" />
                        원격 삭제
                      </Button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>위 작업은 Calentask 내부 일정 데이터 자체를 삭제하지 않으며 연동 상태만 조정합니다.</span>
                  </p>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>

      {/* Confirm Dialog (네이티브 confirm 대체) */}
      <Dialog open={Boolean(confirmState)} onOpenChange={(open) => !open && setConfirmState(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmState?.title}</DialogTitle>
            <DialogDescription>{confirmState?.desc}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmState(null)} disabled={isProcessing}>
              취소
            </Button>
            <Button
              variant="destructive"
              disabled={isProcessing}
              onClick={async () => {
                if (!confirmState) return
                const fn = confirmState.onConfirm
                setConfirmState(null)
                await fn()
              }}
            >
              확인
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
