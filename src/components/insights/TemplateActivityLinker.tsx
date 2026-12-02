'use client'

import { useState, useMemo } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Link2, Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { EmptyState, UiIcon } from '@/components/system'
import { cn } from '@/lib/utils'
import {
  useSearchActivitiesForLinking,
  useLinkActivity,
  useUnlinkActivity,
} from '@/hooks/useInsightsQueries'
import { useDebounce } from '@/hooks/useDebounce'

interface TemplateActivityLinkerProps {
  isOpen: boolean
  onClose: () => void
  templateId: string
  templateTitle: string
}

export default function TemplateActivityLinker({
  isOpen,
  onClose,
  templateId,
  templateTitle,
}: TemplateActivityLinkerProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [showLinkedOnly, setShowLinkedOnly] = useState(false)
  const [localOptimisticLinks, setLocalOptimisticLinks] = useState<
    Record<string, boolean>
  >({})

  const debouncedSearchQuery = useDebounce(searchQuery, 300)

  const { data: searchResults, isLoading } = useSearchActivitiesForLinking(
    isOpen ? templateId : null,
    debouncedSearchQuery,
    dateFrom || undefined,
    dateTo || undefined,
  )
  const { mutate: linkActivity, isPending: isLinking } = useLinkActivity()
  const { mutate: unlinkActivity, isPending: isUnlinking } = useUnlinkActivity()

  const formatDateTime = (iso: string) => {
    const d = new Date(iso)
    return format(d, 'yyyy.MM.dd (EEE) HH:mm', { locale: ko })
  }

  const formatDuration = (minutes: number) => {
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (h === 0) return `${m}분`
    if (m === 0) return `${h}시간`
    return `${h}시간 ${m}분`
  }

  const handleToggle = (
    activityId: string,
    isLinked: boolean,
    isDirectlyCreated: boolean,
  ) => {
    if (isDirectlyCreated) return
    const currentLinkedState =
      localOptimisticLinks[activityId] !== undefined
        ? localOptimisticLinks[activityId]
        : isLinked

    setLocalOptimisticLinks((prev) => ({
      ...prev,
      [activityId]: !currentLinkedState,
    }))

    if (currentLinkedState) {
      unlinkActivity(
        { templateId, activityId },
        {
          onError: () =>
            setLocalOptimisticLinks((prev) => ({ ...prev, [activityId]: true })),
        },
      )
    } else {
      linkActivity(
        { templateId, activityId },
        {
          onError: () =>
            setLocalOptimisticLinks((prev) => ({ ...prev, [activityId]: false })),
        },
      )
    }
  }

  const filteredResults = useMemo(() => {
    if (!searchResults) return []
    const withOptimistic = searchResults.map((act) => ({
      ...act,
      isLinked:
        localOptimisticLinks[act.id] !== undefined
          ? localOptimisticLinks[act.id]
          : act.isLinked,
    }))

    if (showLinkedOnly) {
      return withOptimistic.filter((act) => act.isLinked || act.isDirectlyCreated)
    }
    return withOptimistic
  }, [searchResults, showLinkedOnly, localOptimisticLinks])

  const handleBulkLink = () => {
    if (!filteredResults) return
    const toLink = filteredResults.filter(
      (act) => !act.isLinked && !act.isDirectlyCreated,
    )

    const newLinks = { ...localOptimisticLinks }
    toLink.forEach((act) => {
      newLinks[act.id] = true
    })
    setLocalOptimisticLinks(newLinks)

    toLink.forEach((act) => linkActivity({ templateId, activityId: act.id }))
  }

  const handleBulkUnlink = () => {
    if (!filteredResults) return
    const toUnlink = filteredResults.filter(
      (act) => act.isLinked && !act.isDirectlyCreated,
    )

    const newLinks = { ...localOptimisticLinks }
    toUnlink.forEach((act) => {
      newLinks[act.id] = false
    })
    setLocalOptimisticLinks(newLinks)

    toUnlink.forEach((act) => unlinkActivity({ templateId, activityId: act.id }))
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[520px] max-h-[85dvh] p-0 overflow-hidden flex flex-col gap-0">
        <DialogHeader className="px-5 py-4 pr-12 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Link2 size={15} className="text-[var(--ct-accent)] shrink-0" />
            <span>일정 연결 관리</span>
          </DialogTitle>
          <DialogDescription>
            &apos;{templateTitle}&apos; 템플릿에 일정을 연결하여 통계에 반영합니다.
          </DialogDescription>
        </DialogHeader>

        {/* 검색 필터 */}
        <div className="px-5 py-3 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] space-y-2.5 shrink-0">
          <div className="relative">
            <UiIcon
              name="search"
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)] pointer-events-none"
            />
            <Input
              placeholder="일정 제목으로 검색…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-1.5 min-w-0">
              <UiIcon
                name="calendar"
                size={13}
                className="text-[var(--ct-text-muted)] shrink-0"
              />
              <Input
                type="date"
                aria-label="시작일"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="text-ct-control-sm ct-tnum"
              />
            </div>
            <span className="text-ct-meta text-[var(--ct-text-muted)] shrink-0">~</span>
            <div className="flex-1 min-w-0">
              <Input
                type="date"
                aria-label="종료일"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="text-ct-control-sm ct-tnum"
              />
            </div>
          </div>
        </div>

        {/* 액션 바 */}
        {searchResults && searchResults.length > 0 && (
          <div className="px-5 py-2 border-b border-[var(--ct-border-hairline)] flex items-center justify-between gap-2 shrink-0 bg-[var(--ct-bg-well)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={showLinkedOnly}
                onCheckedChange={(checked) => setShowLinkedOnly(Boolean(checked))}
              />
              <span className="text-ct-control font-semibold text-[var(--ct-text-primary)] select-none whitespace-nowrap">
                연결된 일정만 보기
              </span>
            </label>
            <div className="flex items-center gap-1 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleBulkLink}
                disabled={isLinking}
                className="whitespace-nowrap"
              >
                모두 연결
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleBulkUnlink}
                disabled={isUnlinking}
                className="whitespace-nowrap text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)]"
              >
                모두 해제
              </Button>
            </div>
          </div>
        )}

        {/* 검색 결과 */}
        <div className="flex-1 overflow-y-auto bg-[var(--ct-bg-well)] p-3.5">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              <span className="text-ct-body font-medium">검색 중…</span>
            </div>
          ) : !searchResults || searchResults.length === 0 ? (
            <EmptyState
              icon="calendar"
              compact
              title="검색 결과가 없습니다"
              description="검색어나 날짜 범위를 조정해 보세요."
            />
          ) : (
            <div className="space-y-2">
              {filteredResults.map((act) => {
                const isChecked = act.isDirectlyCreated || act.isLinked
                return (
                  <button
                    key={act.id}
                    type="button"
                    disabled={act.isDirectlyCreated}
                    onClick={() =>
                      handleToggle(act.id, act.isLinked, act.isDirectlyCreated)
                    }
                    className={cn(
                      'w-full text-left p-3 rounded-[var(--ct-radius-card)] border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]',
                      isChecked
                        ? 'bg-[var(--ct-accent-soft)] border-[var(--ct-accent-border)]'
                        : 'bg-[var(--ct-bg-canvas)] border-[var(--ct-border-hairline)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)]',
                      act.isDirectlyCreated ? 'opacity-80 cursor-default' : 'cursor-pointer',
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                          isChecked
                            ? 'border-[var(--ct-accent)] bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]'
                            : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)]',
                        )}
                      >
                        {isChecked && <UiIcon name="check" size={11} />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-1 min-w-0">
                          <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                            {act.title}
                          </span>
                          {act.isDirectlyCreated && (
                            <Badge variant="accent" className="whitespace-nowrap shrink-0">
                              <Link2 size={11} />
                              <span>직접 생성</span>
                            </Badge>
                          )}
                          {act.isLinked && !act.isDirectlyCreated && (
                            <Badge variant="success" className="whitespace-nowrap shrink-0">
                              <Link2 size={11} />
                              <span>수동 연결</span>
                            </Badge>
                          )}
                        </div>
                        <div className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum space-y-0.5">
                          <div>
                            {formatDateTime(act.startTime)} ~{' '}
                            {format(new Date(act.endTime), 'HH:mm')}
                          </div>
                          <div>{formatDuration(act.durationMinutes)}</div>
                        </div>
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0">
          <Button
            type="button"
            variant="default"
            onClick={onClose}
            className="w-full whitespace-nowrap"
          >
            완료
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
