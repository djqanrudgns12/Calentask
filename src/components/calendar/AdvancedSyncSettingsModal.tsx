'use client'

import { useState, useEffect, useRef, useMemo, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  X,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Filter,
  Shield,
  Settings2,
  FolderTree,
  ArrowRightLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  Trash2,
  Plus,
  GripVertical,
  Lock,
  Unlock,
  Clock,
  CalendarDays,
  ChevronUp,
  ChevronDown,
  Globe2,
  KeyRound,
  ListOrdered,
} from 'lucide-react'
import {
  getGoogleSyncSettingsAction,
  updateGoogleSyncSettingsAction,
  clearGoogleSyncDataAction,
  createGoogleCalendarAction,
  updateGoogleCalendarMetaAction,
  deleteGoogleCalendarAction,
  migrateActivitiesBetweenCalendarsAction,
  startGoogleSyncAction,
  reconcileGoogleDuplicatesAction,
} from '@/app/actions/calendar'
import {
  updateConnectionSettingsV2Action,
  refreshConnectionCalendarsAction,
  previewRouteMigrationAction,
  applyRouteMigrationAction,
  createGoogleCalendarV2Action,
  updateGoogleCalendarMetaV2Action,
  deleteGoogleCalendarV2Action,
  reconcileGoogleDuplicatesV2Action,
  type IntegrationConnectionDTO,
  type SyncMode,
} from '@/app/actions/syncIntegrations'
import type {
  ProviderId,
  SyncRoute,
  SyncRole,
  SyncDirection,
  ConflictStrategy,
} from '@/lib/sync/types'
import { useUserProfile, useSyncConnections } from '@/hooks/useCalendarQueries'
import { useSyncJobControls } from '@/hooks/useSyncJob'
import { useSyncJobStore } from '@/store/useSyncJobStore'
import { SyncHistoryTab } from './SyncHistoryTab'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DndContext,
  DragOverlay,
  pointerWithin,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

const GOOGLE_COLORS = [
  { id: '1', hex: '#7986cb', name: 'Lavender' },
  { id: '2', hex: '#33b679', name: 'Sage' },
  { id: '3', hex: '#8e24aa', name: 'Grape' },
  { id: '4', hex: '#e67c73', name: 'Flamingo' },
  { id: '5', hex: '#f6c026', name: 'Banana' },
  { id: '6', hex: '#f5511d', name: 'Tangerine' },
  { id: '7', hex: '#039be5', name: 'Peacock' },
  { id: '8', hex: '#616161', name: 'Graphite' },
  { id: '9', hex: '#3f51b5', name: 'Blueberry' },
  { id: '10', hex: '#0b8043', name: 'Basil' },
  { id: '11', hex: '#d50000', name: 'Tomato' },
]

interface RawGoogleCalendarItem {
  id: string
  summary: string
  backgroundColor?: string | null
  primary?: boolean
  accessRole?: string
}

interface CategoryItem {
  id: string
  name: string
  hex_color: string
}

interface SyncSettingsState {
  direction: SyncDirection
  conflictStrategy: ConflictStrategy
  groupMapping: Record<string, string>
  privacyMapping: Record<string, boolean>
  routes: SyncRoute[]
  importCalendarIds: string[]
  includePrimaryInImport: boolean
  [key: string]: unknown
}

interface UnifiedCalendarItem {
  id: string // v2: remoteKey, v1: Google calendar id
  summary: string
  backgroundColor?: string | null
  primary?: boolean
  isDefaultWrite?: boolean
  isWritable: boolean
  mirrorSuspect?: boolean
  syncRole?: SyncRole
}

interface MigrationPromptState {
  categoryId: string
  oldCalendarKey: string
  newCalendarKey: string
  oldName: string
  newName: string
  count: number | null
  nextGroupMapping: Record<string, string>
  nextRoutes: SyncRoute[]
  nextPriorityOrder: string[]
  rollbackGroups: Record<string, CategoryItem[]>
  rollbackPriority: string[]
}

interface AdvancedSyncSettingsModalProps {
  isOpen: boolean
  onClose: () => void
  onStartSync?: () => void
  calendarList: RawGoogleCalendarItem[]
  categories: CategoryItem[]
  initialProvider?: ProviderId
  onRequestConnect?: (provider: ProviderId) => void
}

export function AdvancedSyncSettingsModal(props: AdvancedSyncSettingsModalProps) {
  if (!props.isOpen) return null
  return (
    <AdvancedSyncSettingsModalInner
      key={props.initialProvider ?? 'google'}
      {...props}
    />
  )
}

function AdvancedSyncSettingsModalInner({
  isOpen,
  onClose,
  onStartSync,
  calendarList,
  categories,
  initialProvider = 'google',
  onRequestConnect,
}: AdvancedSyncSettingsModalProps) {
  const queryClient = useQueryClient()
  const [activeProvider, setActiveProvider] = useState<ProviderId>(initialProvider)
  const [activeTab, setActiveTab] = useState<'core' | 'group' | 'history' | 'danger'>('core')
  const { forceResend } = useSyncJobControls()
  const openSyncPanel = useSyncJobStore((s) => s.openPanel)

  const { data: profile, refetch: refetchProfile } = useUserProfile()
  const { data: hubState, refetch: refetchHub } = useSyncConnections(isOpen)

  const [settings, setSettings] = useState<SyncSettingsState>({
    direction: 'TWO_WAY',
    conflictStrategy: 'LATEST_WINS',
    groupMapping: {},
    privacyMapping: {},
    routes: [],
    importCalendarIds: [],
    includePrimaryInImport: true,
  })

  const [isLoading, setIsLoading] = useState(true)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [hasRetryableSave, setHasRetryableSave] = useState(false)
  const [isClearing, setIsClearing] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  const [isMigrating, setIsMigrating] = useState(false)
  const [isChangingDefault, setIsChangingDefault] = useState(false)
  const [isRefreshingCalendars, setIsRefreshingCalendars] = useState(false)

  const [localCalendarList, setLocalCalendarList] = useState<UnifiedCalendarItem[]>([])
  const [calendarOrderKeys, setCalendarOrderKeys] = useState<string[]>([])
  const [priorityOrder, setPriorityOrder] = useState<string[]>([])
  const [isPriorityPanelOpen, setIsPriorityPanelOpen] = useState(false)

  const [migrationPrompt, setMigrationPrompt] = useState<MigrationPromptState | null>(null)
  const [activeDragItem, setActiveDragItem] = useState<CategoryItem | null>(null)
  const [localGroups, setLocalGroups] = useState<Record<string, CategoryItem[]>>({})

  // Confirmation dialogs (Alert/Confirm/Prompt 대체)
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [newCalendarName, setNewCalendarName] = useState('')
  const [isCreatingCalendar, setIsCreatingCalendar] = useState(false)

  const [mirrorConfirmCal, setMirrorConfirmCal] = useState<UnifiedCalendarItem | null>(null)
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)
  const [isReconcileConfirmOpen, setIsReconcileConfirmOpen] = useState(false)
  const [deleteCalendarTarget, setDeleteCalendarTarget] = useState<UnifiedCalendarItem | null>(null)

  const requestSeqRef = useRef(0)
  const lastFailedSaveRef = useRef<(() => Promise<void>) | null>(null)
  const preDragSnapshotRef = useRef<{
    groups: Record<string, CategoryItem[]>
    priority: string[]
  } | null>(null)

  const googleConn: IntegrationConnectionDTO | null = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'google') ?? null,
    [hubState]
  )
  const naverConn: IntegrationConnectionDTO | null = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'naver_caldav') ?? null,
    [hubState]
  )

  const activeConn: IntegrationConnectionDTO | null =
    activeProvider === 'google' ? googleConn : naverConn
  const useV2ForActive = Boolean(
    hubState?.syncV2Enabled && activeConn && activeConn.engineVersion === 2
  )
  const isGoogleConnected = Boolean(
    googleConn ||
      hubState?.legacyGoogle.isLinked ||
      profile?.is_google_linked
  )
  const isNaverConnected = Boolean(naverConn)
  const isActiveConnected = activeProvider === 'google' ? isGoogleConnected : isNaverConnected

  const canCreateCalendar =
    activeProvider === 'google' && (activeConn?.capabilities?.can_create_calendar ?? true)
  const canEditCalendarMeta =
    activeProvider === 'google' && (activeConn?.capabilities?.can_edit_calendar_meta ?? true)

  const effectiveSyncMode: SyncMode =
    hubState?.syncMode ?? (isGoogleConnected ? 'google_only' : 'none')

  const isBusy =
    saveStatus === 'saving' ||
    isMigrating ||
    isChangingDefault ||
    isClearing ||
    isReconciling ||
    isRefreshingCalendars

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor)
  )

  // 프로바이더 전환 / 모달 오픈 시 설정 로드 (requestSeqRef로 지연 응답 덮어쓰기 차단)
  useEffect(() => {
    if (!isOpen) return
    const seq = ++requestSeqRef.current
    const timer = setTimeout(() => {
      if (seq !== requestSeqRef.current) return
      setSaveStatus('idle')

      if (activeProvider === 'naver_caldav') {
        if (!naverConn) {
          setLocalCalendarList([])
          setIsLoading(false)
          return
        }
        const cals: UnifiedCalendarItem[] = naverConn.calendars
          .filter((c) => !c.removedAt && c.supportsVevent)
          .map((c) => ({
            id: c.remoteKey,
            summary: c.displayName,
            backgroundColor: c.color || '#03C75A',
            primary: c.isPrimary,
            isDefaultWrite: c.isDefaultWrite,
            isWritable: c.isWritable,
            mirrorSuspect: c.mirrorSuspect,
            syncRole: c.syncRole,
          }))
        const routes: SyncRoute[] = naverConn.settings?.routes || []
        const groupMapping: Record<string, string> = {}
        const privacyMapping: Record<string, boolean> = {}
        for (const r of routes) {
          groupMapping[r.categoryId] = r.calendarKey
          if (r.privacy === 'private') privacyMapping[r.categoryId] = true
        }

        setLocalCalendarList(cals)
        setSettings({
          direction: naverConn.settings?.direction || 'TWO_WAY',
          conflictStrategy: naverConn.settings?.conflictStrategy || 'LATEST_WINS',
          routes,
          groupMapping,
          privacyMapping,
          importCalendarIds: [],
          includePrimaryInImport: true,
        })
        setPriorityOrder(routes.map((r) => r.categoryId))
        setIsLoading(false)
        return
      }

      if (useV2ForActive && googleConn) {
        const cals: UnifiedCalendarItem[] = googleConn.calendars
          .filter((c) => !c.removedAt)
          .map((c) => ({
            id: c.remoteKey,
            summary: c.displayName,
            backgroundColor: c.color || '#6366f1',
            primary: c.isPrimary,
            isDefaultWrite: c.isDefaultWrite,
            isWritable: c.isWritable,
            mirrorSuspect: c.mirrorSuspect,
            syncRole: c.syncRole,
          }))
        const routes: SyncRoute[] = googleConn.settings?.routes || []
        const groupMapping: Record<string, string> = {}
        const privacyMapping: Record<string, boolean> = {}
        for (const r of routes) {
          groupMapping[r.categoryId] = r.calendarKey
          if (r.privacy === 'private') privacyMapping[r.categoryId] = true
        }
        setLocalCalendarList(cals)
        setSettings({
          direction: googleConn.settings?.direction || 'TWO_WAY',
          conflictStrategy: googleConn.settings?.conflictStrategy || 'LATEST_WINS',
          routes,
          groupMapping,
          privacyMapping,
          importCalendarIds: cals.filter((c) => c.syncRole === 'import').map((c) => c.id),
          includePrimaryInImport: cals.some((c) => c.primary && c.syncRole !== 'ignore'),
        })
        setPriorityOrder(routes.map((r) => r.categoryId))
        setIsLoading(false)
        return
      }

      // Legacy Google v1 fallback
      setIsLoading(true)
      const fallbackCals: UnifiedCalendarItem[] = (calendarList || []).map((c) => ({
        id: c.id,
        summary: c.summary,
        backgroundColor: c.backgroundColor,
        primary: Boolean(c.primary),
        isDefaultWrite: c.id === profile?.google_sync_calendar_id,
        isWritable: c.accessRole ? c.accessRole === 'owner' || c.accessRole === 'writer' : true,
      }))
      setLocalCalendarList(fallbackCals)

      getGoogleSyncSettingsAction()
        .then((data) => {
          if (seq !== requestSeqRef.current) return
          const rawData = data as Record<string, unknown>
          const gm = (data.groupMapping || {}) as Record<string, string>
          const pm = (data.privacyMapping || {}) as Record<string, boolean>
          const existingRoutes: SyncRoute[] = Array.isArray(rawData.routes)
            ? (rawData.routes as SyncRoute[])
            : Object.entries(gm).map(([categoryId, calendarKey]) => ({
                categoryId,
                calendarKey,
                privacy: pm[categoryId] ? 'private' : 'default',
              }))
          setSettings({
            ...rawData,
            direction: (data.direction as SyncDirection) || 'TWO_WAY',
            conflictStrategy: (data.conflictStrategy as ConflictStrategy) || 'LATEST_WINS',
            groupMapping: gm,
            privacyMapping: pm,
            routes: existingRoutes,
            importCalendarIds: data.importCalendarIds || [],
            includePrimaryInImport: data.includePrimaryInImport !== false,
          })
          setPriorityOrder(existingRoutes.map((r) => r.categoryId))
          setIsLoading(false)
        })
        .catch(() => {
          if (seq === requestSeqRef.current) setIsLoading(false)
        })
    }, 0)
    return () => clearTimeout(timer)
  }, [isOpen, activeProvider, googleConn, naverConn, useV2ForActive, calendarList, profile?.google_sync_calendar_id])

  // 쓰기 가능 vs 읽기 전용 캘린더 분리 (읽기 전용은 드롭 타깃에서 제외)
  const writableCalendars = useMemo(() => {
    const raw = localCalendarList.filter((c) => c.isWritable)
    if (calendarOrderKeys.length === 0) return raw
    const posMap = new Map(calendarOrderKeys.map((k, idx) => [k, idx]))
    return [...raw].sort((a, b) => {
      const pa = posMap.has(a.id) ? posMap.get(a.id)! : 9999
      const pb = posMap.has(b.id) ? posMap.get(b.id)! : 9999
      return pa - pb
    })
  }, [localCalendarList, calendarOrderKeys])

  const readOnlyCalendars = useMemo(
    () => localCalendarList.filter((c) => !c.isWritable),
    [localCalendarList]
  )

  // routes 순서에 맞춰 초기 캘린더 카드 순서 동기화
  useEffect(() => {
    if (isLoading) return
    const timer = setTimeout(() => {
      const routes: SyncRoute[] = settings.routes || []
      const orderFromRoutes: string[] = []
      for (const r of routes) {
        if (r.calendarKey && !orderFromRoutes.includes(r.calendarKey)) {
          orderFromRoutes.push(r.calendarKey)
        }
      }
      for (const c of localCalendarList) {
        if (c.isWritable && !orderFromRoutes.includes(c.id)) {
          orderFromRoutes.push(c.id)
        }
      }
      setCalendarOrderKeys(orderFromRoutes)
    }, 0)
    return () => clearTimeout(timer)
  }, [isLoading, localCalendarList, settings.routes])

  // localGroups 동기화
  useEffect(() => {
    if (isLoading) return
    const timer = setTimeout(() => {
      const writableSet = new Set(writableCalendars.map((c) => c.id))
      const newGroups: Record<string, CategoryItem[]> = { unassigned: [] }
      writableCalendars.forEach((cal) => {
        newGroups[cal.id] = []
      })

      const rankMap = new Map(priorityOrder.map((id, idx) => [id, idx]))
      const sortedCats = [...categories].sort((a, b) => {
        const ra = rankMap.has(a.id) ? rankMap.get(a.id)! : 9999
        const rb = rankMap.has(b.id) ? rankMap.get(b.id)! : 9999
        return ra - rb
      })

      for (const cat of sortedCats) {
        const calKey = settings.groupMapping?.[cat.id]
        if (calKey && writableSet.has(calKey)) {
          newGroups[calKey].push(cat)
        } else {
          newGroups.unassigned.push(cat)
        }
      }
      setLocalGroups(newGroups)
    }, 0)
    return () => clearTimeout(timer)
  }, [categories, writableCalendars, settings.groupMapping, priorityOrder, isLoading])

  const actualDefaultCalendarKey = useMemo(() => {
    if (useV2ForActive && activeConn) {
      return (
        activeConn.calendars.find((c) => c.isDefaultWrite)?.remoteKey ||
        writableCalendars[0]?.id ||
        ''
      )
    }
    return (
      profile?.google_sync_calendar_id ||
      writableCalendars.find((c) => c.primary)?.id ||
      writableCalendars[0]?.id ||
      ''
    )
  }, [useV2ForActive, activeConn, writableCalendars, profile?.google_sync_calendar_id])

  const unassignedCount = (localGroups.unassigned || []).length

  const buildRoutesArray = (
    nextPriorityOrder: string[],
    nextGroupMapping: Record<string, string>,
    nextPrivacyMapping: Record<string, boolean>
  ): SyncRoute[] => {
    const orderedIds = [
      ...nextPriorityOrder,
      ...Object.keys(nextGroupMapping).filter((id) => !nextPriorityOrder.includes(id)),
    ]
    const result: SyncRoute[] = []
    const seen = new Set<string>()
    for (const catId of orderedIds) {
      if (seen.has(catId)) continue
      const calKey = nextGroupMapping[catId]
      if (!calKey) continue
      seen.add(catId)
      result.push({
        categoryId: catId,
        calendarKey: calKey,
        privacy: nextPrivacyMapping[catId] ? 'private' : 'default',
      })
    }
    return result
  }

  // 전역 #1, #2... 우선순위 번호 맵
  const globalPriorityMap = useMemo(() => {
    const routes = buildRoutesArray(
      priorityOrder,
      settings.groupMapping || {},
      settings.privacyMapping || {}
    )
    const map: Record<string, number> = {}
    routes.forEach((r, idx) => {
      map[r.categoryId] = idx + 1
    })
    return map
  }, [priorityOrder, settings.groupMapping, settings.privacyMapping])

  const persistSettings = async (
    nextSettings: SyncSettingsState,
    extraV2Patch?: {
      calendarRoles?: Record<string, { syncRole?: SyncRole; isDefaultWrite?: boolean }>
    }
  ) => {
    const seq = requestSeqRef.current
    const run = async () => {
      setSaveStatus('saving')
      setHasRetryableSave(false)
      try {
        if (useV2ForActive && activeConn) {
          await updateConnectionSettingsV2Action(activeConn.id, {
            direction: nextSettings.direction as SyncDirection,
            conflictStrategy: nextSettings.conflictStrategy as ConflictStrategy,
            routes: nextSettings.routes as SyncRoute[],
            ...(extraV2Patch?.calendarRoles
              ? { calendarRoles: extraV2Patch.calendarRoles }
              : {}),
          })
          await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        } else if (activeProvider === 'google') {
          await updateGoogleSyncSettingsAction(nextSettings)
        }
        if (seq === requestSeqRef.current) {
          lastFailedSaveRef.current = null
          setHasRetryableSave(false)
          setSaveStatus('saved')
          setTimeout(() => {
            if (seq === requestSeqRef.current) {
              setSaveStatus((cur) => (cur === 'saved' ? 'idle' : cur))
            }
          }, 2000)
        }
      } catch {
        if (seq === requestSeqRef.current) {
          lastFailedSaveRef.current = run
          setHasRetryableSave(true)
          setSaveStatus('error')
        }
      }
    }
    await run()
  }

  const updateSetting = <K extends keyof SyncSettingsState>(key: K, value: SyncSettingsState[K]) => {
    const updated = { ...settings, [key]: value }
    setSettings(updated)
    void persistSettings(updated)
  }

  const updatePrivacyMapping = (catId: string, isPrivate: boolean) => {
    const nextPrivacy = { ...(settings.privacyMapping || {}) }
    if (isPrivate) {
      nextPrivacy[catId] = true
    } else {
      delete nextPrivacy[catId]
    }
    const nextRoutes = buildRoutesArray(
      priorityOrder,
      settings.groupMapping || {},
      nextPrivacy
    )
    const updated = { ...settings, privacyMapping: nextPrivacy, routes: nextRoutes }
    setSettings(updated)
    void persistSettings(updated)
  }

  const handleToggleCalendarSyncRole = async (cal: UnifiedCalendarItem, confirmedMirror = false) => {
    if (!activeConn || !useV2ForActive) return
    const currentlyActive = cal.syncRole !== 'ignore'
    const nextRole: SyncRole = currentlyActive ? 'ignore' : 'import'

    if (!currentlyActive && cal.mirrorSuspect && !confirmedMirror) {
      setMirrorConfirmCal(cal)
      return
    }

    setLocalCalendarList((prev) =>
      prev.map((c) => (c.id === cal.id ? { ...c, syncRole: nextRole } : c))
    )
    await persistSettings(settings, {
      calendarRoles: { [cal.id]: { syncRole: nextRole } },
    })
  }

  const handleChangeDefaultCalendar = async (calendarKey: string) => {
    if (!calendarKey || calendarKey === actualDefaultCalendarKey) return
    const target = localCalendarList.find((c) => c.id === calendarKey)
    setIsChangingDefault(true)
    try {
      if (useV2ForActive && activeConn) {
        await updateConnectionSettingsV2Action(activeConn.id, {
          calendarRoles: {
            [calendarKey]: { isDefaultWrite: true, syncRole: 'write' },
          },
        })
        await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        await refetchHub()
      } else {
        await startGoogleSyncAction(calendarKey, target?.summary || '기본 캘린더')
        await refetchProfile()
      }
      setSaveStatus('saved')
      toast.success(`기본 대상 캘린더를 '${target?.summary || calendarKey}'(으)로 변경했습니다.`)
      setTimeout(() => setSaveStatus('idle'), 2000)
    } catch {
      setSaveStatus('error')
      toast.error('기본 캘린더 변경에 실패했습니다.')
    } finally {
      setIsChangingDefault(false)
    }
  }

  const handleRefreshCalendars = async () => {
    if (!activeConn) return
    setIsRefreshingCalendars(true)
    try {
      await refreshConnectionCalendarsAction(activeConn.id)
      await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      await refetchHub()
      toast.success('캘린더 목록을 새로고침했습니다.')
    } catch (err) {
      const msg = err instanceof Error ? err.message : '새로고침에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsRefreshingCalendars(false)
    }
  }

  const movePriorityItem = (catId: string, dir: -1 | 1) => {
    const routes = buildRoutesArray(
      priorityOrder,
      settings.groupMapping || {},
      settings.privacyMapping || {}
    )
    const ids = routes.map((r) => r.categoryId)
    const idx = ids.indexOf(catId)
    if (idx < 0) return
    const targetIdx = idx + dir
    if (targetIdx < 0 || targetIdx >= ids.length) return
    const nextIds = arrayMove(ids, idx, targetIdx)
    setPriorityOrder(nextIds)
    const nextRoutes = buildRoutesArray(
      nextIds,
      settings.groupMapping || {},
      settings.privacyMapping || {}
    )
    const updated = { ...settings, routes: nextRoutes }
    setSettings(updated)
    void persistSettings(updated)
  }

  const moveCalendarCardOrder = (calId: string, dir: -1 | 1) => {
    const idx = calendarOrderKeys.indexOf(calId)
    if (idx < 0) return
    const target = idx + dir
    if (target < 0 || target >= calendarOrderKeys.length) return
    const nextOrder = arrayMove(calendarOrderKeys, idx, target)
    setCalendarOrderKeys(nextOrder)

    // 캘린더 순서를 전역 카테고리 routes 순서에도 반영
    const flattenedCatIds: string[] = []
    for (const key of nextOrder) {
      for (const c of localGroups[key] || []) {
        flattenedCatIds.push(c.id)
      }
    }
    setPriorityOrder(flattenedCatIds)
    const nextRoutes = buildRoutesArray(
      flattenedCatIds,
      settings.groupMapping || {},
      settings.privacyMapping || {}
    )
    const updated = { ...settings, routes: nextRoutes }
    setSettings(updated)
    void persistSettings(updated)
  }

  const findContainer = (id: string) => {
    if (localGroups[id]) return id
    return Object.keys(localGroups).find((k) =>
      localGroups[k].some((item) => `cat_${item.id}` === id)
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
    const id = event.active.id.toString().replace('cat_', '')
    const cat = categories.find((c) => c.id === id) || null
    preDragSnapshotRef.current = {
      groups: Object.fromEntries(
        Object.entries(localGroups).map(([k, arr]) => [k, [...arr]])
      ),
      priority: [...priorityOrder],
    }
    setActiveDragItem(cat)
  }

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    const overId = over?.id
    if (!overId) return

    const activeContainer = findContainer(String(active.id))
    const overContainer =
      findContainer(String(overId)) ||
      (overId.toString().startsWith('cal_') ? overId.toString().replace('cal_', '') : null)

    if (!activeContainer || !overContainer || activeContainer === overContainer) return

    setLocalGroups((prev) => {
      const activeItems = prev[activeContainer] || []
      const overItems = prev[overContainer] || []
      const activeIndex = activeItems.findIndex((c) => `cat_${c.id}` === active.id)
      if (activeIndex < 0) return prev
      const overIndex = overItems.findIndex((c) => `cat_${c.id}` === overId)

      const isBelowOverItem =
        over &&
        over.rect &&
        active.rect?.current?.translated &&
        active.rect.current.translated.top > over.rect.top + over.rect.height
      const modifier = isBelowOverItem ? 1 : 0
      const newIndex = overIndex >= 0 ? overIndex + modifier : overItems.length + 1

      return {
        ...prev,
        [activeContainer]: activeItems.filter((item) => `cat_${item.id}` !== active.id),
        [overContainer]: [
          ...overItems.slice(0, newIndex),
          activeItems[activeIndex],
          ...overItems.slice(newIndex),
        ],
      }
    })
  }

  const rebuildPriorityFromGroups = (groups: Record<string, CategoryItem[]>): string[] => {
    const nextIds: string[] = []
    for (const cal of writableCalendars) {
      for (const c of groups[cal.id] || []) {
        nextIds.push(c.id)
      }
    }
    return nextIds
  }

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event
    setActiveDragItem(null)
    const snapshot = preDragSnapshotRef.current
    preDragSnapshotRef.current = null

    if (!over) {
      if (snapshot) {
        setLocalGroups(snapshot.groups)
        setPriorityOrder(snapshot.priority)
      }
      return
    }

    const activeContainer = findContainer(String(active.id))
    const overContainer =
      findContainer(String(over.id)) ||
      (over.id.toString().startsWith('cal_') ? over.id.toString().replace('cal_', '') : null)

    const categoryId = active.id.toString().replace('cat_', '')
    const currentCalendarKey = settings.groupMapping?.[categoryId] || null

    if (!overContainer) return

    // 같은 캘린더 내부 순서 변경 → priorityOrder / routes 즉시 저장
    if (activeContainer && activeContainer === overContainer && currentCalendarKey === overContainer) {
      const activeIndex = localGroups[activeContainer].findIndex(
        (c) => `cat_${c.id}` === active.id
      )
      const overIndex = localGroups[overContainer].findIndex((c) => `cat_${c.id}` === over.id)
      if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
        const reordered = arrayMove(localGroups[activeContainer], activeIndex, overIndex)
        const nextGroups = { ...localGroups, [activeContainer]: reordered }
        setLocalGroups(nextGroups)
        const nextPriority = rebuildPriorityFromGroups(nextGroups)
        setPriorityOrder(nextPriority)
        const nextRoutes = buildRoutesArray(
          nextPriority,
          settings.groupMapping || {},
          settings.privacyMapping || {}
        )
        const updated = { ...settings, routes: nextRoutes }
        setSettings(updated)
        void persistSettings(updated)
      }
      return
    }

    const newContainer = overContainer
    if (newContainer === 'unassigned' && !currentCalendarKey) return
    if (currentCalendarKey === newContainer) return

    const nextGroupMapping = { ...(settings.groupMapping || {}) }
    if (newContainer === 'unassigned') {
      delete nextGroupMapping[categoryId]
    } else {
      nextGroupMapping[categoryId] = newContainer
    }

    const nextPriority = rebuildPriorityFromGroups(localGroups)
    const nextRoutes = buildRoutesArray(
      nextPriority,
      nextGroupMapping,
      settings.privacyMapping || {}
    )

    const oldCalendarKey = currentCalendarKey || actualDefaultCalendarKey
    const effectiveNewCalendarKey =
      newContainer === 'unassigned' ? actualDefaultCalendarKey : newContainer

    if (oldCalendarKey && effectiveNewCalendarKey && oldCalendarKey !== effectiveNewCalendarKey) {
      if (useV2ForActive && activeConn) {
        try {
          const preview = await previewRouteMigrationAction(
            activeConn.id,
            categoryId,
            oldCalendarKey,
            effectiveNewCalendarKey
          )
          if (preview.count === 0) {
            setPriorityOrder(nextPriority)
            const updated = { ...settings, groupMapping: nextGroupMapping, routes: nextRoutes }
            setSettings(updated)
            await persistSettings(updated)
            toast.success('카테고리 라우팅이 변경되었습니다.')
            return
          }
          setMigrationPrompt({
            categoryId,
            oldCalendarKey,
            newCalendarKey: effectiveNewCalendarKey,
            oldName: preview.oldName,
            newName: preview.newName,
            count: preview.count,
            nextGroupMapping,
            nextRoutes,
            nextPriorityOrder: nextPriority,
            rollbackGroups: snapshot?.groups || localGroups,
            rollbackPriority: snapshot?.priority || priorityOrder,
          })
          return
        } catch (err) {
          console.error('Migration preview failed:', err)
        }
      }

      const oldCal = localCalendarList.find((c) => c.id === oldCalendarKey)
      const newCal = localCalendarList.find((c) => c.id === effectiveNewCalendarKey)
      setMigrationPrompt({
        categoryId,
        oldCalendarKey,
        newCalendarKey: effectiveNewCalendarKey,
        oldName: oldCal?.summary || '이전 캘린더',
        newName: newCal?.summary || '새 캘린더',
        count: null,
        nextGroupMapping,
        nextRoutes,
        nextPriorityOrder: nextPriority,
        rollbackGroups: snapshot?.groups || localGroups,
        rollbackPriority: snapshot?.priority || priorityOrder,
      })
      return
    }

    setPriorityOrder(nextPriority)
    const updated = { ...settings, groupMapping: nextGroupMapping, routes: nextRoutes }
    setSettings(updated)
    void persistSettings(updated)
  }

  const handleMigrationChoice = async (choice: 'move' | 'future_only' | 'cancel') => {
    if (!migrationPrompt) return
    const prompt = migrationPrompt

    if (choice === 'cancel') {
      setLocalGroups(prompt.rollbackGroups)
      setPriorityOrder(prompt.rollbackPriority)
      setMigrationPrompt(null)
      toast.info('캘린더 변경을 취소했습니다.')
      return
    }

    const updated = {
      ...settings,
      groupMapping: prompt.nextGroupMapping,
      routes: prompt.nextRoutes,
    }

    if (useV2ForActive && activeConn) {
      setIsMigrating(true)
      try {
        const res = await applyRouteMigrationAction(
          activeConn.id,
          prompt.categoryId,
          prompt.oldCalendarKey,
          prompt.newCalendarKey,
          choice === 'move',
          prompt.nextRoutes
        )
        setPriorityOrder(prompt.nextPriorityOrder)
        setSettings(updated)
        await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        if (choice === 'move') {
          if (res.handedOffToJob && res.jobId) {
            openSyncPanel(activeConn.id)
            toast.info(`${res.movedCount}건의 일정 이동 작업을 백그라운드에서 시작했습니다.`)
          } else {
            toast.success(`${res.movedCount}건의 일정을 새 캘린더로 이동했습니다.`)
          }
        } else {
          toast.success('새 일정부터 변경된 캘린더로 저장됩니다.')
        }
        setMigrationPrompt(null)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '일정 이동에 실패했습니다.'
        toast.error(msg)
      } finally {
        setIsMigrating(false)
      }
      return
    }

    setPriorityOrder(prompt.nextPriorityOrder)
    setSettings(updated)

    // Google v1
    await persistSettings(updated)
    if (choice === 'move') {
      setIsMigrating(true)
      try {
        const res = await migrateActivitiesBetweenCalendarsAction(
          prompt.categoryId,
          prompt.oldCalendarKey,
          prompt.newCalendarKey
        )
        toast.success(`총 ${res.movedCount}개의 일정을 이동했습니다.`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : '이동에 실패했습니다.'
        toast.error(msg)
      } finally {
        setIsMigrating(false)
      }
    }
    setMigrationPrompt(null)
  }

  const handleCreateCalendarSubmit = async () => {
    const trimmed = newCalendarName.trim()
    if (!trimmed) return
    setIsCreatingCalendar(true)
    try {
      const result =
        useV2ForActive && activeConn
          ? await createGoogleCalendarV2Action(activeConn.id, trimmed)
          : await createGoogleCalendarAction(trimmed)
      setLocalCalendarList((prev) => [
        ...prev,
        {
          id: result.id,
          summary: result.summary,
          backgroundColor: '#6366f1',
          primary: false,
          isWritable: true,
        },
      ])
      setNewCalendarName('')
      setIsCreateDialogOpen(false)
      if (useV2ForActive) await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      toast.success(`'${result.summary}' 캘린더를 생성했습니다.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '캘린더 생성에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsCreatingCalendar(false)
    }
  }

  const handleReconcileDuplicatesConfirm = async () => {
    setIsReconciling(true)
    try {
      const res =
        useV2ForActive && activeConn
          ? await reconcileGoogleDuplicatesV2Action()
          : await reconcileGoogleDuplicatesAction()
      const deferred =
        res.deferredDeletes > 0
          ? ` (안전 상한으로 ${res.deferredDeletes}건 보류 · 다시 실행 시 이어서 정리)`
          : ''
      toast.success(`중복 ${res.removed}건 제거, 연결 정보 ${res.relinked}건 복구했습니다.${deferred}`)
      setIsReconcileConfirmOpen(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '정리에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsReconciling(false)
    }
  }

  const handleClearDataConfirm = async () => {
    setIsClearing(true)
    try {
      const res = await clearGoogleSyncDataAction()
      toast.success(`총 ${res.deletedCount}개의 동기화된 Google 일정을 삭제했습니다.`)
      setIsClearConfirmOpen(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '초기화에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsClearing(false)
    }
  }

  const handleDeleteCalendarGroupConfirm = async () => {
    if (!deleteCalendarTarget) return
    const cal = deleteCalendarTarget
    try {
      if (useV2ForActive && activeConn) {
        await deleteGoogleCalendarV2Action(activeConn.id, cal.id)
      } else {
        await deleteGoogleCalendarAction(cal.id)
      }
      setLocalCalendarList((prev) => prev.filter((c) => c.id !== cal.id))
      const updatedGroupMapping = { ...(settings.groupMapping || {}) }
      let changed = false
      for (const catId of Object.keys(updatedGroupMapping)) {
        if (updatedGroupMapping[catId] === cal.id) {
          delete updatedGroupMapping[catId]
          changed = true
        }
      }
      if (changed) {
        const nextRoutes = buildRoutesArray(
          priorityOrder,
          updatedGroupMapping,
          settings.privacyMapping || {}
        )
        const updated = { ...settings, groupMapping: updatedGroupMapping, routes: nextRoutes }
        setSettings(updated)
        await persistSettings(updated)
      }
      setDeleteCalendarTarget(null)
      toast.success(`'${cal.summary}' 캘린더를 삭제했습니다.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '캘린더 삭제에 실패했습니다.'
      toast.error(msg)
    }
  }

  const assignedRoutesForPriorityList = useMemo(
    () =>
      buildRoutesArray(
        priorityOrder,
        settings.groupMapping || {},
        settings.privacyMapping || {}
      ),
    [priorityOrder, settings.groupMapping, settings.privacyMapping]
  )

  if (!isOpen) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
          onClick={onClose}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          className="relative w-full max-w-4xl bg-white/95 backdrop-blur-2xl border border-white/20 shadow-2xl rounded-3xl overflow-hidden flex flex-col max-h-[92dvh]"
        >
          {/* 모달 헤더 + 프로바이더 스위처 */}
          <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-200/70 bg-white/70 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 bg-indigo-100 text-indigo-600 rounded-xl flex items-center justify-center shadow-inner">
                  <Settings2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-xl font-extrabold text-slate-800 truncate">
                    전문가 고급 설정
                  </h2>
                  <p className="text-xs text-slate-500 font-medium truncate">
                    프로바이더별 동기화 방향, 충돌 전략, 라우팅을 제어합니다
                  </p>
                </div>
              </div>

              {/* 모바일 + 데스크톱 공용 저장/실패 배지 */}
              <div className="flex items-center gap-2 shrink-0">
                {saveStatus === 'saving' && (
                  <div className="flex items-center gap-1.5 text-xs text-indigo-700 font-bold bg-indigo-50 px-2.5 py-1 rounded-full">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>저장 중</span>
                  </div>
                )}
                {saveStatus === 'saved' && (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>저장됨</span>
                  </div>
                )}
                {saveStatus === 'error' && (
                  <div className="flex items-center gap-1.5 text-xs text-rose-700 font-bold bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-full">
                    <span>저장 실패</span>
                    {hasRetryableSave && (
                      <button
                        type="button"
                        onClick={() => void lastFailedSaveRef.current?.()}
                        className="underline font-extrabold hover:text-rose-900"
                      >
                        재시도
                      </button>
                    )}
                  </div>
                )}
                <button
                  onClick={onClose}
                  className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 sm:w-6 sm:h-6" />
                </button>
              </div>
            </div>

            {/* 프로바이더 스위처 ([Google] [Naver CalDAV]) */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setActiveProvider('google')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 ${
                  activeProvider === 'google'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="font-black text-blue-400">G</span>
                <span>Google</span>
                {!isGoogleConnected && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                    미연결
                  </span>
                )}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => setActiveProvider('naver_caldav')}
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all disabled:opacity-50 ${
                  activeProvider === 'naver_caldav'
                    ? 'bg-[#03C75A] text-white border-[#03C75A] shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="font-black">N</span>
                <span>Naver CalDAV</span>
                {!isNaverConnected && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                    미연결
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 overflow-hidden flex-col sm:flex-row">
            {/* 좌측/상단 탭 네비게이션 */}
            <div className="w-full sm:w-52 bg-slate-50/60 border-b sm:border-b-0 sm:border-r border-slate-200/60 p-2.5 sm:p-4 shrink-0">
              <div className="grid grid-cols-2 sm:flex sm:flex-col gap-1.5 sm:gap-2 w-full">
                <TabButton
                  active={activeTab === 'core'}
                  onClick={() => setActiveTab('core')}
                  icon={<ArrowRightLeft className="w-4 h-4" />}
                  label="핵심 동작 (Core)"
                />
                <TabButton
                  active={activeTab === 'group'}
                  onClick={() => setActiveTab('group')}
                  icon={<FolderTree className="w-4 h-4" />}
                  label="그룹 및 라우팅"
                />
                <TabButton
                  active={activeTab === 'history'}
                  onClick={() => setActiveTab('history')}
                  icon={<Clock className="w-4 h-4" />}
                  label="히스토리 관리"
                />
                <div className="sm:pt-3 sm:mt-3 sm:border-t border-slate-200/60">
                  <TabButton
                    active={activeTab === 'danger'}
                    onClick={() => setActiveTab('danger')}
                    icon={<AlertTriangle className="w-4 h-4" />}
                    label="위험 구역"
                    variant="danger"
                  />
                </div>
              </div>
            </div>

            {/* 우측 본문 (history 탭일 때는 내부 단일 스크롤 위해 overflow-hidden p-0) */}
            <div
              className={
                activeTab === 'history'
                  ? 'flex-1 min-h-0 overflow-hidden p-0 flex flex-col bg-white/40'
                  : 'flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 bg-white/40'
              }
            >
              {activeTab === 'history' ? (
                <SyncHistoryTab />
              ) : !isActiveConnected ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4 space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400">
                    {activeProvider === 'naver_caldav' ? (
                      <KeyRound className="w-7 h-7" />
                    ) : (
                      <Globe2 className="w-7 h-7" />
                    )}
                  </div>
                  <div className="space-y-1 max-w-sm">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {activeProvider === 'naver_caldav'
                        ? 'Naver CalDAV가 연결되지 않았습니다'
                        : 'Google 캘린더가 연결되지 않았습니다'}
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      먼저 연동 허브에서 계정을 연결하면 이 화면에서 동기화 방향, 수신 범위, 카테고리 라우팅을 세부 설정할 수 있습니다.
                    </p>
                  </div>
                  <Button
                    onClick={() => {
                      if (onRequestConnect) onRequestConnect(activeProvider)
                      else onClose()
                    }}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                  >
                    허브에서 연결하기
                  </Button>
                </div>
              ) : isLoading ? (
                <div className="flex items-center justify-center h-48">
                  <RefreshCw className="w-7 h-7 text-indigo-400 animate-spin" />
                </div>
              ) : (
                <AnimatePresence mode="wait">
                  {/* CORE TAB */}
                  {activeTab === 'core' && (
                    <motion.div
                      key={`core-${activeProvider}`}
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      className="space-y-8"
                    >
                      <section>
                        <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 mb-3">
                          <Filter className="w-5 h-5 text-indigo-500" /> 동기화 방향 제어
                        </h3>
                        <div className="grid grid-cols-1 gap-3">
                          <RadioOption
                            selected={settings.direction === 'TWO_WAY'}
                            onClick={() => updateSetting('direction', 'TWO_WAY')}
                            icon={<ArrowRightLeft className="w-5 h-5" />}
                            title="양방향 동기화"
                            desc="양쪽의 변경 사항을 상호 적용합니다."
                          />
                          <RadioOption
                            selected={settings.direction === 'EXPORT_ONLY'}
                            onClick={() => updateSetting('direction', 'EXPORT_ONLY')}
                            icon={<ArrowUpFromLine className="w-5 h-5" />}
                            title="내보내기 전용"
                            desc={`Calentask의 일정만 ${
                              activeProvider === 'naver_caldav' ? 'Naver' : 'Google'
                            } 캘린더로 전송합니다.`}
                          />
                          <RadioOption
                            selected={settings.direction === 'IMPORT_ONLY'}
                            onClick={() => updateSetting('direction', 'IMPORT_ONLY')}
                            icon={<ArrowDownToLine className="w-5 h-5" />}
                            title="가져오기 전용"
                            desc={`${
                              activeProvider === 'naver_caldav' ? 'Naver' : 'Google'
                            } 캘린더의 일정만 Calentask로 가져옵니다.`}
                          />
                        </div>
                      </section>

                      <section>
                        <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 mb-3">
                          <Shield className="w-5 h-5 text-indigo-500" /> 데이터 충돌 해결 전략
                        </h3>
                        <div className="grid grid-cols-1 gap-3">
                          <RadioOption
                            selected={settings.conflictStrategy === 'LATEST_WINS'}
                            onClick={() => updateSetting('conflictStrategy', 'LATEST_WINS')}
                            title="최근 수정 내용 우선"
                            desc="수정 시간이 더 늦은 데이터를 최종본으로 간주합니다."
                          />
                          <RadioOption
                            selected={settings.conflictStrategy === 'CALENTASK_WINS'}
                            onClick={() => updateSetting('conflictStrategy', 'CALENTASK_WINS')}
                            title="항상 Calentask 우선"
                            desc="같은 일정을 양쪽에서 동시에 고쳤을 때만 Calentask 내용을 유지합니다(외부 새 일정 수입은 유지)."
                          />
                          <RadioOption
                            selected={settings.conflictStrategy === 'REMOTE_WINS'}
                            onClick={() => updateSetting('conflictStrategy', 'REMOTE_WINS')}
                            title={`항상 ${
                              activeProvider === 'naver_caldav' ? 'Naver' : 'Google'
                            } 우선`}
                            desc="같은 일정을 양쪽에서 동시에 고쳤을 때 외부 캘린더의 변경 내용을 우선 적용합니다."
                          />
                        </div>
                      </section>

                      <section>
                        <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 mb-2">
                          <ArrowDownToLine className="w-5 h-5 text-indigo-500" /> 외부 캘린더 수신 범위
                        </h3>

                        {useV2ForActive ? (
                          <>
                            <p className="text-xs text-slate-500 mb-3 leading-relaxed">
                              Calentask가 변경 사항을 가져올 외부 캘린더를 선택합니다. 기본 쓰기 캘린더는 자동으로 동기화에 포함됩니다.
                            </p>
                            <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-1">
                              {localCalendarList.map((cal) => {
                                const enabled = cal.syncRole !== 'ignore'
                                return (
                                  <button
                                    key={cal.id}
                                    type="button"
                                    disabled={cal.isDefaultWrite}
                                    onClick={() => handleToggleCalendarSyncRole(cal)}
                                    className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all disabled:opacity-90 ${
                                      enabled
                                        ? 'bg-indigo-50 border-indigo-300'
                                        : 'bg-white border-slate-200 hover:border-slate-300'
                                    }`}
                                  >
                                    <span
                                      className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                                      style={{ backgroundColor: cal.backgroundColor || '#94a3b8' }}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-sm font-semibold text-slate-800 truncate">
                                          {cal.summary}
                                        </span>
                                        {cal.isDefaultWrite && (
                                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                            기본 쓰기
                                          </span>
                                        )}
                                        {!cal.isWritable && (
                                          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                            읽기 전용
                                          </span>
                                        )}
                                        {cal.mirrorSuspect && (
                                          <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                            미러 의심
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {enabled && (
                                      <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="text-xs sm:text-sm text-slate-500 mb-4 leading-relaxed">
                              외부 앱에서 캘린더를 따로 고르지 않고 일정을 만들면 보통 구글 <b>기본 캘린더</b>에 저장됩니다.
                              여기에서 선택한 캘린더의 변경 사항까지 Calentask가 실시간으로 받아옵니다.
                            </p>

                            <button
                              type="button"
                              onClick={() =>
                                updateSetting(
                                  'includePrimaryInImport',
                                  !(settings.includePrimaryInImport !== false)
                                )
                              }
                              className={`w-full flex items-start gap-4 p-4 rounded-2xl border text-left transition-all ${
                                settings.includePrimaryInImport !== false
                                  ? 'bg-indigo-50 border-indigo-300 shadow-sm'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div
                                className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-colors ${
                                  settings.includePrimaryInImport !== false
                                    ? 'bg-indigo-600 border-indigo-600'
                                    : 'border-slate-300'
                                }`}
                              >
                                {settings.includePrimaryInImport !== false && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-slate-800 text-sm sm:text-base">
                                  구글 기본 캘린더도 받아오기
                                </div>
                                <div className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                                  {effectiveSyncMode === 'google_only'
                                    ? '권장. 끄면 네이버 등 외부 서비스에서 등록한 일정이 Calentask로 들어오지 않습니다.'
                                    : '권장. Google 기본 캘린더에 등록된 외부 일정을 Calentask로 함께 가져옵니다.'}
                                </div>
                              </div>
                            </button>

                            {localCalendarList.length > 0 && (
                              <div className="mt-4">
                                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                                  추가 수신 캘린더
                                </div>
                                <div className="grid grid-cols-1 gap-2 max-h-64 overflow-y-auto pr-1">
                                  {localCalendarList.map((cal) => {
                                    const selected = (settings.importCalendarIds || []).includes(cal.id)
                                    return (
                                      <button
                                        key={cal.id}
                                        type="button"
                                        onClick={() => {
                                          const current: string[] = settings.importCalendarIds || []
                                          updateSetting(
                                            'importCalendarIds',
                                            selected
                                              ? current.filter((id) => id !== cal.id)
                                              : [...current, cal.id]
                                          )
                                        }}
                                        className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all ${
                                          selected
                                            ? 'bg-indigo-50 border-indigo-300'
                                            : 'bg-white border-slate-200 hover:border-slate-300'
                                        }`}
                                      >
                                        <span
                                          className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                                          style={{
                                            backgroundColor: cal.backgroundColor || '#94a3b8',
                                          }}
                                        />
                                        <span className="text-sm font-semibold text-slate-700 truncate flex-1">
                                          {cal.summary}
                                        </span>
                                        {cal.primary && (
                                          <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md shrink-0">
                                            기본
                                          </span>
                                        )}
                                        {selected && (
                                          <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                                        )}
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </section>
                    </motion.div>
                  )}

                  {/* GROUP TAB */}
                  {activeTab === 'group' && (
                    <motion.div
                      key={`group-${activeProvider}`}
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      className="space-y-6"
                    >
                      <div className="bg-indigo-50 border border-indigo-100 p-4 rounded-2xl flex items-start gap-3.5">
                        <FolderTree className="w-6 h-6 text-indigo-500 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <h4 className="font-bold text-indigo-900 text-base">그룹 및 라우팅 관리</h4>
                          <p className="text-xs text-indigo-800/85 leading-relaxed">
                            카테고리를 원하는 캘린더 그룹으로 끌어다 놓으세요. 번호(<b>#1, #2...</b>)는 하나의 일정에 카테고리가 여러 개 있을 때 어느 캘린더로 보낼지 정하는 전역 우선순위입니다.
                          </p>
                          <p className="text-[11px] font-semibold text-indigo-900">
                            🔒 비공개(&lsquo;바쁨&rsquo;) 설정은 현재 선택한 프로바이더({activeProvider === 'naver_caldav' ? 'Naver CalDAV' : 'Google'})에만 적용됩니다.
                          </p>
                        </div>
                      </div>

                      {/* 다시 보내기 블록 (syncMode 문구 분기) */}
                      <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl">
                        <div className="flex items-start gap-3.5">
                          <ArrowUpFromLine className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <h4 className="font-bold text-emerald-900 text-sm sm:text-base">
                              {activeProvider === 'naver_caldav'
                                ? 'Naver 캘린더로 전체 일정 다시 보내기'
                                : effectiveSyncMode === 'google_only'
                                  ? '외부 캘린더(네이버 등)로 다시 보내기'
                                  : 'Google 캘린더로 전체 일정 다시 보내기'}
                            </h4>
                            <p className="text-xs text-emerald-800/90 mt-1 leading-relaxed">
                              {activeProvider === 'naver_caldav'
                                ? 'Calentask에는 정상인데 네이버 캘린더에 일부 일정이 누락됐을 때 모든 일정을 CalDAV로 강제 재전송합니다.'
                                : effectiveSyncMode === 'google_only'
                                  ? '구글에는 정상인데 네이버 등 외부 구독 앱에 일정이 보이지 않을 때, 수정 시각을 갱신해 다시 가져가게 합니다.'
                                  : '구글 캘린더로 모든 일정을 강제 재전송해 누락된 일정을 복구합니다.'}
                            </p>
                            {activeProvider === 'google' && effectiveSyncMode === 'google_only' && (
                              <p className="text-[11px] text-emerald-700/80 mt-1.5 leading-relaxed">
                                네이버 캘린더는 구글 구독 갱신 주기에 따라 10~30분 정도 걸릴 수 있습니다.
                              </p>
                            )}
                            <Button
                              size="sm"
                              onClick={() =>
                                forceResend(
                                  useV2ForActive && activeConn
                                    ? { connectionId: activeConn.id }
                                    : {}
                                )
                              }
                              className="mt-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                            >
                              <ArrowUpFromLine className="w-4 h-4 mr-1.5" /> 전체 일정 다시 보내기
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* 기본 대상 캘린더 */}
                      <div
                        className={`p-4 rounded-2xl border ${
                          unassignedCount > 0
                            ? 'bg-amber-50 border-amber-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <CalendarDays
                            className={`w-5 h-5 shrink-0 mt-0.5 ${
                              unassignedCount > 0 ? 'text-amber-500' : 'text-slate-400'
                            }`}
                          />
                          <div className="flex-1 min-w-0">
                            <h4 className="font-bold text-slate-900 text-sm sm:text-base">
                              기본 대상 캘린더 (is_default_write)
                            </h4>
                            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                              아래 그룹에 배정되지 않은 카테고리 일정과 미분류 일정이 여기로 저장됩니다.
                              {unassignedCount > 0 && (
                                <b className="text-amber-700">
                                  {' '}
                                  현재 미배정 카테고리가 {unassignedCount}개 있습니다.
                                </b>
                              )}
                            </p>

                            <select
                              value={actualDefaultCalendarKey}
                              onChange={(e) => handleChangeDefaultCalendar(e.target.value)}
                              disabled={isChangingDefault || writableCalendars.length === 0}
                              className="mt-3 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 disabled:opacity-50"
                            >
                              {writableCalendars.length === 0 && (
                                <option value="">쓰기 가능한 캘린더가 없습니다</option>
                              )}
                              {writableCalendars.map((cal) => (
                                <option key={cal.id} value={cal.id}>
                                  {cal.summary}
                                  {cal.primary ? ' (기본)' : ''}
                                </option>
                              ))}
                            </select>

                            {effectiveSyncMode === 'google_only' && (
                              <p className="text-[11px] text-slate-500 mt-2.5 leading-relaxed">
                                💡 네이버 앱에서 Google 각 캘린더가 체크되어 있어야 일정이 보입니다.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 접이식 다중 카테고리 우선순위(위쪽 우선) 패널 */}
                      {assignedRoutesForPriorityList.length > 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setIsPriorityPanelOpen((v) => !v)}
                            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
                          >
                            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800">
                              <ListOrdered className="w-4 h-4 text-indigo-600" />
                              다중 카테고리 우선순위 (위쪽 우선 · {assignedRoutesForPriorityList.length}개)
                            </div>
                            {isPriorityPanelOpen ? (
                              <ChevronUp className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            )}
                          </button>

                          {isPriorityPanelOpen && (
                            <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-1.5">
                              <p className="text-[11px] text-slate-500 mb-2">
                                한 일정에 카테고리가 여러 개 지정됐을 때, 번호가 빠른(#1에 가까운) 카테고리의 캘린더가 목적지가 됩니다.
                              </p>
                              {assignedRoutesForPriorityList.map((route, idx) => {
                                const cat = categories.find((c) => c.id === route.categoryId)
                                const cal = writableCalendars.find((c) => c.id === route.calendarKey)
                                if (!cat) return null
                                return (
                                  <div
                                    key={route.categoryId}
                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="text-[11px] font-black text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded">
                                        #{idx + 1}
                                      </span>
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: cat.hex_color }}
                                      />
                                      <span className="text-xs font-bold text-slate-800 truncate">
                                        {cat.name}
                                      </span>
                                      <span className="text-[11px] text-slate-400 truncate">
                                        → {cal?.summary || route.calendarKey}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => movePriorityItem(route.categoryId, -1)}
                                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                        title="우선순위 올리기"
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === assignedRoutesForPriorityList.length - 1}
                                        onClick={() => movePriorityItem(route.categoryId, 1)}
                                        className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                        title="우선순위 내리기"
                                      >
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Capability 분기: Google 새 캘린더 생성 vs Naver 새로고침 안내 */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        {!canCreateCalendar && !canEditCalendarMeta ? (
                          <div className="flex-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                            <span>
                              새 캘린더 추가·이름·색상 변경은 네이버 캘린더에서 진행한 뒤 새로고침하세요.
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={isRefreshingCalendars}
                              onClick={handleRefreshCalendars}
                              className="shrink-0 font-semibold"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 mr-1.5 ${
                                  isRefreshingCalendars ? 'animate-spin' : ''
                                }`}
                              />
                              캘린더 목록 새로고침
                            </Button>
                          </div>
                        ) : (
                          <div className="flex-1 flex justify-end">
                            <Button
                              size="sm"
                              onClick={() => {
                                setNewCalendarName('')
                                setIsCreateDialogOpen(true)
                              }}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm rounded-xl px-4 flex items-center gap-1.5 font-semibold"
                            >
                              <Plus className="w-4 h-4" />
                              새 캘린더 그룹 생성
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* 드롭 가능한 쓰기 가능 캘린더 그룹들 */}
                      <DndContext
                        sensors={sensors}
                        collisionDetection={pointerWithin}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDragEnd={handleDragEnd}
                      >
                        <div className="grid grid-cols-1 gap-5 pb-6">
                          {writableCalendars.map((cal, idx) => (
                            <DroppableCalendarGroup
                              key={cal.id}
                              calendar={cal}
                              categories={localGroups[cal.id] || []}
                              privacyMapping={settings.privacyMapping || {}}
                              priorityMap={globalPriorityMap}
                              canEditMeta={canEditCalendarMeta}
                              canMoveUp={idx > 0}
                              canMoveDown={idx < writableCalendars.length - 1}
                              onMoveCalendar={(dir: -1 | 1) => moveCalendarCardOrder(cal.id, dir)}
                              onTogglePrivacy={(catId: string, val: boolean) =>
                                updatePrivacyMapping(catId, val)
                              }
                              onUpdateCalendarMeta={async (
                                summary?: string,
                                backgroundColor?: string
                              ) => {
                                if (useV2ForActive && activeConn) {
                                  await updateGoogleCalendarMetaV2Action(
                                    activeConn.id,
                                    cal.id,
                                    summary,
                                    backgroundColor
                                  )
                                } else {
                                  await updateGoogleCalendarMetaAction(
                                    cal.id,
                                    summary,
                                    backgroundColor
                                  )
                                }
                                setLocalCalendarList((prev) =>
                                  prev.map((item) =>
                                    item.id === cal.id
                                      ? {
                                          ...item,
                                          ...(summary !== undefined ? { summary } : {}),
                                          ...(backgroundColor !== undefined
                                            ? { backgroundColor }
                                            : {}),
                                        }
                                      : item
                                  )
                                )
                              }}
                              onRequestDelete={() => setDeleteCalendarTarget(cal)}
                            />
                          ))}

                          <DroppableCalendarGroup
                            calendar={{
                              id: 'unassigned',
                              summary: '🚫 미배정 카테고리 (기본 대상 캘린더로 이동)',
                              primary: false,
                              isWritable: true,
                            }}
                            categories={localGroups.unassigned || []}
                            privacyMapping={settings.privacyMapping || {}}
                            priorityMap={globalPriorityMap}
                            canEditMeta={false}
                            canMoveUp={false}
                            canMoveDown={false}
                            onTogglePrivacy={(catId: string, val: boolean) =>
                              updatePrivacyMapping(catId, val)
                            }
                          />
                        </div>

                        <DragOverlay
                          dropAnimation={{
                            duration: 250,
                            easing: 'ease',
                            sideEffects: defaultDropAnimationSideEffects({
                              styles: { active: { opacity: '0.4' } },
                            }),
                          }}
                        >
                          {activeDragItem ? (
                            <div className="bg-white border-2 border-indigo-500 shadow-2xl rounded-xl p-3 flex items-center gap-3 w-full sm:w-[300px] scale-105 cursor-grabbing pointer-events-none">
                              <GripVertical className="w-5 h-5 text-indigo-400" />
                              <div
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: activeDragItem.hex_color }}
                              />
                              <span className="font-bold text-slate-800 text-sm truncate">
                                {activeDragItem.name}
                              </span>
                            </div>
                          ) : null}
                        </DragOverlay>
                      </DndContext>

                      {/* 읽기 전용 캘린더 목록 안내 (드롭 불가) */}
                      {readOnlyCalendars.length > 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                          <div className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5" />
                            읽기 전용 구독 캘린더 (내보내기·드롭 제외됨)
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {readOnlyCalendars.map((c) => (
                              <span
                                key={c.id}
                                className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600"
                              >
                                <span
                                  className="w-2 h-2 rounded-full"
                                  style={{ backgroundColor: c.backgroundColor || '#94a3b8' }}
                                />
                                {c.summary}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}

                  {/* DANGER TAB */}
                  {activeTab === 'danger' && (
                    <motion.div
                      key={`danger-${activeProvider}`}
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      className="space-y-6"
                    >
                      {activeProvider === 'google' ? (
                        <>
                          <div className="bg-red-50 border border-red-200 p-5 sm:p-6 rounded-3xl">
                            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
                              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center shrink-0">
                                <Trash2 className="w-6 h-6 text-red-600" />
                              </div>
                              <div>
                                <h3 className="text-lg font-bold text-red-900 mb-2">
                                  Google 동기화 데이터 일괄 초기화
                                </h3>
                                <p className="text-sm text-red-800 mb-4 leading-relaxed">
                                  구글 계정 연동은 유지한 상태에서, Calentask를 통해 구글 캘린더로 넘어간 모든 일정 데이터만 삭제합니다.
                                </p>
                                <Button
                                  onClick={() => setIsClearConfirmOpen(true)}
                                  disabled={isClearing}
                                  className="bg-red-600 hover:bg-red-700 text-white w-full sm:w-auto"
                                >
                                  {isClearing ? '초기화 중...' : 'Google 동기화 일정 모두 지우기'}
                                </Button>
                              </div>
                            </div>
                          </div>

                          <div className="bg-amber-50 border border-amber-200 p-5 rounded-2xl flex items-start gap-4">
                            <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <h3 className="text-lg font-bold text-amber-900 mb-2">
                                Google 중복 사본 정리
                              </h3>
                              <p className="text-sm text-amber-800 mb-4 leading-relaxed">
                                같은 일정이 구글 캘린더에 여러 개 보일 때만 사용하세요. 평소 동기화는 안전을 위해 구글 이벤트를 자동 삭제하지 않습니다.
                                {effectiveSyncMode === 'google_only' && (
                                  <b> 네이버 등 Google을 구독 중인 외부 앱에서도 이 삭제가 반영됩니다.</b>
                                )}
                              </p>
                              <Button
                                onClick={() => setIsReconcileConfirmOpen(true)}
                                disabled={isReconciling}
                                variant="outline"
                                className="border-amber-300 text-amber-800 hover:bg-amber-100 w-full sm:w-auto"
                              >
                                {isReconciling ? '정리 중...' : '중복 사본 정리하기'}
                              </Button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 space-y-3">
                          <h3 className="text-base font-extrabold text-amber-950 flex items-center gap-2">
                            <AlertTriangle className="w-5 h-5 text-amber-600" />
                            Naver CalDAV 연결 및 사본 관리
                          </h3>
                          <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                            네이버 캘린더와의 전체 연결 해지(또는 내보낸 일정 일괄 정리)는{' '}
                            <b>외부 캘린더 연동 허브 → Naver 카드 → 연결 해제 ▾</b>에서 안전하게 실행할 수 있습니다.
                            특정 일정만 연결을 끊거나 재전송하려면 <b>히스토리 관리</b> 탭을 이용하세요.
                          </p>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </div>

          {/* 하단 액션 바 (whitespace-nowrap 제거, 모바일 줄바꿈 허용) */}
          <div className="flex flex-col sm:flex-row items-center justify-between px-4 sm:px-6 py-3.5 border-t border-slate-200/60 bg-slate-50/85 gap-3 shrink-0">
            <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-slate-500 font-medium w-full sm:w-auto text-center sm:text-left">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span>변경한 모든 설정은 실시간으로 자동 저장됩니다.</span>
            </div>
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <Button
                variant="outline"
                onClick={onClose}
                className="flex-1 sm:flex-none border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                닫기
              </Button>
              {onStartSync && isActiveConnected && (
                <Button
                  onClick={onStartSync}
                  className="flex-1 sm:flex-none bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                >
                  🚀 지금 동기화 시작하기
                </Button>
              )}
            </div>
          </div>

          {/* 과거 일정 마이그레이션 3선택지 프롬프트 */}
          <AnimatePresence>
            {migrationPrompt && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md"
              >
                <motion.div
                  initial={{ scale: 0.94, y: 12 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.94, y: 12 }}
                  className="bg-white rounded-3xl shadow-2xl p-6 sm:p-7 max-w-md w-full border border-indigo-100 space-y-5"
                >
                  <div className="w-12 h-12 bg-indigo-100 rounded-2xl flex items-center justify-center mx-auto text-indigo-600">
                    <ArrowRightLeft className="w-6 h-6" />
                  </div>
                  <div className="text-center space-y-2">
                    <h3 className="text-lg font-extrabold text-slate-900">기존 일정 캘린더 이동</h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {migrationPrompt.count !== null ? (
                        <>
                          기존 일정 <b>{migrationPrompt.count}건</b>이{' '}
                          <b>[{migrationPrompt.oldName}]</b> → <b>[{migrationPrompt.newName}]</b>{' '}
                          캘린더로 이동 대상입니다. 어떻게 반영할까요?
                        </>
                      ) : (
                        <>
                          <b>[{migrationPrompt.oldName}]</b>에서 <b>[{migrationPrompt.newName}]</b>
                          (으)로 라우팅이 바뀌었습니다. 기존에 동기화된 일정도 새 캘린더로 옮길까요?
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    <Button
                      onClick={() => handleMigrationChoice('move')}
                      disabled={isMigrating}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 text-white h-11 rounded-xl font-bold"
                    >
                      {isMigrating
                        ? '이동 준비 중...'
                        : migrationPrompt.count !== null
                          ? `네, 기존 ${migrationPrompt.count}건도 이동`
                          : '네, 기존 일정도 이동'}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={isMigrating}
                      onClick={() => handleMigrationChoice('future_only')}
                      className="w-full h-11 rounded-xl font-semibold border-slate-200 text-slate-700"
                    >
                      아니오, 새 일정부터 적용
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={isMigrating}
                      onClick={() => handleMigrationChoice('cancel')}
                      className="w-full h-10 rounded-xl font-semibold text-slate-500"
                    >
                      취소 (원래 위치로)
                    </Button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>

      {/* Google 새 캘린더 생성 Dialog (prompt 대체) */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>새 Google 캘린더 생성</DialogTitle>
            <DialogDescription className="text-xs">
              Google 계정에 새 서브 캘린더를 추가합니다.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={newCalendarName}
            onChange={(e) => setNewCalendarName(e.target.value)}
            placeholder="예: 업무, 스터디, 개인"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newCalendarName.trim()) {
                handleCreateCalendarSubmit()
              }
            }}
          />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
              취소
            </Button>
            <Button
              disabled={isCreatingCalendar || !newCalendarName.trim()}
              onClick={handleCreateCalendarSubmit}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
            >
              {isCreatingCalendar ? '생성 중...' : '생성'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* mirror_suspect 활성화 경고 Dialog */}
      <Dialog
        open={mirrorConfirmCal !== null}
        onOpenChange={(open) => {
          if (!open) setMirrorConfirmCal(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              외부 구독(미러) 캘린더 확인
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-1 leading-relaxed">
              <b>{mirrorConfirmCal?.summary}</b> 캘린더는 다른 외부 캘린더(Google 등)를 구독 중인 캘린더로 보입니다.
              동기화를 켜면 이미 연결된 일정이 중복으로 유입될 수 있습니다. 그래도 활성화할까요?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMirrorConfirmCal(null)}>
              취소
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
              onClick={async () => {
                const target = mirrorConfirmCal
                setMirrorConfirmCal(null)
                if (target) await handleToggleCalendarSyncRole(target, true)
              }}
            >
              감수하고 활성화
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Google 캘린더 삭제 확인 Dialog */}
      <Dialog
        open={deleteCalendarTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteCalendarTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>캘린더 영구 삭제</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-1 leading-relaxed">
              &lsquo;{deleteCalendarTarget?.summary}&rsquo; 캘린더를 Google에서 영구 삭제합니다.
              배정된 카테고리는 미배정 상태로 전환됩니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteCalendarTarget(null)}>
              취소
            </Button>
            <Button
              onClick={handleDeleteCalendarGroupConfirm}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              영구 삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Google 전체 데이터 초기화 확인 Dialog */}
      <Dialog open={isClearConfirmOpen} onOpenChange={setIsClearConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-rose-900">Google 동기화 일정 일괄 삭제</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-1 leading-relaxed">
              Google 캘린더로 동기화된 모든 Calentask 일정을 삭제합니다. 이 작업은 되돌릴 수 없습니다.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsClearConfirmOpen(false)}>
              취소
            </Button>
            <Button
              disabled={isClearing}
              onClick={handleClearDataConfirm}
              className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
            >
              {isClearing ? '삭제 중...' : '모두 삭제'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Google 중복 사본 정리 확인 Dialog */}
      <Dialog open={isReconcileConfirmOpen} onOpenChange={setIsReconcileConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Google 중복 사본 정리</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-1 leading-relaxed">
              구글 캘린더에 남아 있는 중복 사본 1회 최대 20건을 정리합니다.
              {effectiveSyncMode === 'google_only' &&
                ' 네이버 등 Google을 구독 중인 외부 캘린더에도 이 삭제가 그대로 반영됩니다.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsReconcileConfirmOpen(false)}>
              취소
            </Button>
            <Button
              disabled={isReconciling}
              onClick={handleReconcileDuplicatesConfirm}
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              {isReconciling ? '정리 중...' : '정리 실행'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AnimatePresence>
  )
}

function DroppableCalendarGroup({
  calendar,
  categories,
  privacyMapping,
  priorityMap,
  canEditMeta,
  canMoveUp,
  canMoveDown,
  onMoveCalendar,
  onTogglePrivacy,
  onUpdateCalendarMeta,
  onRequestDelete,
}: {
  calendar: UnifiedCalendarItem
  categories: CategoryItem[]
  privacyMapping: Record<string, boolean>
  priorityMap: Record<string, number>
  canEditMeta: boolean
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveCalendar?: (dir: -1 | 1) => void
  onTogglePrivacy: (catId: string, val: boolean) => void
  onUpdateCalendarMeta?: (summary?: string, backgroundColor?: string) => Promise<void>
  onRequestDelete?: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `cal_${calendar.id}` })
  const [editSummary, setEditSummary] = useState(calendar.summary)
  const [isOpenPopover, setIsOpenPopover] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle')
  const isUnassigned = calendar.id === 'unassigned'

  const handleSaveMeta = async (colorHex?: string) => {
    if (isUnassigned || !onUpdateCalendarMeta) return
    setUpdateStatus('syncing')
    try {
      await onUpdateCalendarMeta(colorHex ? undefined : editSummary, colorHex)
      setUpdateStatus('success')
      if (!colorHex) setIsOpenPopover(false)
      setTimeout(() => setUpdateStatus('idle'), 1500)
    } catch (err) {
      setUpdateStatus('error')
      const msg = err instanceof Error ? err.message : '설정 업데이트 실패'
      toast.error(msg)
      setTimeout(() => setUpdateStatus('idle'), 1500)
    }
  }

  return (
    <div
      ref={setNodeRef}
      className={`relative rounded-3xl border-2 transition-all duration-300 flex flex-col ${
        isOver ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200/60 bg-slate-50/30'
      }`}
    >
      <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200/50 bg-white/75 rounded-t-[1.3rem] gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-slate-100">
            {isUnassigned ? (
              <FolderTree className="w-4 h-4 text-slate-400" />
            ) : (
              <div
                className="w-4 h-4 rounded-full shadow-sm"
                style={{ backgroundColor: calendar.backgroundColor || '#6366f1' }}
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`font-extrabold text-sm sm:text-base truncate ${
                  isUnassigned ? 'text-slate-500' : 'text-slate-800'
                }`}
              >
                {calendar.summary}
              </span>
              {calendar.isDefaultWrite && !isUnassigned && (
                <span className="text-[10px] font-bold bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded shrink-0">
                  기본 쓰기
                </span>
              )}
            </div>
          </div>
        </div>

        {!isUnassigned && (
          <div className="flex items-center gap-1 shrink-0">
            {onMoveCalendar && (
              <>
                <button
                  type="button"
                  disabled={!canMoveUp}
                  onClick={() => onMoveCalendar(-1)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30"
                  title="캘린더 우선순위 위로"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={!canMoveDown}
                  onClick={() => onMoveCalendar(1)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30"
                  title="캘린더 우선순위 아래로"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </>
            )}

            {canEditMeta && (
              <Popover
                open={isOpenPopover}
                onOpenChange={(open) => {
                  setIsOpenPopover(open)
                  if (open) setEditSummary(calendar.summary)
                }}
              >
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                      title="캘린더 이름·색상 변경"
                    />
                  }
                >
                  <Settings2 className="w-4 h-4 sm:w-5 sm:h-5" />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 p-4 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                      <span>캘린더 이름</span>
                      {updateStatus === 'syncing' && (
                        <span className="text-indigo-500 flex items-center gap-1">
                          <RefreshCw className="w-3 h-3 animate-spin" /> 저장 중
                        </span>
                      )}
                      {updateStatus === 'success' && (
                        <span className="text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> 저장됨
                        </span>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <Button
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => handleSaveMeta()}
                        disabled={updateStatus === 'syncing'}
                      >
                        저장
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {GOOGLE_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`w-6 h-6 rounded-full border border-black/10 transition-all ${
                          calendar.backgroundColor === c.hex ||
                          (!calendar.backgroundColor && c.hex === '#6366f1')
                            ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110'
                            : 'hover:scale-110 opacity-75 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c.hex }}
                        onClick={() => handleSaveMeta(c.hex)}
                      />
                    ))}
                  </div>

                  {!calendar.primary && onRequestDelete && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => {
                        setIsOpenPopover(false)
                        onRequestDelete()
                      }}
                    >
                      <Trash2 className="w-4 h-4 mr-1.5" /> 캘린더 삭제
                    </Button>
                  )}
                </PopoverContent>
              </Popover>
            )}
          </div>
        )}
      </div>

      <div className="p-2.5 sm:p-4 min-h-[76px] flex flex-col gap-2">
        <SortableContext
          items={categories.map((c) => `cat_${c.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {categories.length === 0 ? (
            <div className="text-center text-slate-400 text-xs sm:text-sm py-6 border-2 border-dashed border-slate-200 rounded-2xl">
              여기로 카테고리를 드래그해 배치하세요
            </div>
          ) : (
            categories.map((cat) => (
              <SortableCategory
                key={cat.id}
                category={cat}
                priorityRank={priorityMap[cat.id]}
                isPrivate={Boolean(privacyMapping?.[cat.id])}
                onTogglePrivacy={(val: boolean) => onTogglePrivacy(cat.id, val)}
              />
            ))
          )}
        </SortableContext>
      </div>
    </div>
  )
}

function SortableCategory({
  category,
  priorityRank,
  isPrivate,
  onTogglePrivacy,
}: {
  category: CategoryItem
  priorityRank?: number
  isPrivate: boolean
  onTogglePrivacy: (val: boolean) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `cat_${category.id}`,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center justify-between gap-2 p-2.5 sm:p-3 bg-white border rounded-xl min-w-0 relative z-10 ${
        isDragging
          ? 'shadow-inner border-dashed bg-slate-50/80 z-20'
          : 'shadow-sm hover:border-indigo-200 hover:shadow-md transition-shadow'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div
          {...listeners}
          {...attributes}
          className="cursor-grab active:cursor-grabbing text-slate-300 hover:text-indigo-400 transition-colors touch-none shrink-0 p-1"
        >
          <GripVertical className="w-4 h-4 sm:w-5 sm:h-5" />
        </div>
        {typeof priorityRank === 'number' && (
          <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0">
            #{priorityRank}
          </span>
        )}
        <div
          className="w-3 h-3 rounded-full shrink-0"
          style={{ backgroundColor: category.hex_color }}
        />
        <span className="font-bold text-xs sm:text-sm text-slate-700 truncate">
          {category.name}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onTogglePrivacy(!isPrivate)}
        title={
          isPrivate
            ? "외부 캘린더에 제목·메모를 숨기고 '바쁨(Private)'으로만 전송합니다"
            : '제목과 메모를 그대로 외부 캘린더에 공개 전송합니다'
        }
        className={`inline-flex items-center justify-center gap-1 min-h-[38px] min-w-[44px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors shrink-0 ${
          isPrivate
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
        }`}
      >
        {isPrivate ? (
          <>
            <Lock className="w-3.5 h-3.5" />
            <span>바쁨으로 숨김</span>
          </>
        ) : (
          <>
            <Unlock className="w-3.5 h-3.5" />
            <span>공개</span>
          </>
        )}
      </button>
    </div>
  )
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  variant = 'default',
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  label: string
  variant?: 'default' | 'danger'
}) {
  const activeClasses =
    variant === 'danger'
      ? 'bg-red-100 text-red-700 border-red-200 shadow-sm'
      : 'bg-white text-indigo-700 font-bold border-slate-200 shadow-sm'
  const inactiveClasses =
    variant === 'danger'
      ? 'text-red-500 hover:bg-red-50 border-transparent'
      : 'text-slate-500 hover:bg-slate-100 border-transparent'
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2.5 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl border transition-all text-xs sm:text-sm ${
        active ? activeClasses : inactiveClasses
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className={`truncate ${active ? 'font-bold' : 'font-medium'}`}>{label}</span>
    </button>
  )
}

function RadioOption({
  selected,
  onClick,
  icon,
  title,
  desc,
}: {
  selected: boolean
  onClick: () => void
  icon?: ReactNode
  title: string
  desc: string
}) {
  return (
    <div
      onClick={onClick}
      className={`flex items-start gap-3.5 p-3.5 sm:p-4 rounded-2xl border-2 cursor-pointer transition-all ${
        selected
          ? 'border-indigo-500 bg-indigo-50/50 shadow-[0_0_15px_-3px_rgba(99,102,241,0.2)]'
          : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
      }`}
    >
      <div
        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
          selected ? 'border-indigo-600' : 'border-slate-300'
        }`}
      >
        {selected && <div className="w-2.5 h-2.5 bg-indigo-600 rounded-full" />}
      </div>
      <div className="flex-1 min-w-0">
        <h4 className={`font-bold text-sm sm:text-base flex items-center gap-2 ${selected ? 'text-indigo-900' : 'text-slate-700'}`}>
          {icon} {title}
        </h4>
        <p className={`text-xs sm:text-sm mt-1 leading-relaxed ${selected ? 'text-indigo-700/80' : 'text-slate-500'}`}>
          {desc}
        </p>
      </div>
    </div>
  )
}
