'use client'

import { useState } from 'react'
import { format } from 'date-fns'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AcademicSource } from '@/app/actions/academicData'
import { useCategories, useUpdateAcademicSource } from '@/hooks/useCalendarQueries'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SurfacePanel, UiIcon } from '@/components/system'

interface Props {
  source: AcademicSource
  onResync: (source: AcademicSource) => void
  onDelete: (source: AcademicSource) => void
  resyncing?: boolean
}

const NO_CATEGORY_VALUE = '__none__'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function AcademicSourceCard({ source, onResync, onDelete, resyncing }: Props) {
  const { data: categories = [] } = useCategories()
  const updateSource = useUpdateAcademicSource()
  const [editingLabel, setEditingLabel] = useState(false)
  const [labelDraft, setLabelDraft] = useState(source.label || '')

  const realCategories = categories.filter(
    (c) => c.user_id !== 'system' && !c.id.startsWith('temp-'),
  )
  const kindLabel =
    source.sheet_kind === 'weekly' ? '주간' : source.sheet_kind === 'monthly' ? '월중' : '자동'

  const saveLabel = async () => {
    try {
      await updateSource.mutateAsync({
        sourceId: source.id,
        patch: { label: labelDraft.trim() || null },
      })
      setEditingLabel(false)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '저장에 실패했습니다.'))
    }
  }

  const changeCategory = async (value: string | null) => {
    const categoryId = !value || value === NO_CATEGORY_VALUE ? null : value
    try {
      await updateSource.mutateAsync({
        sourceId: source.id,
        patch: { category_id: categoryId },
      })
      toast.success(
        categoryId ? '메인 캘린더 노출 카테고리를 설정했습니다.' : '메인 캘린더 노출을 해제했습니다.',
      )
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '변경에 실패했습니다.'))
    }
  }

  const shortUrl = source.url.replace(/^https?:\/\//, '').slice(0, 48)
  const selectedCategoryValue = source.category_id || NO_CATEGORY_VALUE
  const selectedCategory = realCategories.find((c) => c.id === source.category_id)
  const selectedCategoryLabel = selectedCategory
    ? `메인에 표시 · ${selectedCategory.name}`
    : '메인 캘린더에 표시 안 함 (학사일정 탭 전용)'

  return (
    <SurfacePanel className="flex flex-col gap-3 p-4 shadow-[var(--ct-shadow-xs)]">
      {/* 제목 / 별칭 */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {editingLabel ? (
            <div className="flex items-center gap-1.5">
              <Input
                value={labelDraft}
                onChange={(e) => setLabelDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveLabel()}
                placeholder="별칭 (예: 6월 월중계획)"
                autoFocus
                className="h-8 flex-1 text-ct-control"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={saveLabel}
                aria-label="저장"
                className="text-[var(--ct-success)] hover:bg-[var(--ct-success-soft)]"
              >
                <UiIcon name="check" size={13.5} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => {
                  setEditingLabel(false)
                  setLabelDraft(source.label || '')
                }}
                aria-label="취소"
              >
                <UiIcon name="close" size={13.5} />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1 min-w-0">
              <h3 className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                {source.label || '제목 없는 링크'}
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setEditingLabel(true)}
                aria-label="별칭 수정"
                className="opacity-100 shrink-0 text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
              >
                <UiIcon name="edit" size={13} />
              </Button>
            </div>
          )}

          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 inline-flex max-w-full items-center gap-1 text-ct-meta text-[var(--ct-accent)] hover:underline"
          >
            <UiIcon name="externalLink" size={12.5} className="shrink-0" />
            <span className="truncate">{shortUrl}…</span>
          </a>
        </div>

        <Badge variant="accent" className="whitespace-nowrap shrink-0 ct-tnum">
          {source.year}년 · {kindLabel}
        </Badge>
      </div>

      {/* 메타 정보 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <UiIcon name="fileText" size={12} />
          {source.event_count}건
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <UiIcon name="calendar" size={12} />
          {format(new Date(source.created_at), 'yy.MM.dd HH:mm')} 등록
        </span>
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <UiIcon name="clock" size={12} />
          {source.last_synced_at
            ? `${format(new Date(source.last_synced_at), 'yy.MM.dd HH:mm')} 동기화`
            : '미동기화'}
        </span>
      </div>

      {/* 메인 캘린더 노출 카테고리 */}
      <div className="flex items-center gap-2">
        <UiIcon name="tag" size={13.5} className="shrink-0 text-[var(--ct-text-muted)]" />
        <Select value={selectedCategoryValue} onValueChange={changeCategory}>
          <SelectTrigger size="sm" className="flex-1 min-w-0">
            <SelectValue>{selectedCategoryLabel}</SelectValue>
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value={NO_CATEGORY_VALUE}>
              메인 캘린더에 표시 안 함 (학사일정 탭 전용)
            </SelectItem>
            {realCategories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                메인에 표시 · {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* 상시 노출 관리 액션 (DEF-14) */}
      <div className="flex items-center gap-2 pt-0.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onResync(source)}
          disabled={resyncing}
          className="flex-1 whitespace-nowrap"
        >
          {resyncing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <UiIcon name="refresh" size={13.5} />
          )}
          재동기화
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => onDelete(source)}
          className="opacity-100 whitespace-nowrap shrink-0"
        >
          <UiIcon name="trash" size={13.5} />
          연결 해제
        </Button>
      </div>
    </SurfacePanel>
  )
}
