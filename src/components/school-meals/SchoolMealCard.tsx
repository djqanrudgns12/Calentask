'use client'

import { useState } from 'react'
import { format } from 'date-fns'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { EmptyState, SurfacePanel, SurfaceWell, UiIcon } from '@/components/system'
import { cn } from '@/lib/utils'
import { getSchoolMeals, type MealInfo } from './neisUtils'
import {
  CARD_COLORS,
  getSchoolBadgeStyle,
  getSchoolTintVars,
  resolveSchoolColorHex,
} from './colorUtils'

export interface SchoolConfig {
  id: string
  officeCode: string
  schoolCode: string
  schoolName: string
  themeColor: string
  hmpgAdres?: string
}

interface Props {
  config: SchoolConfig
  currentDate: Date
  onChangeSchool: (id: string) => void
  onChangeColor: (id: string, color: string) => void
  onDelete: (id: string) => void
}

function parseAllergens(text: string): string[] {
  const items = text
    .split(/\d+\.\s*/)
    .filter(Boolean)
    .map((s) => s.trim())
  if (items.length <= 1 && text.includes(',')) {
    return text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return items.length > 0 ? items : [text]
}

function formatCaloriesLabel(calories: string): string {
  return calories.replace('Kcal', 'kcal')
}

export function SchoolMealCard({
  config,
  currentDate,
  onChangeSchool,
  onChangeColor,
  onDelete,
}: Props) {
  const [showDetails, setShowDetails] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  const dateStr = format(currentDate, 'yyyyMMdd')
  const { data: meals = [], isLoading } = useQuery<MealInfo[]>({
    queryKey: ['school_meals', config.officeCode, config.schoolCode, dateStr],
    queryFn: () => getSchoolMeals(config.officeCode, config.schoolCode, dateStr),
    staleTime: 1000 * 60 * 60 * 6,
    gcTime: 1000 * 60 * 60 * 24,
    refetchOnWindowFocus: false,
  })

  const resolvedHex = resolveSchoolColorHex(config.themeColor)
  const tintVars = getSchoolTintVars(config.themeColor)
  const badgeStyle = getSchoolBadgeStyle(config.themeColor)

  const homepageHref = config.hmpgAdres
    ? config.hmpgAdres.startsWith('http')
      ? config.hmpgAdres
      : `http://${config.hmpgAdres}`
    : `https://search.naver.com/search.naver?query=${encodeURIComponent(config.schoolName + ' 홈페이지')}`

  return (
    <SurfacePanel
      style={tintVars}
      className="flex h-full flex-col overflow-hidden shadow-[var(--ct-shadow-xs)]"
    >
      {/* 상단 학교 식별 컬러 스트립 */}
      <div className="h-[3px] w-full shrink-0" style={{ backgroundColor: resolvedHex }} />

      {/* 학교 카드 헤더 */}
      <div
        className="flex items-start justify-between gap-2 border-b border-[var(--ct-border-hairline)] px-4 py-3"
        style={{ backgroundColor: 'var(--item-bg-soft)' }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: resolvedHex }}
              aria-hidden="true"
            />
            <h3
              className="font-display min-w-0 truncate whitespace-nowrap text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)]"
              title={config.schoolName}
            >
              {config.schoolName}
            </h3>
          </div>
          <a
            href={homepageHref}
            target="_blank"
            rel="noopener noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-ct-meta font-medium text-[var(--ct-text-muted)] transition-colors hover:text-[var(--ct-accent)] whitespace-nowrap"
          >
            <UiIcon name="externalLink" size={13} />
            홈페이지 바로가기
          </a>
        </div>

        {/* 설정 메뉴 (모바일/터치에서도 항상 접근 가능) */}
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${config.schoolName} 설정`}
                onPointerDown={(e) => e.stopPropagation()}
                className="shrink-0 opacity-100 text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]"
              />
            }
          >
            <UiIcon name="sliders" size={15} />
          </PopoverTrigger>
          <PopoverContent className="w-56 p-2.5" align="end">
            <div className="space-y-1.5">
              <div className="px-1 text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                카드 색상
              </div>
              <div className="flex items-center justify-between gap-1.5 px-1 pb-1.5">
                {CARD_COLORS.map((hex) => {
                  const isActive = resolvedHex.toLowerCase() === hex.toLowerCase()
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onChangeColor(config.id, hex)}
                      aria-label={`색상 ${hex}`}
                      style={{ backgroundColor: hex }}
                      className={cn(
                        'flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-transform cursor-pointer hover:scale-105',
                        isActive ? 'border-[var(--ct-text-primary)] scale-105' : 'border-transparent',
                      )}
                    >
                      {isActive && (
                        <UiIcon name="check" size={11} strokeWidth={2.5} className="text-[var(--ct-accent-fg)]" />
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="h-px bg-[var(--ct-border-hairline)]" />

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMenuOpen(false)
                  onChangeSchool(config.id)
                }}
                className="w-full justify-start whitespace-nowrap"
              >
                <UiIcon name="refresh" size={13.5} />
                학교 변경
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMenuOpen(false)
                  onDelete(config.id)
                }}
                className="w-full justify-start whitespace-nowrap text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)]"
              >
                <UiIcon name="trash" size={13.5} />
                카드 삭제
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {/* 급식 식단 본문 */}
      <div className="flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 text-[var(--ct-text-muted)]">
            <Loader2 className="size-6 animate-spin text-[var(--ct-accent)]" />
            <p className="text-ct-control font-medium">식단을 불러오는 중…</p>
          </div>
        ) : meals.length === 0 ? (
          <EmptyState
            compact
            icon="meals"
            title="급식 정보가 없습니다"
            description="해당 날짜에는 등록된 식단이 없어요."
          />
        ) : (
          <div className="space-y-4">
            {meals.map((meal, idx) => (
              <div key={`${meal.mealType}-${idx}`} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge style={badgeStyle} className="whitespace-nowrap shrink-0">
                    <UiIcon name="meals" size={12} />
                    {meal.mealType}
                  </Badge>
                  {meal.calories && (
                    <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                      {formatCaloriesLabel(meal.calories)}
                    </Badge>
                  )}
                </div>

                {/* Hairline 식단 리스트 */}
                <ul className="divide-y divide-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3">
                  {meal.menuItems.map((item, i) => (
                    <li
                      key={i}
                      className="flex items-center gap-2 py-2 text-ct-body font-medium text-[var(--ct-text-primary)] min-w-0"
                    >
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: resolvedHex }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate" title={item}>
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* 알레르기 상세 정보 */}
                {showDetails && meal.allergies && (
                  <SurfaceWell className="p-3 space-y-2 bg-[var(--ct-bg-canvas)]">
                    <div className="flex items-center gap-1.5 text-ct-meta font-semibold text-[var(--ct-text-secondary)]">
                      <UiIcon name="alert" size={14} className="text-[var(--ct-warning)]" />
                      <span className="whitespace-nowrap">알레르기 유발 물질</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {parseAllergens(meal.allergies).map((allergen, i) => (
                        <Badge
                          key={i}
                          variant="neutral"
                          className="text-ct-micro font-medium whitespace-nowrap shrink-0"
                        >
                          {allergen}
                        </Badge>
                      ))}
                    </div>
                  </SurfaceWell>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 푸터: 식단 요약 & 알레르기 토글 */}
      {meals.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-4 py-2">
          <span className="text-ct-meta font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap shrink-0">
            식단 {meals.length}건
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setShowDetails((prev) => !prev)}
            className="whitespace-nowrap shrink-0 text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]"
          >
            <UiIcon name={showDetails ? 'chevronUp' : 'chevronDown'} size={13} />
            {showDetails ? '알레르기 접기' : '알레르기 보기'}
          </Button>
        </div>
      )}
    </SurfacePanel>
  )
}
