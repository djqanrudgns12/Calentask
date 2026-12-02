'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  useAcademicSources,
  useDeleteAcademicEvents,
  useSearchAcademicEvents,
  useUpdateAcademicEvent,
} from '@/hooks/useCalendarQueries'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ConfirmAlertDialog,
  EmptyState,
  PanelHeader,
  SurfacePanel,
  UiIcon,
} from '@/components/system'

const ALL_SOURCES_VALUE = '__all__'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function AcademicEventTable() {
  const [rawQuery, setRawQuery] = useState('')
  const [query, setQuery] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftDate, setDraftDate] = useState('')
  const [draftTitle, setDraftTitle] = useState('')
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setQuery(rawQuery), 300)
    return () => clearTimeout(t)
  }, [rawQuery])

  const { data: sources = [] } = useAcademicSources()
  const { data: events = [], isLoading } = useSearchAcademicEvents({
    query: query || undefined,
    sourceId: sourceId || undefined,
  })
  const updateEvent = useUpdateAcademicEvent()
  const deleteEvents = useDeleteAcademicEvents()
  const { mutateAsync: deleteEventsMutateAsync } = deleteEvents
  const scrollRef = useRef<HTMLDivElement>(null)

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  const allSelected = events.length > 0 && events.every((e) => selected.has(e.id))
  const toggleSelectAll = () => {
    setSelected(allSelected ? new Set() : new Set(events.map((e) => e.id)))
  }

  const startEdit = useCallback((id: string, date: string, title: string) => {
    setEditingId(id)
    setDraftDate(date)
    setDraftTitle(title)
  }, [])

  const saveEdit = async () => {
    if (!editingId) return
    try {
      await updateEvent.mutateAsync({
        id: editingId,
        patch: { date: draftDate, title: draftTitle },
      })
      setEditingId(null)
      toast.success('수정되었습니다.')
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '수정에 실패했습니다.'))
    }
  }

  const removeOne = useCallback(async (id: string) => {
    try {
      await deleteEventsMutateAsync([id])
      setSelected((prev) => {
        const n = new Set(prev)
        n.delete(id)
        return n
      })
      toast.success('삭제되었습니다.')
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '삭제에 실패했습니다.'))
    }
  }, [deleteEventsMutateAsync])

  const shouldVirtualize = !isLoading && events.length > 40

  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? events.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 45,
    overscan: 8,
  })

  const executeBulkDelete = async () => {
    if (selected.size === 0) return
    try {
      await deleteEvents.mutateAsync(Array.from(selected))
      setSelected(new Set())
      setConfirmBulkDeleteOpen(false)
      toast.success('선택한 학사일정을 삭제했습니다.')
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '삭제에 실패했습니다.'))
    }
  }

  const selectValue = sourceId || ALL_SOURCES_VALUE
  const activeSource = sources.find((s) => s.id === sourceId)
  const sourceLabel = activeSource
    ? activeSource.label || activeSource.url.replace(/^https?:\/\//, '').slice(0, 30)
    : '모든 소스'

  const renderEventRow = (ev: (typeof events)[number], withBottomBorder = false) => (
    <div
      key={ev.id}
      className={`flex items-center gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-[var(--ct-bg-hover)] ${
        withBottomBorder ? 'border-b border-[var(--ct-border-hairline)]' : ''
      }`}
    >
      <Checkbox
        checked={selected.has(ev.id)}
        onCheckedChange={() => toggleSelect(ev.id)}
        aria-label={`${ev.title} 선택`}
      />

      {editingId === ev.id ? (
        <div className="flex flex-1 flex-col sm:flex-row gap-1.5 min-w-0">
          <Input
            type="date"
            value={draftDate}
            onChange={(e) => setDraftDate(e.target.value)}
            className="h-7 w-full sm:w-[140px] ct-tnum"
          />
          <Input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
            autoFocus
            className="h-7 flex-1 min-w-0"
          />
          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={saveEdit}
              disabled={updateEvent.isPending}
              aria-label="저장"
              className="text-[var(--ct-success)] hover:bg-[var(--ct-success-soft)]"
            >
              {updateEvent.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <UiIcon name="check" size={13.5} />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setEditingId(null)}
              aria-label="취소"
            >
              <UiIcon name="close" size={13.5} />
            </Button>
          </div>
        </div>
      ) : (
        <>
          <span className="w-[100px] shrink-0 whitespace-nowrap font-mono text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
            {ev.event_date}
          </span>
          <span className="min-w-0 flex-1 truncate text-ct-body font-medium text-[var(--ct-text-primary)]">
            {ev.title}
          </span>
          {ev.source_label && (
            <Badge
              variant="neutral"
              className="hidden sm:inline-flex max-w-[140px] truncate whitespace-nowrap shrink-0"
            >
              {ev.source_label}
            </Badge>
          )}
          <div className="flex items-center gap-0.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => startEdit(ev.id, ev.event_date, ev.title)}
              aria-label="수정"
              className="opacity-100 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
            >
              <UiIcon name="edit" size={13} />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => removeOne(ev.id)}
              aria-label="삭제"
              className="opacity-100 text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
            >
              <UiIcon name="trash" size={13} />
            </Button>
          </div>
        </>
      )}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* 검색 / 필터 바 */}
      <SurfacePanel className="shrink-0 p-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <UiIcon
              name="search"
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
            />
            <Input
              value={rawQuery}
              onChange={(e) => setRawQuery(e.target.value)}
              placeholder="제목으로 검색…"
              className="pl-8"
            />
          </div>
          <Select
            value={selectValue}
            onValueChange={(value) => {
              setSourceId(!value || value === ALL_SOURCES_VALUE ? '' : value)
            }}
          >
            <SelectTrigger className="w-full sm:w-[220px]">
              <SelectValue>{sourceLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={ALL_SOURCES_VALUE}>모든 소스</SelectItem>
              {sources.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.label || s.url.replace(/^https?:\/\//, '').slice(0, 30)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </SurfacePanel>

      {/* 학사일정 테이블 패널 */}
      <SurfacePanel className="flex flex-1 flex-col min-h-0 overflow-hidden">
        <PanelHeader
          icon="list"
          title="등록된 학사일정"
          meta={`${events.length}건`}
          actions={
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-ct-control-sm font-medium text-[var(--ct-text-secondary)] cursor-pointer whitespace-nowrap shrink-0">
                <Checkbox checked={allSelected} onCheckedChange={toggleSelectAll} />
                전체 선택
              </label>
              {selected.size > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="xs"
                  onClick={() => setConfirmBulkDeleteOpen(true)}
                  disabled={deleteEvents.isPending}
                  className="whitespace-nowrap shrink-0 ct-tnum"
                >
                  <UiIcon name="trash" size={12} />
                  {selected.size}건 삭제
                </Button>
              )}
            </div>
          }
        />

        <div
          ref={scrollRef}
          className={`flex-1 overflow-y-auto ${shouldVirtualize ? '' : 'divide-y divide-[var(--ct-border-hairline)]'}`}
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-ct-body text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              불러오는 중…
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              compact
              icon="school"
              title="등록된 학사일정이 없습니다"
              description="링크 소스 탭에서 구글 시트 링크를 분석해 등록하세요."
            />
          ) : shouldVirtualize ? (
            <div style={{ height: rowVirtualizer.getTotalSize(), position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const ev = events[virtualRow.index]
                if (!ev) return null
                return (
                  <div
                    key={ev.id}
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
                    {renderEventRow(ev, virtualRow.index < events.length - 1)}
                  </div>
                )
              })}
            </div>
          ) : (
            events.map((ev) => renderEventRow(ev))
          )}
        </div>
      </SurfacePanel>

      {/* DEF-12: 일괄 삭제 확인 다이얼로그 */}
      <ConfirmAlertDialog
        open={confirmBulkDeleteOpen}
        onOpenChange={setConfirmBulkDeleteOpen}
        title="선택한 학사일정 삭제"
        description={`선택한 ${selected.size}건의 학사일정을 삭제하시겠습니까? 삭제 후에는 되돌릴 수 없습니다.`}
        confirmLabel="삭제"
        destructive
        onConfirm={executeBulkDelete}
      />
    </div>
  )
}
