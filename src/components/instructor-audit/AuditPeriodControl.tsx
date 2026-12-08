'use client'

import { useState } from 'react'
import { UiIcon } from '@/components/system'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  getYearBasisBounds,
  getYearBasisMonths,
  type AuditNumberingMode,
  type AuditPeriodScope,
  type AuditYearBasis,
  type AuditYearOption,
} from '@/lib/instructorAudit'
import { cn } from '@/lib/utils'

interface AuditPeriodControlProps {
  yearBasis: AuditYearBasis
  academicYear: number
  yearOptions: AuditYearOption[]
  currentDefaultYear: number
  scope: AuditPeriodScope
  selectedMonth: string
  customStart: string
  customEnd: string
  numberingMode: AuditNumberingMode
  onYearBasisChange: (basis: AuditYearBasis) => void
  onAcademicYearChange: (year: number) => void
  onScopeChange: (scope: AuditPeriodScope) => void
  onSelectedMonthChange: (ym: string) => void
  onCustomRangeChange: (start: string, end: string) => void
  onNumberingModeChange: (mode: AuditNumberingMode) => void
}

function getScopeOptions(
  yearBasis: AuditYearBasis,
): readonly { id: AuditPeriodScope; label: string; hint: string }[] {
  if (yearBasis === 'calendar') {
    return [
      { id: 'year', label: '전체', hint: '1월 1일 – 12월 31일' },
      { id: 'sem1', label: '상반기', hint: '1월 1일 – 6월 30일' },
      { id: 'sem2', label: '하반기', hint: '7월 1일 – 12월 31일' },
      { id: 'month', label: '월별', hint: '월 단위 조회' },
      { id: 'custom', label: '직접 지정', hint: '원하는 시작·종료일 지정' },
    ]
  }
  return [
    { id: 'year', label: '전체', hint: '3월 1일 – 익년 2월 말일' },
    { id: 'sem1', label: '1학기', hint: '3월 1일 – 8월 31일' },
    { id: 'sem2', label: '2학기', hint: '9월 1일 – 익년 2월 말일' },
    { id: 'month', label: '월별', hint: '월 단위 조회' },
    { id: 'custom', label: '직접 지정', hint: '원하는 시작·종료일 지정' },
  ]
}

export function AuditPeriodControl({
  yearBasis,
  academicYear,
  yearOptions,
  currentDefaultYear,
  scope,
  selectedMonth,
  customStart,
  customEnd,
  numberingMode,
  onYearBasisChange,
  onAcademicYearChange,
  onScopeChange,
  onSelectedMonthChange,
  onCustomRangeChange,
  onNumberingModeChange,
}: AuditPeriodControlProps) {
  const [yearPopoverOpen, setYearPopoverOpen] = useState(false)

  const currentBounds = getYearBasisBounds(academicYear, yearBasis)
  const scopeOptions = getScopeOptions(yearBasis)

  const months = getYearBasisMonths(academicYear, yearBasis)
  const monthItems = months.map((ym) => {
    const [y, m] = ym.split('-')
    return { value: ym, label: `${y}년 ${Number(m)}월` }
  })
  const activeMonthIndex = months.indexOf(selectedMonth)
  const activeMonthLabel =
    monthItems.find((m) => m.value === selectedMonth)?.label ?? monthItems[0]?.label ?? ''

  const stepMonth = (delta: -1 | 1) => {
    const idx = activeMonthIndex >= 0 ? activeMonthIndex : 0
    const nextIdx = idx + delta
    if (nextIdx >= 0 && nextIdx < months.length) {
      onSelectedMonthChange(months[nextIdx])
      return
    }
    const nextYear = academicYear + (delta < 0 ? -1 : 1)
    const nextMonths = getYearBasisMonths(nextYear, yearBasis)
    onAcademicYearChange(nextYear)
    onSelectedMonthChange(delta < 0 ? nextMonths[nextMonths.length - 1] : nextMonths[0])
  }

  const unitSuffix = yearBasis === 'academic' ? '학년도' : '년'

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* 연도/학년도 스테퍼 + 통합 기준 선택 팝오버 */}
      <div
        className={cn(
          'inline-flex h-8 items-center rounded-[var(--ct-radius-control)] border bg-[var(--ct-bg-canvas)] shadow-[var(--ct-shadow-xs)] transition-colors',
          yearPopoverOpen
            ? 'border-[var(--ct-accent-border)] ring-2 ring-[var(--ct-accent-soft)]'
            : 'border-[var(--ct-border-hairline)] hover:border-[var(--ct-border-strong)]',
        )}
      >
        <button
          type="button"
          aria-label={`이전 ${unitSuffix}`}
          title={`${academicYear - 1}${unitSuffix}로 이동`}
          onClick={() => onAcademicYearChange(academicYear - 1)}
          className="inline-flex h-full w-7 items-center justify-center rounded-l-[5px] border-r border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
        >
          <UiIcon name="chevronLeft" size={13.5} />
        </button>

        <Popover open={yearPopoverOpen} onOpenChange={setYearPopoverOpen}>
          <PopoverTrigger
            type="button"
            aria-label="연도 및 조회 기준 선택"
            title={`${currentBounds.label} (${currentBounds.fullRange})`}
            className="inline-flex h-full items-center gap-1.5 px-2.5 text-ct-micro font-semibold text-[var(--ct-text-primary)] transition-colors hover:bg-[var(--ct-bg-hover)] ct-tnum whitespace-nowrap"
          >
            <UiIcon
              name={yearBasis === 'academic' ? 'school' : 'calendar'}
              size={13.5}
              className="text-[var(--ct-accent)]"
            />
            <span>{currentBounds.label}</span>
            <UiIcon
              name="chevronDown"
              size={12.5}
              className={cn(
                'text-[var(--ct-text-muted)] transition-transform duration-150',
                yearPopoverOpen && 'rotate-180 text-[var(--ct-text-primary)]',
              )}
            />
          </PopoverTrigger>

          <PopoverContent align="start" sideOffset={8} className="w-[312px] gap-0 overflow-hidden p-0">
            {/* 상단: 학년도 vs 연도 기준 전환 */}
            <div className="space-y-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[var(--ct-text-secondary)]">
                  조회 연도 기준
                </span>
                <span className="text-[11px] text-[var(--ct-text-muted)]">자동 저장</span>
              </div>

              <div
                role="radiogroup"
                aria-label="조회 연도 기준"
                className="grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--ct-bg-subtle)] p-[3px]"
              >
                {(
                  [
                    {
                      id: 'academic',
                      title: '학년도',
                      sub: '3월 – 익년 2월',
                      icon: 'school',
                    },
                    {
                      id: 'calendar',
                      title: '연도',
                      sub: '1월 – 12월',
                      icon: 'calendar',
                    },
                  ] as const
                ).map((option) => {
                  const active = yearBasis === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onYearBasisChange(option.id)}
                      className={cn(
                        'flex flex-col items-start gap-0.5 rounded-[6px] px-2.5 py-1.5 text-left transition-all duration-[140ms]',
                        active
                          ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                          : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5 text-ct-micro font-semibold">
                        <UiIcon
                          name={option.icon}
                          size={13}
                          className={active ? 'text-[var(--ct-accent)]' : 'opacity-70'}
                        />
                        <span>{option.title}</span>
                      </span>
                      <span className="text-[11px] leading-tight text-[var(--ct-text-muted)] ct-tnum">
                        {option.sub}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* 중간: 연도 목록 (강사 일정 건수 + 실제 날짜 범위 병기) */}
            <div className="max-h-[244px] space-y-0.5 overflow-y-auto p-1.5">
              {yearOptions.map((opt) => {
                const optBounds = getYearBasisBounds(opt.year, yearBasis)
                const active = opt.year === academicYear
                return (
                  <button
                    key={opt.year}
                    type="button"
                    onClick={() => {
                      onAcademicYearChange(opt.year)
                      setYearPopoverOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-[7px] px-2.5 py-2 text-left transition-colors',
                      active
                        ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-text-primary)]'
                        : 'hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)]',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'text-ct-control-sm ct-tnum',
                            active ? 'font-bold text-[var(--ct-accent)]' : 'font-semibold',
                          )}
                        >
                          {optBounds.label}
                        </span>
                        {opt.isCurrent && (
                          <span className="rounded-full bg-[var(--ct-accent-soft)] px-1.5 py-[1px] text-[10.5px] font-semibold text-[var(--ct-accent)]">
                            현재
                          </span>
                        )}
                      </div>
                      <div className="text-[11.5px] text-[var(--ct-text-muted)] ct-tnum">
                        {optBounds.fullRange}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {opt.sessionCount > 0 ? (
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[11px] font-medium ct-tnum',
                            active
                              ? 'bg-[var(--ct-bg-elevated)] text-[var(--ct-accent)] shadow-[var(--ct-shadow-xs)]'
                              : 'bg-[var(--ct-bg-subtle)] text-[var(--ct-text-secondary)]',
                          )}
                        >
                          {opt.sessionCount}건
                        </span>
                      ) : (
                        <span className="text-[11px] text-[var(--ct-text-muted)] opacity-70">
                          기록 없음
                        </span>
                      )}
                      <span className="inline-flex size-4 items-center justify-center">
                        {active && (
                          <UiIcon name="check" size={14} className="text-[var(--ct-accent)]" />
                        )}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* 하단: 기준 안내 + 당해 연도 빠른 복귀 */}
            <div className="flex items-center justify-between gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-3.5 py-2">
              <span className="text-[11px] text-[var(--ct-text-muted)]">
                {yearBasis === 'academic'
                  ? '1·2학기 및 3월 누적 기준'
                  : '상·하반기 및 1월 누적 기준'}
              </span>
              {academicYear !== currentDefaultYear && (
                <button
                  type="button"
                  onClick={() => {
                    onAcademicYearChange(currentDefaultYear)
                    setYearPopoverOpen(false)
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-[5px] bg-[var(--ct-bg-elevated)] px-2 py-1 text-[11px] font-semibold text-[var(--ct-accent)] shadow-[var(--ct-shadow-xs)] ring-1 ring-[var(--ct-border-hairline)] transition-colors hover:bg-[var(--ct-accent-soft)]"
                >
                  <UiIcon name="restore" size={11} />
                  <span>{yearBasis === 'academic' ? '이번 학년도' : '올해로'}</span>
                </button>
              )}
            </div>
          </PopoverContent>
        </Popover>

        <button
          type="button"
          aria-label={`다음 ${unitSuffix}`}
          title={`${academicYear + 1}${unitSuffix}로 이동`}
          onClick={() => onAcademicYearChange(academicYear + 1)}
          className="inline-flex h-full w-7 items-center justify-center rounded-r-[5px] border-l border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
        >
          <UiIcon name="chevronRight" size={13.5} />
        </button>
      </div>

      {/* 기간 범위 세그먼트 */}
      <div
        role="group"
        aria-label="기간 범위"
        className="inline-flex max-w-full items-center gap-[1px] overflow-x-auto rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2px]"
      >
        {scopeOptions.map((opt) => {
          const active = scope === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.hint}
              onClick={() => onScopeChange(opt.id)}
              className={cn(
                'h-[28px] whitespace-nowrap rounded-[5.5px] px-2.5 text-ct-micro transition-[background-color,color,box-shadow] duration-[120ms]',
                active
                  ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                  : 'font-medium text-[var(--ct-text-secondary)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {opt.label}
            </button>
          )
        })}
      </div>

      {/* 월별 스테퍼 + 선택기 */}
      {scope === 'month' && (
        <div className="inline-flex h-8 items-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shadow-[var(--ct-shadow-xs)]">
          <button
            type="button"
            aria-label="이전 달"
            onClick={() => stepMonth(-1)}
            className="inline-flex h-full w-7 items-center justify-center rounded-l-[5px] border-r border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
          >
            <UiIcon name="chevronLeft" size={13} />
          </button>

          <Select
            items={monthItems}
            value={selectedMonth}
            onValueChange={(value) => {
              if (typeof value === 'string') {
                onSelectedMonthChange(value)
              }
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label="월 선택"
              className="h-full min-w-[104px] rounded-none border-0 bg-transparent px-2 text-ct-micro font-semibold shadow-none ct-tnum focus-visible:ring-0"
            >
              <SelectValue>{activeMonthLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent align="start">
              {monthItems.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <button
            type="button"
            aria-label="다음 달"
            onClick={() => stepMonth(1)}
            className="inline-flex h-full w-7 items-center justify-center rounded-r-[5px] border-l border-[var(--ct-border-hairline)] text-[var(--ct-text-muted)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
          >
            <UiIcon name="chevronRight" size={13} />
          </button>
        </div>
      )}

      {/* 직접 지정 기간 입력 */}
      {scope === 'custom' && (
        <div className="inline-flex h-8 items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 shadow-[var(--ct-shadow-xs)]">
          <Input
            type="date"
            aria-label="시작일"
            value={customStart}
            onChange={(e) => onCustomRangeChange(e.target.value, customEnd)}
            className="h-6 w-[124px] border-0 bg-transparent px-1 text-ct-micro ct-tnum shadow-none focus-visible:ring-0"
          />
          <span className="text-ct-micro text-[var(--ct-text-muted)]">–</span>
          <Input
            type="date"
            aria-label="종료일"
            value={customEnd}
            onChange={(e) => onCustomRangeChange(customStart, e.target.value)}
            className="h-6 w-[124px] border-0 bg-transparent px-1 text-ct-micro ct-tnum shadow-none focus-visible:ring-0"
          />
          <button
            type="button"
            title={`${currentBounds.label} 전체(${currentBounds.fullRange})로 채우기`}
            aria-label="기준 연도 전체 기간으로 채우기"
            onClick={() => onCustomRangeChange(currentBounds.start, currentBounds.end)}
            className="ml-0.5 inline-flex size-6 items-center justify-center rounded-[4px] text-[var(--ct-text-muted)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
          >
            <UiIcon name="restore" size={12.5} />
          </button>
        </div>
      )}

      <span
        aria-hidden="true"
        className="hidden h-4 w-px bg-[var(--ct-border-hairline)] sm:inline-block"
      />

      {/* 차시 순번 기준 */}
      <div
        role="group"
        aria-label="차시 순번 기준"
        className="inline-flex items-center gap-[1px] rounded-[7px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-[2px]"
      >
        {(
          [
            {
              id: 'period',
              label: '기간별',
              hint: '선택한 기간의 첫 일정부터 1차시로 번호를 매깁니다',
            },
            {
              id: 'cumulative',
              label: '누적',
              hint:
                yearBasis === 'academic'
                  ? '해당 학년도 3월 1일부터 이어서 차시 번호를 매깁니다'
                  : '해당 연도 1월 1일부터 이어서 차시 번호를 매깁니다',
            },
          ] as const
        ).map((mode) => {
          const active = numberingMode === mode.id
          return (
            <button
              key={mode.id}
              type="button"
              title={mode.hint}
              onClick={() => onNumberingModeChange(mode.id)}
              className={cn(
                'h-[26px] whitespace-nowrap rounded-[5px] px-2.5 text-ct-micro transition-[background-color,color,box-shadow] duration-[120ms]',
                active
                  ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                  : 'font-medium text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {mode.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
