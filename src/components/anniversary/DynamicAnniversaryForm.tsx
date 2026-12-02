'use client'

import React, { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { ko } from 'date-fns/locale'
import type { Anniversary, AnniversaryPresetType } from '@/utils/anniversaryCalculator'
import { cn } from '@/lib/utils'
import {
  HairlineRow,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
  type UiGlyphKey,
} from '@/components/system'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

const PRESET_OPTIONS: readonly {
  type: AnniversaryPresetType
  label: string
  icon: UiGlyphKey
}[] = [
  { type: 'COUPLE', label: '연인 · 커플', icon: 'anniversary' },
  { type: 'BIRTHDAY', label: '생일', icon: 'star' },
  { type: 'EXAM', label: '시험 · 디데이', icon: 'clock' },
  { type: 'PAYDAY', label: '월급 · 정기일', icon: 'calendar' },
  { type: 'CUSTOM', label: '직접 설정', icon: 'sparkles' },
]

const CUSTOM_TYPES = {
  D_DAY_CALC: [
    { id: 'D_DAY', name: '디데이', desc: '시험 등 (당일 기준 D-Day)' },
    { id: 'DAYS_COUNT', name: '날짜 수', desc: '커플 기념일 등 (1일부터 시작)' },
    { id: 'MONTHS_COUNT', name: '개월 수', desc: '아기 개월 수 등' },
    { id: 'WEEKS_COUNT', name: '주 수', desc: '7일을 1주로 계산' },
    { id: 'YEAR_MONTH_DAY', name: '연·월·일', desc: '연/월/일 단위로 표기' },
  ],
  RECURRENCE: [
    { id: 'DAY', name: '일 반복', desc: '1일·5일 등 일 단위 반복' },
    { id: 'WEEK', name: '주 반복', desc: '1주·3주 등 주 단위 반복' },
    { id: 'MONTH', name: '월 반복', desc: '월급날 등 매월 반복' },
    { id: 'YEAR', name: '년 반복', desc: '생일·결혼기념일 등 매년 반복' },
    { id: 'LUNAR_YEAR', name: '음력 반복', desc: '매년 음력 날짜로 반복' },
  ],
}

export const DynamicAnniversaryForm = React.memo(function DynamicAnniversaryForm({
  onSubmit,
  onCancel,
  initialData,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onSubmit: (data: any) => void
  onCancel: () => void
  initialData?: Anniversary | null
}) {
  const [preset, setPreset] = useState<AnniversaryPresetType>('COUPLE')
  const [title, setTitle] = useState('')
  const [baseDate, setBaseDate] = useState('')
  const [isLunar, setIsLunar] = useState(false)

  // 직접 설정 상태
  const [customStep, setCustomStep] = useState<1 | 2>(1)
  const [customRuleType, setCustomRuleType] = useState<string>('D_DAY')
  const [interval, setInterval] = useState<number>(1)

  // 고급 설정 상태
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showInSidebar, setShowInSidebar] = useState(true)
  const [showInCalendar, setShowInCalendar] = useState(true)
  const [show100Days, setShow100Days] = useState(true)
  const [showYears, setShowYears] = useState(true)
  const [showDDayOnly, setShowDDayOnly] = useState(false)
  const [avoidWeekends, setAvoidWeekends] = useState(true)
  const [showEveryMonth, setShowEveryMonth] = useState(true)
  const [showEveryWeek, setShowEveryWeek] = useState(true)

  useEffect(() => {
    if (!initialData) return
    const timer = setTimeout(() => {
      setPreset(initialData.preset_type)
      setTitle(initialData.title)
      setBaseDate(initialData.base_date)
      setIsLunar(initialData.is_lunar)

      const rule = initialData.calculation_rule
      if (initialData.preset_type === 'CUSTOM') {
        setCustomStep(2)
        if (rule.type === 'RECURRENCE') {
          setCustomRuleType(rule.unit || 'DAY')
          setInterval(rule.interval || 1)
        } else {
          setCustomRuleType(rule.type)
        }
      }

      const opts = rule.options || {}
      if (opts.show_in_sidebar !== undefined) setShowInSidebar(opts.show_in_sidebar)
      if (opts.show_in_calendar !== undefined) setShowInCalendar(opts.show_in_calendar)
      if (opts.show_100_days !== undefined) setShow100Days(opts.show_100_days)
      if (opts.show_years !== undefined) setShowYears(opts.show_years)
      if (opts.show_d_day_only !== undefined) setShowDDayOnly(opts.show_d_day_only)
      if (opts.avoid_weekends !== undefined) setAvoidWeekends(opts.avoid_weekends)
      if (opts.show_every_month !== undefined) setShowEveryMonth(opts.show_every_month)
      if (opts.show_every_week !== undefined) setShowEveryWeek(opts.show_every_week)
    }, 0)
    return () => clearTimeout(timer)
  }, [initialData])

  const isRecurrence = (typeId: string) =>
    ['DAY', 'WEEK', 'MONTH', 'YEAR', 'LUNAR_YEAR'].includes(typeId)

  const getCustomTitle = (typeId: string) => {
    const all = [...CUSTOM_TYPES.D_DAY_CALC, ...CUSTOM_TYPES.RECURRENCE]
    return all.find((x) => x.id === typeId)?.name || '기념일 설정'
  }

  const getIntervalSuffix = (typeId: string) => {
    switch (typeId) {
      case 'DAY':
        return '일'
      case 'WEEK':
        return '주'
      case 'MONTH':
        return '개월'
      case 'YEAR':
        return '년'
      default:
        return ''
    }
  }

  const getPlaceholder = () => {
    if (preset === 'CUSTOM' && customStep === 2) {
      return `${getCustomTitle(customRuleType)} 제목을 입력하세요`
    }
    switch (preset) {
      case 'COUPLE':
        return '누구와의 기념일인가요?'
      case 'BIRTHDAY':
      case 'LUNAR_BIRTHDAY':
        return '누구의 생일인가요?'
      case 'EXAM':
        return '어떤 시험·디데이인가요?'
      case 'PAYDAY':
        return '어떤 정기일인가요?'
      default:
        return '기념일 이름을 입력하세요'
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !baseDate) return
    if (preset === 'CUSTOM' && customStep === 1) return

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let calculation_rule: any = {
      type: 'DAYS_COUNT',
      options: {
        show_in_sidebar: showInSidebar,
        show_in_calendar: showInCalendar,
        show_100_days: show100Days,
        show_years: showYears,
      },
    }

    if (preset === 'EXAM') {
      calculation_rule = {
        type: 'D_DAY',
        options: {
          show_in_sidebar: showInSidebar,
          show_in_calendar: showInCalendar,
          show_d_day_only: showDDayOnly,
        },
      }
    }
    if (preset === 'PAYDAY') {
      calculation_rule = {
        type: 'RECURRENCE',
        unit: 'MONTH',
        interval: 1,
        options: {
          show_in_sidebar: showInSidebar,
          show_in_calendar: showInCalendar,
          avoid_weekends: avoidWeekends,
        },
      }
    }
    if (preset === 'BIRTHDAY' || preset === 'LUNAR_BIRTHDAY') {
      calculation_rule = {
        type: 'RECURRENCE',
        unit: 'YEAR',
        interval: 1,
        options: {
          show_in_sidebar: showInSidebar,
          show_in_calendar: showInCalendar,
        },
      }
    }

    if (preset === 'CUSTOM') {
      if (
        ['D_DAY', 'DAYS_COUNT', 'MONTHS_COUNT', 'WEEKS_COUNT', 'YEAR_MONTH_DAY'].includes(
          customRuleType,
        )
      ) {
        calculation_rule = {
          type: customRuleType,
          options: {
            show_in_sidebar: showInSidebar,
            show_in_calendar: showInCalendar,
            show_every_month: showEveryMonth,
            show_every_week: showEveryWeek,
            show_100_days: customRuleType === 'DAYS_COUNT' ? show100Days : undefined,
            show_years: customRuleType === 'DAYS_COUNT' ? showYears : undefined,
          },
        }
      } else {
        calculation_rule = {
          type: 'RECURRENCE',
          unit: customRuleType,
          interval: customRuleType === 'LUNAR_YEAR' ? 1 : interval,
          options: {
            show_in_sidebar: showInSidebar,
            show_in_calendar: showInCalendar,
            avoid_weekends: avoidWeekends,
          },
        }
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: any = {
      preset_type: preset,
      title: title.trim(),
      base_date: baseDate,
      is_lunar:
        preset === 'LUNAR_BIRTHDAY' ||
        (preset === 'CUSTOM' && customRuleType === 'LUNAR_YEAR') ||
        isLunar,
      calculation_rule,
    }

    if (initialData?.id) payload.id = initialData.id

    onSubmit(payload)
  }

  const parsedBaseDate = baseDate ? new Date(baseDate) : null
  const formattedDate =
    parsedBaseDate && !Number.isNaN(parsedBaseDate.getTime())
      ? format(parsedBaseDate, 'yyyy년 M월 d일 (eee)', { locale: ko })
      : '날짜를 선택해 주세요'

  const dateInputRef = useRef<HTMLInputElement>(null)

  const handleDateClick = () => {
    if (!dateInputRef.current) return
    try {
      if ('showPicker' in HTMLInputElement.prototype) {
        dateInputRef.current.showPicker()
      } else {
        dateInputRef.current.focus()
      }
    } catch {
      dateInputRef.current.focus()
    }
  }

  const renderAdvancedSettingsContent = () => {
    if (preset === 'CUSTOM' && customRuleType === 'YEAR_MONTH_DAY') {
      return (
        <p className="py-3 text-center text-ct-body text-[var(--ct-text-muted)]">
          연·월·일 표기 방식은 캘린더 오버레이 표시 기능이 없으며, 사이드바 위젯에서만 확인할 수 있습니다.
        </p>
      )
    }

    return (
      <div className="divide-y divide-[var(--ct-border-hairline)]">
        <HairlineRow className="border-b-0">
          <div className="min-w-0 pr-3">
            <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
              사이드바 위젯에 표시하기
            </p>
            <p className="text-ct-meta text-[var(--ct-text-muted)]">
              다가오는 D-Day 위젯에 이 항목을 표시합니다
            </p>
          </div>
          <Switch checked={showInSidebar} onCheckedChange={setShowInSidebar} />
        </HairlineRow>

        <HairlineRow className="border-b-0">
          <span className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
            나의 캘린더에 표시하기
          </span>
          <Switch checked={showInCalendar} onCheckedChange={setShowInCalendar} />
        </HairlineRow>

        {showInCalendar && (
          <>
            {(preset === 'COUPLE' || (preset === 'CUSTOM' && customRuleType === 'DAYS_COUNT')) && (
              <>
                <HairlineRow className="border-b-0">
                  <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                    100일 단위 기념일 달력에 표시
                  </span>
                  <Switch checked={show100Days} onCheckedChange={setShow100Days} />
                </HairlineRow>
                <HairlineRow className="border-b-0">
                  <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                    주년 단위(1주년 등) 달력에 표시
                  </span>
                  <Switch checked={showYears} onCheckedChange={setShowYears} />
                </HairlineRow>
              </>
            )}

            {(preset === 'EXAM' || (preset === 'CUSTOM' && customRuleType === 'D_DAY')) && (
              <HairlineRow className="border-b-0">
                <div className="min-w-0 pr-3">
                  <p className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                    디데이 당일만 표시 (D-Day)
                  </p>
                  <p className="text-ct-meta text-[var(--ct-text-muted)]">
                    D-10, D-30 등 중간 안내를 숨깁니다
                  </p>
                </div>
                <Switch checked={showDDayOnly} onCheckedChange={setShowDDayOnly} />
              </HairlineRow>
            )}

            {(preset === 'PAYDAY' || (preset === 'CUSTOM' && customRuleType === 'MONTH')) && (
              <HairlineRow className="border-b-0">
                <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                  주말일 경우 직전 평일로 앞당기기
                </span>
                <Switch checked={avoidWeekends} onCheckedChange={setAvoidWeekends} />
              </HairlineRow>
            )}

            {preset === 'CUSTOM' && customRuleType === 'MONTHS_COUNT' && (
              <HairlineRow className="border-b-0">
                <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                  매월 달력에 표시하기
                </span>
                <Switch checked={showEveryMonth} onCheckedChange={setShowEveryMonth} />
              </HairlineRow>
            )}

            {preset === 'CUSTOM' && customRuleType === 'WEEKS_COUNT' && (
              <HairlineRow className="border-b-0">
                <span className="text-ct-body font-medium text-[var(--ct-text-secondary)]">
                  매주 달력에 표시하기
                </span>
                <Switch checked={showEveryWeek} onCheckedChange={setShowEveryWeek} />
              </HairlineRow>
            )}
          </>
        )}
      </div>
    )
  }

  const isFormValid = () => {
    if (preset === 'CUSTOM' && customStep === 1) return false
    return title.trim().length > 0 && Boolean(baseDate)
  }

  return (
    <SurfacePanel className="w-full max-w-lg overflow-hidden shadow-[var(--ct-shadow-xs)]">
      {preset === 'CUSTOM' && customStep === 2 ? (
        <PanelHeader
          icon="sparkles"
          title={getCustomTitle(customRuleType)}
          actions={
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setCustomStep(1)}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="chevronLeft" size={13} />
              방식 다시 고르기
            </Button>
          }
        />
      ) : (
        <PanelHeader
          icon="anniversary"
          title={initialData ? '기념일 수정' : '새 기념일 추가'}
        />
      )}

      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        {!(preset === 'CUSTOM' && customStep === 2) && (
          <div className="space-y-2">
            <label className="block text-ct-control font-semibold text-[var(--ct-text-muted)]">
              유형 선택
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_OPTIONS.map((opt) => {
                const isSelected =
                  preset === opt.type || (opt.type === 'BIRTHDAY' && preset === 'LUNAR_BIRTHDAY')
                return (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => {
                      setPreset(opt.type)
                      if (opt.type !== 'BIRTHDAY' && opt.type !== 'LUNAR_BIRTHDAY') {
                        setIsLunar(false)
                      }
                      if (opt.type === 'CUSTOM') setCustomStep(1)
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-[var(--ct-radius-control)] border px-3 py-1.5 text-ct-control font-semibold transition-colors whitespace-nowrap shrink-0',
                      isSelected
                        ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-accent)]'
                        : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
                    )}
                  >
                    <UiIcon name={opt.icon} size={13} />
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {preset === 'CUSTOM' && customStep === 1 ? (
          <div className="space-y-3">
            <p className="text-ct-body text-[var(--ct-text-secondary)]">
              원하는 계산 방식을 선택해 주세요.
            </p>

            <SurfaceWell className="px-3.5">
              <Accordion multiple={false} defaultValue={['D_DAY_CALC']}>
                <AccordionItem value="D_DAY_CALC">
                  <AccordionTrigger>디데이 · 날짜 수 계산</AccordionTrigger>
                  <AccordionContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {CUSTOM_TYPES.D_DAY_CALC.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setCustomRuleType(t.id)
                            setCustomStep(2)
                          }}
                          className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-3 text-left transition-colors hover:border-[var(--ct-accent-border)] hover:bg-[var(--ct-accent-soft)]"
                        >
                          <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                            {t.name}
                          </div>
                          <div className="mt-0.5 text-ct-meta text-[var(--ct-text-muted)]">
                            {t.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="RECURRENCE">
                  <AccordionTrigger>반복 계산</AccordionTrigger>
                  <AccordionContent>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {CUSTOM_TYPES.RECURRENCE.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setCustomRuleType(t.id)
                            setCustomStep(2)
                            setInterval(1)
                          }}
                          className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-3 text-left transition-colors hover:border-[var(--ct-accent-border)] hover:bg-[var(--ct-accent-soft)]"
                        >
                          <div className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                            {t.name}
                          </div>
                          <div className="mt-0.5 text-ct-meta text-[var(--ct-text-muted)]">
                            {t.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </SurfaceWell>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="anni-title"
                className="block text-ct-control font-semibold text-[var(--ct-text-muted)]"
              >
                기념일 이름
              </label>
              <Input
                id="anni-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={getPlaceholder()}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-ct-control font-semibold text-[var(--ct-text-muted)]">
                기준 날짜
              </label>
              <div
                className="relative cursor-pointer"
                onClick={handleDateClick}
              >
                <input
                  type="date"
                  ref={dateInputRef}
                  value={baseDate}
                  onChange={(e) => setBaseDate(e.target.value)}
                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                  required
                />
                <div
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border px-3 py-2.5 transition-colors',
                    baseDate
                      ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-[var(--ct-text-primary)]'
                      : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)] hover:border-[var(--ct-border-strong)]',
                  )}
                >
                  <span className="text-ct-body font-semibold ct-tnum">{formattedDate}</span>
                  <UiIcon
                    name="calendar"
                    size={16}
                    className={
                      baseDate ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-muted)]'
                    }
                  />
                </div>
              </div>
            </div>

            {preset === 'CUSTOM' &&
              customStep === 2 &&
              isRecurrence(customRuleType) &&
              customRuleType !== 'LUNAR_YEAR' && (
                <div className="space-y-1.5">
                  <label className="block text-ct-control font-semibold text-[var(--ct-text-muted)]">
                    반복 주기
                  </label>
                  <SurfaceWell className="flex items-center gap-2.5 px-3 py-2.5">
                    <Input
                      type="number"
                      min={1}
                      value={interval}
                      onChange={(e) => setInterval(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-20 text-center font-semibold ct-tnum"
                    />
                    <span className="text-ct-body font-medium text-[var(--ct-text-primary)]">
                      {getIntervalSuffix(customRuleType)}마다 반복
                    </span>
                  </SurfaceWell>
                </div>
              )}

            {(preset === 'BIRTHDAY' || preset === 'LUNAR_BIRTHDAY') && (
              <label className="flex items-center gap-2.5 rounded-[var(--ct-radius-card)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] px-3.5 py-2.5 cursor-pointer">
                <Checkbox
                  checked={isLunar || preset === 'LUNAR_BIRTHDAY'}
                  onCheckedChange={(checked) => {
                    const next = Boolean(checked)
                    setIsLunar(next)
                    setPreset(next ? 'LUNAR_BIRTHDAY' : 'BIRTHDAY')
                  }}
                />
                <span className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  음력 날짜입니다 (매년 양력 자동 변환)
                </span>
              </label>
            )}

            {/* 고급 설정 접이식 패널 */}
            <SurfaceWell className="overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--ct-bg-hover)]"
              >
                <span className="flex items-center gap-2 text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  <UiIcon name="sliders" size={14} className="text-[var(--ct-text-muted)]" />
                  고급 설정 (캘린더 및 위젯 표시)
                </span>
                <UiIcon
                  name={showAdvanced ? 'chevronUp' : 'chevronDown'}
                  size={14}
                  className="text-[var(--ct-text-muted)]"
                />
              </button>
              {showAdvanced && (
                <div className="border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-3.5 py-1">
                  {renderAdvancedSettingsContent()}
                </div>
              )}
            </SurfaceWell>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--ct-border-hairline)] pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="whitespace-nowrap shrink-0"
          >
            취소
          </Button>
          <Button
            type="submit"
            disabled={!isFormValid()}
            className="whitespace-nowrap shrink-0"
          >
            {initialData ? '수정 완료' : '저장하기'}
          </Button>
        </div>
      </form>
    </SurfacePanel>
  )
})
