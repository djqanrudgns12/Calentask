'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Smartphone,
  RefreshCw,
  Zap,
  Unlink,
  Radio,
  WifiOff,
  Loader2,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  useUserProfile,
  useCategories,
  useSyncConnections,
} from '@/hooks/useCalendarQueries'
import {
  getGoogleCalendarListAction,
  startGoogleSyncAction,
  forceSyncNowAction,
  verifyGoogleTokenAction,
} from '@/app/actions/calendar'
import {
  confirmMirrorGateAction,
  disconnectProviderAction,
  reconcileGoogleDuplicatesV2Action,
  resumePausedConnectionAction,
  type IntegrationConnectionDTO,
  type SyncMode,
} from '@/app/actions/syncIntegrations'
import type { ProviderId, SyncRole } from '@/lib/sync/types'
import { APP_ICON_URL } from '@/lib/appVersion'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { useSyncJobControls } from '@/hooks/useSyncJob'
import { useSyncJobStore, isJobInFlight } from '@/store/useSyncJobStore'
import { cn } from '@/lib/utils'
import {
  ConfirmAlertDialog,
  MacIcon,
  PageShell,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { WidgetGuideModal } from './WidgetGuideModal'
import { AdvancedSyncSettingsModal } from './AdvancedSyncSettingsModal'

interface DiscoveredNaverCalendar {
  remoteKey: string
  displayName: string
  color: string
  isWritable: boolean
  isPrimary: boolean
  mirrorSuspect: boolean
}

interface LocalPreviewCounts {
  fromNowCount: number
  allCount: number
}

type SyncPolicyRange = 'from_now' | 'window' | 'none'

interface NaverTestErrorState {
  code: string
  message: string
  focusPassword?: boolean
  openGuide?: boolean
}

const GATE_SNOOZE_KEY = 'calentask_mirror_gate_snoozed'

function formatRelativeOrKst(iso: string | null | undefined): string {
  if (!iso) return '아직 기록 없음'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '아직 기록 없음'
  const diffMs = Date.now() - date.getTime()
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 1) return '방금 전'
  if (diffMin < 60) return `${diffMin}분 전`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}시간 전`
  return date.toLocaleString('ko-KR', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  if (m > 0) return `${m}분 ${s}초`
  return `${s}초`
}

function normalizeNaverIdInput(raw: string): {
  cleaned: string
  hadDomain: boolean
  valid: boolean
  reason?: string
} {
  const trimmed = raw.trim()
  const hadDomain = /@naver\.com$/i.test(trimmed)
  const cleaned = trimmed.replace(/@naver\.com$/i, '').toLowerCase()
  if (!cleaned) {
    return { cleaned, hadDomain, valid: false, reason: '네이버 아이디를 입력해 주세요.' }
  }
  if (!/^[a-z0-9_-]{4,20}$/.test(cleaned)) {
    return {
      cleaned,
      hadDomain,
      valid: false,
      reason: '아이디는 영문 소문자, 숫자, 밑줄(_), 하이픈(-) 조합 4~20자여야 합니다.',
    }
  }
  return { cleaned, hadDomain, valid: true }
}

function stripAppPasswordSpaces(raw: string): string {
  return raw.replace(/[\s-]+/g, '')
}

function StatusBadge({
  status,
  needsReauthFallback,
}: {
  status: IntegrationConnectionDTO['status'] | null
  needsReauthFallback?: boolean
}) {
  if (needsReauthFallback || status === 'needs_reauth') {
    return (
      <Badge variant="warning" className="whitespace-nowrap shrink-0">
        <span className="size-1.5 rounded-full bg-[var(--ct-warning)] animate-pulse" />
        재인증 필요
      </Badge>
    )
  }
  if (status === 'paused') {
    return (
      <Badge variant="danger" className="whitespace-nowrap shrink-0">
        <span className="size-1.5 rounded-full bg-[var(--ct-danger)]" />
        일시중지
      </Badge>
    )
  }
  if (status === 'active') {
    return (
      <Badge variant="success" className="whitespace-nowrap shrink-0">
        <span className="size-1.5 rounded-full bg-[var(--ct-success)] animate-pulse" />
        연결됨
      </Badge>
    )
  }
  return (
    <Badge variant="neutral" className="whitespace-nowrap shrink-0">
      미연동
    </Badge>
  )
}

function NaverDisableMirrorGuideTabs() {
  return (
    <Tabs defaultValue="ios" className="w-full">
      <TabsList variant="segmented" className="grid w-full grid-cols-3">
        <TabsTrigger value="ios" className="whitespace-nowrap shrink-0">
          iOS 앱
        </TabsTrigger>
        <TabsTrigger value="android" className="whitespace-nowrap shrink-0">
          Android 앱
        </TabsTrigger>
        <TabsTrigger value="web" className="whitespace-nowrap shrink-0">
          PC 웹
        </TabsTrigger>
      </TabsList>
      <TabsContent value="ios" className="mt-2.5">
        <SurfaceWell className="p-3.5 text-ct-body text-[var(--ct-text-secondary)] space-y-2 leading-relaxed">
          <p className="font-semibold text-[var(--ct-text-primary)]">
            네이버 캘린더 앱 (iPhone / iPad)
          </p>
          <ol className="list-decimal list-inside space-y-1">
            <li>
              네이버 캘린더 앱 실행 → 좌측 상단{' '}
              <strong className="text-[var(--ct-text-primary)]">메뉴</strong> →{' '}
              <strong className="text-[var(--ct-text-primary)]">설정</strong>
            </li>
            <li>
              <strong className="text-[var(--ct-text-primary)]">외부 캘린더(캘린더 계정)</strong>{' '}
              메뉴 선택
            </li>
            <li>
              연결되어 있는 <strong className="text-[var(--ct-text-primary)]">Google 계정</strong>
              을 눌러 <strong className="text-[var(--ct-text-primary)]">연동 해제</strong>
            </li>
          </ol>
          <p className="text-ct-meta text-[var(--ct-text-muted)]">
            해제해도 Calentask가 네이버 서버와 직접 동기화하므로 기존 일정은 유지됩니다.
          </p>
        </SurfaceWell>
      </TabsContent>
      <TabsContent value="android" className="mt-2.5">
        <SurfaceWell className="p-3.5 text-ct-body text-[var(--ct-text-secondary)] space-y-2 leading-relaxed">
          <p className="font-semibold text-[var(--ct-text-primary)]">
            네이버 캘린더 앱 (Android)
          </p>
          <ol className="list-decimal list-inside space-y-1">
            <li>
              네이버 캘린더 앱 실행 → 좌측{' '}
              <strong className="text-[var(--ct-text-primary)]">메뉴</strong> →{' '}
              <strong className="text-[var(--ct-text-primary)]">설정</strong>
            </li>
            <li>
              <strong className="text-[var(--ct-text-primary)]">외부 캘린더 / 계정 관리</strong>
              로 이동
            </li>
            <li>
              등록된 <strong className="text-[var(--ct-text-primary)]">Google 계정</strong>의{' '}
              <strong className="text-[var(--ct-text-primary)]">동기화 해제 또는 삭제</strong> 선택
            </li>
          </ol>
          <p className="text-ct-meta text-[var(--ct-text-muted)]">
            안드로이드 단말 기본 Google 캘린더 앱 연동과는 별개로, 네이버 앱 내 외부 구독만 끄면
            됩니다.
          </p>
        </SurfaceWell>
      </TabsContent>
      <TabsContent value="web" className="mt-2.5">
        <SurfaceWell className="p-3.5 text-ct-body text-[var(--ct-text-secondary)] space-y-2 leading-relaxed">
          <p className="font-semibold text-[var(--ct-text-primary)]">네이버 캘린더 PC 웹</p>
          <ol className="list-decimal list-inside space-y-1">
            <li>
              <a
                href="https://calendar.naver.com"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-[var(--ct-success)]"
              >
                calendar.naver.com
              </a>{' '}
              접속 → 좌측 캘린더 목록 하단{' '}
              <strong className="text-[var(--ct-text-primary)]">설정</strong>
            </li>
            <li>
              <strong className="text-[var(--ct-text-primary)]">외부 캘린더 관리</strong> 탭 이동
            </li>
            <li>
              Google 캘린더 구독 항목의{' '}
              <strong className="text-[var(--ct-text-primary)]">연동 해제</strong> 클릭
            </li>
          </ol>
        </SurfaceWell>
      </TabsContent>
    </Tabs>
  )
}

export function GoogleSyncTab() {
  const queryClient = useQueryClient()
  const { data: profile, refetch: refetchProfile } = useUserProfile()
  const { data: hubState, isLoading: isHubLoading, refetch: refetchHub } = useSyncConnections(true)
  const { data: categories = [] } = useCategories()
  const { start: startExportJob } = useSyncJobControls()
  const openSyncPanel = useSyncJobStore((s) => s.openPanel)
  const clearConnectionJob = useSyncJobStore((s) => s.clearConnectionJob)
  const jobsByConnection = useSyncJobStore((s) => s.jobsByConnection)

  const [authUser, setAuthUser] = useState<{
    app_metadata?: { provider?: string }
    identities?: Array<{
      provider?: string
      identity_data?: {
        full_name?: string
        name?: string
        email?: string
        avatar_url?: string
        picture?: string
        email_verified?: boolean
      }
    }>
  } | null>(null)
  const [calendarList, setCalendarList] = useState<
    Array<{
      id: string
      summary: string
      backgroundColor?: string | null
      primary?: boolean
      accessRole?: string
    }>
  >([])

  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false)
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false)
  const [isSyncingNaver, setIsSyncingNaver] = useState(false)
  const [disconnectModal, setDisconnectModal] = useState<{
    provider: ProviderId
    deleteRemote: boolean
  } | null>(null)
  const [isDisconnecting, setIsDisconnecting] = useState(false)

  const [guideModalType, setGuideModalType] = useState<'desktop' | 'ios' | 'android' | null>(null)
  const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false)
  const [advancedInitialProvider, setAdvancedInitialProvider] = useState<ProviderId>('google')
  const [advancedInitialTab, setAdvancedInitialTab] = useState<
    'core' | 'group' | 'history' | 'danger'
  >('core')
  const [advancedInitialHistoryFilter, setAdvancedInitialHistoryFilter] = useState<
    'all' | 'synced' | 'attention' | 'pending' | 'detached'
  >('all')

  const [isNaverWizardOpen, setIsNaverWizardOpen] = useState(false)
  const [isNaverResetOpen, setIsNaverResetOpen] = useState(false)
  const [isMirrorGateOpen, setIsMirrorGateOpen] = useState(false)
  const [mirrorGateChecked, setMirrorGateChecked] = useState(false)
  const [isConfirmingMirrorGate, setIsConfirmingMirrorGate] = useState(false)
  const [isDuplicateSheetOpen, setIsDuplicateSheetOpen] = useState(false)
  const [isReconcilingGoogle, setIsReconcilingGoogle] = useState(false)
  const [reconcileResultText, setReconcileResultText] = useState<string | null>(null)

  const prevInFlightRef = useRef<Record<string, boolean>>({})
  const autoOpenedGateRef = useRef(false)

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => setAuthUser(data.user))
    queryClient.invalidateQueries({ queryKey: ['userProfile'] })
    queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
    refetchProfile()
    refetchHub()
  }, [queryClient, refetchProfile, refetchHub])

  const googleConn = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'google') ?? null,
    [hubState],
  )
  const naverConn = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'naver_caldav') ?? null,
    [hubState],
  )

  const isGooglePrimary = Boolean(
    authUser?.app_metadata?.provider === 'google' || hubState?.isGooglePrimaryLogin,
  )
  const googleIdentity = authUser?.identities?.find((i) => i.provider === 'google')
  const isGoogleLinked = Boolean(
    googleConn ||
      hubState?.legacyGoogle.isLinked ||
      isGooglePrimary ||
      googleIdentity ||
      profile?.is_google_linked,
  )
  const hasGoogleToken = Boolean(
    (googleConn && googleConn.status === 'active') ||
      hubState?.legacyGoogle.hasToken ||
      profile?.hasGoogleToken,
  )
  const googleNeedsReauth =
    googleConn?.status === 'needs_reauth' ||
    (isGoogleLinked && !googleConn && !hasGoogleToken)
  const isGoogleSetupComplete = Boolean(
    (googleConn &&
      googleConn.engineVersion === 2 &&
      (googleConn.calendars.some((c) => c.syncRole !== 'ignore' || c.isDefaultWrite) ||
        Boolean(hubState?.legacyGoogle.writeCalendarName))) ||
      hubState?.legacyGoogle.hasChannel ||
      hubState?.legacyGoogle.writeCalendarName ||
      profile?.hasGoogleChannel ||
      profile?.google_sync_calendar_name,
  )

  const googleDisplayName =
    hubState?.legacyGoogle.name ||
    profile?.google_name ||
    googleIdentity?.identity_data?.full_name ||
    googleIdentity?.identity_data?.name ||
    'Google 계정'
  const googleDisplayEmail =
    googleConn?.accountDisplay ||
    hubState?.legacyGoogle.email ||
    profile?.google_email ||
    googleIdentity?.identity_data?.email ||
    ''
  const googleDisplayAvatar =
    hubState?.legacyGoogle.avatarUrl ||
    profile?.google_avatar_url ||
    googleIdentity?.identity_data?.avatar_url ||
    googleIdentity?.identity_data?.picture ||
    APP_ICON_URL
  const isGoogleVerified = googleIdentity?.identity_data?.email_verified === true

  const googleDefaultCalendarName =
    googleConn?.calendars.find((c) => c.isDefaultWrite)?.displayName ||
    hubState?.legacyGoogle.writeCalendarName ||
    profile?.google_sync_calendar_name ||
    'Calentask'

  const hasAnyActiveConnection = Boolean(
    hubState?.hasAnyActiveConnection ?? (isGoogleLinked && !googleNeedsReauth),
  )
  const effectiveSyncMode: SyncMode =
    hubState?.syncMode ?? (isGoogleLinked ? 'google_only' : 'none')

  useEffect(() => {
    let mounted = true
    const verifyToken = async () => {
      if (!isGoogleLinked || googleNeedsReauth) return
      const result = await verifyGoogleTokenAction()
      if (mounted && !result.valid && result.reason === 'revoked') {
        queryClient.invalidateQueries({ queryKey: ['userProfile'] })
        queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        refetchProfile()
        refetchHub()
      }
    }
    verifyToken()
    return () => {
      mounted = false
    }
  }, [isGoogleLinked, googleNeedsReauth, queryClient, refetchProfile, refetchHub])

  useEffect(() => {
    let justSucceeded = false
    const currentMap: Record<string, boolean> = {}
    for (const [slotKey, job] of Object.entries(jobsByConnection)) {
      const active = isJobInFlight(job.status)
      currentMap[slotKey] = active
      if (prevInFlightRef.current[slotKey] && job.status === 'SUCCEEDED') {
        justSucceeded = true
      }
    }
    prevInFlightRef.current = currentMap

    if (justSucceeded) {
      queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
    }

    const anySeedInFlight = Object.values(jobsByConnection).some(
      (j) =>
        isJobInFlight(j.status) &&
        (j.kind === 'SEED_PULL' || j.kind === 'SEED_PUSH' || j.mode === 'FULL'),
    )
    const isSnoozed =
      typeof window !== 'undefined' && sessionStorage.getItem(GATE_SNOOZE_KEY) === '1'

    if (
      hubState?.mirrorGatePending &&
      !anySeedInFlight &&
      !autoOpenedGateRef.current &&
      (!isSnoozed || justSucceeded)
    ) {
      autoOpenedGateRef.current = true
      if (typeof window !== 'undefined') sessionStorage.removeItem(GATE_SNOOZE_KEY)
      const timer = setTimeout(() => {
        setMirrorGateChecked(false)
        setIsMirrorGateOpen(true)
      }, 0)
      return () => clearTimeout(timer)
    }
  }, [jobsByConnection, hubState?.mirrorGatePending, queryClient])

  const handleLinkGoogle = async () => {
    setIsLinkingGoogle(true)
    if (isGoogleLinked) {
      try {
        const verifyResult = await verifyGoogleTokenAction()
        if (verifyResult.valid) {
          toast.success('이미 구글 캘린더 인증이 정상적으로 연결되어 있습니다.')
          setIsLinkingGoogle(false)
          queryClient.invalidateQueries({ queryKey: ['userProfile'] })
          queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
          refetchProfile()
          refetchHub()
          return
        }
      } catch (err) {
        console.error('Token verification failed:', err)
      }
    }
    window.location.href = '/api/auth/google/sync'
  }

  const handleStartGoogleV1Sync = async (type: 'simple' | 'primary') => {
    setIsSyncingGoogle(true)
    try {
      if (type === 'simple') {
        await startGoogleSyncAction()
      } else {
        await startGoogleSyncAction('primary', 'Google 기본 캘린더')
      }
      await queryClient.invalidateQueries({ queryKey: ['userProfile'] })
      await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      await refetchProfile()
      await refetchHub()
      setIsSyncingGoogle(false)
      await startExportJob()
    } catch (error) {
      console.error(error)
      toast.error('동기화 시작 중 오류가 발생했습니다.')
      setIsSyncingGoogle(false)
    }
  }

  const handleSyncGoogleNow = async () => {
    setIsSyncingGoogle(true)
    try {
      if (googleConn && googleConn.engineVersion === 2 && hubState?.syncV2Enabled) {
        await startExportJob({ connectionId: googleConn.id })
      } else {
        await forceSyncNowAction()
        await queryClient.invalidateQueries({ queryKey: ['userProfile'] })
        await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
        await refetchProfile()
        await refetchHub()
        await startExportJob()
      }
    } catch (err) {
      console.error(err)
      toast.error('Google 동기화 중 오류가 발생했습니다.')
    } finally {
      setIsSyncingGoogle(false)
    }
  }

  const handleSyncNaverNow = async () => {
    if (!naverConn) return
    setIsSyncingNaver(true)
    try {
      await startExportJob({ connectionId: naverConn.id })
    } catch (err) {
      console.error(err)
      toast.error('Naver 동기화 요청 중 오류가 발생했습니다.')
    } finally {
      setIsSyncingNaver(false)
    }
  }

  const handleResumeConnection = async (connectionId: string, label: string) => {
    try {
      await resumePausedConnectionAction(connectionId)
      await refetchHub()
      toast.success(`${label} 일시중지 상태를 해제하고 동기화를 재개합니다.`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${label} 동기화 재개에 실패했습니다.`)
    }
  }

  const handleOpenAdvanced = async (
    provider: ProviderId,
    opts?: {
      tab?: 'core' | 'group' | 'history' | 'danger'
      historyFilter?: 'all' | 'synced' | 'attention' | 'pending' | 'detached'
    },
  ) => {
    setAdvancedInitialProvider(provider)
    setAdvancedInitialTab(opts?.tab ?? 'core')
    setAdvancedInitialHistoryFilter(opts?.historyFilter ?? 'all')
    setIsAdvancedModalOpen(true)
    if (provider === 'google' && calendarList.length === 0) {
      try {
        const cals = await getGoogleCalendarListAction()
        setCalendarList(
          cals
            .filter((c): c is typeof c & { id: string } => Boolean(c.id))
            .map((c) => ({
              id: c.id,
              summary: c.summary || '이름 없는 캘린더',
              backgroundColor: c.backgroundColor ?? null,
              primary: Boolean(c.primary),
              accessRole: c.accessRole ?? undefined,
            })),
        )
      } catch {
        // v2 연결인 경우 모달 내부에서 직접 로드
      }
    }
  }

  const handleConfirmDisconnect = async () => {
    if (!disconnectModal) return
    setIsDisconnecting(true)
    const { provider, deleteRemote } = disconnectModal
    try {
      if (provider === 'google') {
        if (hubState?.syncV2Enabled && googleConn) {
          await disconnectProviderAction('google', deleteRemote)
          clearConnectionJob(googleConn.id)
        } else {
          const res = await fetch('/api/auth/google-unlink', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deleteRemote }),
          })
          if (!res.ok) throw new Error('Google 연동 해제에 실패했습니다.')
          clearConnectionJob(null)
        }
        toast.success(
          isGooglePrimary
            ? 'Google 캘린더 동기화가 해제되었습니다. Google 로그인은 그대로 유지됩니다.'
            : 'Google 캘린더 연동이 해제되었습니다.',
        )
      } else {
        if (hubState?.syncV2Enabled && naverConn) {
          await disconnectProviderAction('naver_caldav', deleteRemote)
          clearConnectionJob(naverConn.id)
        } else {
          const res = await fetch('/api/calendar/connections/naver', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deleteRemote }),
          })
          if (!res.ok) throw new Error('Naver 연동 해제에 실패했습니다.')
          if (naverConn) clearConnectionJob(naverConn.id)
        }
        toast.success('Naver 캘린더 연동이 해제되었습니다.')
      }

      setDisconnectModal(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
        queryClient.invalidateQueries({ queryKey: ['userProfile'] }),
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
        queryClient.invalidateQueries({ queryKey: ['calendar-month'] }),
      ])
      await Promise.all([refetchHub(), refetchProfile()])
    } catch (err) {
      const msg = err instanceof Error ? err.message : '연동 해제 중 오류가 발생했습니다.'
      toast.error(msg)
    } finally {
      setIsDisconnecting(false)
    }
  }

  const handleConfirmMirrorGate = async () => {
    setIsConfirmingMirrorGate(true)
    try {
      await confirmMirrorGateAction()
      if (typeof window !== 'undefined') sessionStorage.removeItem(GATE_SNOOZE_KEY)
      setIsMirrorGateOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['syncConnections'] })
      await refetchHub()
      toast.success('중복 방지 확인이 완료되었습니다.')
    } catch (err) {
      const msg = err instanceof Error ? err.message : '확인 저장에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsConfirmingMirrorGate(false)
    }
  }

  const handleSnoozeMirrorGate = () => {
    if (typeof window !== 'undefined') sessionStorage.setItem(GATE_SNOOZE_KEY, '1')
    setIsMirrorGateOpen(false)
  }

  const handleReconcileGoogleDuplicates = async () => {
    setIsReconcilingGoogle(true)
    setReconcileResultText(null)
    try {
      const res = await reconcileGoogleDuplicatesV2Action()
      const deferred =
        res.deferredDeletes > 0
          ? ` (안전 상한으로 ${res.deferredDeletes}건은 보류됨 · 다시 실행하면 이어서 정리)`
          : ''
      const msg = `중복 사본 ${res.removed}건 정리, 링크 ${res.relinked}건 복구했습니다.${deferred}`
      setReconcileResultText(msg)
      toast.success(msg)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
        queryClient.invalidateQueries({ queryKey: ['activities'] }),
      ])
    } catch (err) {
      const msg = err instanceof Error ? err.message : '중복 정리에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsReconcilingGoogle(false)
    }
  }

  const handleOpenGuide = (type: 'desktop' | 'ios' | 'android') => {
    if (!hasAnyActiveConnection) {
      toast.info('캘린더 위젯을 사용하려면 먼저 구글 또는 네이버 캘린더를 연동해 주세요.')
      return
    }
    setGuideModalType(type)
  }

  const naverAvailable = Boolean(
    hubState?.syncV2Enabled &&
      hubState?.naverFeatureMode !== 'off' &&
      hubState?.naverEnabledForUser,
  )
  const isNaverConnected = Boolean(naverConn)

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-5 pb-12">
      {/* 1. 통합 동기화 허브 헤더 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="sync"
          title="외부 캘린더 연동 허브"
          meta="Google · Naver CalDAV"
          actions={
            effectiveSyncMode === 'both' || isNaverConnected || isGoogleLinked ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setReconcileResultText(null)
                  setIsDuplicateSheetOpen(true)
                }}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="help" size={13} />
                네이버에 일정이 두 개씩 보이나요?
              </Button>
            ) : undefined
          }
        />
        <div className="px-4 py-3 text-ct-body text-[var(--ct-text-secondary)]">
          Google 캘린더와 Naver 캘린더(CalDAV)를 각각 독립 연결해 양방향으로 동기화할 수
          있습니다.
        </div>
      </SurfacePanel>

      {/* 양방향 삼각 루프 경고 배너 */}
      {hubState?.mirrorGatePending && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <UiIcon name="alert" size={18} className="text-[var(--ct-warning)] shrink-0 mt-0.5" />
            <div>
              <div className="text-ct-body font-semibold text-[var(--ct-warning)]">
                중복 표시 가능 · 확인 필요
              </div>
              <p className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5 leading-relaxed">
                Google과 Naver를 함께 직접 연동 중입니다. 네이버 캘린더 앱 내부에 Google 구독이
                켜져 있으면 같은 일정이 2개씩 보일 수 있습니다.
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setMirrorGateChecked(false)
              setIsMirrorGateOpen(true)
            }}
            className="whitespace-nowrap shrink-0"
          >
            해제 방법 확인하기
          </Button>
        </motion.div>
      )}

      {/* 2. 2카드 허브 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
        {/* Card 1: Google Calendar */}
        <SurfacePanel className="overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 flex-1 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MacIcon kind="google" size={38} alt="Google 캘린더" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-panel">
                      Google 캘린더
                    </h4>
                    {hubState?.mirrorGatePending && (
                      <button
                        type="button"
                        onClick={() => {
                          setMirrorGateChecked(false)
                          setIsMirrorGateOpen(true)
                        }}
                        className="inline-flex items-center rounded-[5px] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] px-2 py-0.5 text-ct-micro font-semibold text-[var(--ct-warning)] whitespace-nowrap shrink-0"
                      >
                        중복 확인 필요
                      </button>
                    )}
                  </div>
                  <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                    실시간 웹훅 · 다중 캘린더 색상/라우팅 지원
                  </p>
                </div>
              </div>
              <StatusBadge
                status={
                  googleConn
                    ? googleConn.status
                    : isGoogleLinked
                      ? googleNeedsReauth
                        ? 'needs_reauth'
                        : 'active'
                      : null
                }
                needsReauthFallback={googleNeedsReauth}
              />
            </div>

            {isGoogleLinked ? (
              <>
                <SurfaceWell className="flex items-center gap-3 p-3.5">
                  <Image
                    src={googleDisplayAvatar}
                    alt="Google Profile"
                    width={42}
                    height={42}
                    unoptimized
                    className="size-[42px] rounded-full border border-[var(--ct-border-hairline)] shrink-0 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-[var(--ct-text-primary)] text-ct-body min-w-0 truncate">
                        {googleDisplayName}
                      </span>
                      {isGoogleVerified && <Badge variant="accent">인증됨</Badge>}
                    </div>
                    {googleDisplayEmail && (
                      <p className="text-ct-meta text-[var(--ct-text-muted)] truncate mt-0.5">
                        {googleDisplayEmail}
                      </p>
                    )}
                    {isGoogleSetupComplete && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1.5 text-ct-meta text-[var(--ct-text-secondary)] ct-tnum">
                        <span>
                          기본 캘린더:{' '}
                          <strong className="text-[var(--ct-text-primary)]">
                            {googleDefaultCalendarName}
                          </strong>
                        </span>
                        {googleConn && (
                          <>
                            <span>
                              마지막 수신:{' '}
                              <strong className="text-[var(--ct-text-primary)]">
                                {formatRelativeOrKst(googleConn.lastPullAt)}
                              </strong>
                            </span>
                            {googleConn.errorCount > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenAdvanced('google', {
                                    tab: 'history',
                                    historyFilter: 'attention',
                                  })
                                }
                                title="클릭해 오류·충돌 내역을 확인하고 조치하세요."
                                className="font-semibold text-[var(--ct-warning)] hover:underline cursor-pointer"
                              >
                                {hubState?.mirrorGatePending && googleConn.pendingOutboxCount > 0
                                  ? `확인 대기 ${googleConn.pendingOutboxCount}`
                                  : `대기 ${googleConn.pendingOutboxCount}`}{' '}
                                · 실패 {googleConn.errorCount}
                              </button>
                            ) : (
                              <span
                                title={
                                  hubState?.mirrorGatePending && googleConn.pendingOutboxCount > 0
                                    ? '미러 게이트 확인 전까지 전송이 보류된 일정입니다.'
                                    : '백그라운드 동기화 큐에서 순차 처리 중이거나 재시도 대기 중인 항목입니다.'
                                }
                                className={
                                  googleConn.pendingOutboxCount > 0
                                    ? 'font-semibold text-[var(--ct-warning)] cursor-help'
                                    : 'text-[var(--ct-text-muted)]'
                                }
                              >
                                {hubState?.mirrorGatePending && googleConn.pendingOutboxCount > 0
                                  ? `확인 대기 ${googleConn.pendingOutboxCount}`
                                  : `대기 ${googleConn.pendingOutboxCount}`}{' '}
                                · 실패 {googleConn.errorCount}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </SurfaceWell>

                {hubState?.syncV2Enabled &&
                  googleConn?.engineVersion === 1 &&
                  isGoogleSetupComplete && (
                    <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] px-3.5 py-2.5 text-ct-meta text-[var(--ct-accent)] flex items-center gap-2">
                      <UiIcon name="sparkles" size={14} className="shrink-0" />
                      <span>
                        동기화 엔진 업그레이드 확인 중(기존 일정 삭제·중복 없음 · 재인증 불필요)
                      </span>
                    </div>
                  )}

                {googleNeedsReauth && (
                  <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <UiIcon
                        name="alert"
                        size={16}
                        className="text-[var(--ct-warning)] shrink-0 mt-0.5"
                      />
                      <div className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                        <p className="font-semibold text-[var(--ct-warning)] text-ct-body">
                          Google 재인증이 필요합니다
                        </p>
                        <p className="mt-1">
                          캘린더 접근 토큰이 만료되었거나 해제되었습니다. 아래 버튼으로 다시
                          인증해 주세요.
                        </p>
                        <p className="mt-1 text-ct-meta text-[var(--ct-text-muted)]">
                          해결되지 않으면{' '}
                          <a
                            href="https://myaccount.google.com/permissions"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-semibold text-[var(--ct-text-primary)]"
                          >
                            Google 계정 → 서드파티 앱 권한
                          </a>
                          에서 Calentask를 제거한 뒤 다시 연결하세요.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleLinkGoogle}
                      disabled={isLinkingGoogle}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="globe" size={14} />
                      {isLinkingGoogle ? '인증 중…' : 'Google 재인증하기'}
                    </Button>
                  </div>
                )}

                {googleConn?.status === 'paused' && (
                  <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 text-ct-meta text-[var(--ct-danger)] flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 flex-1">
                      <strong>동기화 일시중지:</strong>{' '}
                      {googleConn.lastError || '연속 오류로 동기화가 일시중지되었습니다.'}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void handleResumeConnection(googleConn.id, 'Google')}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="refresh" size={12.5} />
                      동기화 재개
                    </Button>
                  </div>
                )}

                <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                  {isGoogleSetupComplete && !googleNeedsReauth && (
                    <Button
                      type="button"
                      onClick={handleSyncGoogleNow}
                      disabled={isSyncingGoogle}
                      size="sm"
                      variant="accent"
                      className="whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={cn('size-3.5', isSyncingGoogle && 'animate-spin')} />
                      {isSyncingGoogle ? '동기화 중…' : '지금 동기화'}
                    </Button>
                  )}

                  {isGoogleSetupComplete && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenAdvanced('google')}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="sliders" size={14} />
                      고급 설정
                    </Button>
                  )}

                  <Popover>
                    <PopoverTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="ml-auto whitespace-nowrap shrink-0 hover:text-[var(--ct-danger)]"
                        />
                      }
                    >
                      <Unlink className="size-3.5" />
                      연결 해제
                      <UiIcon name="chevronDown" size={13} />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-64 p-1.5 space-y-1">
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'google', deleteRemote: false })
                        }
                        className="w-full text-left px-3 py-2 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] transition-colors"
                      >
                        <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                          원격 일정 유지하고 해제 (권장)
                        </div>
                        <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                          Google과 Calentask의 기존 일정은 모두 남기고 연동만 중단합니다.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'google', deleteRemote: true })
                        }
                        className="w-full text-left px-3 py-2 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-danger-soft)] transition-colors"
                      >
                        <div className="text-ct-body font-semibold text-[var(--ct-danger)]">
                          구글에 보낸 일정도 함께 삭제
                        </div>
                        <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                          Calentask에서 생성·동기화한 Google 사본을 정리하며 해제합니다.
                        </div>
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </>
            ) : (
              <SurfaceWell className="flex-1 flex flex-col justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                    Google 계정이 연결되지 않았습니다
                  </div>
                  <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                    Google 캘린더를 연결하면 PC·모바일·태블릿과 실시간 웹훅으로 일정을 즉시
                    양방향 동기화할 수 있습니다.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={handleLinkGoogle}
                  disabled={isLinkingGoogle}
                  variant="accent"
                  size="sm"
                  className="self-start whitespace-nowrap shrink-0"
                >
                  <UiIcon name="globe" size={14} />
                  {isLinkingGoogle ? '연결 중…' : 'Google 계정 연동하기'}
                </Button>
              </SurfaceWell>
            )}
          </div>
        </SurfacePanel>

        {/* Card 2: Naver Calendar (CalDAV) */}
        <SurfacePanel className="overflow-hidden flex flex-col">
          <div className="p-4 sm:p-5 flex-1 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MacIcon kind="naver" size={38} alt="Naver 캘린더" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-panel">
                      Naver 캘린더 (CalDAV)
                    </h4>
                    {!isNaverConnected && naverAvailable && (
                      <Badge variant="neutral">선택 사항</Badge>
                    )}
                    {hubState?.syncV2Enabled &&
                      hubState.naverFeatureMode === 'beta' &&
                      naverAvailable && <Badge variant="success">BETA</Badge>}
                  </div>
                  <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                    앱 비밀번호 기반 직접 CalDAV 동기화 (10~30분 지연 없음)
                  </p>
                </div>
              </div>

              {!naverAvailable && !isHubLoading ? (
                <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                  {hubState?.naverFeatureMode === 'beta' ? '베타 대상 전용' : '준비 중'}
                </Badge>
              ) : (
                <StatusBadge status={isNaverConnected ? naverConn!.status : null} />
              )}
            </div>

            {isHubLoading ? (
              <div className="flex-1 flex items-center justify-center py-8 text-[var(--ct-text-muted)] text-ct-meta gap-2">
                <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
                연동 상태 확인 중…
              </div>
            ) : !naverAvailable ? (
              <SurfaceWell className="flex-1 flex flex-col justify-between gap-3 p-4 text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                <div>
                  <p className="font-semibold text-[var(--ct-text-primary)] text-ct-body mb-1">
                    {hubState?.naverFeatureMode === 'beta'
                      ? '네이버 직접 CalDAV 베타 준비 중'
                      : '네이버 직접 CalDAV 순차 오픈 예정'}
                  </p>
                  <p>
                    현재 계정은 기존 Google 경유 네이버 위젯 연동 방식을 안정적으로 사용할 수
                    있습니다. 직접 연동 기능이 열리면 이 카드에서 바로 연결할 수 있습니다.
                  </p>
                </div>
              </SurfaceWell>
            ) : isNaverConnected && naverConn ? (
              <>
                <SurfaceWell className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <UiIcon
                        name="checkCircle"
                        size={15}
                        className="text-[var(--ct-success)] shrink-0"
                      />
                      <span className="font-semibold text-[var(--ct-text-primary)] text-ct-body min-w-0 truncate">
                        네이버 계정: {naverConn.accountDisplay || '연결됨'}
                      </span>
                    </div>
                    <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                      암호화 보관
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ct-meta text-[var(--ct-text-secondary)] ct-tnum">
                    <span>
                      기본 쓰기:{' '}
                      <strong className="text-[var(--ct-text-primary)]">
                        {naverConn.calendars.find((c) => c.isDefaultWrite)?.displayName ||
                          naverConn.calendars.find((c) => c.syncRole !== 'ignore')?.displayName ||
                          '가져오기 전용'}
                      </strong>
                    </span>
                    <span>
                      마지막 확인:{' '}
                      <strong className="text-[var(--ct-text-primary)]">
                        {formatRelativeOrKst(naverConn.lastPullAt)}
                      </strong>
                    </span>
                    {naverConn.errorCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenAdvanced('naver_caldav', {
                            tab: 'history',
                            historyFilter: 'attention',
                          })
                        }
                        title="클릭해 오류·충돌 내역을 확인하고 조치하세요."
                        className="font-semibold text-[var(--ct-warning)] hover:underline cursor-pointer"
                      >
                        {hubState?.mirrorGatePending && naverConn.pendingOutboxCount > 0
                          ? `확인 대기 ${naverConn.pendingOutboxCount}`
                          : `대기 ${naverConn.pendingOutboxCount}`}{' '}
                        · 실패 {naverConn.errorCount}
                      </button>
                    ) : (
                      <span
                        title={
                          hubState?.mirrorGatePending && naverConn.pendingOutboxCount > 0
                            ? '미러 게이트 확인 전까지 전송이 보류된 일정입니다.'
                            : '백그라운드 동기화 큐에서 순차 처리 중이거나 재시도 대기 중인 항목입니다.'
                        }
                        className={
                          naverConn.pendingOutboxCount > 0
                            ? 'font-semibold text-[var(--ct-warning)] cursor-help'
                            : 'text-[var(--ct-text-muted)]'
                        }
                      >
                        {hubState?.mirrorGatePending && naverConn.pendingOutboxCount > 0
                          ? `확인 대기 ${naverConn.pendingOutboxCount}`
                          : `대기 ${naverConn.pendingOutboxCount}`}{' '}
                        · 실패 {naverConn.errorCount}
                      </span>
                    )}
                  </div>
                </SurfaceWell>

                {naverConn.status === 'needs_reauth' && (
                  <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <UiIcon
                        name="alert"
                        size={16}
                        className="text-[var(--ct-danger)] shrink-0 mt-0.5"
                      />
                      <div className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                        <p className="font-semibold text-[var(--ct-danger)] text-ct-body">
                          네이버 애플리케이션 비밀번호 재설정이 필요합니다 (401)
                        </p>
                        <p className="mt-1">
                          비밀번호가 만료·삭제되었거나 2단계 인증 상태가 변경되었습니다. 기존
                          캘린더 매핑과 대기 일정은 그대로 보존됩니다.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => setIsNaverResetOpen(true)}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="key" size={14} />
                      앱 비밀번호 재설정
                    </Button>
                  </div>
                )}

                {naverConn.status === 'paused' && (
                  <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3 text-ct-meta text-[var(--ct-warning)] flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 flex-1">
                      <strong>동기화 일시중지:</strong>{' '}
                      {naverConn.lastError || '일시적인 오류로 동기화가 일시중지되었습니다.'}
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void handleResumeConnection(naverConn.id, 'Naver')}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="refresh" size={12.5} />
                      동기화 재개
                    </Button>
                  </div>
                )}

                <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                  {naverConn.status !== 'needs_reauth' && (
                    <Button
                      type="button"
                      onClick={handleSyncNaverNow}
                      disabled={isSyncingNaver}
                      size="sm"
                      className="whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={cn('size-3.5', isSyncingNaver && 'animate-spin')} />
                      {isSyncingNaver ? '동기화 중…' : '지금 동기화'}
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenAdvanced('naver_caldav')}
                    className="whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="sliders" size={14} />
                    고급 설정
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsNaverResetOpen(true)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="key" size={13} />
                    비밀번호 변경
                  </Button>

                  <Popover>
                    <PopoverTrigger
                      render={
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="ml-auto whitespace-nowrap shrink-0 hover:text-[var(--ct-danger)]"
                        />
                      }
                    >
                      <Unlink className="size-3.5" />
                      연결 해제
                      <UiIcon name="chevronDown" size={13} />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-64 p-1.5 space-y-1">
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'naver_caldav', deleteRemote: false })
                        }
                        className="w-full text-left px-3 py-2 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] transition-colors"
                      >
                        <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                          원격 일정 유지하고 해제 (권장)
                        </div>
                        <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                          네이버 캘린더 일정은 그대로 두고 Calentask 연동만 중단합니다.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'naver_caldav', deleteRemote: true })
                        }
                        className="w-full text-left px-3 py-2 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-danger-soft)] transition-colors"
                      >
                        <div className="text-ct-body font-semibold text-[var(--ct-danger)]">
                          네이버에 보낸 일정도 함께 삭제
                        </div>
                        <div className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                          Calentask가 네이버로 내보낸 일정 사본을 정리하며 해제합니다.
                        </div>
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </>
            ) : (
              <SurfaceWell className="flex-1 flex flex-col justify-between gap-4 p-4">
                <div className="space-y-1">
                  <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                    선택 사항 · 미연동
                  </div>
                  <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                    기존 Google 경유 위젯을 그대로 유지할 수 있으며, 네이버 직접 양방향 동기화가
                    필요할 때만 연결하세요.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => setIsNaverWizardOpen(true)}
                  size="sm"
                  className="self-start whitespace-nowrap shrink-0"
                >
                  <UiIcon name="key" size={14} />
                  네이버 캘린더 연결하기
                </Button>
              </SurfaceWell>
            )}
          </div>
        </SurfacePanel>
      </div>

      {/* 3. Google 초기 동기화 방식 선택 (기존 v1 미설정 상태용) */}
      {isGoogleLinked && !isGoogleSetupComplete && !googleNeedsReauth && (
        <SurfacePanel className="overflow-hidden">
          <PanelHeader
            icon="refresh"
            title="Google 캘린더 동기화 방식 선택"
            meta="초기 설정"
          />
          <div className="p-4 space-y-4">
            <p className="text-ct-body text-[var(--ct-text-secondary)]">
              어떻게 동기화하시겠어요? 한 번만 설정하면 자동으로 동기화됩니다.
            </p>
            <div className="grid md:grid-cols-3 gap-3.5">
              <SurfaceWell
                role="button"
                tabIndex={0}
                onClick={() => handleStartGoogleV1Sync('simple')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    void handleStartGoogleV1Sync('simple')
                  }
                }}
                className="p-4 flex flex-col gap-3 cursor-pointer transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]"
              >
                <div className="flex items-center gap-3">
                  <span className="size-9 rounded-[var(--ct-radius-control)] bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] text-[var(--ct-accent)] flex items-center justify-center shrink-0">
                    <Zap className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body truncate">
                      간편 동기화 시작
                    </h4>
                    <p className="text-ct-micro text-[var(--ct-accent)] font-semibold">
                      원클릭 설정
                    </p>
                  </div>
                </div>
                <p className="text-ct-meta text-[var(--ct-text-secondary)] flex-1 leading-relaxed">
                  구글 캘린더 안에 &ldquo;Calentask&rdquo; 전용 캘린더를 자동으로 만들고 일정을
                  복사합니다.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  className="w-full whitespace-nowrap shrink-0"
                  disabled={isSyncingGoogle}
                >
                  {isSyncingGoogle ? '동기화 중…' : '간편하게 시작하기'}
                </Button>
              </SurfaceWell>

              <SurfaceWell
                role="button"
                tabIndex={0}
                onClick={() => handleStartGoogleV1Sync('primary')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    void handleStartGoogleV1Sync('primary')
                  }
                }}
                className="p-4 flex flex-col gap-3 cursor-pointer transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]"
              >
                <div className="flex items-center gap-3">
                  <span className="size-9 rounded-[var(--ct-radius-control)] bg-[var(--ct-success-soft)] border border-[var(--ct-border-hairline)] text-[var(--ct-success)] flex items-center justify-center shrink-0">
                    <UiIcon name="globe" size={16} />
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body truncate">
                      기본 캘린더로 동기화
                    </h4>
                    <p className="text-ct-micro text-[var(--ct-success)] font-semibold">
                      외부 서비스 호환
                    </p>
                  </div>
                </div>
                <p className="text-ct-meta text-[var(--ct-text-secondary)] flex-1 leading-relaxed">
                  구글의 ‘기본 캘린더’에 직접 일정을 기록합니다. 외부 앱 연동 설정이 가장 적게
                  듭니다.
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="w-full whitespace-nowrap shrink-0"
                  disabled={isSyncingGoogle}
                >
                  {isSyncingGoogle ? '동기화 중…' : '기본 캘린더로 시작하기'}
                </Button>
              </SurfaceWell>

              <SurfaceWell
                role="button"
                tabIndex={0}
                onClick={() => handleOpenAdvanced('google')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    void handleOpenAdvanced('google')
                  }
                }}
                className="p-4 flex flex-col gap-3 cursor-pointer transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]"
              >
                <div className="flex items-center gap-3">
                  <span className="size-9 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] text-[var(--ct-text-primary)] flex items-center justify-center shrink-0">
                    <UiIcon name="sliders" size={16} />
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-semibold text-[var(--ct-text-primary)] text-ct-body truncate">
                      전문가 고급 설정
                    </h4>
                    <p className="text-ct-micro text-[var(--ct-text-muted)] font-semibold">
                      세부 제어
                    </p>
                  </div>
                </div>
                <p className="text-ct-meta text-[var(--ct-text-secondary)] flex-1 leading-relaxed">
                  동기화 방향, 충돌 해결 전략, 다중 캘린더 라우팅을 세밀하게 제어합니다.
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full whitespace-nowrap shrink-0"
                >
                  설정 열기
                </Button>
              </SurfaceWell>
            </div>
          </div>
        </SurfacePanel>
      )}

      {/* 4. 네이버 캘린더 위젯 가이드 섹션 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="monitor"
          title="네이버 캘린더 위젯 설정"
          actions={
            <Badge variant="neutral" className="whitespace-nowrap shrink-0">
              {effectiveSyncMode === 'naver_direct'
                ? 'Naver 직접 동기화 가이드'
                : effectiveSyncMode === 'both'
                  ? 'Google + Naver 병행 가이드'
                  : 'Google 경유 위젯 가이드'}
            </Badge>
          }
        />
        <div className="p-4 space-y-4">
          <p className="text-ct-body text-[var(--ct-text-secondary)]">
            {effectiveSyncMode === 'naver_direct'
              ? 'Calentask와 직접 연동된 네이버 캘린더를 모든 디바이스 위젯에서 확인하세요.'
              : '네이버 캘린더 위젯을 통해 모든 디바이스 홈 화면에서 일정을 확인하세요.'}
          </p>

          <div className="grid md:grid-cols-3 gap-3.5">
            {(
              [
                {
                  kind: 'desktop' as const,
                  title: '데스크톱 연동',
                  chip: 'macOS · Windows',
                  desc: '브라우저에서 네이버 캘린더를 앱으로 설치하여 macOS와 Windows 바탕화면에서 일정을 관리하세요.',
                  icon: 'desktop',
                },
                {
                  kind: 'ios' as const,
                  title: 'iOS 연동',
                  chip: 'iPhone · iPad',
                  desc: '아이폰 홈 화면에 네이버 캘린더 위젯을 추가하여 깔끔한 달력 위젯으로 일정을 확인하세요.',
                  icon: 'mobile',
                },
                {
                  kind: 'android' as const,
                  title: 'Android 연동',
                  chip: 'Galaxy · Android',
                  desc: '안드로이드 홈 화면에 네이버 캘린더 위젯을 배치하고 스타일과 투명도를 자유롭게 조절하세요.',
                  icon: 'mobile',
                },
              ] as const
            ).map((card) => (
              <SurfaceWell
                key={card.kind}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenGuide(card.kind)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleOpenGuide(card.kind)
                  }
                }}
                className="group p-4 flex flex-col justify-between gap-4 cursor-pointer transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)]"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="size-9 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] flex items-center justify-center text-[var(--ct-text-primary)]">
                      {card.icon === 'desktop' ? (
                        <UiIcon name="monitor" size={16} />
                      ) : (
                        <Smartphone className="size-4" />
                      )}
                    </span>
                    <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                      {card.chip}
                    </Badge>
                  </div>
                  <h4 className="font-semibold text-ct-panel text-[var(--ct-text-primary)]">
                    {card.title}
                  </h4>
                  <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                    {card.desc}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--ct-border-hairline)] text-ct-control font-semibold text-[var(--ct-accent)]">
                  <span className="whitespace-nowrap">연동 가이드 보기</span>
                  <UiIcon
                    name="chevronRight"
                    size={14}
                    className="transition-transform group-hover:translate-x-0.5"
                  />
                </div>
              </SurfaceWell>
            ))}
          </div>
        </div>
      </SurfacePanel>

      {/* 위젯 가이드 & 고급 설정 모달 */}
      <WidgetGuideModal
        type={guideModalType}
        syncMode={effectiveSyncMode}
        isOpen={guideModalType !== null}
        onClose={() => setGuideModalType(null)}
      />

      <AdvancedSyncSettingsModal
        isOpen={isAdvancedModalOpen}
        onClose={() => setIsAdvancedModalOpen(false)}
        onStartSync={(provider) => {
          const targetProvider = provider ?? advancedInitialProvider
          setIsAdvancedModalOpen(false)
          if (targetProvider === 'naver_caldav') {
            handleSyncNaverNow()
          } else {
            handleSyncGoogleNow()
          }
        }}
        calendarList={calendarList}
        categories={categories}
        initialProvider={advancedInitialProvider}
        initialTab={advancedInitialTab}
        initialHistoryLinkFilter={advancedInitialHistoryFilter}
        onRequestConnect={(provider) => {
          setIsAdvancedModalOpen(false)
          if (provider === 'naver_caldav') {
            if (naverAvailable) setIsNaverWizardOpen(true)
          } else {
            handleLinkGoogle()
          }
        }}
      />

      {/* 연결 해제 확인 */}
      <ConfirmAlertDialog
        open={disconnectModal !== null}
        onOpenChange={(open) => {
          if (!open && !isDisconnecting) setDisconnectModal(null)
        }}
        title={
          disconnectModal?.provider === 'google'
            ? 'Google 캘린더 연결 해제'
            : 'Naver 캘린더 연결 해제'
        }
        description={
          disconnectModal
            ? `${
                disconnectModal.provider === 'google' && isGooglePrimary
                  ? 'Google 로그인은 유지되며 캘린더 동기화만 중단됩니다. '
                  : ''
              }${
                disconnectModal.deleteRemote
                  ? `Calentask가 ${
                      disconnectModal.provider === 'google' ? 'Google' : 'Naver'
                    } 캘린더로 보냈던 일정 사본도 원격에서 함께 삭제한 뒤 연동을 해제합니다. Calentask 내부 일정은 유지됩니다.`
                  : `${
                      disconnectModal.provider === 'google' ? 'Google' : 'Naver'
                    } 캘린더 동기화만 중단합니다. 양쪽에 남아 있는 기존 일정은 삭제되지 않습니다.`
              }`
            : undefined
        }
        confirmLabel={
          isDisconnecting
            ? '해제 처리 중…'
            : disconnectModal?.deleteRemote
              ? '원격 일정 포함 해제'
              : '연결 해제'
        }
        destructive={Boolean(disconnectModal?.deleteRemote)}
        onConfirm={handleConfirmDisconnect}
      />

      {/* 양방향 삼각 루프 차단 게이트 모달 */}
      <Dialog
        open={isMirrorGateOpen}
        onOpenChange={(open) => {
          if (!open && !isConfirmingMirrorGate) handleSnoozeMirrorGate()
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UiIcon name="alert" size={17} className="text-[var(--ct-warning)] shrink-0" />
              중복 방지 확인 (네이버 앱 Google 구독 해제)
            </DialogTitle>
            <DialogDescription>
              이제 Calentask가 Google과 Naver 양쪽에 직접 일정을 동기화합니다. 네이버 캘린더 앱에
              기존 Google 계정이 함께 구독되어 있으면 네이버에서 같은 일정이 2개씩 보일 수 있습니다.
            </DialogDescription>
          </DialogHeader>

          <NaverDisableMirrorGuideTabs />

          <label className="flex items-start gap-2.5 p-3 rounded-[var(--ct-radius-card)] bg-[var(--ct-warning-soft)] border border-[var(--ct-border-hairline)] cursor-pointer mt-1">
            <Checkbox
              checked={mirrorGateChecked}
              onCheckedChange={(v) => setMirrorGateChecked(Boolean(v))}
              className="mt-0.5"
            />
            <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] leading-snug">
              네이버 캘린더에서 Google 구독을 해제했거나 원래 연결하지 않았습니다
            </span>
          </label>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isConfirmingMirrorGate}
              onClick={handleSnoozeMirrorGate}
              className="whitespace-nowrap shrink-0"
            >
              나중에 확인
            </Button>
            <Button
              type="button"
              disabled={!mirrorGateChecked || isConfirmingMirrorGate}
              onClick={handleConfirmMirrorGate}
              className="whitespace-nowrap shrink-0"
            >
              {isConfirmingMirrorGate ? '저장 중…' : '확인 완료'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 중복 복구 시트 */}
      <Dialog open={isDuplicateSheetOpen} onOpenChange={setIsDuplicateSheetOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>네이버에 일정이 두 개씩 보이나요?</DialogTitle>
            <DialogDescription>
              원인은 크게 1) 네이버 앱의 Google 구독 중복 표시와 2) 실제 원격 사본 중복 두
              가지입니다. 순서대로 확인해 보세요.
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="display" className="w-full">
            <TabsList variant="segmented" className="grid w-full grid-cols-2">
              <TabsTrigger value="display" className="whitespace-nowrap shrink-0">
                1. 표시 중복 (가장 흔함)
              </TabsTrigger>
              <TabsTrigger value="data" className="whitespace-nowrap shrink-0">
                2. 실제 사본 정리
              </TabsTrigger>
            </TabsList>

            <TabsContent value="display" className="mt-3 space-y-3">
              <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                Google과 Naver를 함께 연결했거나 예전에 네이버 앱에 Google 계정을 추가한 적이
                있다면, 데이터 삭제 없이 아래 안내대로 Google 구독만 해제하면 즉시 1개씩만
                보입니다.
              </p>
              <NaverDisableMirrorGuideTabs />
              {hubState?.mirrorGatePending && (
                <Button
                  type="button"
                  size="sm"
                  className="w-full whitespace-nowrap shrink-0"
                  onClick={() => {
                    setIsDuplicateSheetOpen(false)
                    setMirrorGateChecked(false)
                    setIsMirrorGateOpen(true)
                  }}
                >
                  구독 해제 확인 완료 처리하기
                </Button>
              )}
            </TabsContent>

            <TabsContent value="data" className="mt-3 space-y-3">
              <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3.5 text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed space-y-1">
                <p className="font-semibold text-[var(--ct-warning)]">Google 중복 사본 정리</p>
                <p>
                  구글 캘린더에 동일한 Calentask 일정 사본이 여러 개 남아 있을 때 한 번에 20건
                  상한으로 안전하게 정리하고 링크를 복구합니다.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={isReconcilingGoogle || !isGoogleLinked}
                onClick={handleReconcileGoogleDuplicates}
                className="w-full whitespace-nowrap shrink-0"
              >
                {isReconcilingGoogle ? (
                  <>
                    <RefreshCw className="size-3.5 animate-spin" />
                    정리 중…
                  </>
                ) : (
                  'Google 중복 사본 정리 실행'
                )}
              </Button>
              {reconcileResultText && (
                <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-success-soft)] border border-[var(--ct-border-hairline)] p-3 text-ct-meta text-[var(--ct-success)] font-semibold">
                  {reconcileResultText}
                </div>
              )}
              <SurfaceWell className="p-3.5 text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                <p className="font-semibold text-[var(--ct-text-primary)] mb-1">
                  Naver / 교차 중복 안내
                </p>
                <p>
                  Naver CalDAV는 시드 시 X-CALENTASK-ID와 지문(제목·시작·종료)으로 기존 사본을 먼저
                  매칭합니다. 초기 중복으로 충돌 표시된 항목은{' '}
                  <strong className="text-[var(--ct-text-primary)]">
                    고급 설정 → 히스토리 관리
                  </strong>
                  에서 링크 상태를 확인하거나 일괄 재연결할 수 있습니다.
                </p>
              </SurfaceWell>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDuplicateSheetOpen(false)}
              className="whitespace-nowrap shrink-0"
            >
              닫기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Naver 5단계 연결 마법사 */}
      {isNaverWizardOpen && (
        <NaverConnectionWizardDialog
          isOpen={isNaverWizardOpen}
          onClose={() => setIsNaverWizardOpen(false)}
          isGoogleActive={Boolean(
            (googleConn && googleConn.status === 'active') ||
              (isGoogleLinked && !googleNeedsReauth && isGoogleSetupComplete),
          )}
          onConnected={async ({ connectionId, needsMirrorGate }) => {
            setIsNaverWizardOpen(false)
            if (needsMirrorGate && typeof window !== 'undefined') {
              sessionStorage.removeItem(GATE_SNOOZE_KEY)
              autoOpenedGateRef.current = false
            }
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
              queryClient.invalidateQueries({ queryKey: ['userProfile'] }),
            ])
            await refetchHub()
            openSyncPanel(connectionId)
            toast.success('네이버 캘린더 연결이 시작되었습니다.')
          }}
        />
      )}

      {/* Naver 경량 앱 비밀번호 재설정 모달 */}
      {isNaverResetOpen && (
        <NaverPasswordResetDialog
          isOpen={isNaverResetOpen}
          onClose={() => setIsNaverResetOpen(false)}
          maskedAccount={naverConn?.accountDisplay || '네이버 계정'}
          pendingCount={naverConn?.pendingOutboxCount ?? 0}
          onSuccess={async () => {
            setIsNaverResetOpen(false)
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['syncConnections'] }),
              queryClient.invalidateQueries({ queryKey: ['activities'] }),
            ])
            await refetchHub()
            toast.success('앱 비밀번호가 교체되어 대기 중이던 동기화를 재개합니다.')
          }}
        />
      )}
    </PageShell>
  )
}

export const CalendarIntegrationsHub = GoogleSyncTab

// ───────────────────────────────────────────────────────────────────────────
// Naver 5단계 연결 마법사 Dialog
// ───────────────────────────────────────────────────────────────────────────

function NaverConnectionWizardDialog({
  isOpen,
  onClose,
  isGoogleActive,
  onConnected,
}: {
  isOpen: boolean
  onClose: () => void
  isGoogleActive: boolean
  onConnected: (res: { connectionId: string; needsMirrorGate: boolean }) => void
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1)
  const [naverIdInput, setNaverIdInput] = useState('')
  const [appPasswordInput, setAppPasswordInput] = useState('')
  const [showInlineGuide, setShowInlineGuide] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [testError, setTestError] = useState<NaverTestErrorState | null>(null)
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const [isOnline, setIsOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  )

  const [calendars, setCalendars] = useState<DiscoveredNaverCalendar[]>([])
  const [maskedAccount, setMaskedAccount] = useState('')
  const [localPreview, setLocalPreview] = useState<LocalPreviewCounts | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)

  const [syncRoles, setSyncRoles] = useState<Record<string, SyncRole>>({})
  const [defaultWriteKey, setDefaultWriteKey] = useState('')
  const [importPolicy, setImportPolicy] = useState<SyncPolicyRange>('from_now')
  const [exportPolicy, setExportPolicy] = useState<SyncPolicyRange>('from_now')

  const passwordInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleOnline = () => {
      setIsOnline(true)
      setTestError((prev) => (prev?.code === 'OFFLINE' ? null : prev))
    }
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const t = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(t)
  }, [cooldownSeconds])

  const idValidation = useMemo(() => normalizeNaverIdInput(naverIdInput), [naverIdInput])
  const cleanedPassword = useMemo(
    () => stripAppPasswordSpaces(appPasswordInput),
    [appPasswordInput],
  )

  const writableCalendars = useMemo(
    () => calendars.filter((c) => c.isWritable),
    [calendars],
  )

  const runDiscoveryTest = async (preserveUserSelections = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setTestError({
        code: 'OFFLINE',
        message: '인터넷 연결이 끊어져 있습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.',
      })
      return
    }
    if (!idValidation.valid) {
      setTestError({
        code: 'INVALID_ID',
        message: idValidation.reason || '네이버 아이디를 확인해 주세요.',
      })
      return
    }
    if (!cleanedPassword) {
      setTestError({
        code: 'INVALID_PW',
        message: '애플리케이션 비밀번호를 입력해 주세요.',
        focusPassword: true,
      })
      passwordInputRef.current?.focus()
      return
    }

    setIsTesting(true)
    setTestError(null)
    try {
      const res = await fetch('/api/calendar/connections/naver/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naverId: idValidation.cleaned,
          appPassword: cleanedPassword,
        }),
      })
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        if (res.status === 401 || data.code === 'AUTH_FAILED') {
          setTestError({
            code: 'AUTH_FAILED',
            message:
              '네이버 아이디 또는 애플리케이션 비밀번호가 올바르지 않습니다. 네이버 일반 비밀번호가 아니라 2단계 인증 → 애플리케이션 비밀번호에서 발급한 비밀번호를 입력해 주세요.',
            focusPassword: true,
            openGuide: true,
          })
          setShowInlineGuide(true)
          setTimeout(() => passwordInputRef.current?.focus(), 50)
          return
        }
        if (res.status === 403 || data.code === 'FORBIDDEN') {
          setTestError({
            code: 'FORBIDDEN',
            message:
              '네이버 CalDAV 접근이 거부되었습니다. 네이버 계정의 2단계 인증 활성화 및 외부 앱 접근 허용 상태를 확인해 주세요.',
          })
          return
        }
        if (res.status === 429 && data.code === 'RATE_LIMITED') {
          const secs = Math.max(10, Number(data.retryAfterSeconds || 600))
          setCooldownSeconds(secs)
          setTestError({
            code: 'RATE_LIMITED',
            message: `연결 테스트 요청이 너무 많습니다. ${formatCountdown(secs)} 후 다시 시도해 주세요.`,
          })
          return
        }
        if (res.status === 429 || data.code === 'NAVER_RATE_LIMITED') {
          setCooldownSeconds(30)
          setTestError({
            code: 'NAVER_RATE_LIMITED',
            message: '네이버 서버에서 일시적으로 요청을 제한했습니다. 1~2분 후 다시 시도해 주세요.',
          })
          return
        }
        if (res.status === 504 || data.code === 'TIMEOUT') {
          setTestError({
            code: 'TIMEOUT',
            message: '네이버 캘린더 서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.',
          })
          return
        }
        if (data.code === 'EMPTY_VEVENT') {
          setCalendars([])
          setStep(3)
          return
        }
        if (res.status >= 500 || data.code === 'SERVER_ERROR') {
          setTestError({
            code: 'SERVER_ERROR',
            message: '네이버 캘린더 서버가 일시적으로 불안정합니다. 몇 분 뒤 다시 시도해 주세요.',
          })
          return
        }
        setTestError({
          code: 'NETWORK_ERROR',
          message:
            data.error || 'Calentask 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.',
        })
        return
      }

      const discovered: DiscoveredNaverCalendar[] = Array.isArray(data.calendars)
        ? data.calendars
        : []
      setCalendars(discovered)
      setMaskedAccount(data.maskedAccount || idValidation.cleaned)
      if (data.localPreview && typeof data.localPreview.fromNowCount === 'number') {
        setLocalPreview(data.localPreview)
        setPreviewFailed(false)
      } else {
        setLocalPreview(null)
        setPreviewFailed(true)
      }

      if (!preserveUserSelections || discovered.length === 0) {
        const writable = discovered.filter((c) => c.isWritable)
        const preferred =
          writable.find((c) => c.isPrimary && !c.mirrorSuspect) ||
          writable.find((c) => !c.mirrorSuspect) ||
          writable[0] ||
          null
        const nextDefault = preferred?.remoteKey || ''
        setDefaultWriteKey(nextDefault)

        const roles: Record<string, SyncRole> = {}
        for (const cal of discovered) {
          if (cal.remoteKey === nextDefault && cal.isWritable) {
            roles[cal.remoteKey] = 'write'
          } else if (cal.mirrorSuspect) {
            roles[cal.remoteKey] = 'ignore'
          } else {
            roles[cal.remoteKey] = cal.isPrimary ? 'import' : 'ignore'
          }
        }
        setSyncRoles(roles)
        if (writable.length === 0) {
          setExportPolicy('none')
        }
      }

      setStep(3)
    } catch {
      setTestError({
        code: 'NETWORK_ERROR',
        message: 'Calentask 서버와 통신하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.',
      })
    } finally {
      setIsTesting(false)
    }
  }

  const handleSaveConnection = async () => {
    setIsSubmitting(true)
    try {
      const effectiveExportPolicy = writableCalendars.length === 0 ? 'none' : exportPolicy
      const res = await fetch('/api/calendar/connections/naver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naverId: idValidation.cleaned,
          appPassword: cleanedPassword,
          syncRoles,
          defaultWriteCalendarKey: defaultWriteKey || undefined,
          conflictStrategy: 'LATEST_WINS',
          importPolicy,
          exportPolicy: effectiveExportPolicy,
          mirrorConfirmed: false,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (res.status === 401 || res.status === 400 || res.status === 403) {
          setTestError({
            code: 'AUTH_FAILED',
            message:
              data.error ||
              '저장 전 재검증에 실패했습니다. 애플리케이션 비밀번호를 다시 확인해 주세요.',
            focusPassword: true,
          })
          setStep(2)
          return
        }
        throw new Error(data.error || '네이버 연결 저장에 실패했습니다.')
      }

      setAppPasswordInput('')
      onConnected({
        connectionId: data.connectionId,
        needsMirrorGate: Boolean(data.needsMirrorGate),
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '네이버 연결에 실패했습니다.'
      toast.error(msg)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          setAppPasswordInput('')
          onClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-xl max-h-[90dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-2 pr-6">
            <span className="flex items-center gap-2">
              <MacIcon kind="naver" size={24} alt="Naver" />
              네이버 캘린더 직접 연결
            </span>
            <Badge variant="neutral" className="ct-tnum">
              {step} / 5 단계
            </Badge>
          </DialogTitle>
          <DialogDescription>
            네이버 2단계 인증 애플리케이션 비밀번호를 사용해 CalDAV로 직접 연결합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto py-1 space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <SurfaceWell className="p-4 space-y-3">
                <h4 className="font-semibold text-ct-body text-[var(--ct-text-primary)]">
                  네이버 애플리케이션 비밀번호 발급 방법 (약 1분)
                </h4>
                <ol className="space-y-2.5 text-ct-body text-[var(--ct-text-secondary)]">
                  <li className="flex items-start gap-2.5">
                    <span className="size-6 rounded-full bg-[var(--ct-success)] text-[var(--ct-accent-fg)] font-bold text-ct-micro flex items-center justify-center shrink-0 mt-0.5 ct-tnum">
                      1
                    </span>
                    <div>
                      <strong className="text-[var(--ct-text-primary)]">
                        네이버 보안설정 열기
                      </strong>
                      <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                        네이버 로그인 → 내 정보(프로필) →{' '}
                        <strong className="text-[var(--ct-text-primary)]">보안설정</strong>으로
                        이동합니다.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="size-6 rounded-full bg-[var(--ct-success)] text-[var(--ct-accent-fg)] font-bold text-ct-micro flex items-center justify-center shrink-0 mt-0.5 ct-tnum">
                      2
                    </span>
                    <div>
                      <strong className="text-[var(--ct-text-primary)]">
                        2단계 인증 사용 확인
                      </strong>
                      <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                        애플리케이션 비밀번호는{' '}
                        <strong className="text-[var(--ct-text-primary)]">
                          2단계 인증이 켜져 있어야
                        </strong>{' '}
                        발급할 수 있습니다.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="size-6 rounded-full bg-[var(--ct-success)] text-[var(--ct-accent-fg)] font-bold text-ct-micro flex items-center justify-center shrink-0 mt-0.5 ct-tnum">
                      3
                    </span>
                    <div>
                      <strong className="text-[var(--ct-text-primary)]">
                        애플리케이션 비밀번호 생성
                      </strong>
                      <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                        종류는 &lsquo;기타&rsquo; 또는 Calentask용으로 선택하고, 생성된 12자리
                        비밀번호를 복사하세요.
                      </p>
                    </div>
                  </li>
                </ol>
                <a
                  href="https://nid.naver.com/user2/help/myInfo?menu=security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-ct-control-sm font-semibold text-[var(--ct-success)] underline"
                >
                  네이버 보안설정 바로가기
                  <UiIcon name="externalLink" size={12} />
                </a>
              </SurfaceWell>
              <p className="text-ct-meta text-[var(--ct-text-muted)] px-1">
                입력하신 앱 비밀번호는 서버에서 AES-256-GCM으로 암호화해 저장하며, CalDAV 캘린더
                동기화 외 용도로는 사용하지 않습니다.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              {!isOnline && (
                <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 text-ct-meta text-[var(--ct-danger)] flex items-center gap-2 font-semibold">
                  <WifiOff className="size-4 shrink-0" />
                  인터넷 연결이 끊어져 있습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  네이버 아이디
                </label>
                <Input
                  value={naverIdInput}
                  onChange={(e) => setNaverIdInput(e.target.value)}
                  onBlur={() => {
                    if (idValidation.hadDomain) {
                      setNaverIdInput(idValidation.cleaned)
                    }
                  }}
                  placeholder="예: my_naver_id (@naver.com 제외)"
                  autoComplete="username"
                  disabled={isTesting}
                />
                {idValidation.hadDomain && (
                  <p className="text-ct-meta text-[var(--ct-warning)] font-medium">
                    @naver.com 없이 아이디({idValidation.cleaned})만 입력합니다. 자동으로
                    제거됩니다.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                  애플리케이션 비밀번호
                </label>
                <Input
                  ref={passwordInputRef}
                  type="password"
                  value={appPasswordInput}
                  onChange={(e) => setAppPasswordInput(stripAppPasswordSpaces(e.target.value))}
                  placeholder="12자리 애플리케이션 비밀번호 붙여넣기"
                  autoComplete="new-password"
                  data-1p-ignore="true"
                  disabled={isTesting}
                />
                <p className="text-ct-meta text-[var(--ct-text-muted)]">
                  공백이나 하이픈(-)이 있어도 자동으로 정리되며, 일반 네이버 로그인 비밀번호가
                  아닙니다.
                </p>
              </div>

              {testError && (
                <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 text-ct-meta text-[var(--ct-danger)] space-y-1.5">
                  <div className="font-semibold flex items-start gap-1.5">
                    <UiIcon name="alert" size={14} className="shrink-0 mt-0.5" />
                    <span>
                      {testError.code === 'RATE_LIMITED' && cooldownSeconds > 0
                        ? `연결 테스트 요청이 너무 많습니다. ${formatCountdown(cooldownSeconds)} 후 다시 시도해 주세요.`
                        : testError.message}
                    </span>
                  </div>
                  {testError.code === 'FORBIDDEN' && (
                    <a
                      href="https://nid.naver.com/user2/help/myInfo?menu=security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline font-semibold text-[var(--ct-danger)]"
                    >
                      네이버 2단계 인증 · 보안설정 확인하기
                      <UiIcon name="externalLink" size={12} />
                    </a>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowInlineGuide((v) => !v)}
                  className="text-ct-control-sm font-semibold text-[var(--ct-success)] hover:underline flex items-center gap-1"
                >
                  <UiIcon name="help" size={13} />
                  앱 비밀번호 발급 방법이 헷갈리나요? {showInlineGuide ? '닫기' : '보기'}
                </button>
                {showInlineGuide && (
                  <SurfaceWell className="mt-2 p-3 text-ct-meta text-[var(--ct-text-secondary)] space-y-1">
                    <p>1. 네이버 보안설정 → 2단계 인증 활성화 확인</p>
                    <p>2. &lsquo;애플리케이션 비밀번호 관리&rsquo;에서 종류 선택 후 12자리 생성</p>
                    <p>3. 방금 발급된 비밀번호를 복사해 위 칸에 그대로 붙여넣기</p>
                  </SurfaceWell>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3.5">
              {calendars.length === 0 ? (
                <div className="rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-5 text-center space-y-3">
                  <UiIcon name="alert" size={24} className="text-[var(--ct-warning)] mx-auto" />
                  <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                    연동할 수 있는 네이버 일정 캘린더를 찾지 못했습니다.
                  </p>
                  <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
                    네이버 캘린더(calendar.naver.com)에 한 번 접속해 기본 캘린더를 만든 뒤 [다시
                    불러오기]를 눌러 주세요.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isTesting}
                    onClick={() => runDiscoveryTest(false)}
                    className="whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={cn('size-3.5', isTesting && 'animate-spin')} />
                    다시 불러오기
                  </Button>
                </div>
              ) : (
                <>
                  {writableCalendars.length === 0 && (
                    <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3 text-ct-meta text-[var(--ct-warning)] font-semibold">
                      쓰기 가능한 캘린더가 없어 &lsquo;가져오기 전용(IMPORT_ONLY)&rsquo;으로
                      연결됩니다.
                    </div>
                  )}

                  <div className="text-ct-body text-[var(--ct-text-secondary)]">
                    <strong className="text-[var(--ct-text-primary)]">{maskedAccount}</strong>{' '}
                    계정에서 찾은 캘린더입니다. 동기화할 캘린더와 기본 쓰기 캘린더를 고르세요.
                  </div>

                  <div className="space-y-2">
                    {calendars.map((cal) => {
                      const role = syncRoles[cal.remoteKey] || 'ignore'
                      const included = role !== 'ignore'
                      const isDefault = defaultWriteKey === cal.remoteKey
                      return (
                        <div
                          key={cal.remoteKey}
                          className={cn(
                            'rounded-[var(--ct-radius-card)] border p-3 space-y-2 transition-colors',
                            included
                              ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                              : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="size-3 rounded-full shrink-0 border border-[var(--ct-border-strong)]"
                                style={{
                                  backgroundColor: normalizeCategoryColor(cal.color || '#2e8b6e'),
                                }}
                              />
                              <span className="font-semibold text-ct-body text-[var(--ct-text-primary)] truncate">
                                {cal.displayName}
                              </span>
                              {cal.isPrimary && <Badge variant="success">기본</Badge>}
                              {!cal.isWritable && (
                                <Badge variant="neutral">
                                  <UiIcon name="lock" size={11} />
                                  읽기 전용
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <label className="inline-flex items-center gap-1.5 text-ct-control-sm font-medium text-[var(--ct-text-primary)] cursor-pointer whitespace-nowrap shrink-0">
                                <Checkbox
                                  checked={included}
                                  onCheckedChange={(checked) => {
                                    const nextIncluded = Boolean(checked)
                                    setSyncRoles((prev) => ({
                                      ...prev,
                                      [cal.remoteKey]: nextIncluded
                                        ? isDefault
                                          ? 'write'
                                          : 'import'
                                        : 'ignore',
                                    }))
                                    if (!nextIncluded && isDefault) {
                                      setDefaultWriteKey('')
                                    }
                                  }}
                                />
                                가져오기
                              </label>

                              <button
                                type="button"
                                disabled={!cal.isWritable}
                                onClick={() => {
                                  if (!cal.isWritable) return
                                  setDefaultWriteKey(cal.remoteKey)
                                  setSyncRoles((prev) => ({
                                    ...prev,
                                    [cal.remoteKey]: 'write',
                                  }))
                                }}
                                className={cn(
                                  'inline-flex items-center gap-1 text-ct-control-sm font-semibold px-2.5 py-1 rounded-[var(--ct-radius-control)] border transition-colors whitespace-nowrap shrink-0',
                                  !cal.isWritable
                                    ? 'opacity-40 cursor-not-allowed border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)]'
                                    : isDefault
                                      ? 'bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] border-transparent'
                                      : 'bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)]',
                                )}
                              >
                                <Radio className="size-3" />
                                기본 쓰기
                              </button>
                            </div>
                          </div>

                          {cal.mirrorSuspect && (
                            <div className="rounded-[var(--ct-radius-control)] bg-[var(--ct-warning-soft)] border border-[var(--ct-border-hairline)] px-2.5 py-1.5 text-ct-meta text-[var(--ct-warning)] flex items-center gap-1.5">
                              <UiIcon name="alert" size={12} className="shrink-0" />
                              <span>
                                외부(Google 등) 구독 캘린더로 보입니다. 중복 방지를 위해 기본값은
                                제외(해제)입니다.
                              </span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <SurfaceWell className="p-3.5 space-y-1.5">
                <div className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  초기 동기화 대상 요약
                </div>
                {previewFailed || !localPreview ? (
                  <div className="text-ct-meta text-[var(--ct-text-secondary)] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      일정 건수 미리보기를 불러오지 못했습니다. 동기화는 바로 시작할 수 있습니다.
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={isTesting}
                      onClick={() => runDiscoveryTest(true)}
                      className="whitespace-nowrap shrink-0"
                    >
                      건수 다시 확인
                    </Button>
                  </div>
                ) : (
                  <div className="text-ct-meta text-[var(--ct-text-secondary)] space-y-1">
                    <p className="ct-tnum">
                      • Calentask 일정 내보내기 예상:{' '}
                      <strong className="text-[var(--ct-text-primary)]">
                        {exportPolicy === 'none'
                          ? '0건 (안 함)'
                          : exportPolicy === 'from_now'
                            ? `${localPreview.fromNowCount}건 (오늘 이후)`
                            : `${localPreview.allCount}건 (전체 기간)`}
                      </strong>
                    </p>
                    <p className="text-ct-meta text-[var(--ct-text-muted)]">
                      동일한 제목·시작·종료 시각을 가진 기존 네이버 일정은 새로 복제하지 않고
                      자동으로 연결만 합니다.
                    </p>
                  </div>
                )}
              </SurfaceWell>

              <div className="space-y-1.5">
                <label className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  네이버 → Calentask 초기 가져오기 범위
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['from_now', '오늘 이후 (권장)'],
                      ['window', '과거 1년~미래 2년'],
                      ['none', '안 함'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setImportPolicy(val)}
                      className={cn(
                        'px-2.5 py-2 rounded-[var(--ct-radius-control)] border text-ct-control-sm font-semibold transition-colors whitespace-nowrap shrink-0',
                        importPolicy === val
                          ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                          : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  Calentask → 네이버 초기 내보내기 범위
                </label>
                {writableCalendars.length === 0 ? (
                  <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-warning-soft)] border border-[var(--ct-border-hairline)] p-3 text-ct-meta text-[var(--ct-warning)]">
                    쓰기 가능한 네이버 캘린더가 없어 내보내기는 비활성화(안 함)됩니다.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['from_now', '오늘 이후 (권장)'],
                        ['window', '과거 1년~미래 2년'],
                        ['none', '안 함'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setExportPolicy(val)}
                        className={cn(
                          'px-2.5 py-2 rounded-[var(--ct-radius-control)] border text-ct-control-sm font-semibold transition-colors whitespace-nowrap shrink-0',
                          exportPolicy === val
                            ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-3.5">
              <SurfaceWell className="p-4 space-y-2 text-ct-body text-[var(--ct-text-secondary)]">
                <div className="font-semibold text-[var(--ct-success)] flex items-center gap-1.5 text-ct-panel">
                  <UiIcon name="checkCircle" size={16} />
                  연결 준비가 끝났습니다
                </div>
                <p>
                  • 계정: <strong className="text-[var(--ct-text-primary)]">{maskedAccount}</strong>
                </p>
                <p>
                  • 기본 쓰기 캘린더:{' '}
                  <strong className="text-[var(--ct-text-primary)]">
                    {calendars.find((c) => c.remoteKey === defaultWriteKey)?.displayName ||
                      '가져오기 전용'}
                  </strong>
                </p>
                <p className="ct-tnum">
                  • 가져오기 캘린더:{' '}
                  <strong className="text-[var(--ct-text-primary)]">
                    {Object.values(syncRoles).filter((r) => r !== 'ignore').length}개 선택됨
                  </strong>
                </p>
                <p>
                  • 초기 정합: 가져오기{' '}
                  <strong className="text-[var(--ct-text-primary)]">
                    {importPolicy === 'from_now'
                      ? '오늘 이후'
                      : importPolicy === 'window'
                        ? '전체 창'
                        : '안 함'}
                  </strong>{' '}
                  / 내보내기{' '}
                  <strong className="text-[var(--ct-text-primary)]">
                    {writableCalendars.length === 0 || exportPolicy === 'none'
                      ? '안 함'
                      : exportPolicy === 'from_now'
                        ? '오늘 이후'
                        : '전체 창'}
                  </strong>
                </p>
              </SurfaceWell>
              {isGoogleActive && (
                <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3 text-ct-meta text-[var(--ct-warning)] leading-relaxed">
                  Google 캘린더와 함께 연결되므로, 첫 동기화가 끝나면{' '}
                  <strong>네이버 앱 내 Google 구독 해제 확인</strong> 창이 자동으로 열립니다.
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {step > 1 && (
            <Button
              type="button"
              variant="outline"
              disabled={isTesting || isSubmitting}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : 1))}
              className="whitespace-nowrap shrink-0"
            >
              이전
            </Button>
          )}
          <div className="flex-1" />
          <Button
            type="button"
            variant="ghost"
            disabled={isTesting || isSubmitting}
            onClick={() => {
              setAppPasswordInput('')
              onClose()
            }}
            className="whitespace-nowrap shrink-0"
          >
            취소
          </Button>

          {step === 1 && (
            <Button
              type="button"
              onClick={() => setStep(2)}
              className="whitespace-nowrap shrink-0"
            >
              다음: 아이디 입력
            </Button>
          )}

          {step === 2 && (
            <Button
              type="button"
              disabled={isTesting || cooldownSeconds > 0 || !isOnline}
              onClick={() => runDiscoveryTest(false)}
              className="whitespace-nowrap shrink-0"
            >
              {isTesting ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" />
                  연결 확인 중…
                </>
              ) : cooldownSeconds > 0 ? (
                `대기 중 (${formatCountdown(cooldownSeconds)})`
              ) : (
                '연결 테스트'
              )}
            </Button>
          )}

          {step === 3 && (
            <Button
              type="button"
              disabled={calendars.length === 0}
              onClick={() => setStep(4)}
              className="whitespace-nowrap shrink-0"
            >
              다음: 동기화 범위
            </Button>
          )}

          {step === 4 && (
            <Button
              type="button"
              onClick={() => setStep(5)}
              className="whitespace-nowrap shrink-0"
            >
              다음: 최종 확인
            </Button>
          )}

          {step === 5 && (
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={handleSaveConnection}
              className="whitespace-nowrap shrink-0"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" />
                  저장 및 시작 중…
                </>
              ) : (
                '연결 저장 및 동기화 시작'
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ───────────────────────────────────────────────────────────────────────────
// Naver 경량 앱 비밀번호 재설정 모달
// ───────────────────────────────────────────────────────────────────────────

function NaverPasswordResetDialog({
  isOpen,
  onClose,
  maskedAccount,
  pendingCount,
  onSuccess,
}: {
  isOpen: boolean
  onClose: () => void
  maskedAccount: string
  pendingCount: number
  onSuccess: () => void
}) {
  const [newNaverId, setNewNaverId] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [accountSwitchConfirm, setAccountSwitchConfirm] = useState<{
    currentAccount?: string | null
    nextAccount?: string | null
  } | null>(null)

  const submitPatch = async (confirmAccountSwitch: boolean) => {
    const pw = stripAppPasswordSpaces(newPassword)
    if (!pw) {
      setErrorMsg('새 애플리케이션 비밀번호를 입력해 주세요.')
      return
    }
    const trimmedId = newNaverId.trim()
    let cleanedId: string | undefined
    if (trimmedId) {
      const check = normalizeNaverIdInput(trimmedId)
      if (!check.valid) {
        setErrorMsg(check.reason || '네이버 아이디 형식을 확인해 주세요.')
        return
      }
      cleanedId = check.cleaned
    }

    setIsSubmitting(true)
    setErrorMsg(null)
    try {
      const res = await fetch('/api/calendar/connections/naver', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(cleanedId ? { naverId: cleanedId } : {}),
          appPassword: pw,
          confirmAccountSwitch,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 409 && data.code === 'ACCOUNT_CHANGED') {
        setAccountSwitchConfirm({
          currentAccount: data.currentAccount,
          nextAccount: data.nextAccount,
        })
        return
      }
      if (!res.ok) {
        setErrorMsg(data.error || '앱 비밀번호 확인에 실패했습니다.')
        return
      }

      setNewPassword('')
      onSuccess()
    } catch {
      setErrorMsg('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          setNewPassword('')
          onClose()
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UiIcon name="key" size={16} className="text-[var(--ct-success)]" />
            네이버 앱 비밀번호 재설정
          </DialogTitle>
          <DialogDescription>
            현재 연결된 계정: <strong className="text-[var(--ct-text-primary)]">{maskedAccount}</strong>
          </DialogDescription>
        </DialogHeader>

        {accountSwitchConfirm ? (
          <div className="space-y-3 py-1">
            <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] p-3.5 text-ct-body text-[var(--ct-text-secondary)] space-y-1.5 leading-relaxed">
              <p className="font-semibold text-[var(--ct-warning)] flex items-center gap-1.5">
                <UiIcon name="alert" size={15} className="shrink-0" />
                네이버 계정이 변경됩니다 ({accountSwitchConfirm.currentAccount || maskedAccount} →{' '}
                {accountSwitchConfirm.nextAccount})
              </p>
              <p>
                다른 네이버 계정으로 변경하면 기존 네이버 연동 설정과 링크가 초기화되고 새로
                동기화됩니다.
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setAccountSwitchConfirm(null)}
                className="whitespace-nowrap shrink-0"
              >
                돌아가기
              </Button>
              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitPatch(true)}
                className="whitespace-nowrap shrink-0"
              >
                {isSubmitting ? '초기화 및 연결 중…' : '계정 전환 확인'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-success-soft)] border border-[var(--ct-border-hairline)] p-3 text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
              기존 캘린더 선택·카테고리 매핑·대기 중인 동기화{' '}
              <strong className="text-[var(--ct-text-primary)] ct-tnum">{pendingCount}건</strong>은
              모두 보존되며, 앱 비밀번호만 안전하게 교체됩니다.
            </div>

            <div className="space-y-1.5">
              <label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                새 애플리케이션 비밀번호
              </label>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(stripAppPasswordSpaces(e.target.value))}
                placeholder="새 12자리 애플리케이션 비밀번호 입력"
                autoComplete="new-password"
                data-1p-ignore="true"
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-ct-control font-semibold text-[var(--ct-text-secondary)]">
                네이버 아이디 (변경할 때만 입력)
              </label>
              <Input
                value={newNaverId}
                onChange={(e) => setNewNaverId(e.target.value)}
                placeholder="같은 계정이면 비워 두세요"
                autoComplete="off"
                disabled={isSubmitting}
              />
            </div>

            {errorMsg && (
              <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] p-3 text-ct-meta text-[var(--ct-danger)] font-semibold">
                {errorMsg}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => {
                  setNewPassword('')
                  onClose()
                }}
                className="whitespace-nowrap shrink-0"
              >
                취소
              </Button>
              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitPatch(false)}
                className="whitespace-nowrap shrink-0"
              >
                {isSubmitting ? '검증 및 저장 중…' : '검증 및 저장'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
