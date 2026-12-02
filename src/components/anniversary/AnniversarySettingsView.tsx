'use client'

import { useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { Anniversary, AnniversaryPresetType } from '@/utils/anniversaryCalculator'
import { parseBaseDate } from '@/utils/anniversaryDate'
import { SEQUOIA_CATEGORY_SWATCHES } from '@/config/palette'
import { getCategoryBadgeStyle, getCategoryLeftStripStyle } from '@/lib/colorTokens'
import {
  ConfirmAlertDialog,
  EmptyState,
  PageShell,
  PanelHeader,
  SurfacePanel,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DynamicAnniversaryForm } from './DynamicAnniversaryForm'
import { AnniversaryTimeline } from './AnniversaryTimeline'

const SWATCH_HEX = Object.fromEntries(SEQUOIA_CATEGORY_SWATCHES.map((s) => [s.id, s.hex]))

const PRESET_META: Record<
  AnniversaryPresetType,
  { label: string; icon: UiGlyphKey; hex: string }
> = {
  COUPLE: { label: '연인 · 커플', icon: 'anniversary', hex: SWATCH_HEX.berry },
  BIRTHDAY: { label: '생일', icon: 'star', hex: SWATCH_HEX.ochre },
  LUNAR_BIRTHDAY: { label: '음력 생일', icon: 'moon', hex: SWATCH_HEX.ochre },
  EXAM: { label: '시험 · 디데이', icon: 'clock', hex: SWATCH_HEX.cobalt },
  PAYDAY: { label: '월급 · 정기일', icon: 'calendar', hex: SWATCH_HEX.eucalyptus },
  CUSTOM: { label: '직접 설정', icon: 'sparkles', hex: SWATCH_HEX.violet },
}

function getHeroSummary(ann: Anniversary): string {
  // 기준일은 시간대와 무관하게 로컬 자정으로 해석한다('YYYY-MM-DD'를 UTC로 읽으면 하루 밀릴 수 있다).
  const baseDate = parseBaseDate(ann.base_date)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diffDays = Math.floor((today.getTime() - baseDate.getTime()) / (1000 * 60 * 60 * 24))

  if (ann.preset_type === 'COUPLE' || ann.preset_type === 'CUSTOM') {
    if (ann.calculation_rule?.type === 'D_DAY') {
      return diffDays > 0 ? `D+${diffDays}` : diffDays === 0 ? 'D-Day' : `D${diffDays}`
    }
    return diffDays < 0 ? `D${diffDays}` : `D+${diffDays + 1}`
  }
  if (ann.preset_type === 'EXAM') {
    return diffDays > 0 ? `D+${diffDays}` : diffDays === 0 ? 'D-Day' : `D${diffDays}`
  }
  if (ann.preset_type === 'PAYDAY') {
    return '매월 반복'
  }
  return '매년 반복'
}

export function AnniversarySettingsView() {
  const [viewMode, setViewMode] = useState<'grid' | 'timeline'>('grid')
  const [isAdding, setIsAdding] = useState(false)
  const [editingAnn, setEditingAnn] = useState<Anniversary | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Anniversary | null>(null)

  const supabase = createClient()
  const queryClient = useQueryClient()

  // 인증 서버 왕복 없이 로컬 세션에서 사용자 ID를 얻는다(권한은 RLS가 판단).
  const getSessionUserId = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (!session?.user?.id) throw new Error('다시 로그인해 주세요.')
    return session.user.id
  }

  // 기념일이 바뀌면 설정 목록·오버레이·다가오는 기념일(['anniversaries'] 아래)과 월 보기 스냅샷을 함께 갱신한다.
  const invalidateAnniversaryViews = () => {
    queryClient.invalidateQueries({ queryKey: ['anniversaries_list'] })
    queryClient.invalidateQueries({ queryKey: ['anniversaries'] })
    queryClient.invalidateQueries({ queryKey: ['calendar-month'] })
  }

  const { data: anniversaries, isLoading } = useQuery({
    queryKey: ['anniversaries_list'],
    queryFn: async () => {
      const userId = await getSessionUserId()
      const { data, error } = await supabase
        .from('anniversaries')
        .select('*')
        .eq('user_id', userId)
        .is('deleted_at', null)
      if (error) throw error
      return (data || []) as Anniversary[]
    },
  })

  const addMutation = useMutation({
    mutationFn: async (newAnn: Partial<Anniversary>) => {
      const userId = await getSessionUserId()
      const { error } = await supabase
        .from('anniversaries')
        .insert([{ ...newAnn, user_id: userId }])
      if (error) throw error
    },
    onSuccess: () => {
      invalidateAnniversaryViews()
      setIsAdding(false)
      toast.success('새 기념일을 추가했습니다.')
    },
    onError: (err) => {
      console.error('Mutation error:', err)
      toast.error(`저장 중 오류가 발생했습니다: ${err.message}`)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('anniversaries')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      invalidateAnniversaryViews()
      toast.success('기념일을 휴지통으로 이동했습니다.')
    },
    onError: (err) => {
      toast.error(`삭제 중 오류가 발생했습니다: ${err.message}`)
    },
  })

  const editMutation = useMutation({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mutationFn: async (updatedAnn: any) => {
      const userId = await getSessionUserId()
      const { error } = await supabase
        .from('anniversaries')
        .update({
          preset_type: updatedAnn.preset_type,
          title: updatedAnn.title,
          base_date: updatedAnn.base_date,
          is_lunar: updatedAnn.is_lunar,
          calculation_rule: updatedAnn.calculation_rule,
        })
        .eq('id', updatedAnn.id)
        .eq('user_id', userId)
      if (error) throw error
    },
    onSuccess: () => {
      invalidateAnniversaryViews()
      setEditingAnn(null)
      toast.success('기념일을 수정했습니다.')
    },
    onError: (err) => {
      toast.error(`수정 중 오류가 발생했습니다: ${err.message}`)
    },
  })

  if (isAdding || editingAnn) {
    return (
      <PageShell archetype="utility" innerClassName="flex flex-col items-center py-6 pb-12">
        <DynamicAnniversaryForm
          initialData={editingAnn}
          onSubmit={(data) => {
            // 저장 중 다시 누르면 같은 기념일이 두 번 만들어졌다.
            if (addMutation.isPending || editMutation.isPending) return
            if (editingAnn) editMutation.mutate(data)
            else addMutation.mutate(data)
          }}
          onCancel={() => {
            setIsAdding(false)
            setEditingAnn(null)
          }}
        />
      </PageShell>
    )
  }

  const list = anniversaries || []

  return (
    <PageShell archetype="utility" innerClassName="flex flex-col gap-4 pb-10">
      {/* 상단 툴바 패널 */}
      <SurfacePanel className="overflow-hidden">
        <PanelHeader
          icon="anniversary"
          title="기념일 관리"
          meta={
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              {list.length}개
            </Badge>
          }
          actions={
            <div className="flex items-center gap-2">
              <Tabs
                value={viewMode}
                onValueChange={(v) => {
                  if (v === 'grid' || v === 'timeline') setViewMode(v)
                }}
              >
                <TabsList variant="segmented">
                  <TabsTrigger value="grid" className="whitespace-nowrap shrink-0">
                    <UiIcon name="grid" size={13} />
                    그리드
                  </TabsTrigger>
                  <TabsTrigger value="timeline" className="whitespace-nowrap shrink-0">
                    <UiIcon name="list" size={13} />
                    타임라인
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <Button
                type="button"
                size="sm"
                onClick={() => setIsAdding(true)}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="plus" size={14} />
                새 기념일
              </Button>
            </div>
          }
        />
      </SurfacePanel>

      {/* 본문 */}
      {isLoading ? (
        <SurfacePanel className="flex items-center justify-center gap-2 py-16 text-ct-body text-[var(--ct-text-muted)]">
          <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
          기념일을 불러오는 중…
        </SurfacePanel>
      ) : list.length === 0 ? (
        <SurfacePanel>
          <EmptyState
            spot="empty-calendar"
            title="등록된 기념일이 없습니다"
            description="커플 기념일, 생일, 시험 디데이, 정기일 등 소중한 날짜를 등록해 캘린더와 위젯에서 확인하세요."
            action={
              <Button
                type="button"
                size="sm"
                onClick={() => setIsAdding(true)}
                className="whitespace-nowrap shrink-0"
              >
                <UiIcon name="plus" size={14} />
                첫 기념일 추가하기
              </Button>
            }
          />
        </SurfacePanel>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {list.map((ann) => {
            const meta = PRESET_META[ann.preset_type] || PRESET_META.CUSTOM
            const badgeStyle = getCategoryBadgeStyle(meta.hex)
            const stripStyle = getCategoryLeftStripStyle(meta.hex)
            const heroText = getHeroSummary(ann)
            const parsedDate = parseBaseDate(ann.base_date)
            const formattedDate = Number.isNaN(parsedDate.getTime())
              ? ann.base_date
              : format(parsedDate, 'yyyy년 M월 d일 (eee)', { locale: ko })

            return (
              <SurfacePanel
                key={ann.id}
                style={stripStyle}
                className="border-l-[3px] p-4 flex flex-col justify-between gap-4 transition-colors duration-[120ms] hover:border-[var(--ct-border-strong)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-0.5 text-ct-micro font-semibold whitespace-nowrap shrink-0"
                    style={badgeStyle}
                  >
                    <UiIcon name={meta.icon} size={12} />
                    {meta.label}
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${ann.title} 수정`}
                      title="수정"
                      onClick={() => setEditingAnn(ann)}
                    >
                      <UiIcon name="edit" size={13} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${ann.title} 삭제`}
                      title="삭제"
                      onClick={() => setDeleteTarget(ann)}
                      className="hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                    >
                      <UiIcon name="trash" size={13} />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="font-display text-ct-kpi font-bold tracking-[-0.03em] leading-none ct-tnum whitespace-nowrap"
                    style={{ color: meta.hex }}
                  >
                    {heroText}
                  </div>
                  <h3 className="min-w-0 truncate text-ct-panel font-semibold text-[var(--ct-text-primary)]">
                    {ann.title}
                  </h3>
                  <div className="flex items-center gap-1.5 text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                    <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                      {ann.is_lunar ? '음력' : '양력'}
                    </Badge>
                    <span className="truncate">{formattedDate}</span>
                  </div>
                </div>
              </SurfacePanel>
            )
          })}
        </div>
      ) : (
        <SurfacePanel className="p-4 md:p-5">
          <AnniversaryTimeline
            anniversaries={list}
            onEdit={setEditingAnn}
            onDelete={(id) => {
              const target = list.find((a) => a.id === id)
              if (target) setDeleteTarget(target)
            }}
          />
        </SurfacePanel>
      )}

      <ConfirmAlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="기념일 삭제"
        description={
          deleteTarget
            ? `'${deleteTarget.title}' 기념일을 삭제할까요? 삭제된 항목은 휴지통에서 30일 동안 복구할 수 있습니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (deleteTarget) {
            deleteMutation.mutate(deleteTarget.id)
            setDeleteTarget(null)
          }
        }}
      />
    </PageShell>
  )
}
