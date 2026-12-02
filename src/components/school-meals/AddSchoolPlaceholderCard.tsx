'use client'

import { UiIcon } from '@/components/system'

interface Props {
  onClick: () => void
}

export function AddSchoolPlaceholderCard({ onClick }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full min-h-[260px] w-full flex-col items-center justify-center gap-3 rounded-[var(--ct-radius-panel)] border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-bg-well)] p-6 text-center transition-colors duration-[150ms] ease-[var(--ct-ease)] hover:border-[var(--ct-accent-border)] hover:bg-[var(--ct-bg-hover)] cursor-pointer"
    >
      <div className="flex size-11 items-center justify-center rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] shadow-[var(--ct-shadow-xs)] transition-colors duration-[150ms] group-hover:border-[var(--ct-accent-border)] group-hover:bg-[var(--ct-accent-soft)] group-hover:text-[var(--ct-accent)]">
        <UiIcon name="plus" size={20} />
      </div>
      <div className="space-y-1">
        <h3 className="font-display text-ct-panel font-bold tracking-[-0.015em] text-[var(--ct-text-primary)] whitespace-nowrap">
          내 학교 찾기
        </h3>
        <p className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
          클릭하여 학교를 추가하세요 (최대 4개)
        </p>
      </div>
    </button>
  )
}
