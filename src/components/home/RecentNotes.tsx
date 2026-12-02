'use client'

import { useMemo } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { ko } from 'date-fns/locale'
import { useQuery } from '@tanstack/react-query'
import { useArchiveStore, type BoardItem } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'
import { fetchRecentNotesDirect } from '@/lib/archive-queries'
import {
  SurfacePanel,
  PanelHeader,
  HairlineRow,
  EmptyState,
  MacIcon,
  UiIcon,
  type MacIconKind,
} from '@/components/system'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useSecurityPinStatus } from '@/hooks/useSecurityQueries'

function getBoardMacIconKind(boardType?: string | null): MacIconKind {
  switch (boardType) {
    case 'canvas':
      return 'board-canvas'
    case 'masonry':
      return 'board-gallery'
    case 'table':
      return 'board-sheet'
    case 'kanban':
      return 'board-media'
    case 'journal':
      return 'board-journal'
    case 'graph':
      return 'board-graph'
    case 'calendar':
      return 'board-calendar'
    case 'list':
    default:
      return 'board-document'
  }
}

export function RecentNotes() {
  const tabs = useArchiveStore((s) => s.tabs)
  const items = useArchiveStore((s) => s.items)
  const setActiveTabId = useArchiveStore((s) => s.setActiveTabId)
  const lockPhase = useArchiveStore((s) => s.lockPhase)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  // 2차 비밀번호를 쓰는 사용자는 아카이브에서 잠금을 풀기 전까지 홈에서도 노트를 불러오거나 보여 주지 않는다.
  // 상태를 확인하지 못했을 때도 잠긴 것으로 본다(fail-closed).
  const { data: pinStatus, isLoading: isPinStatusLoading, isError: isPinStatusError } = useSecurityPinStatus()
  const isLockedByPin = isPinStatusLoading || isPinStatusError || (!!pinStatus?.isSetup && lockPhase !== 'unlocked')

  const cachedRecentNotes = useMemo(() => {
    const allItems: (BoardItem & { tabName: string; tabId: string })[] = []

    for (const tab of tabs) {
      const tabItems = items[tab.id] || []
      for (const item of tabItems) {
        allItems.push({
          ...item,
          tabName: tab.name,
          tabId: tab.id,
        })
      }
    }

    return allItems
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 3)
  }, [tabs, items])

  const recentNotesQuery = useQuery({
    queryKey: ['recent-archive-notes'],
    queryFn: fetchRecentNotesDirect,
    staleTime: 5 * 60 * 1000,
    enabled: !isLockedByPin,
  })
  const recentNotes = isLockedByPin ? [] : (recentNotesQuery.data ?? cachedRecentNotes)

  const tabBoardTypeMap = useMemo(
    () => new Map(tabs.map((tab) => [tab.id, tab.board_type])),
    [tabs],
  )

  const handleNoteClick = (tabId: string) => {
    setActiveTabId(tabId)
    setViewMode('archive_notes')
  }

  const handleViewAll = () => {
    setViewMode('archive_notes')
  }

  const getPreview = (content: string | undefined) => {
    if (!content) return '내용 없음'
    const stripped = content.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()
    return stripped || '내용 없음'
  }

  return (
    <SurfacePanel className="overflow-hidden">
      <PanelHeader
        icon="notes"
        title="최근 노트"
        meta={isLockedByPin ? '잠김' : recentNotes.length > 0 ? `${recentNotes.length}개` : '0개'}
        actions={
          recentNotes.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleViewAll}
              className="whitespace-nowrap shrink-0"
            >
              <span>전체 보기</span>
              <UiIcon name="chevronRight" size={13.5} />
            </Button>
          ) : undefined
        }
      />

      {isLockedByPin ? (
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]">
              <UiIcon name="lock" size={15} />
            </span>
            <span className="text-ct-body font-medium text-[var(--ct-text-secondary)] truncate">
              {isPinStatusLoading ? '노트 잠금 상태를 확인하는 중…' : '2차 비밀번호로 보호 중'}
            </span>
          </div>
          {!isPinStatusLoading && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleViewAll}
              className="whitespace-nowrap shrink-0"
            >
              잠금 해제
            </Button>
          )}
        </div>
      ) : recentNotes.length === 0 ? (
        <EmptyState
          icon="fileText"
          compact
          title="아직 작성한 노트가 없어요"
          description="아이디어와 기록을 노트에 남겨 보세요."
          action={
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleViewAll}
              className="whitespace-nowrap shrink-0"
            >
              노트 작성하러 가기
            </Button>
          }
        />
      ) : (
        <div className="px-4 py-1">
          {recentNotes.map((note) => {
            const iconKind = getBoardMacIconKind(tabBoardTypeMap.get(note.tabId))
            return (
              <HairlineRow
                key={note.id}
                role="button"
                tabIndex={0}
                onClick={() => handleNoteClick(note.tabId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleNoteClick(note.tabId)
                  }
                }}
                className="cursor-pointer rounded-[var(--ct-radius-control)] px-2 -mx-2 hover:bg-[var(--ct-bg-hover)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <MacIcon kind={iconKind} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="text-ct-body font-semibold text-[var(--ct-text-primary)] truncate">
                      {note.title || '무제'}
                    </p>
                    <p className="text-ct-meta text-[var(--ct-text-muted)] truncate mt-0.5">
                      {getPreview(note.content)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="neutral" className="hidden sm:inline-flex max-w-[120px] truncate">
                    {note.tabName}
                  </Badge>
                  <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] whitespace-nowrap ct-tnum">
                    {formatDistanceToNow(new Date(note.updatedAt), { addSuffix: true, locale: ko })}
                  </span>
                  <UiIcon
                    name="chevronRight"
                    size={14}
                    className="text-[var(--ct-text-muted)] shrink-0"
                  />
                </div>
              </HairlineRow>
            )
          })}
        </div>
      )}
    </SurfacePanel>
  )
}
