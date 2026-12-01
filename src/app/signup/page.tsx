import { signup } from '@/app/actions/auth'
import { AuthSubmitButton } from '@/components/auth/AuthSubmitButton'
/* eslint-disable @next/next/no-img-element */
import Link from 'next/link'
import { APP_ICON_URL, APP_VERSION_LABEL } from '@/lib/appVersion'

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
    <div className="flex min-h-screen w-full items-center justify-center bg-muted p-6">
      <div className="w-full max-w-[420px] rounded-3xl bg-card p-10 shadow-apple-float border border-border">
        <div className="text-center space-y-3 mb-10">
          <h2 className="flex items-center justify-center gap-2.5 text-3xl font-bold tracking-tight text-foreground">
            <img src={APP_ICON_URL} alt="Logo" className="w-9 h-9 object-contain drop-shadow-[0_2px_4px_rgba(15,23,42,0.14)]" />
            회원가입
          </h2>
          <p className="text-sm text-muted-foreground font-medium">
            Calentask을 시작하기 위한 계정을 생성합니다.
          </p>
        </div>
        
        <form className="space-y-6" action={signup}>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-xs font-semibold text-muted-foreground pl-1">
                이름 <span className="text-blue-500">*</span>
              </label>
              <input
                id="fullName"
                name="fullName"
                type="text"
                required
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="홍길동"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="username" className="text-xs font-semibold text-muted-foreground pl-1">
                아이디 <span className="text-blue-500">*</span>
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
                비밀번호 <span className="text-blue-500">*</span>
                <span className="font-normal text-muted-foreground ml-1">(8자 이상)</span>
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="비밀번호를 입력하세요"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="passwordConfirm" className="text-xs font-semibold text-muted-foreground pl-1">
                비밀번호 확인 <span className="text-blue-500">*</span>
              </label>
              <input
                id="passwordConfirm"
                name="passwordConfirm"
                type="password"
                required
                minLength={8}
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="비밀번호를 다시 입력하세요"
              />
            </div>

            <div className="space-y-1.5 pt-2">
              <label htmlFor="recoveryEmail" className="text-xs font-semibold text-muted-foreground pl-1">
                복구 이메일 <span className="font-normal text-muted-foreground">(선택)</span>
              </label>
              <input
                id="recoveryEmail"
                name="recoveryEmail"
                type="email"
                className="block w-full rounded-2xl bg-muted border-none px-4 py-3.5 text-foreground placeholder-slate-400 focus:bg-card focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all sm:text-sm shadow-inner"
                placeholder="recovery@example.com"
              />
              <p className="text-[11px] text-muted-foreground pt-1 pl-1">비밀번호 분실 시 계정을 찾기 위해 사용됩니다.</p>
            </div>
          </div>

          {searchParams?.error && (
            <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-600 text-center font-medium">
              {SIGNUP_ERROR_MESSAGES[searchParams.error] ?? '회원가입에 실패했습니다. 입력 내용을 확인한 뒤 다시 시도해주세요.'}
            </div>
          )}

          <div className="pt-2">
            <AuthSubmitButton label="회원가입 완료" loadingLabel="가입 처리 중..." />
          </div>
          
          <div className="text-center pt-6">
            <p className="text-sm text-muted-foreground">
              이미 계정이 있으신가요?{' '}
              <Link href="/login" className="font-semibold text-blue-600 hover:text-blue-700 transition-colors">
                로그인
              </Link>
            </p>
            <p className="mt-3 text-[11px] font-mono tracking-tight text-muted-foreground/70">
              Calentask {APP_VERSION_LABEL}
            </p>
          </div>
        </form>
      </div>
    </div>
  )
}
