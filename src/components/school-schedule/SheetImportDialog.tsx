'use client'

import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EmptyState, SurfaceWell, UiIcon } from '@/components/system'
import { cn } from '@/lib/utils'

export type PreviewItem = { date: string; title: string; note?: string }
export type PreviewTone = 'add' | 'dup' | 'exclude' | 'remove' | 'keep'
export type PreviewGroup = {
  key: string
  label: string
  tone: PreviewTone
  items: PreviewItem[]
}

const TONE_META: Record<
  PreviewTone,
  {
    badgeVariant: 'success' | 'neutral' | 'warning' | 'danger'
    dotClass: string
    textClass: string
  }
> = {
  add: {
    badgeVariant: 'success',
    dotClass: 'bg-[var(--ct-success)]',
    textClass: 'text-[var(--ct-text-primary)]',
  },
  keep: {
    badgeVariant: 'neutral',
    dotClass: 'bg-[var(--ct-text-muted)]',
    textClass: 'text-[var(--ct-text-muted)]',
  },
  dup: {
    badgeVariant: 'warning',
    dotClass: 'bg-[var(--ct-warning)]',
    textClass: 'text-[var(--ct-text-muted)]',
  },
  exclude: {
    badgeVariant: 'danger',
    dotClass: 'bg-[var(--ct-danger)]',
    textClass: 'text-[var(--ct-text-muted)] line-through',
  },
  remove: {
    badgeVariant: 'danger',
    dotClass: 'bg-[var(--ct-danger)]',
    textClass: 'text-[var(--ct-text-muted)] line-through',
  },
}

interface SheetImportDialogProps {
  open: boolean
  title: string
  parser?: 'rule' | 'llm'
  groups: PreviewGroup[]
  confirmLabel: string
  confirmTone?: 'primary' | 'danger'
  loading?: boolean
  emptyHint?: string
  onConfirm: () => void
  onClose: () => void
}

export function SheetImportDialog({
  open,
  title,
  parser,
  groups,
  confirmLabel,
  confirmTone = 'primary',
  loading,
  emptyHint,
  onConfirm,
  onClose,
}: SheetImportDialogProps) {
  const totalItems = groups.reduce((s, g) => s + g.items.length, 0)

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !loading) onClose()
      }}
    >
      <DialogContent
        showCloseButton={!loading}
        className="sm:max-w-lg p-0 overflow-hidden max-h-[85vh] flex flex-col gap-0"
      >
        <DialogHeader className="px-5 py-4 pr-11 border-b border-[var(--ct-border-hairline)] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <DialogTitle className="min-w-0 truncate">{title}</DialogTitle>
            {parser && (
              <Badge
                variant={parser === 'rule' ? 'accent' : 'neutral'}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name={parser === 'rule' ? 'sparkles' : 'sliders'} size={11} />
                {parser === 'rule' ? '규칙 파서' : 'Gemini'}
              </Badge>
            )}
          </div>
          <DialogDescription className="sr-only">
            구글 시트 분석 및 동기화 미리보기
          </DialogDescription>
        </DialogHeader>

        {/* 요약 배지 바 */}
        <div className="flex flex-wrap gap-1.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-5 py-3 shrink-0">
          {groups.map((g) => (
            <Badge
              key={g.key}
              variant={TONE_META[g.tone].badgeVariant}
              className="ct-tnum whitespace-nowrap shrink-0"
            >
              <span className={cn('size-1.5 rounded-full', TONE_META[g.tone].dotClass)} />
              {g.label} {g.items.length}
            </Badge>
          ))}
        </div>

        {/* 상세 목록 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {totalItems === 0 ? (
            <EmptyState
              compact
              icon="checkCircle"
              title={emptyHint || '표시할 항목이 없습니다.'}
            />
          ) : (
            groups
              .filter((g) => g.items.length > 0)
              .map((g) => (
                <div key={g.key} className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className={cn('size-2 rounded-full shrink-0', TONE_META[g.tone].dotClass)} />
                    <span className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                      {g.label}
                    </span>
                    <span className="text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                      ({g.items.length})
                    </span>
                  </div>

                  <SurfaceWell className="divide-y divide-[var(--ct-border-hairline)] overflow-hidden">
                    {g.items.map((it, i) => (
                      <div
                        key={`${g.key}-${i}`}
                        className="flex items-start gap-2.5 px-3 py-2 text-ct-control transition-colors hover:bg-[var(--ct-bg-hover)]"
                      >
                        <span className="inline-flex items-center gap-1 font-mono text-ct-meta text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0 mt-0.5">
                          <UiIcon name="calendar" size={12.5} />
                          {it.date.slice(5)}
                        </span>
                        <span className={cn('min-w-0 flex-1 leading-snug', TONE_META[g.tone].textClass)}>
                          {it.title}
                          {it.note && (
                            <span className="ml-1.5 text-ct-meta text-[var(--ct-text-muted)]">
                              · {it.note}
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                  </SurfaceWell>
                </div>
              ))
          )}
        </div>

        {/* 푸터 */}
        <div className="flex items-center justify-end gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={loading}
            className="whitespace-nowrap shrink-0"
          >
            취소
          </Button>
          <Button
            type="button"
            variant={confirmTone === 'danger' ? 'destructive' : 'default'}
            size="sm"
            onClick={onConfirm}
            disabled={loading}
            className="whitespace-nowrap shrink-0"
          >
            {loading && <Loader2 className="size-3.5 animate-spin" />}
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
