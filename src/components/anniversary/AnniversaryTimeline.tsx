'use client'

import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import type { Anniversary, AnniversaryPresetType } from '@/utils/anniversaryCalculator'
import { SEQUOIA_CATEGORY_SWATCHES } from '@/config/palette'
import { getCategoryBadgeStyle } from '@/lib/colorTokens'
import { EmptyState, SurfaceWell, UiIcon, type UiGlyphKey } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

interface Props {
  anniversaries: Anniversary[]
  onEdit: (ann: Anniversary) => void
  onDelete: (id: string) => void
}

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

function describeCalculationRule(ann: Anniversary): string {
  const rule = ann.calculation_rule
  if (!rule) return '날짜 계산'
  if (rule.type === 'RECURRENCE') {
    const interval = rule.interval ?? 1
    switch (rule.unit) {
      case 'DAY':
        return interval === 1 ? '매일 반복' : `${interval}일마다 반복`
      case 'WEEK':
        return interval === 1 ? '매주 반복' : `${interval}주마다 반복`
      case 'MONTH':
        return interval === 1 ? '매월 반복' : `${interval}개월마다 반복`
      case 'LUNAR_YEAR':
        return '매년 음력 반복'
      case 'YEAR':
      default:
        return interval === 1 ? '매년 반복' : `${interval}년마다 반복`
    }
  }
  switch (rule.type) {
    case 'D_DAY':
      return '디데이 계산'
    case 'DAYS_COUNT':
      return '날짜 수 계산 (1일부터)'
    case 'MONTHS_COUNT':
      return '개월 수 계산'
    case 'WEEKS_COUNT':
      return '주 수 계산'
    case 'YEAR_MONTH_DAY':
      return '연·월·일 표기'
    default:
      return '기념일 계산'
  }
}

export function AnniversaryTimeline({ anniversaries, onEdit, onDelete }: Props) {
  if (anniversaries.length === 0) {
    return (
      <EmptyState
        spot="empty-calendar"
        title="등록된 기념일이 없습니다"
        description="새 기념일을 추가하면 시간 흐름에 따라 타임라인으로 확인할 수 있습니다."
      />
    )
  }

  const sorted = [...anniversaries].sort(
    (a, b) => new Date(a.base_date).getTime() - new Date(b.base_date).getTime(),
  )

  return (
    <div className="relative max-w-2xl mx-auto py-3">
      {/* 수직 레일 */}
      <div className="absolute left-4 top-5 bottom-5 w-px bg-[var(--ct-border-hairline)]" />

      <div className="space-y-4">
        {sorted.map((ann) => {
          const meta = PRESET_META[ann.preset_type] || PRESET_META.CUSTOM
          const badgeStyle = getCategoryBadgeStyle(meta.hex)
          const parsedDate = new Date(ann.base_date)
          const formattedDate = Number.isNaN(parsedDate.getTime())
            ? ann.base_date
            : format(parsedDate, 'yyyy년 M월 d일 (eee)', { locale: ko })

          return (
            <div key={ann.id} className="relative pl-10">
              {/* 타임라인 도트 */}
              <div
                className="absolute left-[11px] top-4 size-2.5 rounded-full ring-4 ring-[var(--ct-bg-canvas)]"
                style={{ backgroundColor: meta.hex }}
              />

              <SurfaceWell className="p-4 transition-colors hover:border-[var(--ct-border-strong)]">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className="inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0"
                      style={badgeStyle}
                    >
                      <UiIcon name={meta.icon} size={11} />
                      {meta.label}
                    </span>
                    <Badge variant="neutral" className="whitespace-nowrap shrink-0">
                      {ann.is_lunar ? '음력' : '양력'}
                    </Badge>
                    <span className="text-[12.5px] font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
                      {formattedDate}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${ann.title} 수정`}
                      title="수정"
                      onClick={() => onEdit(ann)}
                    >
                      <UiIcon name="edit" size={13} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${ann.title} 삭제`}
                      title="삭제"
                      onClick={() => onDelete(ann.id)}
                      className="hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                    >
                      <UiIcon name="trash" size={13} />
                    </Button>
                  </div>
                </div>

                <h4 className="min-w-0 truncate text-[14.5px] font-semibold text-[var(--ct-text-primary)]">
                  {ann.title}
                </h4>

                <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-[var(--ct-text-secondary)]">
                  <UiIcon name="refresh" size={12} className="text-[var(--ct-text-muted)]" />
                  <span>{describeCalculationRule(ann)}</span>
                </p>
              </SurfaceWell>
            </div>
          )
        })}
      </div>
    </div>
  )
}
