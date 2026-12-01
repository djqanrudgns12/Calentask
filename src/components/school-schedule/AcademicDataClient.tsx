'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  analyzeAcademicSheet,
  resyncAcademicSource,
  type AcademicSource,
  type AnalyzePreview,
  type ResyncPreview,
} from '@/app/actions/academicData'
import {
  useAcademicSources,
  useApplyResyncAcademicSource,
  useDeleteAcademicSource,
  useRegisterAcademicSource,
} from '@/hooks/useCalendarQueries'
import { useCalendarStore } from '@/store/useCalendarStore'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ConfirmAlertDialog,
  EmptyState,
  PageShell,
  PanelHeader,
  SurfacePanel,
  UiIcon,
} from '@/components/system'
import { AcademicEventTable } from './AcademicEventTable'
import { AcademicSourceCard } from './AcademicSourceCard'
import { ExclusionRulesPanel } from './ExclusionRulesPanel'
import { SheetImportDialog, type PreviewGroup } from './SheetImportDialog'

type InnerTab = 'sources' | 'data' | 'rules'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function AcademicDataClient() {
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const [tab, setTab] = useState<InnerTab>('sources')

  const currentYear = new Date().getFullYear()
  const [url, setUrl] = useState('')
  const [year, setYear] = useState(currentYear)
  const [label, setLabel] = useState('')
  const [analyzing, setAnalyzing] = useState(false)

  const [importPreview, setImportPreview] = useState<AnalyzePreview | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const [resyncSource, setResyncSource] = useState<AcademicSource | null>(null)
  const [resyncPreview, setResyncPreview] = useState<ResyncPreview | null>(null)
  const [resyncOpen, setResyncOpen] = useState(false)
  const [resyncingId, setResyncingId] = useState<string | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<AcademicSource | null>(null)

  const { data: sources = [], isLoading: sourcesLoading } = useAcademicSources()
  const registerSource = useRegisterAcademicSource()
  const applyResync = useApplyResyncAcademicSource()
  const deleteSource = useDeleteAcademicSource()

  const handleAnalyze = async () => {
    if (!url.trim()) {
      toast.error('구글 시트 링크를 입력해 주세요.')
      return
    }
    setAnalyzing(true)
    try {
      const preview = await analyzeAcademicSheet(url.trim(), year)
      setImportPreview(preview)
      setImportOpen(true)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '분석에 실패했습니다.'))
    } finally {
      setAnalyzing(false)
    }
  }

  const handleRegister = async () => {
    try {
      const r = await registerSource.mutateAsync({
        url: url.trim(),
        year,
        label: label.trim() || undefined,
      })
      toast.success(
        `추가 ${r.addedCount}건 · 중복 제외 ${r.crossDupCount}건 · 규칙 제외 ${r.excludedCount}건`,
      )
      setImportOpen(false)
      setImportPreview(null)
      setUrl('')
      setLabel('')
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '등록에 실패했습니다.'))
    }
  }

  const handleResync = async (source: AcademicSource) => {
    setResyncingId(source.id)
    try {
      const preview = await resyncAcademicSource(source.id)
      setResyncSource(source)
      setResyncPreview(preview)
      setResyncOpen(true)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '재동기화 분석에 실패했습니다.'))
    } finally {
      setResyncingId(null)
    }
  }

  const handleApplyResync = async () => {
    if (!resyncSource) return
    try {
      const r = await applyResync.mutateAsync(resyncSource.id)
      toast.success(`추가 ${r.addedCount}건 · 삭제 ${r.removedCount}건 반영됨`)
      setResyncOpen(false)
      setResyncPreview(null)
      setResyncSource(null)
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '적용에 실패했습니다.'))
    }
  }

  const confirmDeleteSource = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await deleteSource.mutateAsync(target.id)
      toast.success('연결을 해제하고 관련 일정을 삭제했습니다.')
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, '삭제에 실패했습니다.'))
    }
  }

  const importGroups: PreviewGroup[] = importPreview
    ? [
        { key: 'add', label: '등록 예정', tone: 'add', items: importPreview.toAdd },
        { key: 'dup', label: '다른 소스와 중복', tone: 'dup', items: importPreview.crossDuplicates },
        {
          key: 'ex',
          label: '제외 키워드',
          tone: 'exclude',
          items: importPreview.excluded.map((x) => ({
            date: x.event.date,
            title: x.event.title,
            note: x.keyword,
          })),
        },
      ]
    : []

  const resyncGroups: PreviewGroup[] = resyncPreview
    ? [
        { key: 'add', label: '추가', tone: 'add', items: resyncPreview.added },
        {
          key: 'rm',
          label: '삭제 예정(시트에서 사라짐)',
          tone: 'remove',
          items: resyncPreview.removed.map((r) => ({ date: r.event_date, title: r.title })),
        },
        { key: 'dup', label: '다른 소스와 중복', tone: 'dup', items: resyncPreview.crossDuplicates },
        { key: 'keep', label: '유지(이미 등록됨)', tone: 'keep', items: resyncPreview.unchanged },
      ]
    : []

  const yearOptions = [currentYear - 1, currentYear, currentYear + 1]

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-4 pb-10">
      {/* 상단 요약 + 탭 네비게이션 패널 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="sheet"
          title="학사 시트 데이터 관리"
          meta={
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              소스 {sources.length}개
            </Badge>
          }
          actions={
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setViewMode('school_schedule')}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="school" size={12.5} />
              학사일정 보기
            </Button>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <p className="text-[12.5px] text-[var(--ct-text-muted)]">
            구글 시트 링크로 학사일정을 등록하고, 등록된 데이터를 편집·관리합니다.
          </p>

          <Tabs
            value={tab}
            onValueChange={(value) => {
              if (typeof value === 'string') setTab(value as InnerTab)
            }}
            className="shrink-0"
          >
            <TabsList variant="segmented">
              <TabsTrigger value="sources" className="whitespace-nowrap shrink-0">
                <UiIcon name="sync" size={13} />
                링크 소스
              </TabsTrigger>
              <TabsTrigger value="data" className="whitespace-nowrap shrink-0">
                <UiIcon name="list" size={13} />
                데이터 센터
              </TabsTrigger>
              <TabsTrigger value="rules" className="whitespace-nowrap shrink-0">
                <UiIcon name="filter" size={13} />
                제외 규칙
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </SurfacePanel>

      {/* 탭 본문 */}
      {tab === 'sources' && (
        <div className="space-y-4">
          {/* 링크 등록 카드 */}
          <SurfacePanel className="overflow-hidden">
            <PanelHeader icon="plus" title="구글 시트 링크 등록" meta="주간계획 · 월중계획" />

            <div className="p-4 space-y-2.5">
              <div className="flex flex-col md:flex-row gap-2">
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAnalyze()}
                  placeholder="https://docs.google.com/spreadsheets/d/.../edit?gid=..."
                  className="flex-1 min-w-0"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <Select
                    value={String(year)}
                    onValueChange={(value) => {
                      if (value) setYear(Number(value))
                    }}
                  >
                    <SelectTrigger className="w-[104px]">
                      <SelectValue>{year}년</SelectValue>
                    </SelectTrigger>
                    <SelectContent align="start">
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}년
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Input
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="별칭 (선택)"
                    className="w-full md:w-40"
                  />

                  <Button
                    type="button"
                    variant="default"
                    onClick={handleAnalyze}
                    disabled={analyzing}
                    className="whitespace-nowrap shrink-0"
                  >
                    {analyzing ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <UiIcon name="sparkles" size={13.5} />
                    )}
                    분석
                  </Button>
                </div>
              </div>

              <p className="text-[12px] text-[var(--ct-text-muted)]">
                시트는 &ldquo;링크가 있는 모든 사용자&rdquo; 보기 권한으로 공개되어 있어야 합니다. 주간계획·월중계획 모두 지원합니다.
              </p>
            </div>
          </SurfacePanel>

          {/* 소스 목록 */}
          {sourcesLoading ? (
            <SurfacePanel className="flex items-center justify-center gap-2 py-12 text-[13.5px] text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              불러오는 중…
            </SurfacePanel>
          ) : sources.length === 0 ? (
            <SurfacePanel>
              <EmptyState
                icon="sheet"
                title="등록된 링크가 없습니다"
                description="위 입력창에 구글 시트 링크를 넣고 분석을 실행해 학사일정을 등록하세요."
              />
            </SurfacePanel>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {sources.map((s) => (
                <AcademicSourceCard
                  key={s.id}
                  source={s}
                  onResync={handleResync}
                  onDelete={(source) => setDeleteTarget(source)}
                  resyncing={resyncingId === s.id}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'data' && (
        <div className="min-h-[420px] flex-1 flex flex-col">
          <AcademicEventTable />
        </div>
      )}

      {tab === 'rules' && <ExclusionRulesPanel />}

      {/* 등록 미리보기 다이얼로그 */}
      <SheetImportDialog
        open={importOpen}
        title="시트 분석 결과"
        parser={importPreview?.parser}
        groups={importGroups}
        confirmLabel={`${importPreview?.toAdd.length || 0}건 등록`}
        loading={registerSource.isPending}
        emptyHint="등록할 새 일정이 없습니다."
        onConfirm={handleRegister}
        onClose={() => !registerSource.isPending && setImportOpen(false)}
      />

      {/* 재동기화 미리보기 다이얼로그 */}
      <SheetImportDialog
        open={resyncOpen}
        title={`재동기화 — ${resyncSource?.label || '링크'}`}
        groups={resyncGroups}
        confirmLabel="변경사항 적용"
        confirmTone={resyncPreview && resyncPreview.removed.length > 0 ? 'danger' : 'primary'}
        loading={applyResync.isPending}
        emptyHint="변경된 내용이 없습니다."
        onConfirm={handleApplyResync}
        onClose={() => !applyResync.isPending && setResyncOpen(false)}
      />

      {/* DEF-12: 연결 해제 확인 다이얼로그 */}
      <ConfirmAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="구글 시트 연결 해제"
        description={
          deleteTarget
            ? `'${deleteTarget.label || '이 링크'}'의 연결을 해제하시겠습니까? 이 링크로 등록된 ${deleteTarget.event_count}건의 일정이 함께 삭제됩니다.`
            : undefined
        }
        confirmLabel="연결 해제"
        destructive
        onConfirm={confirmDeleteSource}
      />
    </PageShell>
  )
}
