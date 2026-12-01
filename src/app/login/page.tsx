import { login } from '@/app/actions/auth'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link'
import { APP_ICON_URL, APP_VERSION_LABEL } from '@/lib/appVersion'

export default async function LoginPage(
  props: {
    searchParams: Promise<{ error?: string }>
  }
) {
  const searchParams = await props.searchParams
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-muted p-6">
      <div className="w-full max-w-[420px] rounded-3xl bg-card p-10 shadow-apple-float border border-border">
        <div className="text-center space-y-3 mb-10">
          <h2 className="flex items-center justify-center gap-2.5 text-3xl font-bold tracking-tight text-foreground">
            <img src={APP_ICON_URL} alt="Logo" className="w-9 h-9 object-contain drop-shadow-[0_2px_4px_rgba(15,23,42,0.14)]" />
            Calentask
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            당신을 위한 Calentask입니다. 일정을 체계적으로 기록해보세요.
          </p>
        </div>
        
        <form className="space-y-6" action={login}>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-xs font-semibold text-muted-foreground pl-1">
                아이디
              </label>
              <input
                id="username"
                name="username"
                type="text"
                required
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="아이디를 입력하세요"
              />
            </div>
            
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-xs font-semibold text-muted-foreground pl-1">
                비밀번호
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="비밀번호를 입력하세요"
              />
            </div>
            
            <div className="flex items-center space-x-2 pl-1">
              <input
                id="keepLoggedIn"
                name="keepLoggedIn"
                type="checkbox"
                defaultChecked={false}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <label htmlFor="keepLoggedIn" className="text-sm font-medium text-foreground">
                로그인 상태 유지
              </label>
            </div>
          </div>

          {searchParams?.error && (
            <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-600 text-center font-medium">
              {searchParams.error === 'user_not_found'
                ? '존재하지 않는 아이디입니다.'
                : searchParams.error === 'invalid_password'
                ? '올바르지 않은 비밀번호입니다.'
                : '아이디 또는 비밀번호가 올바르지 않습니다.'}
            </div>
          )}

          <div className="pt-2 space-y-3">
            <AuthSubmitButton label="로그인" loadingLabel="로그인 중..." />
          </div>
        </form>


        <div className="text-center pt-6 space-y-3">
            <p className="text-sm text-muted-foreground">
              계정이 없으신가요?{' '}
              <Link href="/signup" className="font-semibold text-blue-600 hover:text-blue-700 transition-colors">
                회원가입
              </Link>
            </p>
            <p className="text-sm text-muted-foreground">
              <Link href="/recovery" className="font-semibold text-blue-600 hover:text-blue-700 transition-colors">
                아이디 / 비밀번호 찾기
              </Link>
            </p>
            <p className="pt-2 text-[11px] font-mono tracking-tight text-muted-foreground/70">
              Calentask {APP_VERSION_LABEL}
            </p>
          </div>
      </div>
    </div>
  )
}
