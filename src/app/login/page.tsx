import { login } from '@/app/actions/auth'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
import Link from 'next/link'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import { MacIcon } from '@/components/system'

export default async function LoginPage(
  props: {
    searchParams: Promise<{ error?: string }>
  }
) {
  const searchParams = await props.searchParams
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--ct-bg-well)] p-5">
      <div className="w-full max-w-[400px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-canvas)] p-8 shadow-[var(--ct-shadow-modal)] border border-[var(--ct-border-hairline)]">
        <div className="text-center space-y-2 mb-8">
          <h2 className="flex items-center justify-center gap-2.5 font-display text-[26px] font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] whitespace-nowrap">
            <MacIcon kind="app-icon" size={34} priority alt="Calentask 로고" />
            Calentask
          </h2>
          <p className="text-ct-meta text-[var(--ct-text-muted)] font-medium">
            당신을 위한 Calentask입니다. 일정을 체계적으로 기록해보세요.
          </p>
        </div>
        
        <form className="space-y-6" action={login}>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="username" className="text-ct-control font-semibold text-muted-foreground pl-1">
                아이디
              </label>
              <input
                id="username"
                name="username"
                type="text"
                required
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="아이디를 입력하세요"
              />
            </div>
            
            <div className="space-y-1.5">
              <label htmlFor="password" className="text-ct-control font-semibold text-muted-foreground pl-1">
                비밀번호
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="비밀번호를 입력하세요"
              />
            </div>
            
            <div className="flex items-center space-x-2 pl-1">
              <input
                id="keepLoggedIn"
                name="keepLoggedIn"
                type="checkbox"
                defaultChecked={false}
                className="h-4 w-4 rounded-[4px] border-[var(--ct-border-strong)] accent-[var(--ct-accent)]"
              />
              <label htmlFor="keepLoggedIn" className="text-ct-control font-medium text-foreground">
                로그인 상태 유지
              </label>
            </div>
          </div>

          {searchParams?.error && (
            <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 p-3 text-ct-control text-[var(--ct-danger)] text-center font-medium">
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
            <p className="text-ct-control text-muted-foreground">
              계정이 없으신가요?{' '}
              <Link href="/signup" className="font-semibold text-[var(--ct-accent)] hover:opacity-80 transition-opacity whitespace-nowrap">
                회원가입
              </Link>
            </p>
            <p className="text-ct-control text-muted-foreground">
              <Link href="/recovery" className="font-semibold text-[var(--ct-accent)] hover:opacity-80 transition-opacity whitespace-nowrap">
                아이디 / 비밀번호 찾기
              </Link>
            </p>
            <p className="pt-2 text-ct-micro font-mono tracking-tight text-muted-foreground/70">
              Calentask {APP_VERSION_LABEL}
            </p>
          </div>
      </div>
    </div>
  )
}
