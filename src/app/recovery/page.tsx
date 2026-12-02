'use client'

import { useState } from 'react'
import { findUsername, resetUserPassword } from '@/app/actions/recovery'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import { MacIcon } from '@/components/system'

export default function RecoveryPage() {
  const [activeTab, setActiveTab] = useState<'id' | 'password'>('id')
  
  // 상태 관리
  const [idResult, setIdResult] = useState<string | null>(null)
  const [idError, setIdError] = useState<string | null>(null)
  const [isIdLoading, setIsIdLoading] = useState(false)
  
  const [pwResult, setPwResult] = useState<string | null>(null)
  const [pwError, setPwError] = useState<string | null>(null)
  const [isPwLoading, setIsPwLoading] = useState(false)

  const handleFindId = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // await 뒤에는 e.currentTarget이 null이 되므로 폼 데이터를 먼저 읽는다.
    const formData = new FormData(e.currentTarget)
    setIsIdLoading(true)
    setIdError(null)
    setIdResult(null)
    try {
      const res = await findUsername(null, formData)
      if (res.success && res.username) {
        setIdResult(`가입하신 아이디는 ${res.username} 입니다.`)
      } else {
        setIdError(res.error || '알 수 없는 오류가 발생했습니다.')
      }
    } catch {
      setIdError('연결이 끊겼습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsIdLoading(false)
    }
  }

  const handleResetPw = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    setIsPwLoading(true)
    setPwError(null)
    setPwResult(null)
    try {
      const res = await resetUserPassword(null, formData)
      setPwError(res.error || '알 수 없는 오류가 발생했습니다.')
    } catch {
      setPwError('연결이 끊겼습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setIsPwLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--ct-bg-well)] p-5">
      <div className="w-full max-w-[400px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-canvas)] p-8 shadow-[var(--ct-shadow-modal)] border border-[var(--ct-border-hairline)]">
        <div className="text-center space-y-2 mb-7">
          <h2 className="flex items-center justify-center gap-2 font-display text-[24px] font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] whitespace-nowrap">
            <MacIcon kind="app-icon" size={34} priority alt="Calentask 로고" />
            계정 복구
          </h2>
          <p className="text-ct-meta text-[var(--ct-text-muted)] font-medium">
            가입 시 등록한 정보를 입력해주세요.
          </p>
        </div>
        
        {/* 탭 네비게이션 */}
        <div className="flex border-b border-border mb-8">
          <button
            className={`flex-1 py-3 text-ct-control font-semibold transition-colors border-b-2 ${
              activeTab === 'id' 
                ? 'border-[var(--ct-accent)] text-[var(--ct-accent)]'
                : 'border-transparent text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]'
            }`}
            onClick={() => setActiveTab('id')}
          >
            아이디 찾기
          </button>
          <button
            className={`flex-1 py-3 text-ct-control font-semibold transition-colors border-b-2 ${
              activeTab === 'password' 
                ? 'border-[var(--ct-accent)] text-[var(--ct-accent)]'
                : 'border-transparent text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]'
            }`}
            onClick={() => setActiveTab('password')}
          >
            비밀번호 찾기
          </button>
        </div>

        {/* 아이디 찾기 폼 */}
        {activeTab === 'id' && (
          <form className="space-y-6" onSubmit={handleFindId}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="fullName" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  이름
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  required
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="가입 시 입력한 이름"
                />
              </div>
              
              <div className="space-y-1.5">
                <label htmlFor="recoveryEmail" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  복구 이메일
                </label>
                <input
                  id="recoveryEmail"
                  name="recoveryEmail"
                  type="email"
                  required
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="user@example.com"
                />
              </div>
            </div>

            {idError && (
              <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 p-3 text-ct-control text-[var(--ct-danger)] text-center font-medium">
                {idError}
              </div>
            )}
            {idResult && (
              <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] p-3 text-ct-control text-[var(--ct-accent)] text-center font-medium">
                {idResult}
              </div>
            )}

            <div className="pt-2">
              <Button 
                type="submit" 
                disabled={isIdLoading}
                className="w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-cta-bg)] text-ct-control font-semibold text-[var(--ct-cta-fg)] hover:opacity-90 active:scale-[0.98] disabled:opacity-50 transition-all shadow-[var(--ct-shadow-xs)]"
              >
                {isIdLoading ? '확인 중...' : '아이디 찾기'}
              </Button>
            </div>
          </form>
        )}

        {/* 비밀번호 찾기 폼 */}
        {activeTab === 'password' && (
          <form className="space-y-6" onSubmit={handleResetPw}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="pwUsername" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  아이디
                </label>
                <input
                  id="pwUsername"
                  name="username"
                  type="text"
                  required
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="가입 시 입력한 아이디"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pwFullName" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  이름
                </label>
                <input
                  id="pwFullName"
                  name="fullName"
                  type="text"
                  required
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="가입 시 입력한 이름"
                />
              </div>
              
              <div className="space-y-1.5">
                <label htmlFor="pwRecoveryEmail" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  복구 이메일
                </label>
                <input
                  id="pwRecoveryEmail"
                  name="recoveryEmail"
                  type="email"
                  required
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="user@example.com"
                />
              </div>

              <div className="pt-4 pb-2 border-t border-border"></div>

              <div className="space-y-1.5">
                <label htmlFor="newPassword" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  새 비밀번호
                </label>
                <input
                  id="newPassword"
                  name="newPassword"
                  type="password"
                  required
                  minLength={8}
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="새로운 비밀번호 (8자 이상)"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="newPasswordConfirm" className="text-ct-control font-semibold text-muted-foreground pl-1">
                  새 비밀번호 확인
                </label>
                <input
                  id="newPasswordConfirm"
                  name="newPasswordConfirm"
                  type="password"
                  required
                  minLength={8}
                  className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                  placeholder="새로운 비밀번호 재입력"
                />
              </div>
            </div>

            {pwError && (
              <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 p-3 text-ct-control text-[var(--ct-danger)] text-center font-medium">
                {pwError}
              </div>
            )}
            {pwResult && (
              <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-accent-soft)] border border-[var(--ct-accent-border)] p-3 text-ct-control text-[var(--ct-accent)] text-center font-medium">
                {pwResult}
              </div>
            )}

            <div className="pt-2">
              <Button 
                type="submit" 
                disabled={isPwLoading}
                className="w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-cta-bg)] text-ct-control font-semibold text-[var(--ct-cta-fg)] hover:opacity-90 active:scale-[0.98] disabled:opacity-50 transition-all shadow-[var(--ct-shadow-xs)]"
              >
                {isPwLoading ? '처리 중...' : '비밀번호 재설정'}
              </Button>
            </div>
          </form>
        )}
        
        <div className="text-center mt-6 pt-6 border-t border-border space-y-2">
          <Link href="/login" className="text-ct-control font-semibold text-[var(--ct-accent)] hover:opacity-80 transition-opacity whitespace-nowrap">
            로그인 화면으로 돌아가기
          </Link>
          <p className="text-ct-micro font-mono tracking-tight text-muted-foreground/70">
            Calentask {APP_VERSION_LABEL}
          </p>
        </div>
      </div>
    </div>
  )
}
