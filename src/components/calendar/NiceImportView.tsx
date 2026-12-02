'use client'

import { useCallback, useEffect, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { CalendarX2, ClipboardList, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  deleteUploadHistoryOnly,
  deleteUploadHistoryWithActivities,
  getUploadHistory,
  processNiceImport,
  type UploadHistory,
} from '@/app/actions/niceImport'
import { parseNiceFile } from '@/lib/fileParser'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  EmptyState,
  PageShell,
  PanelHeader,
  SpotIllustration,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'

export function NiceImportView() {
  const queryClient = useQueryClient()
  const [isUploading, setIsUploading] = useState(false)
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [history, setHistory] = useState<UploadHistory[]>([])
  const [isLoadingHistory, setIsLoadingHistory] = useState(true)
  const [deleteTarget, setDeleteTarget] = useState<UploadHistory | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const reloadHistory = useCallback(async () => {
    setIsLoadingHistory(true)
    try {
      const data = await getUploadHistory()
      setHistory(data)
    } catch (err) {
      console.error('Failed to fetch upload history', err)
    } finally {
      setIsLoadingHistory(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getUploadHistory()
      .then((data) => {
        if (active) setHistory(data)
      })
      .catch((err) => {
        console.error('Failed to fetch upload history', err)
      })
      .finally(() => {
        if (active) setIsLoadingHistory(false)
      })
    return () => {
      active = false
    }
  }, [])

  const showBanner = useCallback((type: 'success' | 'error', text: string) => {
    setStatusBanner({ type, text })
    if (type === 'success') toast.success(text)
    else toast.error(text)
    setTimeout(() => {
      setStatusBanner((prev) => (prev?.text === text ? null : prev))
    }, 5000)
  }, [])

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      if (acceptedFiles.length === 0) return
      const file = acceptedFiles[0]

      setIsUploading(true)
      try {
        // 1. 브라우저 내 파일 파싱 (fileParser.ts)
        const { recordType, payloads } = await parseNiceFile(file)

        // 2. 서버 액션 호출 (niceImport.ts - Deduplication & Bulk Insert)
        const result = await processNiceImport(payloads, recordType, file.name)

        if (result.success) {
          showBanner(
            'success',
            `총 ${payloads.length}건 확인 · ${result.addedCount}건 추가 완료 (중복 ${result.dupCount}건 제외)`,
          )
          void reloadHistory()
          queryClient.invalidateQueries({ queryKey: ['categories'] })
          queryClient.invalidateQueries({ queryKey: ['activities'] })
        }
      } catch (error: unknown) {
        const err = error as Error
        showBanner('error', err.message || '파일 업로드 중 오류가 발생했습니다.')
      } finally {
        setIsUploading(false)
      }
    },
    [queryClient, reloadHistory, showBanner],
  )

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls'],
    },
    multiple: false,
  })

  const handleDelete = async (mode: 'history-only' | 'with-activities') => {
    if (!deleteTarget || isDeleting) return
    setIsDeleting(true)
    try {
      if (mode === 'history-only') {
        await deleteUploadHistoryOnly(deleteTarget.id)
        showBanner('success', `"${deleteTarget.file_name}" 이력이 삭제되었습니다.`)
      } else {
        await deleteUploadHistoryWithActivities(deleteTarget.id)
        showBanner(
          'success',
          `"${deleteTarget.file_name}" 이력 및 ${deleteTarget.added_count}건의 일정이 휴지통으로 이동되었습니다.`,
        )
        queryClient.invalidateQueries({ queryKey: ['activities'] })
      }
      void reloadHistory()
    } catch (error: unknown) {
      const err = error as Error
      showBanner('error', err.message || '삭제 중 오류가 발생했습니다.')
    } finally {
      setIsDeleting(false)
      setDeleteTarget(null)
    }
  }

  const groupedHistory = history.reduce(
    (acc, curr) => {
      const date = format(new Date(curr.created_at), 'yyyy-MM-dd')
      if (!acc[date]) acc[date] = []
      acc[date].push(curr)
      return acc
    },
    {} as Record<string, UploadHistory[]>,
  )

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-4 pb-10">
      {/* 파일 업로드 패널 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="import"
          title="나이스(NEIS) 복무 파일 가져오기"
          meta="CSV · XLSX · XLS"
        />

        <div className="p-4 space-y-3">
          <div
            {...getRootProps()}
            className={cn(
              'flex flex-col items-center justify-center rounded-[var(--ct-radius-card)] border-2 border-dashed px-6 py-8 text-center transition-colors duration-[150ms] cursor-pointer',
              isDragActive
                ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
                : 'border-[var(--ct-border-strong)] bg-[var(--ct-bg-well)] hover:border-[var(--ct-accent-border)] hover:bg-[var(--ct-bg-hover)]',
            )}
          >
            <input {...getInputProps()} />

            {isUploading ? (
              <div className="flex flex-col items-center gap-3 py-2">
                <Loader2 className="size-8 animate-spin text-[var(--ct-accent)]" />
                <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                  데이터를 분석하고 업로드 중입니다…
                </p>
              </div>
            ) : (
              <div className="pointer-events-none flex flex-col items-center gap-3">
                <SpotIllustration name="import-tray" size={64} alt="나이스 복무 파일 가져오기" />
                <div className="space-y-1">
                  <p className="font-display text-ct-panel font-bold tracking-[-0.015em] text-[var(--ct-text-primary)]">
                    클릭하거나 파일을 이곳에 드래그 앤 드롭
                  </p>
                  <p className="text-ct-meta text-[var(--ct-text-muted)]">
                    지원 확장자: .csv, .xlsx, .xls · 이미 등록된 중복 복무는 자동 제외됩니다.
                  </p>
                </div>
              </div>
            )}
          </div>

          {statusBanner && (
            <div
              role="status"
              className={cn(
                'flex items-center gap-2.5 rounded-[var(--ct-radius-card)] border px-3.5 py-2.5 text-ct-control font-medium',
                statusBanner.type === 'success'
                  ? 'border-[var(--ct-success)]/25 bg-[var(--ct-success-soft)] text-[var(--ct-success)]'
                  : 'border-[var(--ct-danger)]/25 bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]',
              )}
            >
              <UiIcon
                name={statusBanner.type === 'success' ? 'checkCircle' : 'alert'}
                size={15}
                className="shrink-0"
              />
              <span className="min-w-0 flex-1">{statusBanner.text}</span>
            </div>
          )}
        </div>
      </SurfacePanel>

      {/* 업로드 이력 패널 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="fileText"
          title="업로드 이력"
          meta={
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              {history.length}건
            </Badge>
          }
        />

        {isLoadingHistory ? (
          <div className="flex items-center justify-center gap-2 py-12 text-ct-body text-[var(--ct-text-muted)]">
            <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
            이력을 불러오는 중…
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            compact
            icon="fileText"
            title="아직 업로드된 파일이 없습니다"
            description="위 드롭존에서 출장·근무상황 내보내기 파일을 등록하세요."
          />
        ) : (
          <div className="divide-y divide-[var(--ct-border-hairline)]">
            {Object.entries(groupedHistory).map(([date, items]) => (
              <div key={date}>
                <div className="border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-4 py-2 text-ct-meta font-semibold text-[var(--ct-text-secondary)] ct-tnum whitespace-nowrap">
                  {format(new Date(date), 'yyyy년 MM월 dd일')}
                </div>

                <div className="divide-y divide-[var(--ct-border-hairline)]">
                  {items.map((item) => {
                    const isExpanded = expandedIds.has(item.id)
                    const hasPreview = Boolean(item.added_items && item.added_items.length > 0)

                    return (
                      <div key={item.id}>
                        <div className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--ct-bg-hover)]">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <Badge
                              variant={item.record_type === '출장' ? 'accent' : 'warning'}
                              className="whitespace-nowrap shrink-0"
                            >
                              {item.record_type}
                            </Badge>
                            <div className="min-w-0 flex-1">
                              <p
                                className="min-w-0 truncate text-ct-body font-medium text-[var(--ct-text-primary)]"
                                title={item.file_name}
                              >
                                {item.file_name}
                              </p>
                              <p className="mt-0.5 text-ct-meta text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                                {format(new Date(item.created_at), 'a hh:mm')} 업로드
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex flex-col items-end gap-0.5">
                              <button
                                type="button"
                                onClick={() => hasPreview && toggleExpand(item.id)}
                                disabled={!hasPreview}
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-[var(--ct-radius-pill)] bg-[var(--ct-success-soft)] px-2.5 py-0.5 text-ct-micro font-semibold text-[var(--ct-success)] whitespace-nowrap shrink-0 ct-tnum transition-opacity',
                                  hasPreview ? 'cursor-pointer hover:opacity-85' : 'cursor-default',
                                )}
                              >
                                +{item.added_count}건 추가됨
                                {hasPreview && (
                                  <UiIcon
                                    name={isExpanded ? 'chevronUp' : 'chevronDown'}
                                    size={12}
                                  />
                                )}
                              </button>
                              {item.duplicate_count > 0 && (
                                <span className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                                  중복 {item.duplicate_count}건 제외
                                </span>
                              )}
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`${item.file_name} 이력 삭제`}
                              className="opacity-100 shrink-0 text-[var(--ct-text-muted)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)]"
                            >
                              <UiIcon name="trash" size={14} />
                            </Button>
                          </div>
                        </div>

                        {/* 미리보기 아코디언 */}
                        {isExpanded && hasPreview && (
                          <div className="px-4 pb-3.5">
                            <SurfaceWell className="overflow-hidden bg-[var(--ct-bg-canvas)]">
                              <PanelHeader
                                icon="list"
                                title="추가된 일정 미리보기"
                                meta={`${item.added_items.length}건`}
                                className="h-10 bg-[var(--ct-bg-well)]"
                              />
                              <div className="max-h-[200px] overflow-y-auto divide-y divide-[var(--ct-border-hairline)]">
                                {item.added_items.map((entry, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between gap-3 px-3.5 py-2 text-ct-control transition-colors hover:bg-[var(--ct-bg-hover)]"
                                  >
                                    <span className="min-w-0 flex-1 truncate font-medium text-[var(--ct-text-primary)]">
                                      {entry.title}
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap font-mono text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                                      {format(new Date(entry.start_time), 'MM/dd HH:mm')} ~{' '}
                                      {format(new Date(entry.end_time), 'HH:mm')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </SurfaceWell>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      {/* 삭제 경고 다이얼로그 (3지선다: 이력만 / 이력+일정 / 취소) */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-[420px]" showCloseButton={!isDeleting}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UiIcon name="alert" size={16} className="text-[var(--ct-warning)]" />
              업로드 이력 삭제
            </DialogTitle>
            <DialogDescription>
              <strong className="font-semibold text-[var(--ct-text-primary)]">
                &ldquo;{deleteTarget?.file_name}&rdquo;
              </strong>
              을(를) 삭제하시겠습니까?
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => handleDelete('history-only')}
              disabled={isDeleting}
              className="flex items-start gap-3 rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3.5 text-left transition-colors hover:border-[var(--ct-border-strong)] hover:bg-[var(--ct-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <ClipboardList className="mt-0.5 size-4.5 shrink-0 text-[var(--ct-text-secondary)]" />
              <div className="min-w-0">
                <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                  이력만 삭제
                </p>
                <p className="mt-0.5 text-ct-meta text-[var(--ct-text-muted)]">
                  업로드 기록만 제거합니다. 추가된 일정은 캘린더에 유지됩니다.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleDelete('with-activities')}
              disabled={isDeleting}
              className="flex items-start gap-3 rounded-[var(--ct-radius-card)] border border-[var(--ct-danger)]/25 bg-[var(--ct-danger-soft)] p-3.5 text-left transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <CalendarX2 className="mt-0.5 size-4.5 shrink-0 text-[var(--ct-danger)]" />
              <div className="min-w-0">
                <p className="text-ct-body font-semibold text-[var(--ct-danger)]">
                  해당 일정까지 삭제
                </p>
                <p className="mt-0.5 text-ct-meta text-[var(--ct-text-secondary)] ct-tnum">
                  이 업로드로 추가된 {deleteTarget?.added_count}건의 일정도 함께 휴지통으로 이동합니다.
                  <span className="mt-0.5 block text-[var(--ct-warning)]">
                    휴지통에서 복구할 수 있습니다.
                  </span>
                </p>
              </div>
            </button>
          </div>

          {isDeleting && (
            <div className="flex items-center justify-center gap-2 py-1 text-ct-control text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              삭제 중…
            </div>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteTarget(null)}
              disabled={isDeleting}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  )
}
