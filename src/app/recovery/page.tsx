'use client'

import { useState } from 'react'
import { findUsername, resetUserPassword } from '@/app/actions/recovery'
import { Button } from '@/components/ui/button'
import Image from 'next/image'
import Link from 'next/link'
import { APP_ICON_URL, APP_VERSION_LABEL } from '@/lib/appVersion'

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
    <div className="flex min-h-screen w-full items-center justify-center bg-muted p-6">
      <div className="w-full max-w-[420px] rounded-3xl bg-card p-10 shadow-apple-float border border-border">
        <div className="text-center space-y-3 mb-8">
          <h2 className="flex items-center justify-center gap-2 text-3xl font-bold tracking-tight text-foreground">
            <Image
              src={APP_ICON_URL}
              alt="Calentask 로고"
              width={32}
              height={32}
              unoptimized
              className="w-8 h-8 object-contain drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)]"
            />
            계정 복구
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            가입 시 등록한 정보를 입력해주세요.
          </p>
        </div>
        
        {/* 탭 네비게이션 */}
        <div className="flex border-b border-border mb-8">
          <button
            className={`flex-1 py-3 text-sm font-semibold transition-colors border-b-2 ${
              activeTab === 'id' 
                ? 'border-blue-600 text-blue-600' 
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => setActiveTab('id')}
          >
            아이디 찾기
          </button>
          <button
            className={`flex-1 py-3 text-sm font-semibold transition-colors border-b-2 ${
              activeTab === 'password' 
                ? 'border-blue-600 text-blue-600' 
                : 'border-transparent text-muted-foreground hover:text-foreground'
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
                <label htmlFor="fullName" className="text-xs font-semibold text-muted-foreground pl-1">
                  이름
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  required
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="가입 시 입력한 이름"
                />
              </div>
              
              <div className="space-y-1.5">
                <label htmlFor="recoveryEmail" className="text-xs font-semibold text-muted-foreground pl-1">
                  복구 이메일
                </label>
                <input
                  id="recoveryEmail"
                  name="recoveryEmail"
                  type="email"
                  required
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="user@example.com"
                />
              </div>
            </div>

            {idError && (
              <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-600 text-center font-medium">
                {idError}
              </div>
            )}
            {idResult && (
              <div className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-800 text-center font-medium">
                {idResult}
              </div>
            )}

            <div className="pt-2">
              <Button 
                type="submit" 
                disabled={isIdLoading}
                className="w-full rounded-full bg-blue-600 py-6 text-[15px] font-semibold text-white hover:bg-blue-700 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:hover:scale-100 transition-all shadow-md"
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
                <label htmlFor="pwUsername" className="text-xs font-semibold text-muted-foreground pl-1">
                  아이디
                </label>
                <input
                  id="pwUsername"
                  name="username"
                  type="text"
                  required
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="가입 시 입력한 아이디"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pwFullName" className="text-xs font-semibold text-muted-foreground pl-1">
                  이름
                </label>
                <input
                  id="pwFullName"
                  name="fullName"
                  type="text"
                  required
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="가입 시 입력한 이름"
                />
              </div>
              
              <div className="space-y-1.5">
                <label htmlFor="pwRecoveryEmail" className="text-xs font-semibold text-muted-foreground pl-1">
                  복구 이메일
                </label>
                <input
                  id="pwRecoveryEmail"
                  name="recoveryEmail"
                  type="email"
                  required
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="user@example.com"
                />
              </div>

              <div className="pt-4 pb-2 border-t border-border"></div>

              <div className="space-y-1.5">
                <label htmlFor="newPassword" className="text-xs font-semibold text-muted-foreground pl-1">
                  새 비밀번호
                </label>
                <input
                  id="newPassword"
                  name="newPassword"
                  type="password"
                  required
                  minLength={8}
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="새로운 비밀번호 (8자 이상)"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="newPasswordConfirm" className="text-xs font-semibold text-muted-foreground pl-1">
                  새 비밀번호 확인
                </label>
                <input
                  id="newPasswordConfirm"
                  name="newPasswordConfirm"
                  type="password"
                  required
                  minLength={8}
                  className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                  placeholder="새로운 비밀번호 재입력"
                />
              </div>
            </div>

            {pwError && (
              <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-600 text-center font-medium">
                {pwError}
              </div>
            )}
            {pwResult && (
              <div className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-800 text-center font-medium">
                {pwResult}
              </div>
            )}

            <div className="pt-2">
              <Button 
                type="submit" 
                disabled={isPwLoading}
                className="w-full rounded-full bg-blue-600 py-6 text-[15px] font-semibold text-white hover:bg-blue-700 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:hover:scale-100 transition-all shadow-md"
              >
                {isPwLoading ? '처리 중...' : '비밀번호 재설정'}
              </Button>
            </div>
          </form>
        )}
        
        <div className="text-center mt-6 pt-6 border-t border-border space-y-2">
          <Link href="/login" className="text-sm font-semibold text-blue-600 hover:text-blue-700 transition-colors">
            로그인 화면으로 돌아가기
          </Link>
          <p className="text-[11px] font-mono tracking-tight text-muted-foreground/70">
            Calentask {APP_VERSION_LABEL}
          </p>
        </div>
      </div>
    </div>
  )
}
