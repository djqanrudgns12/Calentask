/* eslint-disable react-hooks/set-state-in-effect */
'use client'

import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useUserProfile, useUpdateProfile, useUpdatePassword, useSyncConnections } from '@/hooks/useCalendarQueries'
import { verifyCurrentPassword } from '@/app/actions/profile'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2, KeyRound, Monitor, Smartphone, Tablet, Globe2, LogOut, CheckCircle2, Download, X } from 'lucide-react'
import { PinPadOverlay } from '@/components/archive/PinPadOverlay'
import { useUserSessions, useDeleteSession, useSignOutOtherDevices, useSecurityPinStatus, useVerifyPin, useUpdateSecurityPin } from '@/hooks/useSecurityQueries'
import { parseUserAgent } from '@/lib/uaParser'
import { getLocationFromIP } from '@/lib/ipLocation'
import { createClient } from '@/lib/supabase/client'
import { formatDistanceToNow } from 'date-fns'
import { ko } from 'date-fns/locale'
import { signOutAllDevices } from '@/app/actions/sessions'
import { useInstallAction } from '@/components/pwa/useInstallAction'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'
import { APP_ICON_URL } from '@/lib/appVersion'

export function ProfileTab({ onNavigateIntegrations }: { onNavigateIntegrations?: () => void } = {}) {
  const { data: profile } = useUserProfile()
  const { data: hubState } = useSyncConnections(true)
  const { mutate: updateProfile, isPending: isUpdatingProfile } = useUpdateProfile()
  const { mutateAsync: updatePassword, isPending: isUpdatingPassword } = useUpdatePassword()
  
  const [authUser, setAuthUser] = useState<any>(null)
  
  useEffect(() => {
    createClient().auth.getUser().then(({ data }) => setAuthUser(data.user))
  }, [])

  const googleIdentity = authUser?.identities?.find((i: any) => i.provider === 'google')
  const isGooglePrimary = authUser?.app_metadata?.provider === 'google'
  const isGoogleLinked = isGooglePrimary || !!googleIdentity || profile?.is_google_linked

  const displayGoogleName = profile?.google_name || googleIdentity?.identity_data?.full_name || googleIdentity?.identity_data?.name || 'Google 연동 사용자'
  const displayGoogleEmail = profile?.google_email || googleIdentity?.identity_data?.email
  const displayGoogleAvatar = profile?.google_avatar_url || googleIdentity?.identity_data?.avatar_url || googleIdentity?.identity_data?.picture || APP_ICON_URL

  let linkedDate = ''
  if (googleIdentity?.created_at) {
    const d = new Date(googleIdentity.created_at)
    linkedDate = `${d.getFullYear()}. ${String(d.getMonth() + 1).padStart(2, '0')}. ${String(d.getDate()).padStart(2, '0')}.`
  }

  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [recoveryEmail, setRecoveryEmail] = useState('')
  
  // 비밀번호 변경 관련 상태
  const [passwordStep, setPasswordStep] = useState<'idle' | 'verify' | 'change'>('idle')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [isVerifying, setIsVerifying] = useState(false)

  // 2차 비밀번호 변경 관련 상태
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
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
  }

  // PWA 설치 상태
  const { onInstallClick, GuideModals, isStandalone } = useInstallAction()

  // 회원 탈퇴 상태
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)

  const searchParams = useSearchParams()
  const router = useRouter()

  useEffect(() => {
    if (searchParams?.get('error') === 'identity_already_linked') {
      toast.error('이 구글 계정은 이미 다른 사용자(혹은 과거 가입 계정)에게 연동되어 있습니다. 기존 구글 로그인 계정을 탈퇴하시거나 다른 구글 계정을 연동해 주세요.', {
        duration: 8000
      })
      
      // Remove error from URL without reloading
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
      // Supabase signOut
      const supabase = createClient()
      await supabase.auth.signOut()
      window.location.href = '/login'
    } catch (e: any) {
      toast.error(e.message)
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
      recovery_email: recoveryEmail
    })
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
      alert('비밀번호가 성공적으로 변경되었습니다.')
      resetPasswordState()
    } catch (err) {
      console.error(err)
      setPasswordError('비밀번호 변경에 실패했습니다.')
    }
  }

  const resetPasswordState = () => {
    setPasswordStep('idle')
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordError('')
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
        alert('2차 비밀번호가 성공적으로 변경되었습니다.')
        resetSecPasswordState()
      } else {
        setSecPasswordError(result.error || '2차 비밀번호 변경에 실패했습니다.')
      }
    } catch (err) {
      console.error(err)
      setSecPasswordError('2차 비밀번호 변경에 실패했습니다.')
    }
  }

  const resetSecPasswordState = () => {
    setSecPasswordStep('idle')
    setCurrentSecPassword('')
    setNewSecPassword('')
    setConfirmSecPassword('')
    setSecPasswordError('')
  }

  return (
    <>
    <div className="space-y-6 md:space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
      
      {/* PWA 앱 설치 유도 (스탠드얼론 아닐 때만 표시) */}
      {!isStandalone && (
        <section className="bg-gradient-to-r from-indigo-50 to-blue-50 p-4 rounded-2xl border border-indigo-100 flex flex-col sm:flex-row items-center gap-4 justify-between shadow-sm">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-10 h-10 bg-card text-indigo-600 rounded-xl flex items-center justify-center shrink-0 shadow-sm">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-foreground tracking-tight">앱으로 쾌적하게 사용하기</span>
              <span className="text-xs text-muted-foreground font-medium">홈 화면에 추가하여 전체화면으로 실행하세요</span>
            </div>
          </div>
          <Button
            onClick={onInstallClick}
            className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md transition-transform active:scale-95"
          >
            <Download className="w-4 h-4 mr-2" />
            홈 화면에 앱 설치
          </Button>
        </section>
      )}

      {/* 기본 정보 섹션 */}
      <section className="space-y-3 md:space-y-4">
        <h3 className="text-base md:text-lg font-bold text-foreground">기본 정보</h3>
        <div className="grid sm:grid-cols-2 gap-4 md:gap-6">
          <div className="space-y-2">
            <Label htmlFor="fullName" className="text-foreground font-medium">이름</Label>
            <Input 
              id="fullName" 
              value={fullName}
              onChange={e => setFullName(e.target.value)}
              placeholder="이름을 입력하세요"
              className="bg-card border-border focus-visible:ring-indigo-500 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="username" className="text-foreground font-medium">아이디</Label>
            <Input 
              id="username" 
              value={username}
              disabled
              className="bg-muted border-border text-muted-foreground rounded-xl cursor-not-allowed opacity-100"
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="recoveryEmail" className="text-foreground font-medium">복구 이메일</Label>
            <Input 
              id="recoveryEmail" 
              type="email"
              value={recoveryEmail}
              onChange={e => setRecoveryEmail(e.target.value)}
              placeholder="비밀번호 복구용 이메일을 입력하세요"
              className="bg-card border-border focus-visible:ring-indigo-500 rounded-xl"
            />
          </div>
        </div>

        {/* 프로필 저장 버튼 */}
        <div className="pt-4 flex justify-end">
          <Button 
            onClick={handleSaveProfile}
            disabled={isUpdatingProfile}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-8 py-5 rounded-xl shadow-lg shadow-indigo-200 transition-all hover:scale-105"
          >
            {isUpdatingProfile ? (
              <>
                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                저장 중...
              </>
            ) : '변경사항 저장'}
          </Button>
        </div>
      </section>

      {/* 외부 캘린더 연동 & 로그인 계정 연결 분리 섹션 */}
      <section className="space-y-4 pt-4 md:pt-6 border-t border-border">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base md:text-lg font-bold text-foreground">외부 캘린더 연동</h3>
          {onNavigateIntegrations && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onNavigateIntegrations}
              className="text-xs font-bold text-emerald-700 border-emerald-200 hover:bg-emerald-50"
            >
              외부 캘린더 연동에서 관리 →
            </Button>
          )}
        </div>

        {/* 외부 캘린더 동기화 요약 카드 */}
        <div className="bg-card border border-border p-4 md:p-5 rounded-2xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="font-bold text-sm text-foreground">Google · Naver 캘린더 동기화 상태</p>
              <p className="text-xs text-muted-foreground">
                캘린더 연결·해제, 앱 비밀번호 재설정, 양방향/라우팅 상세 설정은 외부 캘린더 연동 허브에서 통합 관리합니다.
              </p>
            </div>
            {onNavigateIntegrations && (
              <Button
                type="button"
                size="sm"
                onClick={onNavigateIntegrations}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0"
              >
                연동 센터 열기 →
              </Button>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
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
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border ${
                    gReauth
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : gActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  <span className="font-black">G</span>
                  Google:{' '}
                  {gReauth ? '재인증 필요' : gActive ? '연결됨' : '미연동'}
                </span>
              )
            })()}

            {(() => {
              const nConn = hubState?.connections.find((c) => c.provider === 'naver_caldav')
              if (!nConn) {
                return (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
                    <span className="font-black text-[#03C75A]">N</span>
                    Naver CalDAV: 미연동
                  </span>
                )
              }
              return (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border ${
                    nConn.status === 'needs_reauth'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  <span className="font-black text-[#03C75A]">N</span>
                  Naver CalDAV:{' '}
                  {nConn.status === 'needs_reauth'
                    ? '재설정 필요'
                    : nConn.status === 'paused'
                      ? '일시중지'
                      : '연결됨'}
                </span>
              )
            })()}
          </div>
        </div>

        {/* 로그인 계정 연결 (Google 로그인 신원용 — N18 분리) */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-foreground">로그인 계정 연결 (Google 로그인)</h4>
            <span className="text-[11px] text-muted-foreground">Calentask 로그인 신원 전용</span>
          </div>
          {isGoogleLinked ? (
            <div className="bg-card border border-border p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <img
                  src={displayGoogleAvatar}
                  alt="Google profile"
                  className="w-10 h-10 rounded-full border border-border shadow-sm shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="font-bold text-sm text-foreground truncate">{displayGoogleName}</p>
                    <span className="text-[10px] bg-blue-50 text-blue-700 font-bold px-1.5 py-0.5 rounded border border-blue-100">
                      {isGooglePrimary ? '기본 로그인' : '연결됨'}
                    </span>
                  </div>
                  {displayGoogleEmail && (
                    <p className="text-xs text-muted-foreground truncate">{displayGoogleEmail}</p>
                  )}
                  {linkedDate && (
                    <p className="text-[10px] text-muted-foreground/70">{linkedDate} 연결됨</p>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                캘린더 동기화를 끄더라도 Google 로그인은 그대로 유지됩니다.
              </p>
            </div>
          ) : (
            <div className="bg-card border border-border p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-sm">Google 로그인 계정 연결</p>
                <p className="text-xs text-muted-foreground">
                  이메일 로그인 외에 Google 계정으로 간편 로그인할 수 있도록 연결합니다.
                </p>
              </div>
              <Button
                size="sm"
                className="bg-indigo-600 hover:bg-indigo-700 text-white shrink-0"
                onClick={async (e) => {
                  const btn = e.currentTarget
                  btn.disabled = true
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
                      btn.disabled = false
                      return
                    }

                    if (data?.url) {
                      window.location.href = data.url
                    } else {
                      btn.disabled = false
                    }
                  } catch {
                    toast.error('구글 계정 연결 중 오류가 발생했습니다.')
                    btn.disabled = false
                  }
                }}
              >
                <Globe2 className="w-3.5 h-3.5 mr-1.5" />
                Google 로그인 연결하기
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* 보안 섹션 (비밀번호 변경) */}
      <section className="space-y-3 md:space-y-4 pt-4 md:pt-6 border-t border-border">
        <div className="flex items-center justify-between">
          <h3 className="text-base md:text-lg font-bold text-foreground">보안</h3>
          <div className="flex gap-2">
            {passwordStep === 'idle' && secPasswordStep === 'idle' && (
              <Button 
                variant="outline" 
                onClick={() => { setPasswordStep('verify'); resetSecPasswordState() }}
                className="text-foreground border-slate-300 hover:bg-muted"
              >
                <KeyRound className="w-4 h-4 mr-2 text-muted-foreground" />
                비밀번호 변경
              </Button>
            )}
            {secPinStatus?.isSetup && passwordStep === 'idle' && secPasswordStep === 'idle' && (
              <Button 
                variant="outline" 
                onClick={() => { setSecPasswordStep('verify'); resetPasswordState() }}
                className="text-foreground border-slate-300 hover:bg-muted"
              >
                <KeyRound className="w-4 h-4 mr-2 text-muted-foreground" />
                2차 비밀번호 변경
              </Button>
            )}
          </div>
        </div>

        {/* Step 1: 현재 비밀번호 확인 */}
        {passwordStep === 'verify' && (
          <div className="bg-muted p-5 rounded-2xl border border-border space-y-4 mb-8">
            <p className="text-sm text-foreground font-medium">비밀번호를 변경하려면 먼저 현재 비밀번호를 입력해주세요.</p>
            <div className="max-w-sm space-y-2">
              <Label htmlFor="currentPassword">현재 비밀번호</Label>
              <Input 
                id="currentPassword" 
                type="password"
                value={currentPassword}
                onChange={e => { setCurrentPassword(e.target.value); setPasswordError('') }}
                onKeyDown={e => e.key === 'Enter' && handleVerifyPassword()}
                placeholder="현재 비밀번호를 입력하세요"
                className="bg-card border-border"
                autoFocus
              />
            </div>
            {passwordError && (
              <p className="text-sm text-rose-500 font-medium">{passwordError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={resetPasswordState} className="text-muted-foreground hover:text-foreground hover:bg-slate-200">
                취소
              </Button>
              <Button 
                onClick={handleVerifyPassword}
                disabled={isVerifying || !currentPassword}
                className="bg-slate-800 hover:bg-slate-900 text-white"
              >
                {isVerifying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                확인
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: 새 비밀번호 입력 */}
        {passwordStep === 'change' && (
          <div className="bg-muted p-5 rounded-2xl border border-border space-y-4 mb-8">
            <p className="text-sm text-emerald-600 font-medium">✓ 현재 비밀번호가 확인되었습니다. 새로운 비밀번호를 입력해주세요.</p>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="newPassword">새 비밀번호</Label>
                <Input 
                  id="newPassword" 
                  type="password"
                  value={newPassword}
                  onChange={e => { setNewPassword(e.target.value); setPasswordError('') }}
                  placeholder="새로운 비밀번호"
                  className="bg-card border-border"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">비밀번호 확인</Label>
                <Input 
                  id="confirmPassword" 
                  type="password"
                  value={confirmPassword}
                  onChange={e => { setConfirmPassword(e.target.value); setPasswordError('') }}
                  placeholder="새로운 비밀번호 확인"
                  className="bg-card border-border"
                />
              </div>
            </div>
            {passwordError && (
              <p className="text-sm text-rose-500 font-medium">{passwordError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={resetPasswordState} className="text-muted-foreground hover:text-foreground hover:bg-slate-200">
                취소
              </Button>
              <Button 
                onClick={handleSavePassword}
                disabled={isUpdatingPassword || !newPassword || newPassword !== confirmPassword}
                className="bg-slate-800 hover:bg-slate-900 text-white"
              >
                {isUpdatingPassword ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                비밀번호 업데이트
              </Button>
            </div>
          </div>
        )}

        {/* Step 1: 현재 2차 비밀번호 확인 */}
        {secPasswordStep === 'verify' && (
          <div className="bg-muted p-5 rounded-2xl border border-border space-y-4 mb-8">
            <p className="text-sm text-foreground font-medium">2차 비밀번호를 변경하려면 먼저 현재 2차 비밀번호를 입력해주세요.</p>
            <div className="max-w-sm space-y-2">
              <Label htmlFor="currentSecPassword">현재 2차 비밀번호 (4자리)</Label>
              <Input 
                id="currentSecPassword" 
                type="password"
                maxLength={4}
                value={currentSecPassword}
                onChange={e => { setCurrentSecPassword(e.target.value.replace(/[^0-9]/g, '')); setSecPasswordError('') }}
                onKeyDown={e => e.key === 'Enter' && handleVerifySecPassword()}
                placeholder="숫자 4자리"
                className="bg-card border-border tracking-widest"
                autoFocus
              />
            </div>
            {secPasswordError && (
              <p className="text-sm text-rose-500 font-medium">{secPasswordError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={resetSecPasswordState} className="text-muted-foreground hover:text-foreground hover:bg-slate-200">
                취소
              </Button>
              <Button 
                onClick={handleVerifySecPassword}
                disabled={isVerifyingSec || currentSecPassword.length !== 4}
                className="bg-slate-800 hover:bg-slate-900 text-white"
              >
                {isVerifyingSec ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                확인
              </Button>
            </div>
          </div>
        )}

        {/* Step 2: 새 2차 비밀번호 입력 */}
        {secPasswordStep === 'change' && (
          <div className="bg-muted p-5 rounded-2xl border border-border space-y-4 mb-8">
            <p className="text-sm text-emerald-600 font-medium">✓ 현재 2차 비밀번호가 확인되었습니다. 새로운 2차 비밀번호를 입력해주세요.</p>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="newSecPassword">새 2차 비밀번호</Label>
                <Input 
                  id="newSecPassword" 
                  type="password"
                  maxLength={4}
                  value={newSecPassword}
                  onChange={e => { setNewSecPassword(e.target.value.replace(/[^0-9]/g, '')); setSecPasswordError('') }}
                  placeholder="숫자 4자리"
                  className="bg-card border-border tracking-widest"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmSecPassword">2차 비밀번호 확인</Label>
                <Input 
                  id="confirmSecPassword" 
                  type="password"
                  maxLength={4}
                  value={confirmSecPassword}
                  onChange={e => { setConfirmSecPassword(e.target.value.replace(/[^0-9]/g, '')); setSecPasswordError('') }}
                  placeholder="숫자 4자리 확인"
                  className="bg-card border-border tracking-widest"
                />
              </div>
            </div>
            {secPasswordError && (
              <p className="text-sm text-rose-500 font-medium">{secPasswordError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={resetSecPasswordState} className="text-muted-foreground hover:text-foreground hover:bg-slate-200">
                취소
              </Button>
              <Button 
                onClick={handleSaveSecPassword}
                disabled={isUpdatingSecPin || newSecPassword.length !== 4 || newSecPassword !== confirmSecPassword}
                className="bg-slate-800 hover:bg-slate-900 text-white"
              >
                {isUpdatingSecPin ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                비밀번호 업데이트
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* 로그인된 기기 섹션 */}
      <section className="space-y-3 md:space-y-4 pt-4 md:pt-6 border-t border-border">
        <ActiveSessions />
      </section>
      {/* 회원 탈퇴 섹션 */}
      <section className="space-y-3 md:space-y-4 pt-4 md:pt-6 border-t border-border mt-8">
        <div className="bg-red-50/50 border border-red-100 p-5 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-red-600 mb-1">회원 탈퇴 (계정 영구 삭제)</h3>
            <p className="text-sm text-red-500/80">
              계정을 삭제하면 모든 캘린더 일정과 설정이 즉시 영구 삭제되며, 복구할 수 없습니다.
            </p>
          </div>
          <Button 
            variant="destructive"
            className="shrink-0"
            onClick={() => setShowDeleteModal(true)}
          >
            회원 탈퇴
          </Button>
        </div>
      </section>

    </div>

    {/* 회원 탈퇴 확인 모달 */}
    <AnimatePresence>
      {showDeleteModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-card rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto shadow-2xl relative p-6 border border-red-100"
          >
            <button 
              onClick={() => { setShowDeleteModal(false); setDeleteConfirmText('') }}
              className="absolute top-4 right-4 p-2 text-muted-foreground hover:bg-slate-100 rounded-full transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            
            <div className="text-center mb-6">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4 text-red-600">
                <LogOut className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold text-foreground mb-2">정말 탈퇴하시겠습니까?</h3>
              <p className="text-sm text-muted-foreground">
                이 작업은 되돌릴 수 없으며, 작성하신 <strong className="text-red-500">모든 데이터가 영구 삭제</strong>됩니다.
              </p>
            </div>
            
            <div className="space-y-4">
              <div className="bg-muted p-4 rounded-xl text-sm">
                탈퇴를 진행하시려면 아래 입력창에 <strong>{profile?.username}</strong> 또는 <strong>탈퇴합니다</strong> 라고 입력해 주세요.
              </div>
              
              <Input 
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={`${profile?.username} 또는 탈퇴합니다`}
                className="bg-card text-center"
                autoFocus
              />
              
              <div className="flex gap-3 mt-6">
                <Button 
                  variant="outline" 
                  className="w-1/2"
                  onClick={() => { setShowDeleteModal(false); setDeleteConfirmText('') }}
                >
                  취소
                </Button>
                <Button 
                  variant="destructive" 
                  className="w-1/2 font-bold"
                  disabled={isDeletingAccount || (deleteConfirmText !== profile?.username && deleteConfirmText !== '탈퇴합니다')}
                  onClick={handleDeleteAccount}
                >
                  {isDeletingAccount ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  영구 삭제
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>

      {/* PWA 설치 가이드 모달 (iOS / Android / 데스크톱 / 인앱 브라우저) */}
      {GuideModals}
    </>
  )
}

function DeviceLocation({ ip }: { ip: string | null }) {
  const [location, setLocation] = useState<string>('위치 정보 불러오는 중...')
  
  useEffect(() => {
    if (!ip) {
      setLocation('IP 정보 없음')
      return
    }
    getLocationFromIP(ip).then(setLocation)
  }, [ip])

  return <span>{location}</span>
}

function ActiveSessions() {
  const { data, isLoading, error } = useUserSessions()
  const { mutate: deleteSession, isPending: isDeleting } = useDeleteSession()
  const { mutate: signOutOthers, isPending: isSigningOutOthers } = useSignOutOtherDevices()
  
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null)
  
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

  const handleSignOutAll = async () => {
    if (!confirm('모든 기기에서 로그아웃됩니다. 현재 기기에서도 로그아웃됩니다. 계속하시겠습니까?')) return
    await signOutAllDevices()
    window.location.href = '/login'
  }

  const handleSignOutOthers = () => {
    if (!confirm('현재 기기를 제외한 다른 모든 기기에서 로그아웃하시겠습니까?')) return
    signOutOthers()
  }

  const handleDeleteSession = (sessionId: string) => {
    if (!confirm('선택한 기기에서 로그아웃하시겠습니까?')) return
    deleteSession(sessionId)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h3 className="text-base md:text-lg font-bold text-foreground">로그인된 기기</h3>
        <div className="flex gap-2">
          <Button 
            variant="outline" 
            onClick={handleSignOutOthers}
            disabled={isSigningOutOthers || !data?.sessions || data.sessions.length <= 1}
            className="text-foreground text-xs sm:text-sm"
          >
            다른 기기 로그아웃
          </Button>
          <Button 
            variant="destructive" 
            onClick={handleSignOutAll}
            className="text-xs sm:text-sm"
          >
            모든 기기 로그아웃
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map(i => (
            <div key={i} className="h-24 bg-muted animate-pulse rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <div className="p-4 bg-rose-50 text-rose-600 rounded-xl text-sm">
          세션 정보를 불러올 수 없습니다.
        </div>
      ) : data?.sessions?.length === 0 ? (
        <div className="p-6 text-center text-muted-foreground bg-muted rounded-xl text-sm">
          로그인된 다른 기기가 없습니다.
        </div>
      ) : (
        <div className="space-y-3">
          {data?.sessions?.map((session: any) => {
            const isCurrent = session.session_id === currentSessionId
            const ua = parseUserAgent(session.user_agent)
            
            const Icon = ua.deviceType === 'mobile' ? Smartphone : ua.deviceType === 'tablet' ? Tablet : Monitor

            return (
              <div key={session.session_id} className={`p-4 rounded-xl border ${isCurrent ? 'bg-indigo-50/30 border-indigo-100' : 'bg-card border-border'} flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all hover:shadow-sm`}>
                <div className="flex items-start gap-4">
                  <div className={`p-2.5 rounded-lg shrink-0 ${isCurrent ? 'bg-indigo-100 text-indigo-600' : 'bg-muted text-muted-foreground'}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{ua.summary}</span>
                      {isCurrent && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-xs font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          현재 접속 중
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-muted-foreground flex items-center gap-1.5">
                      <Globe2 className="w-3.5 h-3.5" />
                      <DeviceLocation ip={session.ip} />
                      <span className="text-muted-foreground/50">|</span>
                      <span>{session.ip}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      마지막 접속: {session.updated_at ? formatDistanceToNow(new Date(session.updated_at), { addSuffix: true, locale: ko }) : '알 수 없음'}
                    </div>
                  </div>
                </div>

                {!isCurrent && (
                  <Button 
                    variant="ghost" 
                    onClick={() => handleDeleteSession(session.session_id)}
                    disabled={isDeleting}
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 self-start sm:self-center shrink-0"
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    연결 끊기
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}


