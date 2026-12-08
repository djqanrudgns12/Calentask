'use client'

import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  RefreshCw,
  ArrowRightLeft,
  ArrowDownToLine,
  ArrowUpFromLine,
  Unlock,
} from 'lucide-react'
import {
  getGoogleSyncSettingsAction,
  updateGoogleSyncSettingsAction,
  createGoogleCalendarAction,
  updateGoogleCalendarMetaAction,
  deleteGoogleCalendarAction,
  migrateActivitiesBetweenCalendarsAction,
  startGoogleSyncAction,
  reconcileGoogleDuplicatesAction,
} from '@/app/actions/calendar'
import {
  clearGoogleSyncDataV2Action,
  updateConnectionSettingsV2Action,
  refreshConnectionCalendarsAction,
  previewRouteMigrationAction,
  applyRouteMigrationAction,
  applyRouteChangeV2Action,
  activateRouteTargetCalendarAction,
  createGoogleCalendarV2Action,
  updateGoogleCalendarMetaV2Action,
  deleteGoogleCalendarV2Action,
  reconcileGoogleDuplicatesV2Action,
  type IntegrationConnectionDTO,
  type SyncMode,
} from '@/app/actions/syncIntegrations'
import { GOOGLE_EVENT_COLORS, nearestGoogleColorId } from '@/lib/sync/colors'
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
import { DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'
import {
  ConfirmAlertDialog,
  EmptyState,
  MacIcon,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { SyncHistoryTab } from './SyncHistoryTab'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
  rectIntersection,
  type CollisionDetection,
  type UniqueIdentifier,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDroppable,
  defaultDropAnimationSideEffects,
  type DragStartEvent,
  type DragOverEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  rectSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable'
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
  eventColorMode?: 'off' | 'category_and_activity'
  colorMapping?: Record<string, string>
  calendarOrderKeys?: string[]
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
  /** R20: 원격에서 최근 새로 감지된 캘린더 */
  detectedRecently?: boolean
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
  onStartSync?: (provider?: ProviderId) => void
  calendarList: RawGoogleCalendarItem[]
  categories: CategoryItem[]
  initialProvider?: ProviderId
  initialTab?: 'core' | 'group' | 'history' | 'danger'
  initialHistoryLinkFilter?: 'all' | 'synced' | 'attention' | 'pending' | 'detached'
  onRequestConnect?: (provider: ProviderId) => void
}

export function AdvancedSyncSettingsModal(props: AdvancedSyncSettingsModalProps) {
  if (!props.isOpen) return null
  return (
    <AdvancedSyncSettingsModalInner
      key={`${props.initialProvider ?? 'google'}:${props.initialTab ?? 'core'}:${props.initialHistoryLinkFilter ?? 'all'}`}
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
  initialTab = 'core',
  initialHistoryLinkFilter = 'all',
  onRequestConnect,
}: AdvancedSyncSettingsModalProps) {
  const queryClient = useQueryClient()
  const [activeProvider, setActiveProvider] = useState<ProviderId>(initialProvider)
  const [activeTab, setActiveTab] = useState<'core' | 'group' | 'history' | 'danger'>(initialTab)
  const { forceResend } = useSyncJobControls()
  const openSyncPanel = useSyncJobStore((s) => s.openPanel)

  const { data: profile, refetch: refetchProfile } = useUserProfile()
  const {
    data: hubState,
    refetch: refetchHub,
    isError: isHubError,
  } = useSyncConnections(isOpen)
  // R7(I-8): 연결 상태를 아직 모르면(첫 조회 전) "미연결"로 그리지 않는다
  const hubKnown = hubState !== undefined && hubState !== null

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
  const [isPushingColors, setIsPushingColors] = useState(false)
  const [activatingCalendarKey, setActivatingCalendarKey] = useState<string | null>(null)
  // R9: 드래그·저장 중에는 서버 재조회가 화면 배치를 덮어쓰지 않는다(상태는 재실행 신호, 판단은 ref)
  const [isDragging, setIsDragging] = useState(false)
  const [pendingSaveCount, setPendingSaveCount] = useState(0)
  const [serverSyncTick, setServerSyncTick] = useState(0)
  const [savingCategoryIds, setSavingCategoryIds] = useState<string[]>([])
  // R11: 카드 안 비차단 안내 — 캘린더 키 → 아직 옮겨지지 않은 기존 일정 건수
  const [routeMovePrompts, setRouteMovePrompts] = useState<Record<string, number>>({})
  // R16: 화면 읽기 프로그램에 배치 결과를 알린다
  const [liveAnnouncement, setLiveAnnouncement] = useState('')
  // R15: 모바일 "탭 → 이동 시트" 대상
  const [moveSheetTarget, setMoveSheetTarget] = useState<{
    category: CategoryItem
    from: string
  } | null>(null)
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const isMobile = !useMediaQuery('(min-width: 640px)')

  const [localCalendarList, setLocalCalendarList] = useState<UnifiedCalendarItem[]>([])
  const [calendarOrderKeys, setCalendarOrderKeys] = useState<string[]>([])
  const [priorityOrder, setPriorityOrder] = useState<string[]>([])
  const [isPriorityPanelOpen, setIsPriorityPanelOpen] = useState(false)

  const [migrationPrompt, setMigrationPrompt] = useState<MigrationPromptState | null>(null)
  const [activeDragItem, setActiveDragItem] = useState<CategoryItem | null>(null)
  const [localGroups, setLocalGroups] = useState<Record<string, CategoryItem[]>>({})

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [newCalendarName, setNewCalendarName] = useState('')
  const [isCreatingCalendar, setIsCreatingCalendar] = useState(false)

  const [mirrorConfirmCal, setMirrorConfirmCal] = useState<UnifiedCalendarItem | null>(null)
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)
  const [isReconcileConfirmOpen, setIsReconcileConfirmOpen] = useState(false)
  const [deleteCalendarTarget, setDeleteCalendarTarget] = useState<UnifiedCalendarItem | null>(null)

  const requestSeqRef = useRef(0)
  const isMigrationPromptOpenRef = useRef(false)
  const lastFailedSaveRef = useRef<(() => Promise<void>) | null>(null)
  const preDragSnapshotRef = useRef<{
    groups: Record<string, CategoryItem[]>
    priority: string[]
  } | null>(null)
  const isDraggingRef = useRef(false)
  const selectMoveRef = useRef<
    (categoryId: string, fromContainerId: string, targetContainerId: string) => void
  >(() => {})
  const pendingSavesRef = useRef(0)
  const awaitingServerEchoRef = useRef(false)
  const lastOverIdRef = useRef<UniqueIdentifier | null>(null)
  const lastSyncedProviderRef = useRef<ProviderId | null>(null)

  /** 서버 재조회를 화면에 반영해도 되는지(드래그·저장·저장 직후 재조회 대기 중이면 보류) */
  const isServerSyncBlocked = () =>
    isDraggingRef.current || pendingSavesRef.current > 0 || awaitingServerEchoRef.current

  const beginPendingSave = () => {
    pendingSavesRef.current += 1
    setPendingSaveCount(pendingSavesRef.current)
    void queryClient.cancelQueries({ queryKey: ['syncConnections'] })
  }

  const endPendingSave = () => {
    pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1)
    setPendingSaveCount(pendingSavesRef.current)
    if (pendingSavesRef.current === 0) {
      // 마지막 저장이 끝난 뒤 새로 받은 서버 상태로만 화면을 맞춘다(저장 전 응답으로 되돌아가는 깜빡임 방지)
      awaitingServerEchoRef.current = true
      void queryClient
        .invalidateQueries({ queryKey: ['syncConnections'] })
        .finally(() => {
          awaitingServerEchoRef.current = false
          setServerSyncTick((t) => t + 1)
        })
    }
  }

  useEffect(() => {
    isMigrationPromptOpenRef.current = Boolean(migrationPrompt)
  }, [migrationPrompt])

  const googleConn: IntegrationConnectionDTO | null = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'google') ?? null,
    [hubState],
  )
  const naverConn: IntegrationConnectionDTO | null = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'naver_caldav') ?? null,
    [hubState],
  )

  const activeConn: IntegrationConnectionDTO | null =
    activeProvider === 'google' ? googleConn : naverConn
  const useV2ForActive = Boolean(
    hubState?.syncV2Enabled && activeConn && activeConn.engineVersion === 2,
  )
  const isGoogleConnected = Boolean(
    googleConn || hubState?.legacyGoogle.isLinked || profile?.is_google_linked,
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
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor),
  )

  useEffect(() => {
    if (!isOpen || isMigrationPromptOpenRef.current || isServerSyncBlocked()) return
    const seq = ++requestSeqRef.current
    const timer = setTimeout(() => {
      if (seq !== requestSeqRef.current || isServerSyncBlocked()) return
      if (lastSyncedProviderRef.current !== activeProvider) {
        lastSyncedProviderRef.current = activeProvider
        setSaveStatus('idle')
      }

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
            backgroundColor: c.color || '#2e8b6e',
            primary: c.isPrimary,
            isDefaultWrite: c.isDefaultWrite,
            isWritable: c.isWritable,
            mirrorSuspect: c.mirrorSuspect,
            syncRole: c.syncRole,
            detectedRecently: c.detectedRecently,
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
          eventColorMode: naverConn.settings?.eventColorMode ?? 'off',
          colorMapping: naverConn.settings?.colorMapping ?? {},
          calendarOrderKeys: naverConn.settings?.calendarOrderKeys,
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
            backgroundColor: c.color || DEFAULT_CATEGORY_HEX,
            primary: c.isPrimary,
            isDefaultWrite: c.isDefaultWrite,
            isWritable: c.isWritable,
            mirrorSuspect: c.mirrorSuspect,
            syncRole: c.syncRole,
            detectedRecently: c.detectedRecently,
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
          eventColorMode: googleConn.settings?.eventColorMode ?? 'off',
          colorMapping: googleConn.settings?.colorMapping ?? {},
          calendarOrderKeys: googleConn.settings?.calendarOrderKeys,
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
  }, [
    isOpen,
    activeProvider,
    googleConn,
    naverConn,
    useV2ForActive,
    calendarList,
    profile?.google_sync_calendar_id,
    isDragging,
    pendingSaveCount,
    serverSyncTick,
  ])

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
    [localCalendarList],
  )

  useEffect(() => {
    if (isLoading || isMigrationPromptOpenRef.current) return
    const timer = setTimeout(() => {
      const writableKeys = new Set(localCalendarList.filter((c) => c.isWritable).map((c) => c.id))
      const routes: SyncRoute[] = settings.routes || []
      const orderFromRoutes: string[] = []
      for (const savedKey of settings.calendarOrderKeys || []) {
        if (savedKey && writableKeys.has(savedKey) && !orderFromRoutes.includes(savedKey)) {
          orderFromRoutes.push(savedKey)
        }
      }
      for (const r of routes) {
        if (r.calendarKey && writableKeys.has(r.calendarKey) && !orderFromRoutes.includes(r.calendarKey)) {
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
  }, [isLoading, localCalendarList, settings.routes, settings.calendarOrderKeys])

  useEffect(() => {
    if (isLoading || isMigrationPromptOpenRef.current || isDraggingRef.current) return
    const timer = setTimeout(() => {
      if (isDraggingRef.current) return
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
  }, [categories, writableCalendars, settings.groupMapping, priorityOrder, isLoading, isDragging])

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

  const actualDefaultCalendarLabel = useMemo(() => {
    if (writableCalendars.length === 0) return '쓰기 가능한 캘린더가 없습니다'
    const found = writableCalendars.find((c) => c.id === actualDefaultCalendarKey)
    if (!found) return '기본 대상 캘린더 선택'
    return `${found.summary}${found.primary ? ' (기본)' : ''}`
  }, [writableCalendars, actualDefaultCalendarKey])

  const unassignedCount = (localGroups.unassigned || []).length
  const recentlyDetectedCount = writableCalendars.filter((c) => c.detectedRecently).length

  const categoryMoveOptions = useMemo(
    () => [
      ...writableCalendars.map((w) => ({ id: w.id, label: w.summary })),
      { id: 'unassigned', label: '미배정 (기본 캘린더)' },
    ],
    [writableCalendars],
  )

  const moveSheetOptions = useMemo(
    () => [
      ...writableCalendars.map((c) => ({
        id: c.id,
        label: c.summary,
        color: c.backgroundColor ?? null,
        inactive: useV2ForActive && c.syncRole !== undefined && c.syncRole !== 'write',
      })),
      { id: 'unassigned', label: '미배정 (기본 캘린더)', color: null, inactive: false },
    ],
    [writableCalendars, useV2ForActive],
  )

  const calendarNameByKey = useMemo(
    () => Object.fromEntries(writableCalendars.map((c) => [c.id, c.summary])) as Record<string, string>,
    [writableCalendars],
  )

  const buildRoutesArray = (
    nextPriorityOrder: string[],
    nextGroupMapping: Record<string, string>,
    nextPrivacyMapping: Record<string, boolean>,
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

  const globalPriorityMap = useMemo(() => {
    const routes = buildRoutesArray(
      priorityOrder,
      settings.groupMapping || {},
      settings.privacyMapping || {},
    )
    const map: Record<string, number> = {}
    routes.forEach((r, idx) => {
      map[r.categoryId] = idx + 1
    })
    return map
  }, [priorityOrder, settings.groupMapping, settings.privacyMapping])

  /** R1: 서버가 라우트 대상으로 켠(write 승격) 캘린더를 화면에 즉시 반영하고 알린다 */
  const markCalendarsWritable = (keys: string[] | undefined) => {
    if (!keys || keys.length === 0) return
    const keySet = new Set(keys)
    setLocalCalendarList((prev) =>
      prev.map((c) => (keySet.has(c.id) ? { ...c, syncRole: 'write' } : c)),
    )
    const names = localCalendarList
      .filter((c) => keySet.has(c.id))
      .map((c) => `'${c.summary}'`)
      .join(', ')
    toast.success(
      `${names || '대상'} 캘린더를 동기화 대상으로 켰습니다. 배정한 카테고리 일정이 이 캘린더로 동기화됩니다.`,
    )
  }

  const persistSettings = async (
    nextSettings: SyncSettingsState,
    extraV2Patch?: {
      calendarRoles?: Record<string, { syncRole?: SyncRole; isDefaultWrite?: boolean }>
      triggerColorPush?: boolean
    },
  ) => {
    const seq = requestSeqRef.current
    const run = async () => {
      setSaveStatus('saving')
      setHasRetryableSave(false)
      try {
        if (useV2ForActive && activeConn) {
          beginPendingSave()
          let saved: Awaited<ReturnType<typeof updateConnectionSettingsV2Action>>
          try {
          saved = await updateConnectionSettingsV2Action(activeConn.id, {
            direction: nextSettings.direction as SyncDirection,
            conflictStrategy: nextSettings.conflictStrategy as ConflictStrategy,
            routes: nextSettings.routes as SyncRoute[],
            ...(nextSettings.eventColorMode !== undefined
              ? { eventColorMode: nextSettings.eventColorMode }
              : {}),
            ...(nextSettings.colorMapping !== undefined
              ? { colorMapping: nextSettings.colorMapping }
              : {}),
            ...(nextSettings.calendarOrderKeys !== undefined
              ? { calendarOrderKeys: nextSettings.calendarOrderKeys }
              : {}),
            ...(extraV2Patch?.triggerColorPush ? { triggerColorPush: true } : {}),
            ...(extraV2Patch?.calendarRoles
              ? { calendarRoles: extraV2Patch.calendarRoles }
              : {}),
          })
          } finally {
            endPendingSave()
          }
          if (seq === requestSeqRef.current) markCalendarsWritable(saved.promotedCalendarKeys)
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

  const updateSetting = <K extends keyof SyncSettingsState>(
    key: K,
    value: SyncSettingsState[K],
  ) => {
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
      nextPrivacy,
    )
    const updated = { ...settings, privacyMapping: nextPrivacy, routes: nextRoutes }
    setSettings(updated)
    void persistSettings(updated)
  }

  const handleToggleCalendarSyncRole = async (
    cal: UnifiedCalendarItem,
    confirmedMirror = false,
  ) => {
    if (!activeConn || !useV2ForActive) return
    const currentlyActive = cal.syncRole !== 'ignore'
    let nextRole: SyncRole

    if (cal.isWritable) {
      // R6: 쓰기 가능한 캘린더(Google·Naver)는 켜면 양방향(write), 끄면 ignore. 예전 import(읽기 전용)는 양방향으로 올린다.
      // Google 생일·부재중 같은 시스템 일정은 pull이 건너뛰므로 양방향으로 켜도 되밀기 실패가 없다.
      if (cal.syncRole === 'write') {
        const routedHere = (settings.routes || []).some((r) => r.calendarKey === cal.id)
        if (routedHere) {
          toast.error(
            '이 캘린더로 보내는 카테고리가 있어 끌 수 없습니다. 그룹 및 라우팅에서 먼저 다른 캘린더로 옮겨 주세요.',
          )
          return
        }
        nextRole = 'ignore'
      } else {
        nextRole = 'write'
      }
    } else {
      nextRole = currentlyActive ? 'ignore' : 'import'
    }

    if (!currentlyActive && nextRole !== 'ignore' && cal.mirrorSuspect && !confirmedMirror) {
      setMirrorConfirmCal(cal)
      return
    }

    setLocalCalendarList((prev) =>
      prev.map((c) => (c.id === cal.id ? { ...c, syncRole: nextRole } : c)),
    )
    await persistSettings(settings, {
      calendarRoles: { [cal.id]: { syncRole: nextRole } },
    })
  }

  const handleActivateRouteTarget = async (cal: UnifiedCalendarItem) => {
    if (!activeConn || !useV2ForActive) return
    const connId = activeConn.id
    const wasActive = cal.syncRole === 'write'
    setActivatingCalendarKey(cal.id)
    try {
      const res = await activateRouteTargetCalendarAction(connId, cal.id)
      setLocalCalendarList((prev) =>
        prev.map((c) => (c.id === cal.id ? { ...c, syncRole: 'write' } : c)),
      )
      setRouteMovePrompts((prev) => {
        if (!(cal.id in prev)) return prev
        const next = { ...prev }
        delete next[cal.id]
        return next
      })
      if (!isServerSyncBlocked()) {
        await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      }
      if (res.movedCount > 0) {
        toast.success(
          wasActive
            ? `기존 일정 ${res.movedCount}건을 '${cal.summary}' 캘린더로 옮기는 중입니다.`
            : `'${cal.summary}' 캘린더를 켰습니다. 기존 일정 ${res.movedCount}건을 이 캘린더로 옮기는 중입니다.`,
          res.handedOffToJob
            ? { action: { label: '진행 보기', onClick: () => openSyncPanel(connId) } }
            : undefined,
        )
      } else {
        toast.success(`'${cal.summary}' 캘린더를 동기화 대상으로 켰습니다.`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '캘린더를 켜지 못했습니다.'
      toast.error(msg)
    } finally {
      setActivatingCalendarKey(null)
    }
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
      const refreshed = await refreshConnectionCalendarsAction(activeConn.id)
      await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      await refetchHub()
      if (refreshed.added > 0) {
        toast.success(
          `새 캘린더 ${refreshed.added}개를 찾았습니다. 카테고리를 끌어 놓으면 동기화가 켜집니다.`,
        )
      } else if (refreshed.removed > 0) {
        toast.info(`원격에서 사라진 캘린더 ${refreshed.removed}개를 목록에서 뺐습니다.`)
      } else {
        toast.success('캘린더 목록을 새로고침했습니다. 바뀐 캘린더는 없습니다.')
      }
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
      settings.privacyMapping || {},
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
      settings.privacyMapping || {},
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
      settings.privacyMapping || {},
    )
    const updated = { ...settings, routes: nextRoutes, calendarOrderKeys: nextOrder }
    setSettings(updated)
    void persistSettings(updated)
  }

  const findContainer = (id: string) => {
    if (localGroups[id]) return id
    return Object.keys(localGroups).find((k) =>
      localGroups[k].some((item) => `cat_${item.id}` === id),
    )
  }

  const handleDragStart = (event: DragStartEvent) => {
    const id = event.active.id.toString().replace('cat_', '')
    const cat = categories.find((c) => c.id === id) || null
    preDragSnapshotRef.current = {
      groups: Object.fromEntries(
        Object.entries(localGroups).map(([k, arr]) => [k, [...arr]]),
      ),
      priority: [...priorityOrder],
    }
    isDraggingRef.current = true
    lastOverIdRef.current = null
    setIsDragging(true)
    setActiveDragItem(cat)
  }

  /** R12: 드래그를 끝내거나 취소하면 서버 재조회 반영 보류를 푼다 */
  const finishDragging = () => {
    isDraggingRef.current = false
    setIsDragging(false)
    setActiveDragItem(null)
  }

  /** R12: 포인터가 카드 사이 빈틈·스크롤 경계에 있어도 직전 대상이나 겹치는 카드로 판정한다 */
  const collisionDetection: CollisionDetection = useCallback((args) => {
    const pointerHits = pointerWithin(args)
    if (pointerHits.length > 0) return pointerHits
    const rectHits = rectIntersection(args)
    if (rectHits.length > 0) return rectHits
    const last = lastOverIdRef.current
    return last ? [{ id: last }] : []
  }, [])

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event
    const overId = over?.id
    if (!overId) return
    lastOverIdRef.current = overId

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

    /**
     * R9·R10·R11: v2 연결의 카테고리 이동 — 화면을 먼저 확정하고(낙관적) 서버에는 한 번만 저장한다.
     * 실패하면 이 카테고리만 되돌리고, 옮겨야 할 기존 일정이 있으면 대상 카드에 비차단 안내를 띄운다.
     */
    const commitRouteChangeV2 = async (
      categoryId: string,
      newContainer: string,
      groupsSnapshot: Record<string, CategoryItem[]>,
    ) => {
      if (!activeConn) return
      const connId = activeConn.id
      const currentCalendarKey = settings.groupMapping?.[categoryId] || null
      const toCalendarKey = newContainer === 'unassigned' ? null : newContainer
      if (toCalendarKey === currentCalendarKey) return

      const prevRoutes = (settings.routes || []) as SyncRoute[]
      const originalRouteIndex = prevRoutes.findIndex((r) => r.categoryId === categoryId)
      const originalRoute = originalRouteIndex >= 0 ? prevRoutes[originalRouteIndex] : null

      const nextGroupMapping = { ...(settings.groupMapping || {}) }
      if (toCalendarKey) nextGroupMapping[categoryId] = toCalendarKey
      else delete nextGroupMapping[categoryId]
      const nextPriority = rebuildPriorityFromGroups(groupsSnapshot)
      const nextRoutes = buildRoutesArray(
        nextPriority,
        nextGroupMapping,
        settings.privacyMapping || {},
      )

      setPriorityOrder(nextPriority)
      setSettings((prev) => ({ ...prev, groupMapping: nextGroupMapping, routes: nextRoutes }))
      if (toCalendarKey) {
        // 서버가 새 배정 대상 캘린더를 켜므로(R1) 화면에도 먼저 켠 상태로 보여 준다
        setLocalCalendarList((prev) =>
          prev.map((c) =>
            c.id === toCalendarKey && c.isWritable && c.syncRole !== 'write'
              ? { ...c, syncRole: 'write' }
              : c,
          ),
        )
      }
      setSavingCategoryIds((prev) => [...prev.filter((id) => id !== categoryId), categoryId])
      beginPendingSave()
      setSaveStatus('saving')

      try {
        const res = await applyRouteChangeV2Action(connId, {
          categoryId,
          toCalendarKey,
          routes: nextRoutes,
        })
        markCalendarsWritable(res.promotedCalendarKeys)
        if (toCalendarKey) {
          setRouteMovePrompts((prev) => {
            const next = { ...prev }
            if (res.movableCount > 0) next[toCalendarKey] = res.movableCount
            else delete next[toCalendarKey]
            return next
          })
        }
        setSaveStatus('saved')
        setTimeout(() => setSaveStatus((cur) => (cur === 'saved' ? 'idle' : cur)), 2000)
        const catName = categories.find((c) => c.id === categoryId)?.name || '카테고리'
        const calName = toCalendarKey
          ? localCalendarList.find((c) => c.id === toCalendarKey)?.summary || '선택한 캘린더'
          : '미배정(기본 캘린더)'
        setLiveAnnouncement(`${catName} → ${calName} 배정을 저장했습니다.`)
      } catch (err) {
        setLiveAnnouncement(
          `${categories.find((c) => c.id === categoryId)?.name || '카테고리'} 배정을 저장하지 못해 되돌렸습니다.`,
        )
        // 이 카테고리만 원래 자리로(그 사이 다른 카테고리 변경은 유지)
        setSettings((prev) => {
          const gm = { ...(prev.groupMapping || {}) }
          if (currentCalendarKey) gm[categoryId] = currentCalendarKey
          else delete gm[categoryId]
          const routes = ((prev.routes || []) as SyncRoute[]).filter(
            (r) => r.categoryId !== categoryId,
          )
          if (originalRoute) {
            routes.splice(Math.min(originalRouteIndex, routes.length), 0, originalRoute)
          }
          return { ...prev, groupMapping: gm, routes }
        })
        setSaveStatus('error')
        const msg = err instanceof Error ? err.message : '카테고리 배치를 저장하지 못했습니다.'
        toast.error(`${msg} 원래 위치로 되돌렸습니다.`, {
          action: {
            label: '다시 시도',
            onClick: () =>
              selectMoveRef.current(categoryId, currentCalendarKey || 'unassigned', newContainer),
          },
        })
      } finally {
        setSavingCategoryIds((prev) => prev.filter((id) => id !== categoryId))
        endPendingSave()
      }
    }

    const commitMoveCategory = async (
      categoryId: string,
      newContainer: string,
      groupsSnapshot: Record<string, CategoryItem[]>,
      rollbackSnapshot?: { groups: Record<string, CategoryItem[]>; priority: string[] } | null,
    ) => {
      if (useV2ForActive && activeConn) {
        await commitRouteChangeV2(categoryId, newContainer, groupsSnapshot)
        return
      }
      const currentCalendarKey = settings.groupMapping?.[categoryId] || null
      if (newContainer === 'unassigned' && !currentCalendarKey) return
      if (currentCalendarKey === newContainer) return

      const nextGroupMapping = { ...(settings.groupMapping || {}) }
      if (newContainer === 'unassigned') {
        delete nextGroupMapping[categoryId]
      } else {
        nextGroupMapping[categoryId] = newContainer
      }

      const nextPriority = rebuildPriorityFromGroups(groupsSnapshot)
      const nextRoutes = buildRoutesArray(
        nextPriority,
        nextGroupMapping,
        settings.privacyMapping || {},
      )

      const oldCalendarKey = currentCalendarKey || actualDefaultCalendarKey
      const effectiveNewCalendarKey =
        newContainer === 'unassigned' ? '__UNASSIGNED__' : newContainer

      if (oldCalendarKey && effectiveNewCalendarKey && oldCalendarKey !== effectiveNewCalendarKey) {
        if (useV2ForActive && activeConn) {
          try {
            const preview = await previewRouteMigrationAction(
              activeConn.id,
              categoryId,
              oldCalendarKey,
              effectiveNewCalendarKey,
            )
            if (preview.count === 0) {
              setPriorityOrder(nextPriority)
              const updated = {
                ...settings,
                groupMapping: nextGroupMapping,
                routes: nextRoutes,
              }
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
              rollbackGroups: rollbackSnapshot?.groups || localGroups,
              rollbackPriority: rollbackSnapshot?.priority || priorityOrder,
            })
            return
          } catch (err) {
            console.error('Migration preview failed:', err)
          }
        }

        const oldCal = localCalendarList.find((c) => c.id === oldCalendarKey)
        const resolvedNewId =
          effectiveNewCalendarKey === '__UNASSIGNED__'
            ? actualDefaultCalendarKey
            : effectiveNewCalendarKey
        const newCal = localCalendarList.find((c) => c.id === resolvedNewId)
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
          rollbackGroups: rollbackSnapshot?.groups || localGroups,
          rollbackPriority: rollbackSnapshot?.priority || priorityOrder,
        })
        return
      }

      setPriorityOrder(nextPriority)
      const updated = { ...settings, groupMapping: nextGroupMapping, routes: nextRoutes }
      setSettings(updated)
      void persistSettings(updated)
    }

    const handleSelectCategoryMove = (
      categoryId: string,
      fromContainerId: string,
      targetContainerId: string,
    ) => {
      if (fromContainerId === targetContainerId) return
      const catObj =
        (localGroups[fromContainerId] || []).find((c) => c.id === categoryId) ||
        categories.find((c) => c.id === categoryId)
      if (!catObj) return
      const prevSnapshot = {
        groups: Object.fromEntries(
          Object.entries(localGroups).map(([k, arr]) => [k, [...arr]]),
        ),
        priority: [...priorityOrder],
      }
      const nextGroups: Record<string, CategoryItem[]> = {
        ...localGroups,
        [fromContainerId]: (localGroups[fromContainerId] || []).filter((c) => c.id !== categoryId),
        [targetContainerId]: [...(localGroups[targetContainerId] || []), catObj],
      }
      setLocalGroups(nextGroups)
      void commitMoveCategory(categoryId, targetContainerId, nextGroups, prevSnapshot)
    }

    // 토스트 [다시 시도]가 오래된 클로저를 쓰지 않도록 최신 이동 함수를 ref에 둔다
    useEffect(() => {
      selectMoveRef.current = handleSelectCategoryMove
    })

    /** R12: 드래그 전 상태로 명시 복원 */
    const restorePreDragSnapshot = (
      snapshot: { groups: Record<string, CategoryItem[]>; priority: string[] } | null,
    ) => {
      if (!snapshot) return
      setLocalGroups(snapshot.groups)
      setPriorityOrder(snapshot.priority)
    }

    /** R15: 이동 시트에서 캘린더를 고르면 시트를 닫고 같은 이동 경로로 저장한다 */
    const handleMoveSheetPick = (targetId: string) => {
      const target = moveSheetTarget
      setMoveSheetTarget(null)
      if (!target || target.from === targetId) return
      handleSelectCategoryMove(target.category.id, target.from, targetId)
    }

    const handleDragCancel = () => {
      const snapshot = preDragSnapshotRef.current
      preDragSnapshotRef.current = null
      finishDragging()
      restorePreDragSnapshot(snapshot)
    }

    const handleDragEnd = async (event: DragEndEvent) => {
      const { active, over } = event
      finishDragging()
      const snapshot = preDragSnapshotRef.current
      preDragSnapshotRef.current = null

      if (!over) {
        restorePreDragSnapshot(snapshot)
        return
      }

      const activeContainer = findContainer(String(active.id))
      const overContainer =
        findContainer(String(over.id)) ||
        (over.id.toString().startsWith('cal_') ? over.id.toString().replace('cal_', '') : null)

      const categoryId = active.id.toString().replace('cat_', '')
      const currentCalendarKey = settings.groupMapping?.[categoryId] || null

      if (!overContainer) {
        // 놓을 곳을 못 찾았는데 화면만 옮겨진 채로 남지 않게 되돌린다
        restorePreDragSnapshot(snapshot)
        return
      }

      if (
        activeContainer &&
        activeContainer === overContainer &&
        currentCalendarKey === overContainer
      ) {
        const activeIndex = localGroups[activeContainer].findIndex(
          (c) => `cat_${c.id}` === active.id,
        )
        const overIndex = localGroups[overContainer].findIndex(
          (c) => `cat_${c.id}` === over.id,
        )
        if (activeIndex !== overIndex && activeIndex >= 0 && overIndex >= 0) {
          const reordered = arrayMove(localGroups[activeContainer], activeIndex, overIndex)
          const nextGroups = { ...localGroups, [activeContainer]: reordered }
          setLocalGroups(nextGroups)
          const nextPriority = rebuildPriorityFromGroups(nextGroups)
          setPriorityOrder(nextPriority)
          const nextRoutes = buildRoutesArray(
            nextPriority,
            settings.groupMapping || {},
            settings.privacyMapping || {},
          )
          const updated = { ...settings, routes: nextRoutes }
          setSettings(updated)
          void persistSettings(updated)
        }
        return
      }

      await commitMoveCategory(categoryId, overContainer, localGroups, snapshot)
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
          prompt.nextRoutes,
        )
        setPriorityOrder(prompt.nextPriorityOrder)
        setSettings(updated)
        markCalendarsWritable(res.promotedCalendarKeys)
        await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        if (choice === 'move') {
          // R8: 고급 설정 위로 진행 모달을 자동으로 띄우지 않는다(필요하면 토스트에서 열기)
          const connId = activeConn.id
          if (res.handedOffToJob && res.jobId) {
            toast.info(`${res.movedCount}건의 일정 이동 작업을 백그라운드에서 시작했습니다.`, {
              action: { label: '진행 보기', onClick: () => openSyncPanel(connId) },
            })
          } else if (res.movedCount > 0) {
            toast.success(
              `${res.movedCount}건의 일정을 새 캘린더로 옮기는 중입니다. 결과는 히스토리 관리에 기록됩니다.`,
            )
          } else {
            toast.success('옮길 기존 일정이 없습니다. 새 일정부터 변경된 캘린더로 저장됩니다.')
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

    await persistSettings(updated)
    if (choice === 'move') {
      setIsMigrating(true)
      try {
        const res = await migrateActivitiesBetweenCalendarsAction(
          prompt.categoryId,
          prompt.oldCalendarKey,
          prompt.newCalendarKey === '__UNASSIGNED__' ? actualDefaultCalendarKey : prompt.newCalendarKey,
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
          backgroundColor: DEFAULT_CATEGORY_HEX,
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
      const res = await clearGoogleSyncDataV2Action(googleConn?.id ?? null)
      await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      await queryClient.invalidateQueries({ queryKey: ['activitySyncLinks'] })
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
          settings.privacyMapping || {},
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
        settings.privacyMapping || {},
      ),
    [priorityOrder, settings.groupMapping, settings.privacyMapping],
  )

  if (!isOpen) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm"
          onClick={onClose}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 12 }}
          className={cn(
            // R15: 모바일은 전체 화면 시트, R13: 데스크톱 그룹 탭은 넓게·높이 고정(탭 전환 시 높이 튐 방지)
            'relative w-full max-w-4xl ct-modal-surface overflow-hidden flex flex-col h-[100dvh] rounded-none sm:h-auto sm:max-h-[92dvh] sm:rounded-[var(--ct-radius-panel)] lg:h-[88dvh] transition-[max-width] duration-200',
            activeTab === 'group' && 'lg:max-w-6xl',
          )}
        >
          <p className="sr-only" aria-live="polite">
            {liveAnnouncement}
          </p>
          {/* 모달 헤더 + 프로바이더 스위처 */}
          <div className="px-4 sm:px-5 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-4 pb-3 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-accent)]">
                  <UiIcon name="sliders" size={15} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-ct-panel font-semibold text-[var(--ct-text-primary)] truncate">
                    전문가 고급 설정
                  </h2>
                  <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
                    프로바이더별 동기화 방향, 충돌 전략, 라우팅을 제어합니다
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {saveStatus === 'saving' && (
                  <Badge variant="accent">
                    <RefreshCw className="size-3 animate-spin" />
                    저장 중
                  </Badge>
                )}
                {saveStatus === 'saved' && (
                  <Badge variant="success">
                    <UiIcon name="checkCircle" size={12} />
                    저장됨
                  </Badge>
                )}
                {saveStatus === 'error' && (
                  <Badge variant="danger">
                    저장 실패
                    {hasRetryableSave && (
                      <button
                        type="button"
                        onClick={() => void lastFailedSaveRef.current?.()}
                        className="underline font-bold ml-1"
                      >
                        재시도
                      </button>
                    )}
                  </Badge>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={onClose}
                  aria-label="설정 닫기"
                >
                  <UiIcon name="close" size={15} />
                </Button>
              </div>
            </div>

            {/* 프로바이더 스위처 */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setActiveProvider('google')}
                className={cn(
                  'inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--ct-radius-control)] text-ct-control font-semibold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50',
                  activeProvider === 'google'
                    ? 'bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] border-transparent'
                    : 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)]',
                )}
              >
                <MacIcon kind="google" size={16} alt="Google" />
                <span>Google</span>
                {!isGoogleConnected && <Badge variant="neutral">미연결</Badge>}
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => setActiveProvider('naver_caldav')}
                className={cn(
                  'inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--ct-radius-control)] text-ct-control font-semibold border transition-colors whitespace-nowrap shrink-0 disabled:opacity-50',
                  activeProvider === 'naver_caldav'
                    ? 'bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] border-transparent'
                    : 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)]',
                )}
              >
                <MacIcon kind="naver" size={16} alt="Naver" />
                <span>Naver CalDAV</span>
                {hubKnown && !isNaverConnected && <Badge variant="neutral">미연결</Badge>}
              </button>
            </div>

            {isHubError && hubKnown && (
              <p
                role="status"
                className="flex items-center gap-1.5 text-ct-meta text-[var(--ct-text-muted)]"
              >
                <RefreshCw className="size-3 shrink-0" />
                연결 상태를 새로 확인하지 못해 마지막으로 불러온 상태로 표시합니다. 설정은 그대로 저장됩니다.
              </p>
            )}
          </div>

          <div className="flex flex-1 min-h-0 overflow-hidden flex-col sm:flex-row">
            {/* 좌측/상단 탭 네비게이션 */}
            <div className="w-full sm:w-48 bg-[var(--ct-bg-sidebar)] border-b sm:border-b-0 sm:border-r border-[var(--ct-border-hairline)] p-2 sm:p-3 shrink-0">
              <div className="flex sm:flex-col gap-1 w-full overflow-x-auto">
                <TabButton
                  active={activeTab === 'core'}
                  onClick={() => setActiveTab('core')}
                  icon={<ArrowRightLeft className="size-3.5" />}
                  label="핵심 동작"
                />
                <TabButton
                  active={activeTab === 'group'}
                  onClick={() => setActiveTab('group')}
                  icon={<UiIcon name="folder" size={14} />}
                  label="그룹 및 라우팅"
                />
                <TabButton
                  active={activeTab === 'history'}
                  onClick={() => setActiveTab('history')}
                  icon={<UiIcon name="clock" size={14} />}
                  label="히스토리 관리"
                />
                <div className="sm:pt-2 sm:mt-2 sm:border-t border-[var(--ct-border-hairline)]">
                  <TabButton
                    active={activeTab === 'danger'}
                    onClick={() => setActiveTab('danger')}
                    icon={<UiIcon name="alert" size={14} />}
                    label="위험 구역"
                    variant="danger"
                  />
                </div>
              </div>
            </div>

            {/* 우측 본문 */}
            <div
              className={cn(
                'flex-1 min-h-0 bg-[var(--ct-bg-canvas)]',
                activeTab === 'history'
                  ? 'overflow-hidden p-0 flex flex-col'
                  : 'overflow-y-auto p-4 sm:p-5',
              )}
            >
              {activeTab === 'history' ? (
                <SyncHistoryTab
                  initialProvider={initialTab === 'history' ? initialProvider : 'ALL'}
                  initialLinkFilter={initialHistoryLinkFilter}
                />
              ) : activeProvider === 'naver_caldav' && !hubKnown ? (
                isHubError ? (
                  <EmptyState
                    icon="alert"
                    title="연결 상태를 불러오지 못했습니다"
                    description="네트워크나 로그인 상태를 확인한 뒤 다시 시도해 주세요. 연결이나 설정은 바뀌지 않았습니다."
                    action={
                      <Button
                        type="button"
                        onClick={() => void refetchHub()}
                        className="whitespace-nowrap shrink-0"
                      >
                        다시 시도
                      </Button>
                    }
                  />
                ) : (
                  <div className="flex items-center justify-center h-48 text-ct-control text-[var(--ct-text-muted)] gap-2">
                    <RefreshCw className="size-4 text-[var(--ct-accent)] animate-spin" />
                    연결 상태를 불러오는 중…
                  </div>
                )
              ) : !isActiveConnected ? (
                <EmptyState
                  icon={activeProvider === 'naver_caldav' ? 'key' : 'globe'}
                  title={
                    activeProvider === 'naver_caldav'
                      ? 'Naver CalDAV가 연결되지 않았습니다'
                      : 'Google 캘린더가 연결되지 않았습니다'
                  }
                  description="먼저 연동 허브에서 계정을 연결하면 이 화면에서 동기화 방향, 수신 범위, 카테고리 라우팅을 세부 설정할 수 있습니다."
                  action={
                    <Button
                      type="button"
                      onClick={() => {
                        if (onRequestConnect) onRequestConnect(activeProvider)
                        else onClose()
                      }}
                      className="whitespace-nowrap shrink-0"
                    >
                      허브에서 연결하기
                    </Button>
                  }
                />
              ) : isLoading ? (
                <div className="flex items-center justify-center h-48 text-ct-body text-[var(--ct-text-muted)] gap-2">
                  <RefreshCw className="size-4 text-[var(--ct-accent)] animate-spin" />
                  설정을 불러오는 중…
                </div>
              ) : (
                <AnimatePresence mode="wait">
                  {/* CORE TAB */}
                  {activeTab === 'core' && (
                    <motion.div
                      key={`core-${activeProvider}`}
                      initial={{ opacity: 0, x: 6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }}
                      className="space-y-6"
                    >
                      <section className="space-y-2.5">
                        <h3 className="text-ct-body font-semibold text-[var(--ct-text-primary)] flex items-center gap-2">
                          <UiIcon name="filter" size={14} className="text-[var(--ct-accent)]" />
                          동기화 방향 제어
                        </h3>
                        <div className="grid grid-cols-1 gap-2">
                          <RadioOption
                            selected={settings.direction === 'TWO_WAY'}
                            onClick={() => updateSetting('direction', 'TWO_WAY')}
                            icon={<ArrowRightLeft className="size-4" />}
                            title="양방향 동기화"
                            desc="양쪽의 변경 사항을 상호 적용합니다."
                          />
                          <RadioOption
                            selected={settings.direction === 'EXPORT_ONLY'}
                            onClick={() => updateSetting('direction', 'EXPORT_ONLY')}
                            icon={<ArrowUpFromLine className="size-4" />}
                            title="내보내기 전용"
                            desc={`Calentask의 일정만 ${
                              activeProvider === 'naver_caldav' ? 'Naver' : 'Google'
                            } 캘린더로 전송합니다.`}
                          />
                          <RadioOption
                            selected={settings.direction === 'IMPORT_ONLY'}
                            onClick={() => updateSetting('direction', 'IMPORT_ONLY')}
                            icon={<ArrowDownToLine className="size-4" />}
                            title="가져오기 전용"
                            desc={`${
                              activeProvider === 'naver_caldav' ? 'Naver' : 'Google'
                            } 캘린더의 일정만 Calentask로 가져옵니다.`}
                          />
                        </div>
                      </section>

                      <section className="space-y-2.5">
                        <h3 className="text-ct-body font-semibold text-[var(--ct-text-primary)] flex items-center gap-2">
                          <UiIcon name="shield" size={14} className="text-[var(--ct-accent)]" />
                          데이터 충돌 해결 전략
                        </h3>
                        <div className="grid grid-cols-1 gap-2">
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

                      <section className="space-y-2.5">
                        <h3 className="text-ct-body font-semibold text-[var(--ct-text-primary)] flex items-center gap-2">
                          <ArrowDownToLine className="size-4 text-[var(--ct-accent)]" />
                          외부 캘린더 수신 범위
                        </h3>

                        {useV2ForActive ? (
                          <>
                            <p className="text-ct-meta text-[var(--ct-text-muted)] leading-relaxed">
                              켜면 Calentask와 이 캘린더가 서로 반영됩니다(양방향). 쓰기 권한이 없는 구독
                              캘린더는 가져오기만 합니다. 기본 쓰기 캘린더와 카테고리를 배정한 캘린더는 자동으로
                              켜집니다.
                            </p>
                            <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto pr-1">
                              {localCalendarList.map((cal) => {
                                const naverTwoWay = cal.isWritable
                                const enabled = naverTwoWay
                                  ? cal.syncRole === 'write'
                                  : cal.syncRole !== 'ignore'
                                const legacyReadOnlyImport = naverTwoWay && cal.syncRole === 'import'
                                const routedHere = (settings.routes || []).some(
                                  (r) => r.calendarKey === cal.id,
                                )
                                return (
                                  <button
                                    key={cal.id}
                                    type="button"
                                    disabled={cal.isDefaultWrite}
                                    onClick={() => handleToggleCalendarSyncRole(cal)}
                                    className={cn(
                                      'flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--ct-radius-card)] border text-left transition-colors disabled:opacity-90',
                                      enabled
                                        ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                                        : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]',
                                    )}
                                  >
                                    <span
                                      className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                                      style={{
                                        backgroundColor: normalizeCategoryColor(
                                          cal.backgroundColor,
                                        ),
                                      }}
                                    />
                                    <div className="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                                      <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                                        {cal.summary}
                                      </span>
                                      {cal.isDefaultWrite && (
                                        <Badge variant="success">기본 쓰기</Badge>
                                      )}
                                      {!cal.isWritable && (
                                        <Badge variant="neutral">읽기 전용</Badge>
                                      )}
                                      {cal.mirrorSuspect && (
                                        <Badge variant="warning">미러 의심</Badge>
                                      )}
                                      {legacyReadOnlyImport && (
                                        <Badge variant="warning">읽기 전용 수신 · 눌러서 양방향</Badge>
                                      )}
                                      {routedHere && !cal.isDefaultWrite && (
                                        <Badge variant="neutral">카테고리 배정됨</Badge>
                                      )}
                                    </div>
                                    {enabled && (
                                      <UiIcon
                                        name="checkCircle"
                                        size={15}
                                        className="text-[var(--ct-accent)] shrink-0"
                                      />
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="text-ct-meta text-[var(--ct-text-muted)] leading-relaxed">
                              외부 앱에서 캘린더를 따로 고르지 않고 일정을 만들면 보통 구글{' '}
                              <strong className="text-[var(--ct-text-primary)]">기본 캘린더</strong>
                              에 저장됩니다. 여기에서 선택한 캘린더의 변경 사항까지 실시간으로
                              받아옵니다.
                            </p>

                            <button
                              type="button"
                              onClick={() =>
                                updateSetting(
                                  'includePrimaryInImport',
                                  !(settings.includePrimaryInImport !== false),
                                )
                              }
                              className={cn(
                                'w-full flex items-start gap-3 p-3.5 rounded-[var(--ct-radius-card)] border text-left transition-colors',
                                settings.includePrimaryInImport !== false
                                  ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                                  : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]',
                              )}
                            >
                              <div
                                className={cn(
                                  'mt-0.5 size-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                                  settings.includePrimaryInImport !== false
                                    ? 'bg-[var(--ct-accent)] border-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                                    : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)]',
                                )}
                              >
                                {settings.includePrimaryInImport !== false && (
                                  <UiIcon name="check" size={11} />
                                )}
                              </div>
                              <div>
                                <div className="font-semibold text-[var(--ct-text-primary)] text-ct-body">
                                  구글 기본 캘린더도 받아오기
                                </div>
                                <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-relaxed">
                                  {effectiveSyncMode === 'google_only'
                                    ? '권장. 끄면 네이버 등 외부 서비스에서 등록한 일정이 Calentask로 들어오지 않습니다.'
                                    : '권장. Google 기본 캘린더에 등록된 외부 일정을 Calentask로 함께 가져옵니다.'}
                                </div>
                              </div>
                            </button>

                            {localCalendarList.length > 0 && (
                              <div className="mt-3 space-y-1.5">
                                <div className="text-ct-control-sm font-semibold text-[var(--ct-text-muted)]">
                                  추가 수신 캘린더
                                </div>
                                <div className="grid grid-cols-1 gap-1.5 max-h-60 overflow-y-auto pr-1">
                                  {localCalendarList.map((cal) => {
                                    const selected = (settings.importCalendarIds || []).includes(
                                      cal.id,
                                    )
                                    return (
                                      <button
                                        key={cal.id}
                                        type="button"
                                        onClick={() => {
                                          const current: string[] =
                                            settings.importCalendarIds || []
                                          updateSetting(
                                            'importCalendarIds',
                                            selected
                                              ? current.filter((id) => id !== cal.id)
                                              : [...current, cal.id],
                                          )
                                        }}
                                        className={cn(
                                          'flex items-center gap-2.5 px-3 py-2.5 rounded-[var(--ct-radius-card)] border text-left transition-colors',
                                          selected
                                            ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]',
                                        )}
                                      >
                                        <span
                                          className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                                          style={{
                                            backgroundColor: normalizeCategoryColor(
                                              cal.backgroundColor,
                                            ),
                                          }}
                                        />
                                        <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate flex-1 min-w-0">
                                          {cal.summary}
                                        </span>
                                        {cal.primary && <Badge variant="success">기본</Badge>}
                                        {selected && (
                                          <UiIcon
                                            name="checkCircle"
                                            size={15}
                                            className="text-[var(--ct-accent)] shrink-0"
                                          />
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

                      {/* Phase 2: 일정 색상 동기화 */}
                      <section className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-ct-body font-semibold text-[var(--ct-text-primary)] flex items-center gap-2">
                            <UiIcon name="tags" size={14} className="text-[var(--ct-accent)]" />
                            일정 색상 동기화 ({activeProvider === 'naver_caldav' ? 'Naver' : 'Google'})
                          </h3>
                          {activeProvider === 'google' && useV2ForActive && activeConn && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isPushingColors || settings.eventColorMode !== 'category_and_activity'}
                              onClick={async () => {
                                setIsPushingColors(true)
                                try {
                                  await persistSettings(settings, { triggerColorPush: true })
                                  openSyncPanel(activeConn.id)
                                  toast.info('기존 일정의 Google 색상 일괄 반영을 시작했습니다.')
                                } finally {
                                  setIsPushingColors(false)
                                }
                              }}
                              className="whitespace-nowrap shrink-0"
                            >
                              <UiIcon name="refresh" size={12} />
                              {isPushingColors ? '반영 중…' : '지금 색상 일괄 반영'}
                            </Button>
                          )}
                        </div>

                        {activeProvider === 'naver_caldav' ? (
                          <SurfaceWell className="p-3.5 space-y-1.5 text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                            <p className="font-semibold text-[var(--ct-text-primary)]">
                              네이버 앱 캘린더별 색상 분리 (권장)
                            </p>
                            <p>
                              네이버 캘린더는 캘린더 그룹 단위로 색상을 관리합니다. 네이버 앱에서 주제별
                              캘린더를 나눈 뒤{' '}
                              <strong className="text-[var(--ct-text-primary)]">그룹 및 라우팅</strong>{' '}
                              탭에서 카테고리를 각 캘린더로 연결하면 깔끔하게 색이 구분됩니다.
                            </p>
                          </SurfaceWell>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <RadioOption
                                selected={(settings.eventColorMode ?? 'off') === 'off'}
                                onClick={() => updateSetting('eventColorMode', 'off')}
                                title="캘린더 기본색만 사용"
                                desc="각 Google 캘린더의 기본 색상을 유지합니다(내용 동기화 부담 없음)."
                              />
                              <RadioOption
                                selected={settings.eventColorMode === 'category_and_activity'}
                                onClick={() =>
                                  updateSetting('eventColorMode', 'category_and_activity')
                                }
                                title="카테고리·일정 색상 동기화"
                                desc="우선순위: 일정 개별 색 → 아래 지정 색 → 카테고리 11색 자동 근사"
                              />
                            </div>

                            {settings.eventColorMode === 'category_and_activity' && (
                              <SurfaceWell className="p-3 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-ct-meta text-[var(--ct-text-muted)]">
                                  <span>
                                    카테고리별 Google 11색 매핑 (비우면 카테고리 색과 가장 가까운 색 자동
                                    선택)
                                  </span>
                                </div>
                                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                                  {categories.map((cat) => {
                                    const autoId =
                                      nearestGoogleColorId(cat.hex_color) ?? '9'
                                    const explicitId = settings.colorMapping?.[cat.id]
                                    const effectiveId = explicitId || autoId
                                    const matchedDef = GOOGLE_EVENT_COLORS.find(
                                      (g) => g.id === effectiveId,
                                    )
                                    return (
                                      <div
                                        key={cat.id}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 py-2"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span
                                            className="size-2.5 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                                            style={{
                                              backgroundColor: normalizeCategoryColor(
                                                cat.hex_color,
                                              ),
                                            }}
                                          />
                                          <span className="text-ct-control font-semibold text-[var(--ct-text-primary)] truncate">
                                            {cat.name}
                                          </span>
                                          <span className="text-ct-micro text-[var(--ct-text-muted)] whitespace-nowrap">
                                            → {matchedDef?.name ?? '기본'}
                                            {!explicitId && ' (자동)'}
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {GOOGLE_EVENT_COLORS.map((c) => {
                                            const isChosen = effectiveId === c.id
                                            return (
                                              <button
                                                key={c.id}
                                                type="button"
                                                title={c.name}
                                                aria-label={`${cat.name} ${c.name}`}
                                                onClick={() => {
                                                  const nextMap = {
                                                    ...(settings.colorMapping || {}),
                                                    [cat.id]: c.id,
                                                  }
                                                  updateSetting('colorMapping', nextMap)
                                                }}
                                                className={cn(
                                                  'size-4 rounded-full border border-[var(--ct-border-strong)] transition-transform',
                                                  isChosen
                                                    ? 'ring-2 ring-offset-1 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-canvas)] scale-110'
                                                    : 'opacity-75 hover:opacity-100 hover:scale-110',
                                                )}
                                                style={{ backgroundColor: c.hex }}
                                              />
                                            )
                                          })}
                                          {explicitId && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const nextMap = {
                                                  ...(settings.colorMapping || {}),
                                                }
                                                delete nextMap[cat.id]
                                                updateSetting('colorMapping', nextMap)
                                              }}
                                              className="px-1.5 py-0.5 text-ct-micro font-medium rounded border border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] whitespace-nowrap"
                                            >
                                              자동
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              </SurfaceWell>
                            )}
                          </div>
                        )}
                      </section>
                    </motion.div>
                  )}

                  {/* GROUP TAB */}
                  {activeTab === 'group' && (
                    <motion.div
                      key={`group-${activeProvider}`}
                      initial={{ opacity: 0, x: 6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }}
                    >
                      {/* R13: 트레이와 캘린더 카드가 같은 드래그 영역을 쓰도록 탭 전체를 감싼다 */}
                      <DndContext
                        sensors={sensors}
                        collisionDetection={collisionDetection}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDragEnd={handleDragEnd}
                        onDragCancel={handleDragCancel}
                      >
                      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-5 lg:items-start">
                      <div className="min-w-0 space-y-4">
                      <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] p-3.5 flex items-start gap-3">
                        <UiIcon
                          name="folder"
                          size={16}
                          className="text-[var(--ct-accent)] shrink-0 mt-0.5"
                        />
                        <div className="space-y-1">
                          <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body">
                            그룹 및 라우팅 관리
                          </h4>
                          <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                            카테고리를 원하는 캘린더 그룹으로 끌어다 놓으세요. 번호(
                            <strong className="text-[var(--ct-text-primary)]">#1, #2…</strong>)는
                            하나의 일정에 카테고리가 여러 개 있을 때 어느 캘린더로 보낼지 정하는
                            전역 우선순위입니다.
                          </p>
                          <p className="text-ct-meta font-semibold text-[var(--ct-accent)] flex items-center gap-1">
                            <UiIcon name="lock" size={12} />
                            비공개(&lsquo;바쁨&rsquo;) 설정은 현재 선택한 프로바이더(
                            {activeProvider === 'naver_caldav' ? 'Naver CalDAV' : 'Google'})에만
                            적용됩니다.
                          </p>
                        </div>
                      </div>

                      {/* 다시 보내기 블록 */}
                      <SurfaceWell className="p-3.5 flex items-start gap-3">
                        <ArrowUpFromLine className="size-4 text-[var(--ct-success)] shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body">
                            {activeProvider === 'naver_caldav'
                              ? 'Naver 캘린더로 전체 일정 다시 보내기'
                              : effectiveSyncMode === 'google_only'
                                ? '외부 캘린더(네이버 등)로 다시 보내기'
                                : 'Google 캘린더로 전체 일정 다시 보내기'}
                          </h4>
                          <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5 leading-relaxed">
                            {activeProvider === 'naver_caldav'
                              ? 'Calentask에는 정상인데 네이버 캘린더에 일부 일정이 누락됐을 때 모든 일정을 CalDAV로 강제 재전송합니다.'
                              : effectiveSyncMode === 'google_only'
                                ? '구글에는 정상인데 네이버 등 외부 구독 앱에 일정이 보이지 않을 때, 수정 시각을 갱신해 다시 가져가게 합니다.'
                                : '구글 캘린더로 모든 일정을 강제 재전송해 누락된 일정을 복구합니다.'}
                          </p>
                          {activeProvider === 'google' && effectiveSyncMode === 'google_only' && (
                            <p className="text-ct-meta text-[var(--ct-text-muted)] mt-1">
                              네이버 캘린더는 구글 구독 갱신 주기에 따라 10~30분 정도 걸릴 수
                              있습니다.
                            </p>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              forceResend(
                                useV2ForActive && activeConn
                                  ? { connectionId: activeConn.id }
                                  : {},
                              )
                            }
                            className="mt-2.5 whitespace-nowrap shrink-0"
                          >
                            <ArrowUpFromLine className="size-3.5" />
                            전체 일정 다시 보내기
                          </Button>
                        </div>
                      </SurfaceWell>

                      {/* 기본 대상 캘린더 */}
                      <div
                        className={cn(
                          'p-3.5 rounded-[var(--ct-radius-card)] border',
                          unassignedCount > 0
                            ? 'border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)]'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]',
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <UiIcon
                            name="calendar"
                            size={16}
                            className={cn(
                              'shrink-0 mt-0.5',
                              unassignedCount > 0
                                ? 'text-[var(--ct-warning)]'
                                : 'text-[var(--ct-text-muted)]',
                            )}
                          />
                          <div className="flex-1 min-w-0 space-y-2">
                            <div>
                              <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body">
                                기본 대상 캘린더 (is_default_write)
                              </h4>
                              <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5 leading-relaxed">
                                아래 그룹에 배정되지 않은 카테고리 일정과 미분류 일정이 여기로
                                저장됩니다.
                                {unassignedCount > 0 && (
                                  <strong className="text-[var(--ct-warning)] ct-tnum">
                                    {' '}
                                    현재 미배정 카테고리가 {unassignedCount}개 있습니다.
                                  </strong>
                                )}
                              </p>
                            </div>

                            <Select
                              value={actualDefaultCalendarKey || undefined}
                              onValueChange={(value) => {
                                if (typeof value === 'string' && value) {
                                  void handleChangeDefaultCalendar(value)
                                }
                              }}
                              disabled={isChangingDefault || writableCalendars.length === 0}
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue>{actualDefaultCalendarLabel}</SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                {writableCalendars.map((cal) => (
                                  <SelectItem key={cal.id} value={cal.id}>
                                    {cal.summary}
                                    {cal.primary ? ' (기본)' : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>

                            {effectiveSyncMode === 'google_only' && (
                              <p className="text-ct-meta text-[var(--ct-text-muted)] flex items-center gap-1">
                                <UiIcon name="help" size={12} />
                                네이버 앱에서 Google 각 캘린더가 체크되어 있어야 일정이 보입니다.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 다중 카테고리 우선순위 패널 */}
                      {assignedRoutesForPriorityList.length > 0 && (
                        <SurfacePanel className="overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setIsPriorityPanelOpen((v) => !v)}
                            className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[var(--ct-bg-hover)] transition-colors"
                          >
                            <div className="flex items-center gap-2 text-ct-body font-semibold text-[var(--ct-text-primary)] ct-tnum">
                              <UiIcon
                                name="sliders"
                                size={14}
                                className="text-[var(--ct-accent)]"
                              />
                              <span>
                                다중 카테고리 우선순위 (위쪽 우선 ·{' '}
                                {assignedRoutesForPriorityList.length}개)
                              </span>
                            </div>
                            <UiIcon
                              name={isPriorityPanelOpen ? 'chevronUp' : 'chevronDown'}
                              size={14}
                              className="text-[var(--ct-text-muted)]"
                            />
                          </button>

                          {isPriorityPanelOpen && (
                            <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--ct-border-hairline)] space-y-1.5">
                              <p className="text-ct-meta text-[var(--ct-text-muted)] mb-1.5">
                                한 일정에 카테고리가 여러 개 지정됐을 때, 번호가 빠른(#1에 가까운)
                                카테고리의 캘린더가 목적지가 됩니다.
                              </p>
                              {assignedRoutesForPriorityList.map((route, idx) => {
                                const cat = categories.find((c) => c.id === route.categoryId)
                                const cal = writableCalendars.find(
                                  (c) => c.id === route.calendarKey,
                                )
                                if (!cat) return null
                                return (
                                  <SurfaceWell
                                    key={route.categoryId}
                                    className="flex items-center justify-between gap-2 px-2.5 py-2"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Badge variant="accent">#{idx + 1}</Badge>
                                      <span
                                        className="size-2.5 rounded-full shrink-0"
                                        style={{
                                          backgroundColor: normalizeCategoryColor(cat.hex_color),
                                        }}
                                      />
                                      <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                                        {cat.name}
                                      </span>
                                      <span className="text-ct-meta text-[var(--ct-text-muted)] truncate">
                                        → {cal?.summary || route.calendarKey}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-xs"
                                        disabled={idx === 0}
                                        onClick={() => movePriorityItem(route.categoryId, -1)}
                                        title="우선순위 올리기"
                                        aria-label="우선순위 올리기"
                                      >
                                        <UiIcon name="chevronUp" size={12} />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="icon-xs"
                                        disabled={idx === assignedRoutesForPriorityList.length - 1}
                                        onClick={() => movePriorityItem(route.categoryId, 1)}
                                        title="우선순위 내리기"
                                        aria-label="우선순위 내리기"
                                      >
                                        <UiIcon name="chevronDown" size={12} />
                                      </Button>
                                    </div>
                                  </SurfaceWell>
                                )
                              })}
                            </div>
                          )}
                        </SurfacePanel>
                      )}

                      {/* Capability 분기: Google 새 캘린더 생성 vs Naver 새로고침 */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {!canCreateCalendar && !canEditCalendarMeta ? (
                          <SurfaceWell className="flex-1 flex flex-col gap-2.5 p-3.5 text-ct-meta text-[var(--ct-text-secondary)]">
                            {/* R19: 네이버는 Calentask에서 캘린더를 만들 수 없다(2026-12-02 실측: MKCALENDAR 406) */}
                            <div className="flex items-start gap-2">
                              <UiIcon
                                name="help"
                                size={14}
                                className="text-[var(--ct-accent)] shrink-0 mt-0.5"
                              />
                              <div className="space-y-1 leading-relaxed">
                                <p className="font-semibold text-[var(--ct-text-primary)]">
                                  새 캘린더 그룹은 네이버 캘린더에서 만들어 주세요
                                </p>
                                <ol className="list-decimal pl-4 space-y-0.5">
                                  <li>네이버 캘린더(앱 또는 웹)에서 캘린더를 만듭니다. 이름·색 변경과 삭제도 네이버에서 합니다.</li>
                                  <li>여기로 돌아오면 자동으로 감지해 카드에 &lsquo;새로 감지됨&rsquo;으로 표시합니다.</li>
                                  <li>카테고리를 그 카드로 끌어 놓으면 동기화가 켜집니다.</li>
                                </ol>
                                {recentlyDetectedCount > 0 && (
                                  <p className="font-semibold text-[var(--ct-accent)] ct-tnum">
                                    새로 감지된 캘린더 {recentlyDetectedCount}개가 있습니다. 보낼 카테고리를 배정해 주세요.
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <a
                                href="https://calendar.naver.com"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 h-8 px-3 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-ct-control font-semibold text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] whitespace-nowrap shrink-0"
                              >
                                네이버 캘린더 열기
                              </a>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isRefreshingCalendars}
                              onClick={handleRefreshCalendars}
                              className="whitespace-nowrap shrink-0"
                            >
                              <RefreshCw
                                className={cn(
                                  'size-3.5',
                                  isRefreshingCalendars && 'animate-spin',
                                )}
                              />
                              캘린더 목록 새로고침
                            </Button>
                            </div>
                          </SurfaceWell>
                        ) : (
                          <div className="flex-1 flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setNewCalendarName('')
                                setIsCreateDialogOpen(true)
                              }}
                              className="whitespace-nowrap shrink-0"
                            >
                              <UiIcon name="plus" size={14} />
                              새 캘린더 그룹 생성
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* R14·R15: 좁은 화면에서는 카드 위에 고정된 미배정 띠 */}
                      {!isDesktop && (
                        <UnassignedDropZone
                          variant="strip"
                          categories={localGroups.unassigned || []}
                          savingCategoryIds={savingCategoryIds}
                          moveOptions={categoryMoveOptions}
                          onSelectMove={(catId, targetId) =>
                            handleSelectCategoryMove(catId, 'unassigned', targetId)
                          }
                          onRequestMove={
                            isMobile
                              ? (cat) => setMoveSheetTarget({ category: cat, from: 'unassigned' })
                              : undefined
                          }
                          isDragging={isDragging}
                          defaultCalendarLabel={actualDefaultCalendarLabel}
                        />
                      )}

                      {/* 드롭 가능한 쓰기 가능 캘린더 그룹들 */}
                        <div className="grid grid-cols-1 gap-3.5 pb-4">
                          {writableCalendars.map((cal, idx) => (
                            <DroppableCalendarGroup
                              key={cal.id}
                              calendar={cal}
                              categories={localGroups[cal.id] || []}
                              privacyMapping={settings.privacyMapping || {}}
                              priorityMap={globalPriorityMap}
                              canEditMeta={canEditCalendarMeta}
                              inactive={
                                useV2ForActive &&
                                cal.syncRole !== undefined &&
                                cal.syncRole !== 'write'
                              }
                              isActivating={activatingCalendarKey === cal.id}
                              onActivate={() => handleActivateRouteTarget(cal)}
                              movePromptCount={routeMovePrompts[cal.id] ?? 0}
                              onDismissMovePrompt={() =>
                                setRouteMovePrompts((prev) => {
                                  const next = { ...prev }
                                  delete next[cal.id]
                                  return next
                                })
                              }
                              savingCategoryIds={savingCategoryIds}
                              canMoveUp={idx > 0}
                              canMoveDown={idx < writableCalendars.length - 1}
                              moveOptions={[
                                ...writableCalendars.map((w) => ({ id: w.id, label: w.summary })),
                                { id: 'unassigned', label: '미배정 (기본 캘린더)' },
                              ]}
                              onSelectMove={(catId, targetId) =>
                                handleSelectCategoryMove(catId, cal.id, targetId)
                              }
                              onRequestMove={
                                isMobile
                                  ? (cat) => setMoveSheetTarget({ category: cat, from: cal.id })
                                  : undefined
                              }
                              onMoveCalendar={(dir: -1 | 1) => moveCalendarCardOrder(cal.id, dir)}
                              onTogglePrivacy={(catId: string, val: boolean) =>
                                updatePrivacyMapping(catId, val)
                              }
                              onUpdateCalendarMeta={async (
                                summary?: string,
                                backgroundColor?: string,
                              ) => {
                                if (useV2ForActive && activeConn) {
                                  await updateGoogleCalendarMetaV2Action(
                                    activeConn.id,
                                    cal.id,
                                    summary,
                                    backgroundColor,
                                  )
                                } else {
                                  await updateGoogleCalendarMetaAction(
                                    cal.id,
                                    summary,
                                    backgroundColor,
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
                                      : item,
                                  ),
                                )
                              }}
                              onRequestDelete={() => setDeleteCalendarTarget(cal)}
                            />
                          ))}

                        </div>


                      {readOnlyCalendars.length > 0 && (
                        <SurfaceWell className="p-3.5 space-y-2">
                          <div className="text-ct-control font-semibold text-[var(--ct-text-secondary)] flex items-center gap-1.5">
                            <UiIcon name="lock" size={13} />
                            읽기 전용 구독 캘린더 (내보내기·드롭 제외됨)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {readOnlyCalendars.map((c) => (
                              <Badge key={c.id} variant="neutral">
                                <span
                                  className="size-2 rounded-full"
                                  style={{
                                    backgroundColor: normalizeCategoryColor(c.backgroundColor),
                                  }}
                                />
                                {c.summary}
                              </Badge>
                            ))}
                          </div>
                        </SurfaceWell>
                      )}
                      </div>

                      {/* R13: 데스크톱 오른쪽 고정 카테고리 트레이 */}
                      {isDesktop && (
                        <CategoryTray
                          unassigned={localGroups.unassigned || []}
                          allCategories={categories}
                          groupMapping={settings.groupMapping || {}}
                          calendarNameByKey={calendarNameByKey}
                          defaultCalendarLabel={actualDefaultCalendarLabel}
                          savingCategoryIds={savingCategoryIds}
                          moveOptions={categoryMoveOptions}
                          onSelectMove={handleSelectCategoryMove}
                          isDragging={isDragging}
                        />
                      )}
                      </div>

                        <OverlayPortal>
                        <DragOverlay
                          dropAnimation={{
                            duration: 220,
                            easing: 'ease',
                            sideEffects: defaultDropAnimationSideEffects({
                              styles: { active: { opacity: '0.4' } },
                            }),
                          }}
                        >
                          {activeDragItem ? (
                            <div className="bg-[var(--ct-bg-elevated)] border-2 border-[var(--ct-accent)] shadow-[var(--ct-shadow-modal)] rounded-[var(--ct-radius-card)] p-2.5 flex items-center gap-2.5 w-full sm:w-[280px] cursor-grabbing pointer-events-none">
                              <UiIcon
                                name="grip"
                                size={15}
                                className="text-[var(--ct-accent)] shrink-0"
                              />
                              <div
                                className="size-3 rounded-full shrink-0"
                                style={{
                                  backgroundColor: normalizeCategoryColor(
                                    activeDragItem.hex_color,
                                  ),
                                }}
                              />
                              <span className="font-semibold text-[var(--ct-text-primary)] text-ct-body truncate">
                                {activeDragItem.name}
                              </span>
                            </div>
                          ) : null}
                        </DragOverlay>
                        </OverlayPortal>
                      </DndContext>
                    </motion.div>
                  )}

                  {/* DANGER TAB */}
                  {activeTab === 'danger' && (
                    <motion.div
                      key={`danger-${activeProvider}`}
                      initial={{ opacity: 0, x: 6 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -6 }}
                      className="space-y-4"
                    >
                      {activeProvider === 'google' ? (
                        <>
                          <div className="rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-4 sm:p-5">
                            <div className="flex flex-col sm:flex-row sm:items-start gap-3.5">
                              <div className="size-10 rounded-[var(--ct-radius-card)] bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] flex items-center justify-center shrink-0 text-[var(--ct-danger)]">
                                <UiIcon name="trash" size={18} />
                              </div>
                              <div className="space-y-2">
                                <h3 className="text-ct-panel font-semibold text-[var(--ct-danger)]">
                                  Google 동기화 데이터 일괄 초기화
                                </h3>
                                <p className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed">
                                  구글 계정 연동은 유지한 상태에서, Calentask를 통해 구글 캘린더로
                                  넘어간 모든 일정 데이터만 삭제합니다.
                                </p>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  onClick={() => setIsClearConfirmOpen(true)}
                                  disabled={isClearing}
                                  className="whitespace-nowrap shrink-0"
                                >
                                  {isClearing
                                    ? '초기화 중…'
                                    : 'Google 동기화 일정 모두 지우기'}
                                </Button>
                              </div>
                            </div>
                          </div>

                          <div className="rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-4 sm:p-5 flex items-start gap-3.5">
                            <div className="size-10 rounded-[var(--ct-radius-card)] bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] flex items-center justify-center shrink-0 text-[var(--ct-warning)]">
                              <UiIcon name="alert" size={18} />
                            </div>
                            <div className="flex-1 min-w-0 space-y-2">
                              <h3 className="text-ct-panel font-semibold text-[var(--ct-warning)]">
                                Google 중복 사본 정리
                              </h3>
                              <p className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed">
                                같은 일정이 구글 캘린더에 여러 개 보일 때만 사용하세요. 평소
                                동기화는 안전을 위해 구글 이벤트를 자동 삭제하지 않습니다.
                                {effectiveSyncMode === 'google_only' && (
                                  <strong className="text-[var(--ct-text-primary)]">
                                    {' '}
                                    네이버 등 Google을 구독 중인 외부 앱에서도 이 삭제가 반영됩니다.
                                  </strong>
                                )}
                              </p>
                              <Button
                                type="button"
                                onClick={() => setIsReconcileConfirmOpen(true)}
                                disabled={isReconciling}
                                variant="outline"
                                size="sm"
                                className="whitespace-nowrap shrink-0"
                              >
                                {isReconciling ? '정리 중…' : '중복 사본 정리하기'}
                              </Button>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-5 space-y-2">
                          <h3 className="text-ct-panel font-semibold text-[var(--ct-warning)] flex items-center gap-2">
                            <UiIcon name="alert" size={16} />
                            Naver CalDAV 연결 및 사본 관리
                          </h3>
                          <p className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed">
                            네이버 캘린더와의 전체 연결 해지(또는 내보낸 일정 일괄 정리)는{' '}
                            <strong className="text-[var(--ct-text-primary)]">
                              외부 캘린더 연동 허브 → Naver 카드 → 연결 해제
                            </strong>
                            에서 안전하게 실행할 수 있습니다. 특정 일정만 연결을 끊거나 재전송하려면{' '}
                            <strong className="text-[var(--ct-text-primary)]">히스토리 관리</strong>{' '}
                            탭을 이용하세요.
                          </p>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </div>

          {/* R15: 모바일 탭 → 이동 시트 */}
          <CategoryMoveSheet
            target={moveSheetTarget}
            options={moveSheetOptions}
            onPick={handleMoveSheetPick}
            onClose={() => setMoveSheetTarget(null)}
          />

          {/* 하단 액션 바 */}
          <div className="flex flex-col sm:flex-row items-center justify-between px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] gap-2.5 shrink-0">
            <div className="flex items-center justify-center sm:justify-start gap-2 text-ct-meta text-[var(--ct-text-muted)] font-medium w-full sm:w-auto">
              <span className="size-2 rounded-full bg-[var(--ct-success)] shrink-0" />
              <span>변경한 모든 설정은 실시간으로 자동 저장됩니다.</span>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="flex-1 sm:flex-none whitespace-nowrap shrink-0"
              >
                닫기
              </Button>
              {onStartSync && isActiveConnected && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onStartSync(activeProvider)}
                  className="flex-1 sm:flex-none whitespace-nowrap shrink-0"
                >
                  <UiIcon name="refresh" size={13} />
                  지금 동기화 시작하기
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
                className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm"
              >
                <motion.div
                  initial={{ scale: 0.96, y: 8 }}
                  animate={{ scale: 1, y: 0 }}
                  exit={{ scale: 0.96, y: 8 }}
                  className="ct-modal-surface rounded-[var(--ct-radius-panel)] p-6 max-w-md w-full space-y-4"
                >
                  <div className="size-11 bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] rounded-[var(--ct-radius-card)] flex items-center justify-center mx-auto text-[var(--ct-accent)]">
                    <ArrowRightLeft className="size-5" />
                  </div>
                  <div className="text-center space-y-1.5">
                    <h3 className="text-ct-panel font-semibold text-[var(--ct-text-primary)]">
                      기존 일정 캘린더 이동
                    </h3>
                    <p className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed">
                      {migrationPrompt.count !== null ? (
                        <>
                          기존 일정{' '}
                          <strong className="ct-tnum text-[var(--ct-text-primary)]">
                            {migrationPrompt.count}건
                          </strong>
                          이{' '}
                          <strong className="text-[var(--ct-text-primary)]">
                            [{migrationPrompt.oldName}]
                          </strong>{' '}
                          →{' '}
                          <strong className="text-[var(--ct-text-primary)]">
                            [{migrationPrompt.newName}]
                          </strong>{' '}
                          캘린더로 이동 대상입니다. 어떻게 반영할까요?
                        </>
                      ) : (
                        <>
                          <strong className="text-[var(--ct-text-primary)]">
                            [{migrationPrompt.oldName}]
                          </strong>
                          에서{' '}
                          <strong className="text-[var(--ct-text-primary)]">
                            [{migrationPrompt.newName}]
                          </strong>
                          (으)로 라우팅이 바뀌었습니다. 기존에 동기화된 일정도 새 캘린더로
                          옮길까요?
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      onClick={() => handleMigrationChoice('move')}
                      disabled={isMigrating}
                      className="w-full whitespace-nowrap shrink-0"
                    >
                      {isMigrating
                        ? '이동 준비 중…'
                        : migrationPrompt.count !== null
                          ? `네, 기존 ${migrationPrompt.count}건도 이동`
                          : '네, 기존 일정도 이동'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isMigrating}
                      onClick={() => handleMigrationChoice('future_only')}
                      className="w-full whitespace-nowrap shrink-0"
                    >
                      아니오, 새 일정부터 적용
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={isMigrating}
                      onClick={() => handleMigrationChoice('cancel')}
                      className="w-full whitespace-nowrap shrink-0"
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

      {/* Google 새 캘린더 생성 Dialog */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>새 Google 캘린더 생성</DialogTitle>
            <DialogDescription>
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
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateDialogOpen(false)}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
            <Button
              type="button"
              disabled={isCreatingCalendar || !newCalendarName.trim()}
              onClick={handleCreateCalendarSubmit}
              className="whitespace-nowrap shrink-0"
            >
              {isCreatingCalendar ? '생성 중…' : '생성'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* mirror_suspect 활성화 경고 */}
      <ConfirmAlertDialog
        open={mirrorConfirmCal !== null}
        onOpenChange={(open) => {
          if (!open) setMirrorConfirmCal(null)
        }}
        title="외부 구독(미러) 캘린더 확인"
        description={
          mirrorConfirmCal
            ? `'${mirrorConfirmCal.summary}' 캘린더는 다른 외부 캘린더(Google 등)를 구독 중인 캘린더로 보입니다. 동기화를 켜면 이미 연결된 일정이 중복으로 유입될 수 있습니다. 그래도 활성화할까요?`
            : undefined
        }
        confirmLabel="감수하고 활성화"
        onConfirm={async () => {
          const target = mirrorConfirmCal
          setMirrorConfirmCal(null)
          if (target) await handleToggleCalendarSyncRole(target, true)
        }}
      />

      {/* Google 캘린더 삭제 확인 */}
      <ConfirmAlertDialog
        open={deleteCalendarTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteCalendarTarget(null)
        }}
        title="캘린더 영구 삭제"
        description={
          deleteCalendarTarget
            ? `'${deleteCalendarTarget.summary}' 캘린더를 Google에서 영구 삭제합니다. 배정된 카테고리는 미배정 상태로 전환됩니다.`
            : undefined
        }
        confirmLabel="영구 삭제"
        destructive
        onConfirm={handleDeleteCalendarGroupConfirm}
      />

      {/* Google 전체 데이터 초기화 확인 */}
      <ConfirmAlertDialog
        open={isClearConfirmOpen}
        onOpenChange={setIsClearConfirmOpen}
        title="Google 동기화 일정 일괄 삭제"
        description="Google 캘린더로 동기화된 모든 Calentask 일정을 삭제합니다. 이 작업은 되돌릴 수 없습니다."
        confirmLabel={isClearing ? '삭제 중…' : '모두 삭제'}
        destructive
        onConfirm={handleClearDataConfirm}
      />

      {/* Google 중복 사본 정리 확인 */}
      <ConfirmAlertDialog
        open={isReconcileConfirmOpen}
        onOpenChange={setIsReconcileConfirmOpen}
        title="Google 중복 사본 정리"
        description={`구글 캘린더에 남아 있는 중복 사본 1회 최대 20건을 정리합니다.${
          effectiveSyncMode === 'google_only'
            ? ' 네이버 등 Google을 구독 중인 외부 캘린더에도 이 삭제가 그대로 반영됩니다.'
            : ''
        }`}
        confirmLabel={isReconciling ? '정리 중…' : '정리 실행'}
        onConfirm={handleReconcileDuplicatesConfirm}
      />
    </AnimatePresence>
  )
}

/** R15: 모바일에서 카테고리를 보낼 캘린더를 고르는 하단 시트(44px 행) */
function CategoryMoveSheet({
  target,
  options,
  onPick,
  onClose,
}: {
  target: { category: CategoryItem; from: string } | null
  options: Array<{ id: string; label: string; color: string | null; inactive: boolean }>
  onPick: (targetId: string) => void
  onClose: () => void
}) {
  return (
    <Sheet
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <SheetContent side="bottom" className="max-h-[80dvh] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <SheetHeader>
          <SheetTitle>{target ? `'${target.category.name}' 보낼 캘린더` : '캘린더 선택'}</SheetTitle>
          <SheetDescription>고르면 바로 저장됩니다.</SheetDescription>
        </SheetHeader>
        <div className="overflow-y-auto p-2 space-y-1">
          {target &&
            options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPick(opt.id)}
                className={cn(
                  'w-full min-h-11 flex items-center gap-2.5 px-3 rounded-[var(--ct-radius-control)] text-left transition-colors text-[var(--ct-text-primary)]',
                  opt.id === target.from
                    ? 'bg-[var(--ct-accent-soft)]'
                    : 'hover:bg-[var(--ct-bg-hover)]',
                )}
              >
                {opt.color ? (
                  <span
                    className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                    style={{ backgroundColor: normalizeCategoryColor(opt.color) }}
                  />
                ) : (
                  <UiIcon name="folder" size={14} className="text-[var(--ct-text-muted)] shrink-0" />
                )}
                <span className="flex-1 min-w-0 truncate text-ct-body font-medium">{opt.label}</span>
                {opt.inactive && <Badge variant="neutral">배정하면 켜짐</Badge>}
                {opt.id === target.from && (
                  <UiIcon name="checkCircle" size={15} className="text-[var(--ct-accent)] shrink-0" />
                )}
              </button>
            ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** R13·R15: 화면 너비 조건(서버 렌더 시 false) */
function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/**
 * R13·R14: 미배정 카테고리 드롭 영역(id `cal_unassigned`, 화면당 하나만 그린다).
 * - list: 데스크톱 트레이 안의 세로 목록
 * - strip: 좁은 화면에서 카드 위에 고정되는 알약 줄
 */
function UnassignedDropZone({
  variant,
  categories,
  savingCategoryIds,
  moveOptions,
  onSelectMove,
  onRequestMove,
  isDragging,
  defaultCalendarLabel,
  filterQuery = '',
}: {
  variant: 'list' | 'strip'
  categories: CategoryItem[]
  savingCategoryIds: string[]
  moveOptions: Array<{ id: string; label: string }>
  onSelectMove: (catId: string, targetId: string) => void
  onRequestMove?: (category: CategoryItem) => void
  isDragging: boolean
  defaultCalendarLabel: string
  filterQuery?: string
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'cal_unassigned' })
  const q = filterQuery.trim().toLowerCase()
  // 드래그 중에는 걸러 내지 않는다(옮기는 칩이 목록에서 사라지면 드롭 판정이 흔들림)
  const visible =
    !q || isDragging ? categories : categories.filter((c) => c.name.toLowerCase().includes(q))

  if (variant === 'strip') {
    return (
      <div className="sticky top-0 z-10 -mx-1 px-1 py-1.5 bg-[var(--ct-bg-canvas)]">
        <div
          ref={setNodeRef}
          className={cn(
            'rounded-[var(--ct-radius-card)] border border-dashed p-2 transition-colors',
            isOver
              ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
              : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-well)]',
          )}
        >
          <div className="flex items-center justify-between gap-2 px-1 pb-1.5 text-ct-meta text-[var(--ct-text-muted)]">
            <span className="font-semibold text-[var(--ct-text-secondary)] whitespace-nowrap ct-tnum">
              미배정 {categories.length}
            </span>
            <span className="truncate">여기로 놓으면 배정 해제 · {defaultCalendarLabel}</span>
          </div>
          <SortableContext items={visible.map((c) => `cat_${c.id}`)} strategy={rectSortingStrategy}>
            {visible.length === 0 ? (
              <div className="px-1 py-1 text-ct-meta text-[var(--ct-text-muted)]">
                모든 카테고리가 캘린더에 배정되었습니다.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {visible.map((cat) => (
                  <SortableCategory
                    key={cat.id}
                    compact
                    category={cat}
                    currentContainerId="unassigned"
                    moveOptions={moveOptions}
                    onSelectMove={(targetId) => onSelectMove(cat.id, targetId)}
                    isPrivate={false}
                    onTogglePrivacy={() => {}}
                    isSaving={savingCategoryIds.includes(cat.id)}
                    onRequestMove={onRequestMove ? () => onRequestMove(cat) : undefined}
                  />
                ))}
              </div>
            )}
          </SortableContext>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'rounded-[var(--ct-radius-card)] border border-dashed p-2 min-h-[96px] flex flex-col gap-1.5 transition-colors',
        isOver
          ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-well)]',
      )}
    >
      <SortableContext items={visible.map((c) => `cat_${c.id}`)} strategy={verticalListSortingStrategy}>
        {visible.length === 0 ? (
          <div className="text-center text-ct-meta text-[var(--ct-text-muted)] py-5 px-2 leading-relaxed">
            {q
              ? '검색과 맞는 미배정 카테고리가 없습니다.'
              : '모든 카테고리가 배정되었습니다. 카테고리를 여기로 놓으면 배정이 풀립니다.'}
          </div>
        ) : (
          visible.map((cat) => (
            <SortableCategory
              key={cat.id}
              category={cat}
              currentContainerId="unassigned"
              moveOptions={moveOptions}
              onSelectMove={(targetId) => onSelectMove(cat.id, targetId)}
              isPrivate={false}
              onTogglePrivacy={() => {}}
              hidePrivacy
              isSaving={savingCategoryIds.includes(cat.id)}
            />
          ))
        )}
      </SortableContext>
    </div>
  )
}

/** R13: 데스크톱 오른쪽에 고정되는 카테고리 트레이(검색·보기 전환·미배정 드롭 영역) */
function CategoryTray({
  unassigned,
  allCategories,
  groupMapping,
  calendarNameByKey,
  defaultCalendarLabel,
  savingCategoryIds,
  moveOptions,
  onSelectMove,
  isDragging,
}: {
  unassigned: CategoryItem[]
  allCategories: CategoryItem[]
  groupMapping: Record<string, string>
  calendarNameByKey: Record<string, string>
  defaultCalendarLabel: string
  savingCategoryIds: string[]
  moveOptions: Array<{ id: string; label: string }>
  onSelectMove: (categoryId: string, fromContainerId: string, targetContainerId: string) => void
  isDragging: boolean
}) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'unassigned' | 'all'>('unassigned')
  const q = query.trim().toLowerCase()
  const assigned = allCategories.filter((c) => {
    const key = groupMapping[c.id]
    return Boolean(key && calendarNameByKey[key])
  })
  const assignedVisible = q ? assigned.filter((c) => c.name.toLowerCase().includes(q)) : assigned

  return (
    <aside
      aria-label="카테고리 트레이"
      className="sticky top-0 self-start flex flex-col gap-2.5 min-h-0 max-h-[calc(88dvh-14rem)] rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] p-3"
    >
      <div className="space-y-0.5">
        <h4 className="text-ct-body font-semibold text-[var(--ct-text-primary)] flex items-center gap-1.5">
          <UiIcon name="tags" size={14} className="text-[var(--ct-accent)]" />
          카테고리 트레이
        </h4>
        <p className="text-ct-meta text-[var(--ct-text-muted)] leading-relaxed">
          왼쪽 캘린더로 끌어 놓으면 배정되고, 여기로 놓으면 배정이 풀려 기본 캘린더(
          {defaultCalendarLabel})로 저장됩니다.
        </p>
      </div>
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="카테고리 검색"
        aria-label="카테고리 검색"
        className="h-8 text-ct-control"
      />
      <div className="flex gap-1.5" role="group" aria-label="트레이 보기">
        {(
          [
            { id: 'unassigned', label: `미배정 ${unassigned.length}` },
            { id: 'all', label: `전체 ${allCategories.length}` },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={view === opt.id}
            onClick={() => setView(opt.id)}
            className={cn(
              'px-2.5 py-1 rounded-[var(--ct-radius-pill)] border text-ct-control font-semibold whitespace-nowrap ct-tnum transition-colors',
              view === opt.id
                ? 'bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] border-transparent'
                : 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)]',
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto space-y-3 -mx-1 px-1">
        <UnassignedDropZone
          variant="list"
          categories={unassigned}
          savingCategoryIds={savingCategoryIds}
          moveOptions={moveOptions}
          onSelectMove={(catId, targetId) => onSelectMove(catId, 'unassigned', targetId)}
          isDragging={isDragging}
          defaultCalendarLabel={defaultCalendarLabel}
          filterQuery={query}
        />
        {view === 'all' && (
          <div className="space-y-1.5">
            <div className="text-ct-control-sm font-semibold text-[var(--ct-text-muted)]">
              배정된 카테고리
            </div>
            {assignedVisible.length === 0 ? (
              <div className="text-ct-meta text-[var(--ct-text-muted)] px-1">
                {q ? '검색과 맞는 배정 카테고리가 없습니다.' : '배정된 카테고리가 없습니다.'}
              </div>
            ) : (
              assignedVisible.map((cat) => {
                const key = groupMapping[cat.id]
                return (
                  <div
                    key={cat.id}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] min-w-0"
                  >
                    <span
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: normalizeCategoryColor(cat.hex_color) }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-ct-control font-semibold text-[var(--ct-text-primary)] truncate">
                        {cat.name}
                      </div>
                      <div className="text-ct-micro text-[var(--ct-text-muted)] truncate">
                        → {calendarNameByKey[key]}
                      </div>
                    </div>
                    <select
                      value={key}
                      aria-label={`${cat.name} 캘린더 이동`}
                      onChange={(e) => onSelectMove(cat.id, key, e.target.value)}
                      className="h-7 max-w-[88px] truncate rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1 text-ct-micro text-[var(--ct-text-secondary)]"
                    >
                      {moveOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.id === key ? '이동…' : opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </aside>
  )
}

/** R12: 드래그 미리보기를 transform·overflow 조상 밖(document.body)에 그려 잘림·좌표 어긋남을 막는다 */
function OverlayPortal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null
  return createPortal(children, document.body)
}

function DroppableCalendarGroup({
  calendar,
  categories,
  privacyMapping,
  priorityMap,
  canEditMeta,
  inactive = false,
  isActivating = false,
  onActivate,
  movePromptCount = 0,
  onDismissMovePrompt,
  savingCategoryIds = [],
  onRequestMove,
  canMoveUp,
  canMoveDown,
  moveOptions,
  onSelectMove,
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
  /** R2: 라우트 대상이 될 수 있지만 아직 동기화(write)가 꺼진 캘린더 */
  inactive?: boolean
  isActivating?: boolean
  onActivate?: () => void
  /** R11: 이 캘린더로 와야 하는데 아직 다른 캘린더에 있는 기존 일정 건수 */
  movePromptCount?: number
  onDismissMovePrompt?: () => void
  savingCategoryIds?: string[]
  /** R15: 모바일에서 칩을 누르면 이동 시트를 연다 */
  onRequestMove?: (category: CategoryItem) => void
  canMoveUp: boolean
  canMoveDown: boolean
  moveOptions: Array<{ id: string; label: string }>
  onSelectMove: (catId: string, targetCalId: string) => void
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
      className={cn(
        'relative rounded-[var(--ct-radius-panel)] border transition-colors flex flex-col overflow-hidden',
        isOver
          ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]',
      )}
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-7 rounded-[var(--ct-radius-control)] flex items-center justify-center shrink-0 bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)]">
            {isUnassigned ? (
              <UiIcon name="folder" size={14} className="text-[var(--ct-text-muted)]" />
            ) : (
              <div
                className="size-3.5 rounded-full border border-[var(--ct-border-strong)]"
                style={{ backgroundColor: normalizeCategoryColor(calendar.backgroundColor) }}
              />
            )}
          </div>
          <div className="min-w-0 flex items-center gap-2">
            <span
              className={cn(
                'font-semibold text-ct-body truncate',
                isUnassigned ? 'text-[var(--ct-text-muted)]' : 'text-[var(--ct-text-primary)]',
              )}
            >
              {calendar.summary}
            </span>
            {calendar.isDefaultWrite && !isUnassigned && (
              <Badge variant="success">기본 쓰기</Badge>
            )}
            {calendar.detectedRecently && !isUnassigned && categories.length === 0 && (
              <Badge variant="accent">새로 감지됨</Badge>
            )}
            {inactive && !isUnassigned && (
              <Badge variant={categories.length > 0 ? 'warning' : 'neutral'}>
                {categories.length > 0 ? '동기화 꺼짐' : '배정하면 켜짐'}
              </Badge>
            )}
          </div>
        </div>

        {!isUnassigned && (
          <div className="flex items-center gap-1 shrink-0">
            {onMoveCalendar && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={!canMoveUp}
                  onClick={() => onMoveCalendar(-1)}
                  title="캘린더 우선순위 위로"
                  aria-label="캘린더 우선순위 위로"
                >
                  <UiIcon name="chevronUp" size={14} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={!canMoveDown}
                  onClick={() => onMoveCalendar(1)}
                  title="캘린더 우선순위 아래로"
                  aria-label="캘린더 우선순위 아래로"
                >
                  <UiIcon name="chevronDown" size={14} />
                </Button>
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
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="캘린더 이름·색상 변경"
                      aria-label="캘린더 이름 및 색상 변경"
                    />
                  }
                >
                  <UiIcon name="settings" size={14} />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64 p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-ct-control font-semibold text-[var(--ct-text-muted)]">
                      <span>캘린더 이름</span>
                      {updateStatus === 'syncing' && (
                        <span className="text-[var(--ct-accent)] flex items-center gap-1">
                          <RefreshCw className="size-3 animate-spin" /> 저장 중
                        </span>
                      )}
                      {updateStatus === 'success' && (
                        <span className="text-[var(--ct-success)] flex items-center gap-1">
                          <UiIcon name="checkCircle" size={12} /> 저장됨
                        </span>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="h-8 text-ct-body"
                      />
                      <Button
                        type="button"
                        size="xs"
                        onClick={() => handleSaveMeta()}
                        disabled={updateStatus === 'syncing'}
                        className="whitespace-nowrap shrink-0"
                      >
                        저장
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {GOOGLE_COLORS.map((c) => {
                      const active =
                        calendar.backgroundColor === c.hex ||
                        (!calendar.backgroundColor && c.hex === DEFAULT_CATEGORY_HEX)
                      return (
                        <button
                          key={c.id}
                          type="button"
                          aria-label={c.name}
                          className={cn(
                            'size-5 rounded-full border border-[var(--ct-border-strong)] transition-transform',
                            active
                              ? 'ring-2 ring-offset-2 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-elevated)] scale-110'
                              : 'hover:scale-110 opacity-80 hover:opacity-100',
                          )}
                          style={{ backgroundColor: c.hex }}
                          onClick={() => handleSaveMeta(c.hex)}
                        />
                      )
                    })}
                  </div>

                  {!calendar.primary && onRequestDelete && (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="w-full whitespace-nowrap shrink-0"
                      onClick={() => {
                        setIsOpenPopover(false)
                        onRequestDelete()
                      }}
                    >
                      <UiIcon name="trash" size={13} />
                      캘린더 삭제
                    </Button>
                  )}
                </PopoverContent>
              </Popover>
            )}
          </div>
        )}
      </div>

      {inactive && !isUnassigned && categories.length > 0 && onActivate && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 px-3.5 py-2.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] text-ct-meta text-[var(--ct-text-secondary)]">
          <span className="flex-1 leading-relaxed">
            이 캘린더는 아직 동기화 대상이 아니라, 배정한 카테고리 일정이 기본 캘린더에 머물러
            있습니다.
          </span>
          <Button
            type="button"
            size="sm"
            disabled={isActivating}
            onClick={onActivate}
            className="whitespace-nowrap shrink-0"
          >
            {isActivating ? (
              <RefreshCw className="size-3.5 animate-spin" />
            ) : (
              <UiIcon name="checkCircle" size={13} />
            )}
            켜고 일정 옮기기
          </Button>
        </div>
      )}

      {!inactive && !isUnassigned && movePromptCount > 0 && onActivate && (
        <div
          role="status"
          className="flex flex-col sm:flex-row sm:items-center gap-2 px-3.5 py-2.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-accent-soft)] text-[12.5px] text-[var(--ct-text-secondary)]"
        >
          <span className="flex-1 leading-relaxed">
            배정한 카테고리의 기존 일정 {movePromptCount}건이 아직 다른 캘린더에 있습니다.
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              disabled={isActivating}
              onClick={onActivate}
              className="whitespace-nowrap shrink-0"
            >
              {isActivating ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <ArrowRightLeft className="size-3.5" />
              )}
              지금 옮기기
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={isActivating}
              onClick={onDismissMovePrompt}
              className="whitespace-nowrap shrink-0"
            >
              새 일정부터
            </Button>
          </div>
        </div>
      )}

      <div className="p-2.5 min-h-[72px] flex flex-col gap-1.5">
        <SortableContext
          items={categories.map((c) => `cat_${c.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {categories.length === 0 ? (
            <div className="text-center text-[var(--ct-text-muted)] text-ct-meta py-5 border border-dashed border-[var(--ct-border-strong)] rounded-[var(--ct-radius-card)]">
              여기로 카테고리를 드래그해 배치하세요
            </div>
          ) : (
            categories.map((cat) => (
              <SortableCategory
                key={cat.id}
                category={cat}
                currentContainerId={calendar.id}
                moveOptions={moveOptions}
                onSelectMove={(targetId) => onSelectMove(cat.id, targetId)}
                priorityRank={priorityMap[cat.id]}
                isPrivate={Boolean(privacyMapping?.[cat.id])}
                onTogglePrivacy={(val: boolean) => onTogglePrivacy(cat.id, val)}
                isSaving={savingCategoryIds.includes(cat.id)}
                onRequestMove={onRequestMove ? () => onRequestMove(cat) : undefined}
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
  currentContainerId,
  moveOptions,
  onSelectMove,
  priorityRank,
  isPrivate,
  onTogglePrivacy,
  isSaving = false,
  compact = false,
  onRequestMove,
  hidePrivacy = false,
}: {
  category: CategoryItem
  currentContainerId: string
  moveOptions: Array<{ id: string; label: string }>
  onSelectMove: (targetCalId: string) => void
  priorityRank?: number
  isPrivate: boolean
  onTogglePrivacy: (val: boolean) => void
  /** R9: 서버 저장 대기 중(화면은 이미 옮겨진 상태) */
  isSaving?: boolean
  /** R14·R15: 미배정 띠용 알약 모양 */
  compact?: boolean
  /** R15: 지정되면 셀렉트 대신 이동 시트 버튼을 쓴다 */
  onRequestMove?: () => void
  /** 배정되지 않은 카테고리는 비공개(바쁨) 설정이 적용되지 않으므로 숨긴다 */
  hidePrivacy?: boolean
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `cat_${category.id}`,
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.45 : 1,
  }

  if (compact) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        className={cn(
          'inline-flex items-center gap-1 max-w-full rounded-[var(--ct-radius-pill)] border bg-[var(--ct-bg-canvas)] pl-1 pr-1.5 py-0.5',
          isDragging
            ? 'border-dashed border-[var(--ct-accent)]'
            : 'border-[var(--ct-border-hairline)]',
        )}
      >
        <span
          {...listeners}
          {...attributes}
          className="cursor-grab active:cursor-grabbing touch-none p-1 text-[var(--ct-text-muted)] hover:text-[var(--ct-accent)] shrink-0"
        >
          <UiIcon name="grip" size={13} />
        </span>
        <span
          className="size-2.5 rounded-full shrink-0"
          style={{ backgroundColor: normalizeCategoryColor(category.hex_color) }}
        />
        <button
          type="button"
          onClick={onRequestMove}
          disabled={!onRequestMove}
          aria-label={onRequestMove ? `${category.name} 보낼 캘린더 고르기` : undefined}
          className="min-h-8 px-1 text-ct-control font-semibold text-[var(--ct-text-primary)] truncate disabled:cursor-default"
        >
          {category.name}
        </button>
        {isSaving && (
          <RefreshCw className="size-3 shrink-0 animate-spin text-[var(--ct-text-muted)]" aria-label="저장 중" />
        )}
        {!onRequestMove && moveOptions.length > 1 && (
          <select
            value={currentContainerId}
            aria-label={`${category.name} 캘린더 이동`}
            onChange={(e) => onSelectMove(e.target.value)}
            className="h-6 max-w-[88px] truncate rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1 text-ct-micro text-[var(--ct-text-secondary)]"
          >
            {moveOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.id === currentContainerId ? '이동…' : opt.label}
              </option>
            ))}
          </select>
        )}
      </div>
    )
  }
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center justify-between gap-2 p-2.5 bg-[var(--ct-bg-canvas)] border rounded-[var(--ct-radius-control)] min-w-0 relative z-10',
        isDragging
          ? 'border-dashed border-[var(--ct-accent)] bg-[var(--ct-bg-well)] z-20'
          : 'border-[var(--ct-border-hairline)] hover:border-[var(--ct-border-strong)] transition-colors',
      )}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div
          {...listeners}
          {...attributes}
          className="cursor-grab active:cursor-grabbing text-[var(--ct-text-muted)] hover:text-[var(--ct-accent)] transition-colors touch-none shrink-0 p-0.5"
        >
          <UiIcon name="grip" size={15} />
        </div>
        {typeof priorityRank === 'number' && <Badge variant="accent">#{priorityRank}</Badge>}
        <div
          className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
          style={{ backgroundColor: normalizeCategoryColor(category.hex_color) }}
        />
        <span className="font-semibold text-ct-body text-[var(--ct-text-primary)] truncate">
          {category.name}
        </span>
        {isSaving && (
          <RefreshCw
            className="size-3 shrink-0 animate-spin text-[var(--ct-text-muted)]"
            aria-label="저장 중"
          />
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {onRequestMove && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRequestMove}
            aria-label={`${category.name} 보낼 캘린더 고르기`}
            className="h-9 px-2.5 whitespace-nowrap shrink-0"
          >
            이동
          </Button>
        )}
        {!onRequestMove && moveOptions.length > 1 && (
          <select
            value={currentContainerId}
            aria-label={`${category.name} 캘린더 이동`}
            onChange={(e) => onSelectMove(e.target.value)}
            className="h-8 max-w-[110px] sm:max-w-[136px] truncate rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2 text-ct-micro font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] focus:outline-none focus:border-[var(--ct-accent)]"
          >
            {moveOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.id === currentContainerId ? `이동: ${opt.label}` : opt.label}
              </option>
            ))}
          </select>
        )}

        {!hidePrivacy && (
        <button
          type="button"
          onClick={() => onTogglePrivacy(!isPrivate)}
        title={
          isPrivate
            ? "외부 캘린더에 제목·메모를 숨기고 '바쁨(Private)'으로만 전송합니다"
            : '제목과 메모를 그대로 외부 캘린더에 공개 전송합니다'
        }
        className={cn(
          'inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-[var(--ct-radius-control)] text-ct-control-sm font-semibold border transition-colors whitespace-nowrap shrink-0',
          isPrivate
            ? 'bg-[var(--ct-success-soft)] border-[var(--ct-border-hairline)] text-[var(--ct-success)]'
            : 'bg-[var(--ct-bg-well)] border-[var(--ct-border-hairline)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
        )}
      >
        {isPrivate ? (
          <>
            <UiIcon name="lock" size={12} />
            <span>바쁨으로 숨김</span>
          </>
        ) : (
          <>
            <Unlock className="size-3" />
            <span>공개</span>
          </>
        )}
      </button>
        )}
      </div>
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
      ? 'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] border-[var(--ct-border-hairline)]'
      : 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)]'
  const inactiveClasses =
    variant === 'danger'
      ? 'text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] border-transparent'
      : 'text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] border-transparent'

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'sm:w-full flex items-center justify-center sm:justify-start gap-2 px-2.5 py-2 rounded-[var(--ct-radius-control)] border transition-colors text-ct-control whitespace-nowrap shrink-0',
        active ? activeClasses : inactiveClasses,
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className={cn('truncate', active ? 'font-semibold' : 'font-medium')}>{label}</span>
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
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'w-full flex items-start gap-3 p-3.5 rounded-[var(--ct-radius-card)] border text-left transition-colors',
        selected
          ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
          : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] hover:bg-[var(--ct-bg-hover)]',
      )}
    >
      <div
        className={cn(
          'size-4 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 transition-colors',
          selected ? 'border-[var(--ct-accent)]' : 'border-[var(--ct-border-strong)]',
        )}
      >
        {selected && <div className="size-2 bg-[var(--ct-accent)] rounded-full" />}
      </div>
      <div className="flex-1 min-w-0">
        <h4
          className={cn(
            'font-semibold text-ct-body flex items-center gap-1.5',
            selected ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-primary)]',
          )}
        >
          {icon}
          <span>{title}</span>
        </h4>
        <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5 leading-relaxed">
          {desc}
        </p>
      </div>
    </button>
  )
}
