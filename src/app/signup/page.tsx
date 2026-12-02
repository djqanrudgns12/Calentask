import { signup } from '@/app/actions/auth'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
import Link from 'next/link'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import { MacIcon } from '@/components/system'

// 가입 오류 코드 → 사용자 문구. 주소창의 error 값을 그대로 보여 주지 않는다.
const SIGNUP_ERROR_MESSAGES: Record<string, string> = {
  missing_fields: '필수 항목을 모두 입력해주세요.',
  password_too_short: '비밀번호는 8자 이상이어야 합니다.',
  password_mismatch: '비밀번호가 서로 일치하지 않습니다.',
  username_taken: '이미 사용 중인 아이디입니다. 다른 아이디를 입력해주세요.',
  signup_failed: '회원가입에 실패했습니다. 잠시 후 다시 시도해주세요.',
}

export default async function SignupPage(
  props: {
    searchParams: Promise<{ error?: string }>
  }
) {
  const searchParams = await props.searchParams
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--ct-bg-well)] p-5">
      <div className="w-full max-w-[400px] rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-canvas)] p-8 shadow-[var(--ct-shadow-modal)] border border-[var(--ct-border-hairline)]">
        <div className="text-center space-y-2 mb-8">
          <h2 className="flex items-center justify-center gap-2.5 font-display text-[24px] font-bold tracking-[-0.03em] text-[var(--ct-text-primary)] whitespace-nowrap">
            <MacIcon kind="app-icon" size={34} priority alt="Calentask 로고" />
            회원가입
          </h2>
          <p className="text-ct-meta text-[var(--ct-text-muted)] font-medium">
            Calentask을 시작하기 위한 계정을 생성합니다.
          </p>
        </div>
        
        <form className="space-y-6" action={signup}>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-ct-control font-semibold text-muted-foreground pl-1">
                이름 <span className="text-[var(--ct-accent)]">*</span>
              </label>
              <input
                id="fullName"
                name="fullName"
                type="text"
                required
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="홍길동"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="username" className="text-ct-control font-semibold text-muted-foreground pl-1">
                아이디 <span className="text-[var(--ct-accent)]">*</span>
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
                비밀번호 <span className="text-[var(--ct-accent)]">*</span>
                <span className="font-normal text-muted-foreground ml-1">(8자 이상)</span>
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="비밀번호를 입력하세요"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="passwordConfirm" className="text-ct-control font-semibold text-muted-foreground pl-1">
                비밀번호 확인 <span className="text-[var(--ct-accent)]">*</span>
              </label>
              <input
                id="passwordConfirm"
                name="passwordConfirm"
                type="password"
                required
                minLength={8}
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="비밀번호를 다시 입력하세요"
              />
            </div>

            <div className="space-y-1.5 pt-2">
              <label htmlFor="recoveryEmail" className="text-ct-control font-semibold text-muted-foreground pl-1">
                복구 이메일 <span className="font-normal text-muted-foreground">(선택)</span>
              </label>
              <input
                id="recoveryEmail"
                name="recoveryEmail"
                type="email"
                className="block w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-3 text-ct-body text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:bg-[var(--ct-bg-canvas)] focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] focus:outline-none transition-colors"
                placeholder="recovery@example.com"
              />
              <p className="text-ct-meta text-muted-foreground pt-1 pl-1">비밀번호 분실 시 계정을 찾기 위해 사용됩니다.</p>
            </div>
          </div>

          {searchParams?.error && (
            <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-danger-soft)] border border-[var(--ct-danger)]/20 p-3 text-ct-control text-[var(--ct-danger)] text-center font-medium">
              {SIGNUP_ERROR_MESSAGES[searchParams.error] ?? '회원가입에 실패했습니다. 입력 내용을 확인한 뒤 다시 시도해주세요.'}
            </div>
          )}

          <div className="pt-2">
            <AuthSubmitButton label="회원가입 완료" loadingLabel="가입 처리 중..." />
          </div>
          
          <div className="text-center pt-6">
            <p className="text-ct-control text-muted-foreground">
              이미 계정이 있으신가요?{' '}
              <Link href="/login" className="font-semibold text-[var(--ct-accent)] hover:opacity-80 transition-opacity whitespace-nowrap">
                로그인
              </Link>
            </p>
            <p className="mt-3 text-ct-micro font-mono tracking-tight text-muted-foreground/70">
              Calentask {APP_VERSION_LABEL}
            </p>
          </div>
        </form>
      </div>
    </div>
  )
}
