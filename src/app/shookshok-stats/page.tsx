import Link from 'next/link'
import { redirect } from 'next/navigation'
import ShookshokStatsDashboard from '@/components/shookshok-stats/ShookshokStatsDashboard'
import { UiIcon } from '@/components/system'
import { StatsError } from '@/lib/posthog-stats/transport'
import { requireShookshokStatsUser } from '@/lib/shookshok-stats/server'

export default async function ShookshokStatsPage() {
  let message = ''
  try {
    await requireShookshokStatsUser()
  } catch (error) {
    if (error instanceof StatsError && error.status === 401) redirect('/login')
    message =
      error instanceof StatsError ? error.message : '로그인 상태를 확인하지 못했습니다.'
  }
  return (
    <main className="min-h-screen bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)]">
      <div className="mx-auto max-w-[1440px] px-4 md:px-8 pt-5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-[var(--ct-radius-control)] px-2 py-1 text-ct-control font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors whitespace-nowrap"
        >
          <UiIcon name="chevronLeft" size={14} />
          <span>Calentask로 돌아가기</span>
        </Link>
      </div>
      {message ? (
        <p role="alert" className="mx-auto max-w-[1440px] p-6 text-ct-body text-[var(--ct-danger)]">
          {message}
        </p>
      ) : (
        <ShookshokStatsDashboard />
      )}
    </main>
  )
}
