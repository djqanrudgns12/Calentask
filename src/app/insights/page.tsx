import Link from 'next/link'
import InsightsClient from './InsightsClient'
import { UiIcon } from '@/components/system'

export default async function InsightsPage() {
  return (
    <div className="min-h-screen bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)]">
      <header className="sticky top-0 z-10 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)]">
        <div className="mx-auto flex h-12 max-w-[1360px] items-center justify-between gap-3 px-4 md:px-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-[var(--ct-radius-control)] px-2 py-1 text-ct-control font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] transition-colors whitespace-nowrap shrink-0"
          >
            <UiIcon name="chevronLeft" size={14} />
            <span>캘린더로 돌아가기</span>
          </Link>
          <span className="text-ct-meta font-semibold text-[var(--ct-text-muted)] whitespace-nowrap shrink-0">
            인사이트
          </span>
        </div>
      </header>

      <main>
        <InsightsClient />
      </main>
    </div>
  )
}
