'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { motion } from 'framer-motion'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Globe2,
  Smartphone,
  Monitor,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Settings2,
  Zap,
  CalendarDays,
  KeyRound,
  Unlink,
  ShieldAlert,
  HelpCircle,
  Lock,
  Radio,
  WifiOff,
  Check,
  Loader2,
  Sparkles,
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
  type IntegrationConnectionDTO,
  type SyncMode,
} from '@/app/actions/syncIntegrations'
import type { ProviderId, SyncRole } from '@/lib/sync/types'
import { APP_ICON_URL } from '@/lib/appVersion'
import { useSyncJobControls } from '@/hooks/useSyncJob'
import { useSyncJobStore, isJobInFlight } from '@/store/useSyncJobStore'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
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
      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
        재인증 필요
      </span>
    )
  }
  if (status === 'paused') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        일시중지
      </span>
    )
  }
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        연결됨 (Active)
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
      미연동
    </span>
  )
}

function NaverDisableMirrorGuideTabs() {
  return (
    <Tabs defaultValue="ios" className="w-full">
      <TabsList className="grid w-full grid-cols-3">
        <TabsTrigger value="ios">iOS 앱</TabsTrigger>
        <TabsTrigger value="android">Android 앱</TabsTrigger>
        <TabsTrigger value="web">PC 웹</TabsTrigger>
      </TabsList>
      <TabsContent value="ios" className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-700 space-y-2 leading-relaxed">
        <p className="font-bold text-slate-900">네이버 캘린더 앱 (iPhone / iPad)</p>
        <ol className="list-decimal list-inside space-y-1.5">
          <li>네이버 캘린더 앱 실행 → 좌측 상단 <b>☰ 메뉴</b> → <b>⚙️ 설정</b></li>
          <li><b>외부 캘린더(캘린더 계정)</b> 메뉴 선택</li>
          <li>연결되어 있는 <b>Google 계정</b>을 눌러 <b>연동 해제</b></li>
        </ol>
        <p className="text-[11px] text-slate-500">
          해제해도 Calentask가 네이버 서버와 직접 동기화하므로 기존 일정은 유지됩니다.
        </p>
      </TabsContent>
      <TabsContent value="android" className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-700 space-y-2 leading-relaxed">
        <p className="font-bold text-slate-900">네이버 캘린더 앱 (Android)</p>
        <ol className="list-decimal list-inside space-y-1.5">
          <li>네이버 캘린더 앱 실행 → 좌측 <b>☰ 메뉴</b> → <b>⚙️ 설정</b></li>
          <li><b>외부 캘린더 / 계정 관리</b>로 이동</li>
          <li>등록된 <b>Google 계정</b>의 <b>동기화 해제 또는 삭제</b> 선택</li>
        </ol>
        <p className="text-[11px] text-slate-500">
          안드로이드 단말 기본 Google 캘린더 앱 연동과는 별개로, 네이버 앱 내 외부 구독만 끄면 됩니다.
        </p>
      </TabsContent>
      <TabsContent value="web" className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:text-sm text-slate-700 space-y-2 leading-relaxed">
        <p className="font-bold text-slate-900">네이버 캘린더 PC 웹</p>
        <ol className="list-decimal list-inside space-y-1.5">
          <li>
            <a
              href="https://calendar.naver.com"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-bold text-emerald-700"
            >
              calendar.naver.com
            </a>{' '}
            접속 → 좌측 캘린더 목록 하단 <b>⚙️ 설정</b>
          </li>
          <li><b>외부 캘린더 관리</b> 탭 이동</li>
          <li>Google 캘린더 구독 항목의 <b>연동 해제</b> 클릭</li>
        </ol>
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
    identities?: Array<{ provider?: string; identity_data?: { full_name?: string; name?: string; email?: string; avatar_url?: string; picture?: string; email_verified?: boolean } }>
  } | null>(null)
  const [calendarList, setCalendarList] = useState<Array<{
    id: string
    summary: string
    backgroundColor?: string | null
    primary?: boolean
    accessRole?: string
  }>>([])

  // Loading / action states
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false)
  const [isSyncingGoogle, setIsSyncingGoogle] = useState(false)
  const [isSyncingNaver, setIsSyncingNaver] = useState(false)
  const [disconnectModal, setDisconnectModal] = useState<{
    provider: ProviderId
    deleteRemote: boolean
  } | null>(null)
  const [isDisconnecting, setIsDisconnecting] = useState(false)

  // Guide & Advanced Modals
  const [guideModalType, setGuideModalType] = useState<'desktop' | 'ios' | 'android' | null>(null)
  const [isAdvancedModalOpen, setIsAdvancedModalOpen] = useState(false)
  const [advancedInitialProvider, setAdvancedInitialProvider] = useState<ProviderId>('google')

  // Naver Wizard Dialog
  const [isNaverWizardOpen, setIsNaverWizardOpen] = useState(false)
  // App Password Reset Dialog
  const [isNaverResetOpen, setIsNaverResetOpen] = useState(false)
  // Mirror Gate Dialog (Triangular Loop Blocker)
  const [isMirrorGateOpen, setIsMirrorGateOpen] = useState(false)
  const [mirrorGateChecked, setMirrorGateChecked] = useState(false)
  const [isConfirmingMirrorGate, setIsConfirmingMirrorGate] = useState(false)
  // Duplicate Recovery Sheet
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
    [hubState]
  )
  const naverConn = useMemo(
    () => hubState?.connections.find((c) => c.provider === 'naver_caldav') ?? null,
    [hubState]
  )

  const isGooglePrimary = Boolean(
    authUser?.app_metadata?.provider === 'google' || hubState?.isGooglePrimaryLogin
  )
  const googleIdentity = authUser?.identities?.find((i) => i.provider === 'google')
  const isGoogleLinked = Boolean(
    googleConn ||
      hubState?.legacyGoogle.isLinked ||
      isGooglePrimary ||
      googleIdentity ||
      profile?.is_google_linked
  )
  const hasGoogleToken = Boolean(
    (googleConn && googleConn.status === 'active') ||
      hubState?.legacyGoogle.hasToken ||
      profile?.hasGoogleToken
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
      profile?.google_sync_calendar_name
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
    hubState?.hasAnyActiveConnection ?? (isGoogleLinked && !googleNeedsReauth)
  )
  const effectiveSyncMode: SyncMode =
    hubState?.syncMode ?? (isGoogleLinked ? 'google_only' : 'none')

  // 백그라운드 실시간 Google 토큰 검증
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

  // 시드 완료 감지 → 양방향 삼각 루프 차단 게이트 자동 진입 (Path A / Path B)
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
        (j.kind === 'SEED_PULL' || j.kind === 'SEED_PUSH' || j.mode === 'FULL')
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
      setMirrorGateChecked(false)
      setIsMirrorGateOpen(true)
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
        await fetch('/api/calendar/sync/kick', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'refresh' }),
        })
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
      await fetch('/api/calendar/sync/kick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'refresh' }),
      })
      await startExportJob({ connectionId: naverConn.id })
    } catch (err) {
      console.error(err)
      toast.error('Naver 동기화 요청 중 오류가 발생했습니다.')
    } finally {
      setIsSyncingNaver(false)
    }
  }

  const handleOpenAdvanced = async (provider: ProviderId) => {
    setAdvancedInitialProvider(provider)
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
            }))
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
            : 'Google 캘린더 연동이 해제되었습니다.'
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
      hubState?.naverEnabledForUser
  )
  const isNaverConnected = Boolean(naverConn)

  return (
    <div className="max-w-5xl mx-auto space-y-6 md:space-y-8 pb-12 pt-4 md:pt-8 px-2 md:px-0">
      {/* 1. 통합 동기화 허브 헤더 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
        <div>
          <h3 className="text-xl md:text-2xl font-extrabold flex items-center gap-2.5 text-slate-900 tracking-tight">
            <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-100 to-teal-100 flex items-center justify-center border border-emerald-200/60 shadow-inner shrink-0">
              <Globe2 className="w-5 h-5 text-emerald-600" />
            </span>
            외부 캘린더 연동 허브
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1">
            Google 캘린더와 Naver 캘린더(CalDAV)를 각각 독립 연결해 양방향으로 동기화할 수 있습니다.
          </p>
        </div>

        {(effectiveSyncMode === 'both' || isNaverConnected || isGoogleLinked) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setReconcileResultText(null)
              setIsDuplicateSheetOpen(true)
            }}
            className="self-start sm:self-auto border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100 font-semibold gap-1.5 text-xs"
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            네이버에 일정이 두 개씩 보이나요?
          </Button>
        )}
      </div>

      {/* 양방향 삼각 루프 경고 배너 (게이트 미확인 시 상시 노출) */}
      {hubState?.mirrorGatePending && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-extrabold text-amber-950">
                중복 표시 가능 · 확인 필요
              </div>
              <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                Google과 Naver를 함께 직접 연동 중입니다. 네이버 캘린더 앱 내부에 Google 구독이 켜져 있으면 같은 일정이 2개씩 보일 수 있습니다.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setMirrorGateChecked(false)
              setIsMirrorGateOpen(true)
            }}
            className="bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0"
          >
            해제 방법 확인하기
          </Button>
        </motion.div>
      )}

      {/* 2. 2카드 허브 (1번 Google 고정 / 2번 Naver CalDAV) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
        {/* Card 1: Google Calendar */}
        <div className="relative rounded-3xl bg-white/85 backdrop-blur-2xl border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden flex flex-col">
          <div className="h-1.5 w-full bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-500" />
          <div className="p-5 sm:p-6 flex-1 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0 font-black text-blue-600 text-lg">
                  G
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-extrabold text-slate-900 text-base sm:text-lg">
                      Google 캘린더
                    </h4>
                    {hubState?.mirrorGatePending && (
                      <button
                        type="button"
                        onClick={() => {
                          setMirrorGateChecked(false)
                          setIsMirrorGateOpen(true)
                        }}
                        className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200 transition-colors"
                      >
                        중복 표시 가능 · 확인 필요
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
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
                {/* 계정 요약 */}
                <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/70">
                  <img
                    src={googleDisplayAvatar}
                    alt="Google Profile"
                    className="w-12 h-12 rounded-full border-2 border-white shadow-sm shrink-0 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-900 text-sm truncate">
                        {googleDisplayName}
                      </span>
                      {isGoogleVerified && (
                        <span className="text-[10px] bg-blue-50 text-blue-600 font-bold px-1.5 py-0.5 rounded border border-blue-100">
                          인증됨
                        </span>
                      )}
                    </div>
                    {googleDisplayEmail && (
                      <p className="text-xs text-slate-500 truncate mt-0.5">{googleDisplayEmail}</p>
                    )}
                    {isGoogleSetupComplete && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                        <span>
                          기본 캘린더:{' '}
                          <b className="text-slate-800">{googleDefaultCalendarName}</b>
                        </span>
                        {googleConn && (
                          <>
                            <span>
                              마지막 수신: <b>{formatRelativeOrKst(googleConn.lastPullAt)}</b>
                            </span>
                            <span
                              className={
                                googleConn.errorCount > 0 || googleConn.pendingOutboxCount > 0
                                  ? 'font-bold text-amber-700'
                                  : 'text-slate-500'
                              }
                            >
                              대기 {googleConn.pendingOutboxCount} · 실패 {googleConn.errorCount}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* v1 -> v2 무중단 전환 중 인라인 안내 */}
                {hubState?.syncV2Enabled && googleConn?.engineVersion === 1 && isGoogleSetupComplete && (
                  <div className="rounded-xl bg-indigo-50/80 border border-indigo-200/70 px-3.5 py-2.5 text-xs text-indigo-800 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>
                      동기화 엔진 업그레이드 확인 중(기존 일정 삭제·중복 없음 · 재인증 불필요)
                    </span>
                  </div>
                )}

                {/* 재인증 / 일시중지 안내 */}
                {googleNeedsReauth && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-900 leading-relaxed">
                        <p className="font-bold text-sm">Google 재인증이 필요합니다</p>
                        <p className="mt-1">
                          캘린더 접근 토큰이 만료되었거나 해제되었습니다. 아래 버튼으로 다시 인증해 주세요.
                        </p>
                        <p className="mt-1 text-[11px] text-amber-700">
                          해결되지 않으면{' '}
                          <a
                            href="https://myaccount.google.com/permissions"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline font-bold"
                          >
                            Google 계정 → 서드파티 앱 권한
                          </a>
                          에서 Calentask를 제거한 뒤 다시 연결하세요.
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={handleLinkGoogle}
                      disabled={isLinkingGoogle}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      <Globe2 className={`w-4 h-4 mr-1.5 ${isLinkingGoogle ? 'animate-spin' : ''}`} />
                      {isLinkingGoogle ? '인증 중...' : 'Google 재인증하기'}
                    </Button>
                  </div>
                )}

                {googleConn?.status === 'paused' && googleConn.lastError && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                    <b>동기화 일시중지:</b> {googleConn.lastError}
                  </div>
                )}

                {/* 카드 하단 액션 */}
                <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                  {isGoogleSetupComplete && !googleNeedsReauth && (
                    <Button
                      onClick={handleSyncGoogleNow}
                      disabled={isSyncingGoogle}
                      size="sm"
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-sm"
                    >
                      <RefreshCw className={`w-4 h-4 mr-1.5 ${isSyncingGoogle ? 'animate-spin' : ''}`} />
                      {isSyncingGoogle ? '동기화 중...' : '지금 동기화'}
                    </Button>
                  )}

                  {isGoogleSetupComplete && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenAdvanced('google')}
                      className="border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                    >
                      <Settings2 className="w-4 h-4 mr-1.5" />
                      고급 설정
                    </Button>
                  )}

                  {/* N18: Google 로그인 사용자에게도 캘린더 동기화 해제 허용 */}
                  <Popover>
                    <PopoverTrigger
                      render={
                        <Button
                          variant="outline"
                          size="sm"
                          className="ml-auto border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 font-semibold"
                        />
                      }
                    >
                      <Unlink className="w-3.5 h-3.5 mr-1.5" />
                      연결 해제
                      <ChevronDown className="w-3.5 h-3.5 ml-1" />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-64 p-2">
                      <button
                        type="button"
                        onClick={() => setDisconnectModal({ provider: 'google', deleteRemote: false })}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
                      >
                        <div className="text-xs font-bold text-slate-900">
                          원격 일정 유지하고 해제 (권장)
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Google과 Calentask의 기존 일정은 모두 남기고 연동만 중단합니다.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisconnectModal({ provider: 'google', deleteRemote: true })}
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-50 transition-colors mt-1"
                      >
                        <div className="text-xs font-bold text-rose-700">
                          구글에 보낸 일정도 함께 삭제
                        </div>
                        <div className="text-[11px] text-rose-600/90 mt-0.5">
                          Calentask에서 생성·동기화한 Google 사본을 정리하며 해제합니다.
                        </div>
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-4 p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100">
                <div className="space-y-1.5">
                  <div className="text-sm font-extrabold text-indigo-950">
                    Google 계정이 연결되지 않았습니다
                  </div>
                  <p className="text-xs text-indigo-800/80 leading-relaxed">
                    Google 캘린더를 연결하면 PC·모바일·태블릿과 실시간 웹훅으로 일정을 즉시 양방향 동기화할 수 있습니다.
                  </p>
                </div>
                <Button
                  onClick={handleLinkGoogle}
                  disabled={isLinkingGoogle}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold w-full sm:w-auto self-start"
                >
                  <Globe2 className={`w-4 h-4 mr-2 ${isLinkingGoogle ? 'animate-spin' : ''}`} />
                  {isLinkingGoogle ? '연결 중...' : 'Google 계정 연동하기'}
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Naver Calendar (CalDAV) */}
        <div className="relative rounded-3xl bg-white/85 backdrop-blur-2xl border border-slate-200/80 shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden flex flex-col">
          <div className="h-1.5 w-full bg-gradient-to-r from-[#03C75A] to-teal-500" />
          <div className="p-5 sm:p-6 flex-1 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0 font-black text-[#03C75A] text-lg">
                  N
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-extrabold text-slate-900 text-base sm:text-lg">
                      Naver 캘린더 (CalDAV)
                    </h4>
                    {!isNaverConnected && naverAvailable && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                        선택 사항
                      </span>
                    )}
                    {hubState?.syncV2Enabled &&
                      hubState.naverFeatureMode === 'beta' &&
                      naverAvailable && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          BETA
                        </span>
                      )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    앱 비밀번호 기반 직접 CalDAV 동기화 (10~30분 지연 없음)
                  </p>
                </div>
              </div>

              {!naverAvailable && !isHubLoading ? (
                <span className="inline-flex items-center text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                  {hubState?.naverFeatureMode === 'beta' ? '베타 대상 전용' : '준비 중'}
                </span>
              ) : (
                <StatusBadge status={isNaverConnected ? naverConn!.status : null} />
              )}
            </div>

            {isHubLoading ? (
              <div className="flex-1 flex items-center justify-center py-8 text-slate-400 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> 연동 상태 확인 중...
              </div>
            ) : !naverAvailable ? (
              <div className="flex-1 flex flex-col justify-between gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-relaxed">
                <div>
                  <p className="font-bold text-slate-800 text-sm mb-1">
                    {hubState?.naverFeatureMode === 'beta'
                      ? '네이버 직접 CalDAV 베타 준비 중'
                      : '네이버 직접 CalDAV 순차 오픈 예정'}
                  </p>
                  <p>
                    현재 계정은 기존 Google 경유 네이버 위젯 연동 방식을 안정적으로 사용할 수 있습니다.
                    직접 연동 기능이 열리면 이 카드에서 바로 연결할 수 있습니다.
                  </p>
                </div>
              </div>
            ) : isNaverConnected && naverConn ? (
              <>
                <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="font-bold text-slate-900 text-sm truncate">
                        네이버 계정: {naverConn.accountDisplay || '연결됨'}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      비밀번호 암호화 보관
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span>
                      기본 쓰기:{' '}
                      <b className="text-slate-800">
                        {naverConn.calendars.find((c) => c.isDefaultWrite)?.displayName ||
                          naverConn.calendars.find((c) => c.syncRole !== 'ignore')?.displayName ||
                          '가져오기 전용'}
                      </b>
                    </span>
                    <span>
                      마지막 확인: <b>{formatRelativeOrKst(naverConn.lastPullAt)}</b>
                    </span>
                    <span
                      className={
                        naverConn.errorCount > 0 || naverConn.pendingOutboxCount > 0
                          ? 'font-bold text-amber-700'
                          : 'text-slate-500'
                      }
                    >
                      대기 {naverConn.pendingOutboxCount} · 실패 {naverConn.errorCount}
                    </span>
                  </div>
                </div>

                {naverConn.status === 'needs_reauth' && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="text-xs text-rose-900 leading-relaxed">
                        <p className="font-bold text-sm">네이버 애플리케이션 비밀번호 재설정이 필요합니다 (401)</p>
                        <p className="mt-1">
                          비밀번호가 만료·삭제되었거나 2단계 인증 상태가 변경되었습니다. 기존 캘린더 매핑과 대기 일정은 그대로 보존됩니다.
                        </p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => setIsNaverResetOpen(true)}
                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
                    >
                      <KeyRound className="w-4 h-4 mr-1.5" />
                      앱 비밀번호 재설정
                    </Button>
                  </div>
                )}

                {naverConn.status === 'paused' && naverConn.lastError && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                    <b>동기화 일시중지:</b> {naverConn.lastError}
                  </div>
                )}

                <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                  {naverConn.status !== 'needs_reauth' && (
                    <Button
                      onClick={handleSyncNaverNow}
                      disabled={isSyncingNaver}
                      size="sm"
                      className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold shadow-sm"
                    >
                      <RefreshCw className={`w-4 h-4 mr-1.5 ${isSyncingNaver ? 'animate-spin' : ''}`} />
                      {isSyncingNaver ? '동기화 중...' : '지금 동기화'}
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenAdvanced('naver_caldav')}
                    className="border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                  >
                    <Settings2 className="w-4 h-4 mr-1.5" />
                    고급 설정
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsNaverResetOpen(true)}
                    className="border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                  >
                    <KeyRound className="w-3.5 h-3.5 mr-1.5" />
                    비밀번호 변경
                  </Button>

                  <Popover>
                    <PopoverTrigger
                      render={
                        <Button
                          variant="outline"
                          size="sm"
                          className="ml-auto border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 font-semibold"
                        />
                      }
                    >
                      <Unlink className="w-3.5 h-3.5 mr-1.5" />
                      연결 해제
                      <ChevronDown className="w-3.5 h-3.5 ml-1" />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-64 p-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'naver_caldav', deleteRemote: false })
                        }
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
                      >
                        <div className="text-xs font-bold text-slate-900">
                          원격 일정 유지하고 해제 (권장)
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          네이버 캘린더 일정은 그대로 두고 Calentask 연동만 중단합니다.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDisconnectModal({ provider: 'naver_caldav', deleteRemote: true })
                        }
                        className="w-full text-left px-3 py-2 rounded-lg hover:bg-rose-50 transition-colors mt-1"
                      >
                        <div className="text-xs font-bold text-rose-700">
                          네이버에 보낸 일정도 함께 삭제
                        </div>
                        <div className="text-[11px] text-rose-600/90 mt-0.5">
                          Calentask가 네이버로 내보낸 일정 사본을 정리하며 해제합니다.
                        </div>
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col justify-between gap-4 p-4 rounded-2xl bg-emerald-50/50 border border-emerald-100">
                <div className="space-y-1.5">
                  <div className="text-sm font-extrabold text-emerald-950">
                    선택 사항 · 미연동
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    기존 Google 경유 위젯을 그대로 유지할 수 있으며, 네이버 직접 양방향 동기화가 필요할 때만 연결하세요.
                  </p>
                </div>
                <Button
                  onClick={() => setIsNaverWizardOpen(true)}
                  className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold w-full sm:w-auto self-start shadow-sm"
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  네이버 캘린더 연결하기
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Google 초기 동기화 방식 선택 (기존 v1 미설정 상태용) */}
      {isGoogleLinked && !isGoogleSetupComplete && !googleNeedsReauth && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl bg-white/80 backdrop-blur-xl border border-slate-200/80 p-6 shadow-sm"
        >
          <div className="mb-5">
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-blue-600" />
              Google 캘린더 동기화 방식 선택
            </h3>
            <p className="text-sm text-slate-500 mt-1">
              어떻게 동기화하시겠어요? 한 번만 설정하면 자동으로 동기화됩니다.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            <motion.div
              whileHover={{ y: -4 }}
              className="bg-white border border-blue-100 rounded-2xl p-6 hover:border-blue-300 hover:shadow-xl hover:shadow-blue-500/10 transition-all cursor-pointer flex flex-col"
              onClick={() => handleStartGoogleV1Sync('simple')}
            >
              <div className="flex items-center gap-3.5 mb-3">
                <div className="w-11 h-11 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center shrink-0 border border-blue-100">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900 text-base">간편 동기화 시작</h4>
                  <p className="text-[11px] text-blue-600 font-bold uppercase tracking-wider">One-click Setup</p>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mb-5 flex-1">
                구글 캘린더 안에 &ldquo;Calentask&rdquo; 전용 캘린더를 자동으로 만들고 일정을 복사합니다.
              </p>
              <Button className="w-full bg-blue-600 hover:bg-blue-700" disabled={isSyncingGoogle}>
                {isSyncingGoogle ? '동기화 중...' : '간편하게 시작하기'}
              </Button>
            </motion.div>

            <motion.div
              whileHover={{ y: -4 }}
              className="bg-white border border-emerald-100 rounded-2xl p-6 hover:border-emerald-300 hover:shadow-xl hover:shadow-emerald-500/10 transition-all cursor-pointer flex flex-col"
              onClick={() => handleStartGoogleV1Sync('primary')}
            >
              <div className="flex items-center gap-3.5 mb-3">
                <div className="w-11 h-11 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center shrink-0 border border-emerald-100">
                  <Globe2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-extrabold text-slate-900 text-base">기본 캘린더로 동기화</h4>
                  <p className="text-[11px] text-emerald-600 font-bold uppercase tracking-wider">외부 서비스 호환</p>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mb-5 flex-1">
                구글의 ‘기본 캘린더’에 직접 일정을 기록합니다. 외부 앱 연동 설정이 가장 적게 듭니다.
              </p>
              <Button className="w-full bg-emerald-600 hover:bg-emerald-700" disabled={isSyncingGoogle}>
                {isSyncingGoogle ? '동기화 중...' : '기본 캘린더로 시작하기'}
              </Button>
            </motion.div>

            <motion.div
              whileHover={{ y: -4 }}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-6 hover:shadow-xl hover:shadow-indigo-500/20 transition-all cursor-pointer flex flex-col"
              onClick={() => handleOpenAdvanced('google')}
            >
              <div className="flex items-center gap-3.5 mb-3">
                <div className="w-11 h-11 bg-slate-800 text-indigo-400 rounded-2xl flex items-center justify-center shrink-0 border border-slate-700">
                  <Settings2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-extrabold text-white text-base">전문가 고급 설정</h4>
                  <p className="text-[11px] text-indigo-400 font-bold uppercase tracking-wider">Advanced Control</p>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-slate-400 mb-5 flex-1">
                동기화 방향, 충돌 해결 전략, 다중 캘린더 라우팅을 세밀하게 제어합니다.
              </p>
              <Button variant="outline" className="w-full border-slate-700 text-white bg-slate-800/60 hover:bg-slate-800">
                설정 열기
              </Button>
            </motion.div>
          </div>
        </motion.div>
      )}

      {/* 4. 네이버 캘린더 위젯 가이드 섹션 */}
      <div className="pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
          <h3 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
            <Monitor className="w-6 h-6 text-slate-400" />
            네이버 캘린더 위젯 설정
          </h3>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
            {effectiveSyncMode === 'naver_direct'
              ? 'Naver 직접 동기화 가이드'
              : effectiveSyncMode === 'both'
                ? 'Google + Naver 병행 가이드'
                : 'Google 경유 위젯 가이드'}
          </span>
        </div>
        <p className="text-sm text-slate-500 font-medium mb-6 px-1">
          {effectiveSyncMode === 'naver_direct'
            ? 'Calentask와 직접 연동된 네이버 캘린더를 모든 디바이스 위젯에서 확인하세요.'
            : '네이버 캘린더 위젯을 통해 모든 디바이스 홈 화면에서 일정을 확인하세요.'}
        </p>

        <div className="grid md:grid-cols-3 gap-6">
          <motion.div
            whileHover={{ y: -5 }}
            className="group bg-white/70 backdrop-blur-xl border border-white/80 rounded-3xl overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_40px_rgb(0,0,0,0.08)] hover:border-slate-300 transition-all cursor-pointer flex flex-col"
            onClick={() => handleOpenGuide('desktop')}
          >
            <div className="h-44 bg-gradient-to-br from-slate-100 to-slate-50 flex items-center justify-center border-b border-white/50 relative overflow-hidden">
              <Monitor className="w-16 h-16 text-slate-300 absolute group-hover:scale-110 transition-transform duration-500" />
              <span className="text-slate-600 font-bold z-10 text-sm bg-white/70 backdrop-blur-md px-4 py-2 rounded-full shadow-sm">
                macOS · Windows
              </span>
            </div>
            <div className="p-6 flex-1 flex flex-col bg-white/40">
              <h4 className="font-extrabold text-lg mb-2 text-slate-800">데스크톱 연동</h4>
              <p className="text-sm text-slate-500 flex-1 leading-relaxed font-medium">
                브라우저에서 네이버 캘린더를 앱으로 설치하여 macOS와 Windows 바탕화면에서 일정을 관리하세요.
              </p>
              <div className="mt-5 flex items-center justify-between text-sm font-bold text-slate-600 group-hover:text-slate-900">
                연동 가이드 보기
                <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center group-hover:translate-x-1 transition-transform">
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div
            whileHover={{ y: -5 }}
            className="group bg-white/70 backdrop-blur-xl border border-white/80 rounded-3xl overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_40px_rgb(59,130,246,0.15)] hover:border-blue-300 transition-all cursor-pointer flex flex-col"
            onClick={() => handleOpenGuide('ios')}
          >
            <div className="h-44 bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center border-b border-white/50 relative overflow-hidden">
              <Smartphone className="w-16 h-16 text-blue-200 absolute group-hover:scale-110 transition-transform duration-500" />
              <span className="text-blue-600 font-bold z-10 text-sm bg-white/70 backdrop-blur-md px-4 py-2 rounded-full shadow-sm">
                iPhone · iPad
              </span>
            </div>
            <div className="p-6 flex-1 flex flex-col bg-white/40">
              <h4 className="font-extrabold text-lg mb-2 text-slate-800">iOS 연동</h4>
              <p className="text-sm text-slate-500 flex-1 leading-relaxed font-medium">
                아이폰 홈 화면에 네이버 캘린더 위젯을 추가하여 깔끔한 달력 위젯으로 일정을 확인하세요.
              </p>
              <div className="mt-5 flex items-center justify-between text-sm font-bold text-blue-600 group-hover:text-blue-700">
                연동 가이드 보기
                <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center group-hover:translate-x-1 transition-transform">
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div
            whileHover={{ y: -5 }}
            className="group bg-white/70 backdrop-blur-xl border border-white/80 rounded-3xl overflow-hidden shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:shadow-[0_20px_40px_rgb(16,185,129,0.15)] hover:border-emerald-300 transition-all cursor-pointer flex flex-col"
            onClick={() => handleOpenGuide('android')}
          >
            <div className="h-44 bg-gradient-to-br from-emerald-50 to-teal-50 flex items-center justify-center border-b border-white/50 relative overflow-hidden">
              <Smartphone className="w-16 h-16 text-emerald-200 absolute group-hover:scale-110 transition-transform duration-500" />
              <span className="text-emerald-600 font-bold z-10 text-sm bg-white/70 backdrop-blur-md px-4 py-2 rounded-full shadow-sm">
                Galaxy · Android
              </span>
            </div>
            <div className="p-6 flex-1 flex flex-col bg-white/40">
              <h4 className="font-extrabold text-lg mb-2 text-slate-800">Android 연동</h4>
              <p className="text-sm text-slate-500 flex-1 leading-relaxed font-medium">
                안드로이드 홈 화면에 네이버 캘린더 위젯을 배치하고 스타일과 투명도를 자유롭게 조절하세요.
              </p>
              <div className="mt-5 flex items-center justify-between text-sm font-bold text-emerald-600 group-hover:text-emerald-700">
                연동 가이드 보기
                <div className="w-8 h-8 rounded-full bg-emerald-50 flex items-center justify-center group-hover:translate-x-1 transition-transform">
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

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
        onStartSync={() => {
          setIsAdvancedModalOpen(false)
          if (advancedInitialProvider === 'naver_caldav') {
            handleSyncNaverNow()
          } else {
            handleSyncGoogleNow()
          }
        }}
        calendarList={calendarList}
        categories={categories}
        initialProvider={advancedInitialProvider}
        onRequestConnect={(provider) => {
          setIsAdvancedModalOpen(false)
          if (provider === 'naver_caldav') {
            if (naverAvailable) setIsNaverWizardOpen(true)
          } else {
            handleLinkGoogle()
          }
        }}
      />

      {/* 연결 해제 확인 Dialog (네이티브 confirm 대체 + N18/원격 삭제 안내) */}
      <Dialog
        open={disconnectModal !== null}
        onOpenChange={(open) => {
          if (!open && !isDisconnecting) setDisconnectModal(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {disconnectModal?.provider === 'google'
                ? 'Google 캘린더 연결 해제'
                : 'Naver 캘린더 연결 해제'}
            </DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              {disconnectModal?.provider === 'google' && isGooglePrimary && (
                <span className="block mb-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 font-semibold text-xs">
                  Google 로그인은 유지되며 캘린더 동기화만 중단됩니다.
                </span>
              )}
              {disconnectModal?.deleteRemote
                ? `Calentask가 ${
                    disconnectModal.provider === 'google' ? 'Google' : 'Naver'
                  } 캘린더로 보냈던 일정 사본도 원격에서 함께 삭제한 뒤 연동을 해제합니다. Calentask 내부 일정은 유지됩니다.`
                : `${
                    disconnectModal?.provider === 'google' ? 'Google' : 'Naver'
                  } 캘린더 동기화만 중단합니다. 양쪽에 남아 있는 기존 일정은 삭제되지 않습니다.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isDisconnecting}
              onClick={() => setDisconnectModal(null)}
            >
              취소
            </Button>
            <Button
              type="button"
              disabled={isDisconnecting}
              onClick={handleConfirmDisconnect}
              className={
                disconnectModal?.deleteRemote
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }
            >
              {isDisconnecting
                ? '해제 처리 중...'
                : disconnectModal?.deleteRemote
                  ? '원격 일정 포함 해제'
                  : '연결 해제'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 양방향 삼각 루프 차단 게이트 모달 (경로 A / B 공통) */}
      <Dialog
        open={isMirrorGateOpen}
        onOpenChange={(open) => {
          if (!open && !isConfirmingMirrorGate) handleSnoozeMirrorGate()
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              중복 방지 확인 (네이버 앱 Google 구독 해제)
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm leading-relaxed pt-1">
              이제 Calentask가 Google과 Naver 양쪽에 직접 일정을 동기화합니다.
              네이버 캘린더 앱에 기존 Google 계정이 함께 구독되어 있으면 네이버에서 같은 일정이 2개씩 보일 수 있습니다.
            </DialogDescription>
          </DialogHeader>

          <NaverDisableMirrorGuideTabs />

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer mt-1">
            <Checkbox
              checked={mirrorGateChecked}
              onCheckedChange={(v) => setMirrorGateChecked(Boolean(v))}
              className="mt-0.5"
            />
            <span className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">
              네이버 캘린더에서 Google 구독을 해제했거나 원래 연결하지 않았습니다
            </span>
          </label>

          <DialogFooter className="gap-2 sm:gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isConfirmingMirrorGate}
              onClick={handleSnoozeMirrorGate}
            >
              나중에 확인
            </Button>
            <Button
              type="button"
              disabled={!mirrorGateChecked || isConfirmingMirrorGate}
              onClick={handleConfirmMirrorGate}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              {isConfirmingMirrorGate ? '저장 중...' : '확인 완료'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* [네이버에 일정이 두 개씩 보이나요?] 중복 복구 시트 */}
      <Dialog open={isDuplicateSheetOpen} onOpenChange={setIsDuplicateSheetOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>네이버에 일정이 두 개씩 보이나요?</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm pt-1">
              원인은 크게 ① 네이버 앱의 Google 구독 중복 표시와 ② 실제 원격 사본 중복 두 가지입니다. 순서대로 확인해 보세요.
            </DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="display" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="display">1. 표시 중복 (가장 흔함)</TabsTrigger>
              <TabsTrigger value="data">2. 실제 사본 정리</TabsTrigger>
            </TabsList>

            <TabsContent value="display" className="mt-3 space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Google과 Naver를 함께 연결했거나 예전에 네이버 앱에 Google 계정을 추가한 적이 있다면, 데이터 삭제 없이 아래 안내대로 Google 구독만 해제하면 즉시 1개씩만 보입니다.
              </p>
              <NaverDisableMirrorGuideTabs />
              {hubState?.mirrorGatePending && (
                <Button
                  size="sm"
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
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
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 leading-relaxed space-y-1.5">
                <p className="font-bold">Google 중복 사본 정리</p>
                <p>
                  구글 캘린더에 동일한 Calentask 일정 사본이 여러 개 남아 있을 때 한 번에 20건 상한으로 안전하게 정리하고 링크를 복구합니다.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={isReconcilingGoogle || !isGoogleLinked}
                onClick={handleReconcileGoogleDuplicates}
                className="w-full border-amber-300 text-amber-900 hover:bg-amber-50 font-bold"
              >
                {isReconcilingGoogle ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> 정리 중...
                  </>
                ) : (
                  'Google 중복 사본 정리 실행'
                )}
              </Button>
              {reconcileResultText && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 font-semibold">
                  {reconcileResultText}
                </div>
              )}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 leading-relaxed">
                <p className="font-bold text-slate-800 mb-1">Naver / 교차 중복 안내</p>
                <p>
                  Naver CalDAV는 시드 시 X-CALENTASK-ID와 지문(제목·시작·종료)으로 기존 사본을 먼저 매칭합니다.
                  초기 중복으로 충돌 표시된 항목은 <b className="text-slate-800">고급 설정 → 히스토리 관리</b>에서 링크 상태를 확인하거나 일괄 재연결할 수 있습니다.
                </p>
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDuplicateSheetOpen(false)}>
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
              (isGoogleLinked && !googleNeedsReauth && isGoogleSetupComplete)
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
    </div>
  )
}

export const CalendarIntegrationsHub = GoogleSyncTab

// ───────────────────────────────────────────────────────────────────────────
// Naver 5단계 연결 마법사 Dialog (PRD §8.3)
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
    typeof navigator === 'undefined' ? true : navigator.onLine
  )

  const [calendars, setCalendars] = useState<DiscoveredNaverCalendar[]>([])
  const [maskedAccount, setMaskedAccount] = useState('')
  const [localPreview, setLocalPreview] = useState<LocalPreviewCounts | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)

  // Step 3 & 4 selections (재검증 실패 시에도 유지됨)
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
    [appPasswordInput]
  )

  const writableCalendars = useMemo(
    () => calendars.filter((c) => c.isWritable),
    [calendars]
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
          message: data.error || 'Calentask 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.',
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
          // Step 3·4 선택값을 보존한 채 Step 2로 복귀해 비밀번호 재입력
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

      // 클라이언트 메모리 내 평문 비밀번호 즉시 제거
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
          <DialogTitle className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-lg bg-emerald-100 text-[#03C75A] font-black text-xs flex items-center justify-center">
                N
              </span>
              네이버 캘린더 직접 연결
            </span>
            <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
              {step} / 5 단계
            </span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            네이버 2단계 인증 애플리케이션 비밀번호를 사용해 CalDAV로 직접 연결합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto py-2 space-y-4">
          {/* Step 1: 3단계 발급 안내 */}
          {step === 1 && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <h4 className="font-extrabold text-sm text-emerald-950">
                  네이버 애플리케이션 비밀번호 발급 방법 (약 1분)
                </h4>
                <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div>
                      <b className="text-slate-900">네이버 보안설정 열기</b>
                      <p className="text-xs text-slate-600 mt-0.5">
                        네이버 로그인 → 내 정보(프로필) → <b>보안설정</b>으로 이동합니다.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div>
                      <b className="text-slate-900">2단계 인증 사용 확인</b>
                      <p className="text-xs text-slate-600 mt-0.5">
                        애플리케이션 비밀번호는 <b>2단계 인증이 켜져 있어야</b> 발급할 수 있습니다.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <div>
                      <b className="text-slate-900">애플리케이션 비밀번호 생성</b>
                      <p className="text-xs text-slate-600 mt-0.5">
                        종류는 &lsquo;기타&rsquo; 또는 Calentask용으로 선택하고, 생성된 12자리 비밀번호를 복사하세요.
                      </p>
                    </div>
                  </li>
                </ol>
                <a
                  href="https://nid.naver.com/user2/help/myInfo?menu=security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 underline"
                >
                  네이버 보안설정 바로가기 ↗
                </a>
              </div>
              <p className="text-[11px] text-slate-500 px-1">
                입력하신 앱 비밀번호는 서버에서 AES-256-GCM으로 암호화해 저장하며, CalDAV 캘린더 동기화 외 용도로는 사용하지 않습니다.
              </p>
            </div>
          )}

          {/* Step 2: 입력 및 연결 테스트 */}
          {step === 2 && (
            <div className="space-y-4">
              {!isOnline && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 flex items-center gap-2 font-semibold">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  인터넷 연결이 끊어져 있습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">네이버 아이디</label>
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
                  <p className="text-[11px] text-amber-700 font-medium">
                    @naver.com 없이 아이디({idValidation.cleaned})만 입력합니다. 자동으로 제거됩니다.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">애플리케이션 비밀번호</label>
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
                <p className="text-[11px] text-slate-500">
                  공백이나 하이픈(-)이 있어도 자동으로 정리되며, 일반 네이버 로그인 비밀번호가 아닙니다.
                </p>
              </div>

              {testError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1.5">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    {testError.code === 'RATE_LIMITED' && cooldownSeconds > 0
                      ? `연결 테스트 요청이 너무 많습니다. ${formatCountdown(cooldownSeconds)} 후 다시 시도해 주세요.`
                      : testError.message}
                  </div>
                  {testError.code === 'FORBIDDEN' && (
                    <a
                      href="https://nid.naver.com/user2/help/myInfo?menu=security"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block underline font-bold text-rose-800"
                    >
                      네이버 2단계 인증 · 보안설정 확인하기 ↗
                    </a>
                  )}
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowInlineGuide((v) => !v)}
                  className="text-xs font-semibold text-emerald-700 hover:underline flex items-center gap-1"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  앱 비밀번호 발급 방법이 헷갈리나요? {showInlineGuide ? '닫기' : '보기'}
                </button>
                {showInlineGuide && (
                  <div className="mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
                    <p>1. 네이버 보안설정 → 2단계 인증 활성화 확인</p>
                    <p>2. &lsquo;애플리케이션 비밀번호 관리&rsquo;에서 종류 선택 후 12자리 생성</p>
                    <p>3. 방금 발급된 비밀번호를 복사해 위 칸에 그대로 붙여넣기</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 3: VEVENT 캘린더 선택 */}
          {step === 3 && (
            <div className="space-y-4">
              {calendars.length === 0 ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center space-y-3">
                  <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
                  <p className="text-sm font-bold text-amber-950">
                    연동할 수 있는 네이버 일정 캘린더를 찾지 못했습니다.
                  </p>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    네이버 캘린더(calendar.naver.com)에 한 번 접속해 기본 캘린더를 만든 뒤 [다시 불러오기]를 눌러 주세요.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isTesting}
                    onClick={() => runDiscoveryTest(false)}
                    className="border-amber-300 text-amber-900"
                  >
                    <RefreshCw className={`w-4 h-4 mr-1.5 ${isTesting ? 'animate-spin' : ''}`} />
                    다시 불러오기
                  </Button>
                </div>
              ) : (
                <>
                  {writableCalendars.length === 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 font-semibold">
                      쓰기 가능한 캘린더가 없어 &lsquo;가져오기 전용(IMPORT_ONLY)&rsquo;으로 연결됩니다.
                    </div>
                  )}

                  <div className="text-xs text-slate-600">
                    <b>{maskedAccount}</b> 계정에서 찾은 캘린더입니다. 동기화할 캘린더와 기본 쓰기 캘린더를 고르세요.
                  </div>

                  <div className="space-y-2.5">
                    {calendars.map((cal) => {
                      const role = syncRoles[cal.remoteKey] || 'ignore'
                      const included = role !== 'ignore'
                      const isDefault = defaultWriteKey === cal.remoteKey
                      return (
                        <div
                          key={cal.remoteKey}
                          className={`rounded-2xl border p-3.5 space-y-2 transition-colors ${
                            included
                              ? 'border-emerald-300 bg-emerald-50/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-3 h-3 rounded-full shrink-0 border border-black/10"
                                style={{ backgroundColor: cal.color || '#03C75A' }}
                              />
                              <span className="font-bold text-sm text-slate-900 truncate">
                                {cal.displayName}
                              </span>
                              {cal.isPrimary && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                  기본
                                </span>
                              )}
                              {!cal.isWritable && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 inline-flex items-center gap-0.5">
                                  <Lock className="w-2.5 h-2.5" /> 읽기 전용
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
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
                                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg border transition-colors ${
                                  !cal.isWritable
                                    ? 'opacity-40 cursor-not-allowed border-slate-200 text-slate-400'
                                    : isDefault
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                                }`}
                              >
                                <Radio className="w-3 h-3" />
                                기본 쓰기
                              </button>
                            </div>
                          </div>

                          {cal.mirrorSuspect && (
                            <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800">
                              ⚠️ 외부(Google 등) 구독 캘린더로 보입니다. 중복 방지를 위해 기본값은 제외(해제)입니다.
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

          {/* Step 4: 초기 정합 범위 (N6) */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                <div className="text-xs font-bold text-slate-800">초기 동기화 대상 요약</div>
                {previewFailed || !localPreview ? (
                  <div className="text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      일정 건수 미리보기를 불러오지 못했습니다. 동기화는 바로 시작할 수 있습니다.
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isTesting}
                      onClick={() => runDiscoveryTest(true)}
                      className="text-xs h-7"
                    >
                      건수 다시 확인
                    </Button>
                  </div>
                ) : (
                  <div className="text-xs text-slate-700 space-y-1">
                    <p>
                      • Calentask 일정 내보내기 예상:{' '}
                      <b>
                        {exportPolicy === 'none'
                          ? '0건 (안 함)'
                          : exportPolicy === 'from_now'
                            ? `${localPreview.fromNowCount}건 (오늘 이후)`
                            : `${localPreview.allCount}건 (전체 기간)`}
                      </b>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      동일한 제목·시작·종료 시각을 가진 기존 네이버 일정은 새로 복제하지 않고 자동으로 연결만 합니다.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800">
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
                      className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                        importPolicy === val
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-800">
                  Calentask → 네이버 초기 내보내기 범위
                </label>
                {writableCalendars.length === 0 ? (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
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
                        className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                          exportPolicy === val
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 5: 최종 확인 */}
          {step === 5 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5 text-xs sm:text-sm text-slate-700">
                <div className="font-extrabold text-emerald-950 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600" />
                  연결 준비가 끝났습니다
                </div>
                <p>
                  • 계정: <b>{maskedAccount}</b>
                </p>
                <p>
                  • 기본 쓰기 캘린더:{' '}
                  <b>
                    {calendars.find((c) => c.remoteKey === defaultWriteKey)?.displayName ||
                      '가져오기 전용'}
                  </b>
                </p>
                <p>
                  • 가져오기 캘린더:{' '}
                  <b>
                    {Object.values(syncRoles).filter((r) => r !== 'ignore').length}개 선택됨
                  </b>
                </p>
                <p>
                  • 초기 정합: 가져오기{' '}
                  <b>{importPolicy === 'from_now' ? '오늘 이후' : importPolicy === 'window' ? '전체 창' : '안 함'}</b>{' '}
                  / 내보내기{' '}
                  <b>
                    {writableCalendars.length === 0 || exportPolicy === 'none'
                      ? '안 함'
                      : exportPolicy === 'from_now'
                        ? '오늘 이후'
                        : '전체 창'}
                  </b>
                </p>
              </div>
              {isGoogleActive && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed">
                  Google 캘린더와 함께 연결되므로, 첫 동기화가 끝나면 <b>네이버 앱 내 Google 구독 해제 확인</b> 창이 자동으로 열립니다.
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2 pt-2 border-t border-slate-100">
          {step > 1 && (
            <Button
              type="button"
              variant="outline"
              disabled={isTesting || isSubmitting}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4 | 5) : 1))}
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
          >
            취소
          </Button>

          {step === 1 && (
            <Button
              type="button"
              onClick={() => setStep(2)}
              className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold"
            >
              다음: 아이디 입력
            </Button>
          )}

          {step === 2 && (
            <Button
              type="button"
              disabled={isTesting || cooldownSeconds > 0 || !isOnline}
              onClick={() => runDiscoveryTest(false)}
              className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold"
            >
              {isTesting ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" /> 연결 확인 중...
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
              className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold"
            >
              다음: 동기화 범위
            </Button>
          )}

          {step === 4 && (
            <Button
              type="button"
              onClick={() => setStep(5)}
              className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold"
            >
              다음: 최종 확인
            </Button>
          )}

          {step === 5 && (
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={handleSaveConnection}
              className="bg-[#03C75A] hover:bg-[#02b350] text-white font-bold"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 mr-1.5 animate-spin" /> 저장 및 시작 중...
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
// Naver 경량 앱 비밀번호 재설정 모달 (PRD §8.3, D3 계정 전환 확인 포함)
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
            <KeyRound className="w-5 h-5 text-emerald-600" />
            네이버 앱 비밀번호 재설정
          </DialogTitle>
          <DialogDescription className="text-xs pt-1">
            현재 연결된 계정: <b>{maskedAccount}</b>
          </DialogDescription>
        </DialogHeader>

        {accountSwitchConfirm ? (
          <div className="space-y-3 py-2">
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs sm:text-sm text-amber-950 space-y-2 leading-relaxed">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                네이버 계정이 변경됩니다 ({accountSwitchConfirm.currentAccount || maskedAccount} →{' '}
                {accountSwitchConfirm.nextAccount})
              </p>
              <p>
                다른 네이버 계정으로 변경하면 기존 네이버 연동 설정과 링크가 초기화되고 새로 동기화됩니다.
              </p>
            </div>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                disabled={isSubmitting}
                onClick={() => setAccountSwitchConfirm(null)}
              >
                돌아가기
              </Button>
              <Button
                disabled={isSubmitting}
                onClick={() => submitPatch(true)}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                {isSubmitting ? '초기화 및 연결 중...' : '계정 전환 확인'}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 leading-relaxed">
              기존 캘린더 선택·카테고리 매핑·대기 중인 동기화 <b>{pendingCount}건</b>은 모두 보존되며, 앱 비밀번호만 안전하게 교체됩니다.
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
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
              <label className="text-xs font-bold text-slate-700">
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
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 font-semibold">
                {errorMsg}
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => {
                  setNewPassword('')
                  onClose()
                }}
              >
                취소
              </Button>
              <Button
                type="button"
                disabled={isSubmitting}
                onClick={() => submitPatch(false)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                {isSubmitting ? '검증 및 저장 중...' : '검증 및 저장'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
