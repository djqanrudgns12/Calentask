'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { formatDistanceToNow } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import { useDataHub, type TrashItem, type TrashItemType } from '@/hooks/useDataHub'
import { cn } from '@/lib/utils'
import {
  ConfirmAlertDialog,
  EmptyState,
  HairlineRow,
  PageShell,
  PanelHeader,
  SurfacePanel,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const TYPE_CONFIG: Record<
  TrashItemType,
  { label: string; icon: UiGlyphKey; badgeVariant: 'accent' | 'success' | 'neutral' | 'warning' }
> = {
  calendar: { label: '캘린더', icon: 'calendar', badgeVariant: 'accent' },
  agenda: { label: '아젠다', icon: 'checkCircle', badgeVariant: 'success' },
  archive: { label: '아카이브', icon: 'fileText', badgeVariant: 'neutral' },
  anniversary: { label: '기념일', icon: 'anniversary', badgeVariant: 'warning' },
}

const ARCHIVE_BOARD_LABEL: Record<string, string> = {
  document: '문서',
  canvas: '캔버스',
  spreadsheet: '스프레드시트',
  masonry: '메이슨리',
  gallery: '갤러리',
  journal: '일지',
  graph: '그래프',
  media: '미디어',
}

export function TrashView() {
  const {
    trashItems,
    isLoading,
    handleRestore,
    isRestoring,
    handleHardDelete,
    isHardDeleting,
    handleEmptyTrash,
    isEmptyingTrash,
    cleanupExpiredItems,
  } = useDataHub()

  const [activeFilter, setActiveFilter] = useState<TrashItemType | 'all'>('all')
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<TrashItem | null>(null)
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false)
  const [renderNowMs] = useState(() => Date.now())
  const scrollRef = useRef<HTMLDivElement>(null)

  // 앱 진입 시 30일 초과 항목 자동 정리
  useEffect(() => {
    cleanupExpiredItems(30)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filteredItems = useMemo(
    () =>
      activeFilter === 'all'
        ? trashItems
        : trashItems.filter((item) => item.type === activeFilter),
    [activeFilter, trashItems],
  )

  const typeCounts = useMemo(
    () =>
      trashItems.reduce(
        (acc, item) => {
          acc[item.type] = (acc[item.type] || 0) + 1
          return acc
        },
        {} as Record<string, number>,
      ),
    [trashItems],
  )

  const shouldVirtualize = !isLoading && filteredItems.length > 40

  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? filteredItems.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 92,
    overscan: 6,
  })

  const getDaysRemaining = (deletedAt: string) => {
    const deletedDate = new Date(deletedAt)
    const expiryDate = new Date(deletedDate.getTime() + 30 * 24 * 60 * 60 * 1000)
    const remaining = Math.ceil((expiryDate.getTime() - renderNowMs) / (1000 * 60 * 60 * 24))
    return Math.max(0, remaining)
  }

  const getSubtitleText = (item: TrashItem): string | undefined => {
    if (item.type === 'archive') {
      const boardType = typeof item.meta?.boardType === 'string' ? item.meta.boardType : ''
      if (boardType && ARCHIVE_BOARD_LABEL[boardType]) {
        return `${ARCHIVE_BOARD_LABEL[boardType]} 보드`
      }
    }
    return item.subtitle
  }

  const renderTrashRow = (item: TrashItem, withBottomBorder = false) => {
    const config = TYPE_CONFIG[item.type]
    const daysRemaining = getDaysRemaining(item.deletedAt)
    const subtitle = getSubtitleText(item)

    return (
      <HairlineRow
        key={`${item.type}-${item.id}`}
        className={`flex-col sm:flex-row sm:items-center gap-3 py-3 ${
          withBottomBorder ? 'border-b border-[var(--ct-border-hairline)]' : 'border-b-0'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1 w-full">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)]">
            <UiIcon name={config.icon} size={16} />
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={config.badgeVariant}>{config.label}</Badge>
              {Boolean(item.meta?.hasRecurrence) && (
                <Badge variant="accent">
                  <UiIcon name="refresh" size={11} />
                  반복 마스터
                </Badge>
              )}
              <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                {daysRemaining}일 후 영구 삭제
              </span>
            </div>

            <p className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)]">
              {item.title}
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
              {subtitle && <span className="min-w-0 truncate">{subtitle}</span>}
              {subtitle && <span aria-hidden="true">·</span>}
              <span className="whitespace-nowrap shrink-0">
                {formatDistanceToNow(new Date(item.deletedAt), {
                  addSuffix: true,
                  locale: ko,
                })}{' '}
                삭제됨
              </span>
            </div>
          </div>
        </div>

        {/* DEF-14: 복구·영구 삭제 버튼 상시 노출 (hover 전용 숨김 제거) */}
        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleRestore(item)}
            disabled={isRestoring}
            className="flex-1 sm:flex-none whitespace-nowrap shrink-0"
          >
            <UiIcon name="restore" size={13} />
            복구
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setConfirmDeleteItem(item)}
            disabled={isHardDeleting}
            className="flex-1 sm:flex-none whitespace-nowrap shrink-0"
          >
            <UiIcon name="trash" size={13} />
            영구 삭제
          </Button>
        </div>
      </HairlineRow>
    )
  }

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-4 pb-10">
      {/* 30일 만료 안내 배너 */}
      <div className="flex items-center gap-2.5 rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-warning-soft)] px-4 py-3 text-[var(--ct-warning)]">
        <UiIcon name="alert" size={16} className="shrink-0" />
        <p className="text-ct-body font-medium">
          삭제된 항목은 <strong className="font-semibold">30일 후 자동으로 영구 삭제</strong>됩니다.
        </p>
      </div>

      {/* 메인 섹션 */}
      <SurfacePanel className="overflow-hidden flex flex-col">
        <PanelHeader
          icon="trash"
          title="보관된 항목"
          meta={
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              {trashItems.length}건
            </Badge>
          }
          actions={
            trashItems.length > 0 ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setConfirmEmptyOpen(true)}
                disabled={isEmptyingTrash}
                className="whitespace-nowrap shrink-0"
              >
                {isEmptyingTrash ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UiIcon name="trash" size={13} />
                )}
                휴지통 비우기
              </Button>
            ) : undefined
          }
        />

        {/* 필터 바 */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2.5 hide-scrollbar">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[var(--ct-radius-pill)] border px-2.5 py-1 text-ct-control-sm font-semibold whitespace-nowrap shrink-0 transition-colors ct-tnum',
              activeFilter === 'all'
                ? 'border-transparent bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)]'
                : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
            )}
          >
            <UiIcon name="filter" size={12} />
            전체 ({trashItems.length})
          </button>

          {(Object.entries(TYPE_CONFIG) as [TrashItemType, (typeof TYPE_CONFIG)[TrashItemType]][]).map(
            ([type, config]) => {
              const count = typeCounts[type] || 0
              if (count === 0) return null
              const active = activeFilter === type
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setActiveFilter(type)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-[var(--ct-radius-pill)] border px-2.5 py-1 text-ct-control-sm font-semibold whitespace-nowrap shrink-0 transition-colors ct-tnum',
                    active
                      ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                      : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)]',
                  )}
                >
                  <UiIcon name={config.icon} size={12} />
                  {config.label} ({count})
                </button>
              )
            },
          )}
        </div>

        {/* 목록 */}
        <div
          ref={scrollRef}
          className={shouldVirtualize ? 'max-h-[68vh] overflow-y-auto px-4 py-1' : 'px-4 py-1'}
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-ct-body text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              데이터를 불러오는 중…
            </div>
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon="trash"
              title={
                activeFilter === 'all'
                  ? '휴지통이 비어 있습니다'
                  : `${TYPE_CONFIG[activeFilter].label} 항목이 없습니다`
              }
              description="삭제된 항목이 이곳에 안전하게 보관됩니다."
            />
          ) : shouldVirtualize ? (
            <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const item = filteredItems[virtualRow.index]
                if (!item) return null
                return (
                  <div
                    key={`${item.type}-${item.id}`}
                    data-index={virtualRow.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    {renderTrashRow(item, virtualRow.index < filteredItems.length - 1)}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="divide-y divide-[var(--ct-border-hairline)]">
              {filteredItems.map((item) => renderTrashRow(item))}
            </div>
          )}
        </div>
      </SurfacePanel>

      {/* 단건 영구 삭제 확인 */}
      <ConfirmAlertDialog
        open={confirmDeleteItem !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteItem(null)
        }}
        title="영구 삭제 확인"
        description={
          confirmDeleteItem
            ? `'${confirmDeleteItem.title}' 항목을 휴지통에서 완전히 삭제합니다.${
                confirmDeleteItem.type === 'calendar'
                  ? ' 연동된 외부 캘린더(Google/Naver)에서도 함께 삭제됩니다.'
                  : ''
              }`
            : undefined
        }
        confirmLabel="영구 삭제"
        destructive
        onConfirm={() => {
          if (confirmDeleteItem) handleHardDelete(confirmDeleteItem, true)
          setConfirmDeleteItem(null)
        }}
      />

      {/* 휴지통 전체 비우기 확인 */}
      <ConfirmAlertDialog
        open={confirmEmptyOpen}
        onOpenChange={setConfirmEmptyOpen}
        title="휴지통 비우기"
        description={`휴지통에 있는 모든 항목(${trashItems.length}건)을 영구 삭제합니다. 연동된 외부 캘린더(Google/Naver)에서도 함께 삭제되며 되돌릴 수 없습니다.`}
        confirmLabel="모두 영구 삭제"
        destructive
        onConfirm={() => {
          handleEmptyTrash(true)
          setConfirmEmptyOpen(false)
        }}
      />
    </PageShell>
  )
}
