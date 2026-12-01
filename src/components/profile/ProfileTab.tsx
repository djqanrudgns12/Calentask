/* eslint-disable react-hooks/set-state-in-effect */
'use client'

import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useUserProfile, useUpdateProfile, useUpdatePassword, useSyncConnections } from '@/hooks/useCalendarQueries'
import { verifyCurrentPassword } from '@/app/actions/profile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { SurfacePanel, SurfaceWell, PanelHeader, HairlineRow, ConfirmAlertDialog, MacIcon, UiIcon } from '@/components/system'
import { Loader2, Monitor, Smartphone, Tablet } from 'lucide-react'
import { useUserSessions, useDeleteSession, useSignOutOtherDevices, useSecurityPinStatus, useVerifyPin, useUpdateSecurityPin } from '@/hooks/useSecurityQueries'
import { parseUserAgent } from '@/lib/uaParser'
import { getLocationFromIP } from '@/lib/ipLocation'
import { createClient } from '@/lib/supabase/client'
import { formatDistanceToNow } from 'date-fns'
import { ko } from 'date-fns/locale'
import { signOutAllDevices } from '@/app/actions/sessions'
import { useInstallAction } from '@/components/pwa/useInstallAction'
import { toast } from 'sonner'
import { APP_ICON_URL } from '@/lib/appVersion'

export function ProfileTab({ onNavigateIntegrations }: { onNavigateIntegrations?: () => void } = {}) {
  const { data: profile } = useUserProfile()
  const { data: hubState } = useSyncConnections(true)
  const { mutate: updateProfile, isPending: isUpdatingProfile } = useUpdateProfile()
  const { mutateAsync: updatePassword, isPending: isUpdatingPassword } = useUpdatePassword()

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [authUser, setAuthUser] = useState<any>(null)
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false)

  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => setAuthUser(data.user))
  }, [])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const googleIdentity = authUser?.identities?.find((i: any) => i.provider === 'google')
  const isGooglePrimary = authUser?.app_metadata?.provider === 'google'
  const isGoogleLinked = isGooglePrimary || !!googleIdentity || profile?.is_google_linked

  const displayGoogleName =
    profile?.google_name ||
    googleIdentity?.identity_data?.full_name ||
    googleIdentity?.identity_data?.name ||
    'Google 연동 사용자'
  const displayGoogleEmail = profile?.google_email || googleIdentity?.identity_data?.email
  const displayGoogleAvatar =
    profile?.google_avatar_url ||
    googleIdentity?.identity_data?.avatar_url ||
    googleIdentity?.identity_data?.picture ||
    APP_ICON_URL

  let linkedDate = ''
  if (googleIdentity?.created_at) {
    const d = new Date(googleIdentity.created_at)
    linkedDate = `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, '0')}. ${String(d.getDate()).padStart(2, '0')}.`
  }

  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [recoveryEmail, setRecoveryEmail] = useState('')

  const [passwordStep, setPasswordStep] = useState<'idle' | 'verify' | 'change'>('idle')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [isVerifying, setIsVerifying] = useState(false)

  const { data: secPinStatus } = useSecurityPinStatus()
  const verifyPinMutation = useVerifyPin()
  const { mutateAsync: updateSecPin, isPending: isUpdatingSecPin } = useUpdateSecurityPin()

  const [secPasswordStep, setSecPasswordStep] = useState<'idle' | 'verify' | 'change'>('idle')
  const [currentSecPassword, setCurrentSecPassword] = useState('')
  const [newSecPassword, setNewSecPassword] = useState('')
  const [confirmSecPassword, setConfirmSecPassword] = useState('')
  const [secPasswordError, setSecPasswordError] = useState('')
  const [isVerifyingSec, setIsVerifyingSec] = useState(false)

  async function hashText(text: string) {
    const encoder = new TextEncoder()
    const data = encoder.encode(text)
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
  }

  const { onInstallClick, GuideModals, isStandalone } = useInstallAction()

  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)

  const searchParams = useSearchParams()
  const router = useRouter()

  useEffect(() => {
    if (searchParams?.get('error') === 'identity_already_linked') {
      toast.error(
        '이 구글 계정은 이미 다른 사용자(혹은 과거 가입 계정)에게 연동되어 있습니다. 기존 구글 로그인 계정을 탈퇴하시거나 다른 구글 계정을 연동해 주세요.',
        { duration: 8000 },
      )
      const params = new URLSearchParams(searchParams.toString())
      params.delete('error')
      router.replace(`/?${params.toString()}`, { scroll: false })
    }
  }, [searchParams, router])

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== profile?.username && deleteConfirmText !== '탈퇴합니다') {
      toast.error('확인 문구가 올바르지 않습니다.')
      return
    }

    setIsDeletingAccount(true)
    try {
      const res = await fetch('/api/auth/delete-account', { method: 'POST' })
      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || '회원 탈퇴에 실패했습니다.')
      }

      toast.success('회원 탈퇴가 완료되었습니다. 이용해 주셔서 감사합니다.')
      const supabase = createClient()
      await supabase.auth.signOut()
      window.location.href = '/login'
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : '회원 탈퇴에 실패했습니다.')
      setIsDeletingAccount(false)
    }
  }

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '')
      setUsername(profile.username || '')
      setRecoveryEmail(profile.recovery_email || '')
    }
  }, [profile])

  const handleSaveProfile = () => {
    updateProfile({
      full_name: fullName,
      recovery_email: recoveryEmail,
    })
  }

  const resetPasswordState = () => {
    setPasswordStep('idle')
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordError('')
  }

  const handleVerifyPassword = async () => {
    if (!currentPassword) {
      setPasswordError('현재 비밀번호를 입력해주세요.')
      return
    }
    setIsVerifying(true)
    setPasswordError('')
    try {
      const result = await verifyCurrentPassword(currentPassword)
      if (result.success) {
        setPasswordStep('change')
        setCurrentPassword('')
      } else {
        setPasswordError(result.error || '현재 비밀번호가 올바르지 않습니다.')
      }
    } catch {
      setPasswordError('비밀번호 확인 중 오류가 발생했습니다.')
    } finally {
      setIsVerifying(false)
    }
  }

  const handleSavePassword = async () => {
    if (!newPassword || newPassword !== confirmPassword) {
      setPasswordError('비밀번호가 일치하지 않거나 입력되지 않았습니다.')
      return
    }
    setPasswordError('')
    try {
      await updatePassword(newPassword)
      toast.success('비밀번호가 성공적으로 변경되었습니다.')
      resetPasswordState()
    } catch (err) {
      console.error(err)
      setPasswordError('비밀번호 변경에 실패했습니다.')
    }
  }

  const resetSecPasswordState = () => {
    setSecPasswordStep('idle')
    setCurrentSecPassword('')
    setNewSecPassword('')
    setConfirmSecPassword('')
    setSecPasswordError('')
  }

  const handleVerifySecPassword = async () => {
    if (!currentSecPassword || currentSecPassword.length !== 4) {
      setSecPasswordError('현재 2차 비밀번호 4자리를 입력해주세요.')
      return
    }
    setIsVerifyingSec(true)
    setSecPasswordError('')
    try {
      const hashedPin = await hashText(currentSecPassword)
      const result = await verifyPinMutation.mutateAsync(hashedPin)
      if (result.success) {
        setSecPasswordStep('change')
        setCurrentSecPassword('')
      } else {
        setSecPasswordError('현재 2차 비밀번호가 올바르지 않습니다.')
      }
    } catch {
      setSecPasswordError('2차 비밀번호 확인 중 오류가 발생했습니다.')
    } finally {
      setIsVerifyingSec(false)
    }
  }

  const handleSaveSecPassword = async () => {
    if (!newSecPassword || newSecPassword.length !== 4 || newSecPassword !== confirmSecPassword) {
      setSecPasswordError('새로운 2차 비밀번호(4자리 숫자)가 일치하지 않거나 입력되지 않았습니다.')
      return
    }
    setSecPasswordError('')
    try {
      const hashedPin = await hashText(newSecPassword)
      const result = await updateSecPin(hashedPin)
      if (result.success) {
        toast.success('2차 비밀번호가 성공적으로 변경되었습니다.')
        resetSecPasswordState()
      } else {
        setSecPasswordError(result.error || '2차 비밀번호 변경에 실패했습니다.')
      }
    } catch (err) {
      console.error(err)
      setSecPasswordError('2차 비밀번호 변경에 실패했습니다.')
    }
  }

  const handleLinkGoogleIdentity = async () => {
    if (isLinkingGoogle) return
    setIsLinkingGoogle(true)
    try {
      const supabase = createClient()
      const { data, error } = await supabase.auth.linkIdentity({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/`,
          scopes:
            'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
          queryParams: {
            access_type: 'offline',
            prompt: 'consent',
          },
        },
      })

      if (error) {
        toast.error('구글 계정 연결 요청 중 오류가 발생했습니다: ' + error.message)
        setIsLinkingGoogle(false)
        return
      }

      if (data?.url) {
        window.location.href = data.url
      } else {
        setIsLinkingGoogle(false)
      }
    } catch {
      toast.error('구글 계정 연결 중 오류가 발생했습니다.')
      setIsLinkingGoogle(false)
    }
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        {/* PWA 설치 배너 */}
        {!isStandalone && (
          <SurfacePanel className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[var(--ct-accent-soft)] border-[var(--ct-accent-border)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-canvas)] border border-[var(--ct-border-hairline)] text-[var(--ct-accent)] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                  앱으로 쾌적하게 사용하기
                </p>
                <p className="text-[12.5px] text-[var(--ct-text-secondary)] truncate">
                  홈 화면에 추가하여 독립 창으로 빠르게 실행하세요.
                </p>
              </div>
            </div>
            <Button variant="accent" size="sm" onClick={onInstallClick} className="w-full sm:w-auto">
              <UiIcon name="download" size={14} className="mr-1.5" />
              홈 화면에 앱 설치
            </Button>
          </SurfacePanel>
        )}

        {/* 기본 정보 */}
        <SurfacePanel>
          <PanelHeader icon="user" title="기본 정보" />
          <div className="p-4 space-y-4">
            <div className="grid sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="fullName">이름</Label>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="이름을 입력하세요"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="username">아이디</Label>
                <Input id="username" value={username} disabled />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="recoveryEmail">복구 이메일</Label>
                <Input
                  id="recoveryEmail"
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  placeholder="비밀번호 복구용 이메일을 입력하세요"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={handleSaveProfile} disabled={isUpdatingProfile} size="sm">
                {isUpdatingProfile && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {isUpdatingProfile ? '저장 중…' : '변경사항 저장'}
              </Button>
            </div>
          </div>
        </SurfacePanel>

        {/* 외부 캘린더 연동 & Google 로그인 신원 */}
        <SurfacePanel>
          <PanelHeader
            icon="sync"
            title="외부 캘린더 · 로그인 연결"
            actions={
              onNavigateIntegrations ? (
                <Button variant="outline" size="xs" onClick={onNavigateIntegrations}>
                  연동 센터 열기
                </Button>
              ) : undefined
            }
          />
          <div className="p-4 space-y-3">
            <SurfaceWell className="p-3.5 space-y-2.5">
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-[var(--ct-text-primary)]">
                  Google · Naver 캘린더 동기화 상태
                </p>
                <p className="text-[12px] text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                  캘린더 연결·해제, 앱 비밀번호 재설정, 양방향 동기화 설정은 외부 연동 탭에서 관리합니다.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(() => {
                  const gConn = hubState?.connections.find((c) => c.provider === 'google')
                  const gActive =
                    (gConn && gConn.status === 'active') ||
                    (Boolean(hubState?.legacyGoogle.isLinked || profile?.is_google_linked) &&
                      Boolean(hubState?.legacyGoogle.hasToken ?? profile?.hasGoogleToken))
                  const gReauth =
                    gConn?.status === 'needs_reauth' ||
                    (Boolean(hubState?.legacyGoogle.isLinked || profile?.is_google_linked) && !gActive)
                  return (
                    <Badge variant={gReauth ? 'warning' : gActive ? 'success' : 'neutral'} className="gap-1.5">
                      <MacIcon kind="google" size={14} />
                      <span>Google: {gReauth ? '재인증 필요' : gActive ? '연결됨' : '미연동'}</span>
                    </Badge>
                  )
                })()}

                {(() => {
                  const nConn = hubState?.connections.find((c) => c.provider === 'naver_caldav')
                  if (!nConn) {
                    return (
                      <Badge variant="neutral" className="gap-1.5">
                        <MacIcon kind="naver" size={14} />
                        <span>Naver CalDAV: 미연동</span>
                      </Badge>
                    )
                  }
                  const statusTone =
                    nConn.status === 'needs_reauth'
                      ? 'danger'
                      : nConn.status === 'paused'
                        ? 'warning'
                        : 'success'
                  return (
                    <Badge variant={statusTone} className="gap-1.5">
                      <MacIcon kind="naver" size={14} />
                      <span>
                        Naver CalDAV:{' '}
                        {nConn.status === 'needs_reauth'
                          ? '재설정 필요'
                          : nConn.status === 'paused'
                            ? '일시중지'
                            : '연결됨'}
                      </span>
                    </Badge>
                  )
                })()}
              </div>
            </SurfaceWell>

            <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-3.5">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[13px] font-semibold text-[var(--ct-text-primary)]">
                  로그인 계정 연결 (Google 로그인)
                </span>
                <span className="text-[12px] text-[var(--ct-text-muted)] whitespace-nowrap shrink-0">로그인 신원 전용</span>
              </div>

              {isGoogleLinked ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={displayGoogleAvatar}
                      alt="Google 프로필"
                      className="w-9 h-9 rounded-full border border-[var(--ct-border-hairline)] shrink-0 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                          {displayGoogleName}
                        </p>
                        <Badge variant="accent">
                          {isGooglePrimary ? '기본 로그인' : '연결됨'}
                        </Badge>
                      </div>
                      {displayGoogleEmail && (
                        <p className="text-[12.5px] text-[var(--ct-text-muted)] truncate">
                          {displayGoogleEmail}
                        </p>
                      )}
                      {linkedDate && (
                        <p className="text-[12px] text-[var(--ct-text-muted)] ct-tnum">
                          {linkedDate} 연결됨
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-[12px] text-[var(--ct-text-muted)]">
                    캘린더 동기화를 끄더라도 Google 로그인은 유지됩니다.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-[var(--ct-text-primary)]">
                      Google 로그인 계정 연결
                    </p>
                    <p className="text-[12px] text-[var(--ct-text-muted)] mt-0.5">
                      Google 계정으로 간편 로그인할 수 있도록 연결합니다.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isLinkingGoogle}
                    onClick={handleLinkGoogleIdentity}
                    className="shrink-0"
                  >
                    {isLinkingGoogle ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <UiIcon name="globe" size={14} className="mr-1.5" />
                    )}
                    {isLinkingGoogle ? '연결 중…' : 'Google 로그인 연결하기'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </SurfacePanel>

        {/* 보안 (비밀번호 & 2차 PIN) */}
        <SurfacePanel>
          <PanelHeader
            icon="lock"
            title="보안"
            actions={
              passwordStep === 'idle' && secPasswordStep === 'idle' ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setPasswordStep('verify')
                      resetSecPasswordState()
                    }}
                  >
                    <UiIcon name="key" size={12.5} className="mr-1" />
                    비밀번호 변경
                  </Button>
                  {secPinStatus?.isSetup && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setSecPasswordStep('verify')
                        resetPasswordState()
                      }}
                    >
                      <UiIcon name="key" size={12.5} className="mr-1" />
                      2차 비밀번호 변경
                    </Button>
                  )}
                </div>
              ) : undefined
            }
          />

          <div className="p-4 space-y-3">
            {passwordStep === 'idle' && secPasswordStep === 'idle' && (
              <p className="text-[12.5px] text-[var(--ct-text-muted)]">
                계정 비밀번호와 보관함 2차 잠금 번호를 주기적으로 변경할 수 있습니다.
              </p>
            )}

            {passwordStep === 'verify' && (
              <SurfaceWell className="p-4 space-y-3">
                <p className="text-[13.5px] font-medium text-[var(--ct-text-primary)]">
                  비밀번호를 변경하려면 먼저 현재 비밀번호를 입력해주세요.
                </p>
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="currentPassword">현재 비밀번호</Label>
                  <Input
                    id="currentPassword"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value)
                      setPasswordError('')
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && handleVerifyPassword()}
                    placeholder="현재 비밀번호"
                    autoFocus
                  />
                </div>
                {passwordError && (
                  <p className="text-[12.5px] font-medium text-[var(--ct-danger)]">{passwordError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={resetPasswordState}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleVerifyPassword}
                    disabled={isVerifying || !currentPassword}
                  >
                    {isVerifying && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                    확인
                  </Button>
                </div>
              </SurfaceWell>
            )}

            {passwordStep === 'change' && (
              <SurfaceWell className="p-4 space-y-3">
                <p className="text-[13.5px] font-medium text-[var(--ct-success)]">
                  현재 비밀번호가 확인되었습니다. 새로운 비밀번호를 입력해주세요.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="newPassword">새 비밀번호</Label>
                    <Input
                      id="newPassword"
                      type="password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value)
                        setPasswordError('')
                      }}
                      placeholder="새로운 비밀번호"
                      autoFocus
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirmPassword">비밀번호 확인</Label>
                    <Input
                      id="confirmPassword"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value)
                        setPasswordError('')
                      }}
                      placeholder="새로운 비밀번호 확인"
                    />
                  </div>
                </div>
                {passwordError && (
                  <p className="text-[12.5px] font-medium text-[var(--ct-danger)]">{passwordError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={resetPasswordState}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleSavePassword}
                    disabled={isUpdatingPassword || !newPassword || newPassword !== confirmPassword}
                  >
                    {isUpdatingPassword && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                    비밀번호 업데이트
                  </Button>
                </div>
              </SurfaceWell>
            )}

            {secPasswordStep === 'verify' && (
              <SurfaceWell className="p-4 space-y-3">
                <p className="text-[13.5px] font-medium text-[var(--ct-text-primary)]">
                  2차 비밀번호를 변경하려면 현재 2차 비밀번호 4자리를 입력해주세요.
                </p>
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="currentSecPassword">현재 2차 비밀번호 (4자리)</Label>
                  <Input
                    id="currentSecPassword"
                    type="password"
                    maxLength={4}
                    value={currentSecPassword}
                    onChange={(e) => {
                      setCurrentSecPassword(e.target.value.replace(/[^0-9]/g, ''))
                      setSecPasswordError('')
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && handleVerifySecPassword()}
                    placeholder="숫자 4자리"
                    className="tracking-widest"
                    autoFocus
                  />
                </div>
                {secPasswordError && (
                  <p className="text-[12.5px] font-medium text-[var(--ct-danger)]">{secPasswordError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={resetSecPasswordState}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleVerifySecPassword}
                    disabled={isVerifyingSec || currentSecPassword.length !== 4}
                  >
                    {isVerifyingSec && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                    확인
                  </Button>
                </div>
              </SurfaceWell>
            )}

            {secPasswordStep === 'change' && (
              <SurfaceWell className="p-4 space-y-3">
                <p className="text-[13.5px] font-medium text-[var(--ct-success)]">
                  현재 2차 비밀번호가 확인되었습니다. 새로운 2차 비밀번호를 입력해주세요.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="newSecPassword">새 2차 비밀번호</Label>
                    <Input
                      id="newSecPassword"
                      type="password"
                      maxLength={4}
                      value={newSecPassword}
                      onChange={(e) => {
                        setNewSecPassword(e.target.value.replace(/[^0-9]/g, ''))
                        setSecPasswordError('')
                      }}
                      placeholder="숫자 4자리"
                      className="tracking-widest"
                      autoFocus
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="confirmSecPassword">2차 비밀번호 확인</Label>
                    <Input
                      id="confirmSecPassword"
                      type="password"
                      maxLength={4}
                      value={confirmSecPassword}
                      onChange={(e) => {
                        setConfirmSecPassword(e.target.value.replace(/[^0-9]/g, ''))
                        setSecPasswordError('')
                      }}
                      placeholder="숫자 4자리 확인"
                      className="tracking-widest"
                    />
                  </div>
                </div>
                {secPasswordError && (
                  <p className="text-[12.5px] font-medium text-[var(--ct-danger)]">{secPasswordError}</p>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={resetSecPasswordState}>
                    취소
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleSaveSecPassword}
                    disabled={
                      isUpdatingSecPin ||
                      newSecPassword.length !== 4 ||
                      newSecPassword !== confirmSecPassword
                    }
                  >
                    {isUpdatingSecPin && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                    비밀번호 업데이트
                  </Button>
                </div>
              </SurfaceWell>
            )}
          </div>
        </SurfacePanel>

        {/* 로그인된 기기 */}
        <ActiveSessions />

        {/* 회원 탈퇴 */}
        <SurfacePanel className="border-[var(--ct-danger)]/25 bg-[var(--ct-danger-soft)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold text-[var(--ct-danger)]">
              회원 탈퇴 (계정 영구 삭제)
            </h3>
            <p className="text-[12.5px] text-[var(--ct-text-secondary)] mt-0.5">
              계정을 삭제하면 모든 캘린더 일정과 설정이 즉시 영구 삭제되며 복구할 수 없습니다.
            </p>
          </div>
          <Button
            variant="destructive"
            size="sm"
            className="shrink-0"
            onClick={() => setShowDeleteModal(true)}
          >
            회원 탈퇴
          </Button>
        </SurfacePanel>
      </div>

      {/* 회원 탈퇴 확인 Dialog */}
      <Dialog
        open={showDeleteModal}
        onOpenChange={(open) => {
          setShowDeleteModal(open)
          if (!open) setDeleteConfirmText('')
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader className="items-center text-center">
            <div className="w-11 h-11 rounded-full bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 flex items-center justify-center text-[var(--ct-danger)] mb-1">
              <UiIcon name="logout" size={18} />
            </div>
            <DialogTitle className="font-display text-lg font-bold">
              정말 탈퇴하시겠습니까?
            </DialogTitle>
            <DialogDescription>
              이 작업은 되돌릴 수 없으며 작성한{' '}
              <strong className="text-[var(--ct-danger)]">모든 데이터가 영구 삭제</strong>됩니다.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <SurfaceWell className="p-3 text-[12.5px] text-[var(--ct-text-secondary)]">
              탈퇴를 진행하려면 아래 입력창에{' '}
              <strong className="text-[var(--ct-text-primary)]">{profile?.username}</strong> 또는{' '}
              <strong className="text-[var(--ct-text-primary)]">탈퇴합니다</strong>라고 입력해 주세요.
            </SurfaceWell>
            <Input
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder={`${profile?.username} 또는 탈퇴합니다`}
              className="text-center"
              autoFocus
            />
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowDeleteModal(false)
                setDeleteConfirmText('')
              }}
            >
              취소
            </Button>
            <Button
              variant="destructive"
              disabled={
                isDeletingAccount ||
                (deleteConfirmText !== profile?.username && deleteConfirmText !== '탈퇴합니다')
              }
              onClick={handleDeleteAccount}
            >
              {isDeletingAccount && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
              영구 삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {GuideModals}
    </>
  )
}

function DeviceLocation({ ip }: { ip: string | null }) {
  const [location, setLocation] = useState<string>('위치 정보 불러오는 중…')

  useEffect(() => {
    if (!ip) {
      setLocation('IP 정보 없음')
      return
    }
    getLocationFromIP(ip).then(setLocation)
  }, [ip])

  return <span>{location}</span>
}

type SessionConfirmAction =
  | { kind: 'all' }
  | { kind: 'others' }
  | { kind: 'single'; sessionId: string }

function ActiveSessions() {
  const { data, isLoading, error } = useUserSessions()
  const { mutate: deleteSession, isPending: isDeleting } = useDeleteSession()
  const { mutate: signOutOthers, isPending: isSigningOutOthers } = useSignOutOtherDevices()

  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<SessionConfirmAction | null>(null)

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.access_token) {
        try {
          const payload = data.session.access_token.split('.')[1]
          const decoded = JSON.parse(atob(payload))
          if (decoded.session_id) {
            setCurrentSessionId(decoded.session_id)
          }
        } catch (e) {
          console.error('Failed to parse session token', e)
        }
      }
    })
  }, [])

  const runConfirmedSessionAction = async () => {
    if (!confirmAction) return
    const action = confirmAction
    setConfirmAction(null)
    if (action.kind === 'all') {
      await signOutAllDevices()
      window.location.href = '/login'
    } else if (action.kind === 'others') {
      signOutOthers()
    } else {
      deleteSession(action.sessionId)
    }
  }

  return (
    <SurfacePanel>
      <PanelHeader
        icon="monitor"
        title="로그인된 기기"
        actions={
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              onClick={() => setConfirmAction({ kind: 'others' })}
              disabled={isSigningOutOthers || !data?.sessions || data.sessions.length <= 1}
            >
              다른 기기 로그아웃
            </Button>
            <Button
              variant="destructive"
              size="xs"
              onClick={() => setConfirmAction({ kind: 'all' })}
            >
              모든 기기 로그아웃
            </Button>
          </div>
        }
      />

      <div className="p-4">
        {isLoading ? (
          <div className="space-y-2.5">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 rounded-[var(--ct-radius-card)] bg-[var(--ct-bg-well)] animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="p-3.5 rounded-[var(--ct-radius-card)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] text-[13px]">
            세션 정보를 불러올 수 없습니다.
          </div>
        ) : data?.sessions?.length === 0 ? (
          <div className="p-5 text-center text-[var(--ct-text-muted)] bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-card)] text-[13px]">
            로그인된 다른 기기가 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-[var(--ct-border-hairline)]">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {data?.sessions?.map((session: any) => {
              const isCurrent = session.session_id === currentSessionId
              const ua = parseUserAgent(session.user_agent)
              const Icon =
                ua.deviceType === 'mobile' ? Smartphone : ua.deviceType === 'tablet' ? Tablet : Monitor

              return (
                <HairlineRow
                  key={session.session_id}
                  active={isCurrent}
                  className="py-3 flex-col sm:flex-row sm:items-center items-start gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`p-2 rounded-[var(--ct-radius-control)] shrink-0 border ${
                        isCurrent
                          ? 'bg-[var(--ct-accent-soft)] border-[var(--ct-accent-border)] text-[var(--ct-accent)]'
                          : 'bg-[var(--ct-bg-well)] border-[var(--ct-border-hairline)] text-[var(--ct-text-secondary)]'
                      }`}
                    >
                      <Icon className="w-4 h-4" strokeWidth={1.75} />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13.5px] font-semibold text-[var(--ct-text-primary)]">
                          {ua.summary}
                        </span>
                        {isCurrent && (
                          <Badge variant="success" className="gap-1">
                            <UiIcon name="checkCircle" size={12} />
                            현재 접속 중
                          </Badge>
                        )}
                      </div>
                      <div className="text-[12.5px] text-[var(--ct-text-muted)] flex items-center gap-1.5 flex-wrap">
                        <UiIcon name="globe" size={14} className="shrink-0" />
                        <DeviceLocation ip={session.ip} />
                        <span>·</span>
                        <span className="font-mono ct-tnum">{session.ip}</span>
                      </div>
                      <div className="text-[12px] text-[var(--ct-text-muted)] ct-tnum">
                        마지막 접속:{' '}
                        {session.updated_at
                          ? formatDistanceToNow(new Date(session.updated_at), {
                              addSuffix: true,
                              locale: ko,
                            })
                          : '알 수 없음'}
                      </div>
                    </div>
                  </div>

                  {!isCurrent && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setConfirmAction({ kind: 'single', sessionId: session.session_id })}
                      disabled={isDeleting}
                      className="text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] shrink-0"
                    >
                      <UiIcon name="logout" size={14} className="mr-1" />
                      연결 끊기
                    </Button>
                  )}
                </HairlineRow>
              )
            })}
          </div>
        )}
      </div>

      <ConfirmAlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null)
        }}
        title={
          confirmAction?.kind === 'all'
            ? '모든 기기에서 로그아웃할까요?'
            : confirmAction?.kind === 'others'
              ? '다른 모든 기기에서 로그아웃할까요?'
              : '선택한 기기 연결을 끊을까요?'
        }
        description={
          confirmAction?.kind === 'all'
            ? '현재 기기를 포함한 모든 로그인 세션이 즉시 종료됩니다.'
            : confirmAction?.kind === 'others'
              ? '현재 사용 중인 기기를 제외한 다른 세션만 종료됩니다.'
              : '선택한 기기의 로그인 세션이 종료됩니다.'
        }
        confirmLabel="로그아웃"
        destructive={confirmAction?.kind === 'all'}
        onConfirm={runConfirmedSessionAction}
      />
    </SurfacePanel>
  )
}
