'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAddExclusionRule,
  useDeleteExclusionRule,
  useExclusionRules,
} from '@/hooks/useCalendarQueries'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  EmptyState,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function ExclusionRulesPanel() {
  const { data: rules = [], isLoading } = useExclusionRules()
  const addRule = useAddExclusionRule()
  const deleteRule = useDeleteExclusionRule()
  const [keyword, setKeyword] = useState('')

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const k = keyword.trim()
    if (!k) return
    try {
      await addRule.mutateAsync(k)
      setKeyword('')
      toast.success(`'${k}' 제외 규칙을 추가했습니다.`)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '추가에 실패했습니다.'))
    }
  }

  return (
    <SurfacePanel className="max-w-2xl overflow-hidden">
      <PanelHeader icon="filter" title="제외 키워드 규칙" meta={`${rules.length}개`} />

      <div className="p-4 space-y-4">
        <SurfaceWell className="p-3 text-ct-control leading-relaxed text-[var(--ct-text-secondary)]">
          등록·재동기화 시 제목에 아래 키워드가 포함된 일정은 자동으로 제외됩니다. (모든 링크에 공통 적용)
        </SurfaceWell>

        <form onSubmit={handleAdd} className="flex items-center gap-2">
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="예: 좋은수업, 유치원"
            className="flex-1"
          />
          <Button
            type="submit"
            variant="default"
            disabled={addRule.isPending || !keyword.trim()}
            className="whitespace-nowrap shrink-0"
          >
            {addRule.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <UiIcon name="plus" size={14} />
            )}
            추가
          </Button>
        </form>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-ct-body text-[var(--ct-text-muted)]">
            <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
            불러오는 중…
          </div>
        ) : rules.length === 0 ? (
          <SurfaceWell>
            <EmptyState
              compact
              icon="filter"
              title="등록된 제외 규칙이 없습니다"
              description="위 입력창에서 자동으로 걸러낼 키워드를 추가하세요."
            />
          </SurfaceWell>
        ) : (
          <div className="flex flex-wrap gap-2">
            {rules.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1.5 rounded-[var(--ct-radius-pill)] border border-[var(--ct-danger)]/20 bg-[var(--ct-danger-soft)] pl-3 pr-1.5 py-1 text-ct-control font-medium text-[var(--ct-danger)] whitespace-nowrap shrink-0"
              >
                <span>{r.keyword}</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await deleteRule.mutateAsync(r.id)
                    } catch (error: unknown) {
                      toast.error(getErrorMessage(error, '삭제에 실패했습니다.'))
                    }
                  }}
                  aria-label={`${r.keyword} 삭제`}
                  className="inline-flex size-5 items-center justify-center rounded-full opacity-100 transition-colors hover:bg-[var(--ct-bg-hover)] cursor-pointer"
                >
                  <UiIcon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </SurfacePanel>
  )
}
