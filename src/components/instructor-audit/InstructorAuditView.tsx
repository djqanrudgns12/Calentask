'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import type { ActivityTemplate } from '@/app/actions/insights'
import {
  InspectorSplit,
  PageShell,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  useCreateInstructorSession,
  useDeleteInstructorSession,
  useInstructorAuditData,
  useUpdateInstructorSession,
} from '@/hooks/useInstructorAudit'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import {
  buildAuditYearOptions,
  evaluateInstructorAudit,
  getDefaultYearForBasis,
  getYearBasisBounds,
  getYearBasisMonths,
  kstDateTimeToIso,
  resolveAuditPeriodRange,
  toKstDateKey,
  type AuditNumberingMode,
  type AuditPeriodScope,
  type AuditYearBasis,
  type EvaluatedInstructorSession,
} from '@/lib/instructorAudit'
import { cn } from '@/lib/utils'
import { AddInstructorSessionDialog } from './AddInstructorSessionDialog'
import { AuditCalendarView } from './AuditCalendarView'
import { AuditChecklistView } from './AuditChecklistView'
import { AuditInspectorPanel } from './AuditInspectorPanel'
import { AuditPeriodControl } from './AuditPeriodControl'
import { AuditTimelineView } from './AuditTimelineView'

const LazyTemplateFormDialog = dynamic(
  () => import('@/components/insights/TemplateFormDialog').then((m) => m.TemplateFormDialog),
  { ssr: false },
)
const LazyTemplateActivityLinker = dynamic(
  () => import('@/components/insights/TemplateActivityLinker'),
  { ssr: false },
)

type AuditViewTab = 'checklist' | 'calendar' | 'timeline'
type StatusFilter = 'ALL' | 'danger' | 'warning' | 'ok'

const PREFS_STORAGE_KEY = 'calentask-instructor-audit-prefs-v1'
const DEFAULT_DUTY_CATEGORIES = ['출장', '근무상황']

interface StoredPrefs {
  bufferMinutes: number
  strictEarlyLeave: boolean
  dutyCategoryNames: string[]
  numberingMode: AuditNumberingMode
  yearBasis: AuditYearBasis
}

const DEFAULT_PREFS: StoredPrefs = {
  bufferMinutes: 20,
  strictEarlyLeave: false,
  dutyCategoryNames: DEFAULT_DUTY_CATEGORIES,
  numberingMode: 'period',
  yearBasis: 'academic',
}
const DEFAULT_PREFS_JSON = JSON.stringify(DEFAULT_PREFS)
const prefsListeners = new Set<() => void>()

function subscribePrefs(listener: () => void): () => void {
  prefsListeners.add(listener)
  const onStorage = (e: StorageEvent) => {
    if (e.key === PREFS_STORAGE_KEY) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    prefsListeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

function getPrefsSnapshot(): string {
  try {
    return window.localStorage.getItem(PREFS_STORAGE_KEY) ?? DEFAULT_PREFS_JSON
  } catch {
    return DEFAULT_PREFS_JSON
  }
}

function getPrefsServerSnapshot(): string {
  return DEFAULT_PREFS_JSON
}

function parseStoredPrefs(raw: string): StoredPrefs {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>
    return {
      bufferMinutes:
        typeof parsed.bufferMinutes === 'number' ? parsed.bufferMinutes : DEFAULT_PREFS.bufferMinutes,
      strictEarlyLeave:
        typeof parsed.strictEarlyLeave === 'boolean'
          ? parsed.strictEarlyLeave
          : DEFAULT_PREFS.strictEarlyLeave,
      dutyCategoryNames:
        Array.isArray(parsed.dutyCategoryNames) && parsed.dutyCategoryNames.length > 0
          ? parsed.dutyCategoryNames.filter((x): x is string => typeof x === 'string')
          : DEFAULT_PREFS.dutyCategoryNames,
      numberingMode:
        parsed.numberingMode === 'period' || parsed.numberingMode === 'cumulative'
          ? parsed.numberingMode
          : DEFAULT_PREFS.numberingMode,
      yearBasis:
        parsed.yearBasis === 'academic' || parsed.yearBasis === 'calendar'
          ? parsed.yearBasis
          : DEFAULT_PREFS.yearBasis,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function writeStoredPrefs(next: StoredPrefs) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // 저장 실패 무시
  }
  prefsListeners.forEach((listener) => listener())
}

function getTodayKstDateKey(): string {
  return toKstDateKey(Date.now()) || '2026-03-01'
}

function getCurrentMonthKst(): string {
  return getTodayKstDateKey().slice(0, 7)
}

export default function InstructorAuditView() {
  const currentMonth = useMemo(() => getCurrentMonthKst(), [])

  const rawPrefs = useSyncExternalStore(
    subscribePrefs,
    getPrefsSnapshot,
    getPrefsServerSnapshot,
  )
  const prefs = useMemo(() => parseStoredPrefs(rawPrefs), [rawPrefs])
  const { bufferMinutes, strictEarlyLeave, dutyCategoryNames, numberingMode, yearBasis } = prefs

  const updatePrefs = (patch: Partial<StoredPrefs>) => {
    writeStoredPrefs({ ...prefs, ...patch })
  }

  const currentDefaultYear = useMemo(() => getDefaultYearForBasis(yearBasis), [yearBasis])
  const [selectedYearOverride, setSelectedYearOverride] = useState<number | null>(null)
  const academicYear = selectedYearOverride ?? currentDefaultYear

  const [scope, setScope] = useState<AuditPeriodScope>('month')
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth)
  const [customStart, setCustomStart] = useState<string>(
    () => getYearBasisBounds(getDefaultYearForBasis('academic'), 'academic').start,
  )
  const [customEnd, setCustomEnd] = useState<string>(() => getTodayKstDateKey())

  const [activeView, setActiveView] = useState<AuditViewTab>('checklist')
  const [calendarMonth, setCalendarMonth] = useState<string>(currentMonth)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('ALL')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null)
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false)

  const [isAddSessionOpen, setIsAddSessionOpen] = useState(false)
  const [addSessionDateKey, setAddSessionDateKey] = useState<string>(() => getTodayKstDateKey())
  const [isTemplateFormOpen, setIsTemplateFormOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<ActivityTemplate | null>(null)
  const [linkerTemplate, setLinkerTemplate] = useState<{ id: string; title: string } | null>(null)

  const period = useMemo(
    () =>
      resolveAuditPeriodRange({
        academicYear,
        yearBasis,
        scope,
        selectedMonth,
        customStart,
        customEnd,
        numberingMode,
        fallbackMonth: currentMonth,
      }),
    [academicYear, yearBasis, scope, selectedMonth, customStart, customEnd, numberingMode, currentMonth],
  )

  const { data, isLoading, error, isFetching } = useInstructorAuditData(
    period.rangeStart,
    period.rangeEnd,
    period.countStart,
  )

  const { mutateAsync: updateSession, isPending: isUpdating } = useUpdateInstructorSession()
  const { mutateAsync: createSession, isPending: isCreating } = useCreateInstructorSession()
  const { mutateAsync: deleteSession, isPending: isDeleting } = useDeleteInstructorSession()

  const templates = useMemo(() => data?.templates ?? [], [data?.templates])
  const categories = useMemo(() => data?.categories ?? [], [data?.categories])
  const yearOptions = useMemo(
    () =>
      buildAuditYearOptions({
        yearCounts: data?.yearSessionCounts?.[yearBasis] ?? {},
        basis: yearBasis,
        selectedYear: academicYear,
      }),
    [data?.yearSessionCounts, yearBasis, academicYear],
  )

  const evaluatedAll = useMemo(() => {
    if (!data) return []
    return evaluateInstructorAudit({
      templates: data.templates,
      linkedSessions: data.linkedSessions,
      calendarEvents: data.calendarEvents,
      rangeStart: period.rangeStart,
      rangeEnd: period.rangeEnd,
      countStart: period.countStart,
      dutyCategoryNames,
      bufferMinutes,
      strictEarlyLeave,
    })
  }, [data, period.rangeStart, period.rangeEnd, period.countStart, dutyCategoryNames, bufferMinutes, strictEarlyLeave])

  const validSelectedTemplateId =
    selectedTemplateId === 'ALL' || templates.some((t) => t.id === selectedTemplateId)
      ? selectedTemplateId
      : 'ALL'

  const templateScoped = useMemo(
    () =>
      validSelectedTemplateId === 'ALL'
        ? evaluatedAll
        : evaluatedAll.filter((s) => s.templateId === validSelectedTemplateId),
    [evaluatedAll, validSelectedTemplateId],
  )

  const visibleItems = useMemo(
    () =>
      statusFilter === 'ALL'
        ? templateScoped
        : templateScoped.filter((s) => s.severity === statusFilter),
    [templateScoped, statusFilter],
  )

  const selectedSession = useMemo(() => {
    if (selectedActivityId) {
      const found =
        templateScoped.find((s) => s.activityId === selectedActivityId) ??
        evaluatedAll.find((s) => s.activityId === selectedActivityId)
      if (found) return found
    }
    return visibleItems[0] ?? templateScoped[0] ?? null
  }, [selectedActivityId, templateScoped, evaluatedAll, visibleItems])

  const totalUnits = useMemo(
    () => templateScoped.reduce((sum, s) => sum + s.units, 0),
    [templateScoped],
  )
  const dangerCount = useMemo(
    () => templateScoped.filter((s) => s.severity === 'danger').length,
    [templateScoped],
  )
  const warningCount = useMemo(
    () => templateScoped.filter((s) => s.severity === 'warning').length,
    [templateScoped],
  )
  const okCount = useMemo(
    () => templateScoped.filter((s) => s.severity === 'ok').length,
    [templateScoped],
  )

  const activeTemplate = templates.find((t) => t.id === validSelectedTemplateId)

  const handleSelectSession = (activityId: string) => {
    setSelectedActivityId(activityId)
    setMobileInspectorOpen(true)
  }

  const handleSaveTimeChange = async (
    session: EvaluatedInstructorSession,
    nextDateKey: string,
    nextStartHHMM: string,
    nextEndHHMM: string,
    successText: string,
  ) => {
    const prevStartIso = new Date(session.startMs).toISOString()
    const prevEndIso = new Date(session.endMs).toISOString()
    const nextStartIso = kstDateTimeToIso(nextDateKey, nextStartHHMM)
    const nextEndIso = kstDateTimeToIso(nextDateKey, nextEndHHMM)

    try {
      await updateSession({
        id: session.activityId,
        startTime: nextStartIso,
        endTime: nextEndIso,
      })
      toast.success(successText, {
        action: {
          label: '되돌리기',
          onClick: () => {
            void updateSession({
              id: session.activityId,
              startTime: prevStartIso,
              endTime: prevEndIso,
            }).then(() => toast.success('이전 시간으로 되돌렸습니다.'))
          },
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '일정 수정에 실패했습니다.')
    }
  }

  const handleDeleteSession = async (session: EvaluatedInstructorSession) => {
    try {
      await deleteSession(session.activityId)
      if (selectedActivityId === session.activityId) {
        setSelectedActivityId(null)
      }
      setMobileInspectorOpen(false)
      toast.success('일정을 휴지통으로 옮겼습니다.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '삭제에 실패했습니다.')
    }
  }

  const handleOpenTemplateEdit = (templateId: string) => {
    const target = templates.find((t) => t.id === templateId)
    if (!target) return
    setEditingTemplate({
      id: target.id,
      title: target.title,
      category_id: target.category_ids[0] ?? '',
      category_ids: target.category_ids,
      duration_minutes: target.duration_minutes,
      hex_color: target.hex_color ?? undefined,
      default_start_time: target.default_start_time ?? undefined,
      custom_unit_enabled: target.custom_unit_enabled,
      custom_unit_minutes: target.custom_unit_minutes,
    })
    setIsTemplateFormOpen(true)
  }

  const toggleDutyCategory = (name: string) => {
    const next = dutyCategoryNames.includes(name)
      ? dutyCategoryNames.filter((item) => item !== name)
      : [...dutyCategoryNames, name]
    updatePrefs({ dutyCategoryNames: next })
  }

  const handleYearBasisChange = (nextBasis: AuditYearBasis) => {
    if (nextBasis === yearBasis) return
    updatePrefs({ yearBasis: nextBasis })
    setSelectedYearOverride(academicYear)

    const nextMonths = getYearBasisMonths(academicYear, nextBasis)
    if (!nextMonths.includes(selectedMonth)) {
      const nextMonth = nextMonths.includes(currentMonth) ? currentMonth : nextMonths[0]
      setSelectedMonth(nextMonth)
      setCalendarMonth(nextMonth)
    } else if (scope === 'sem2') {
      setCalendarMonth(nextBasis === 'calendar' ? `${academicYear}-07` : `${academicYear}-09`)
    } else if (scope === 'sem1') {
      setCalendarMonth(nextBasis === 'calendar' ? `${academicYear}-01` : `${academicYear}-03`)
    }

    if (scope !== 'custom') {
      const nextBounds = getYearBasisBounds(academicYear, nextBasis)
      setCustomStart(nextBounds.start)
      setCustomEnd(nextBounds.end)
    }
  }

  const handleAcademicYearChange = (nextYear: number) => {
    setSelectedYearOverride(nextYear)
    const nextMonths = getYearBasisMonths(nextYear, yearBasis)
    if (!nextMonths.includes(selectedMonth)) {
      const nextMonth = nextMonths.includes(currentMonth) ? currentMonth : nextMonths[0]
      setSelectedMonth(nextMonth)
      setCalendarMonth(nextMonth)
    }
    if (scope !== 'custom') {
      const nextBounds = getYearBasisBounds(nextYear, yearBasis)
      setCustomStart(nextBounds.start)
      setCustomEnd(nextBounds.end)
    }
  }

  const handleScopeChange = (nextScope: AuditPeriodScope) => {
    setScope(nextScope)
    const basisMonths = getYearBasisMonths(academicYear, yearBasis)
    if (nextScope === 'month') {
      const targetMonth = basisMonths.includes(selectedMonth)
        ? selectedMonth
        : basisMonths.includes(currentMonth)
          ? currentMonth
          : basisMonths[0]
      setSelectedMonth(targetMonth)
      setCalendarMonth(targetMonth)
    } else if (nextScope === 'sem2') {
      setCalendarMonth(yearBasis === 'calendar' ? `${academicYear}-07` : `${academicYear}-09`)
    } else if (nextScope === 'sem1' || nextScope === 'year') {
      setCalendarMonth(
        basisMonths.includes(currentMonth) ? currentMonth : basisMonths[0],
      )
    } else if (nextScope === 'custom') {
      const bounds = getYearBasisBounds(academicYear, yearBasis)
      setCustomStart(bounds.start)
      setCustomEnd(bounds.end)
      setCalendarMonth(bounds.start.slice(0, 7))
    }
  }

  if (error && !data) {
    return (
      <PageShell archetype="bento" className="min-h-full">
        <SurfaceWell
          role="alert"
          className="border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] p-4 text-ct-body font-medium text-[var(--ct-danger)]"
        >
          강사 복무 데이터를 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.
        </SurfaceWell>
      </PageShell>
    )
  }

  if (isLoading && !data) {
    return (
      <PageShell archetype="bento" className="min-h-full">
        <div className="space-y-4 animate-pulse">
          <div className="h-12 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          <div className="h-14 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          <div className="h-20 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
          <div className="h-80 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-subtle)]" />
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell
      archetype="bento"
      className="min-h-full"
      innerClassName="flex flex-col gap-4 pb-10"
    >
      <div aria-busy={isFetching} className="flex flex-col gap-4">
        <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <h1 className="font-display text-ct-page leading-[1.2] font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] truncate">
                강사 복무 관리
              </h1>
              <div
                title={`${period.label} (${period.rangeDisplay})`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-2.5 py-0.5 text-ct-micro ct-tnum"
              >
                <UiIcon
                  name={yearBasis === 'academic' ? 'school' : 'calendar'}
                  size={12}
                  className="text-[var(--ct-accent)]"
                />
                <span className="font-semibold text-[var(--ct-text-primary)]">{period.label}</span>
                {scope !== 'custom' && (
                  <>
                    <span aria-hidden="true" className="text-[var(--ct-border-strong)]">
                      ·
                    </span>
                    <span className="text-[var(--ct-text-muted)]">
                      {period.compactRangeDisplay}
                    </span>
                  </>
                )}
              </div>
              {isFetching && (
                <span
                  aria-label="데이터 갱신 중"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ct-text-muted)]"
                >
                  <span className="size-1.5 rounded-full bg-[var(--ct-accent)] animate-pulse" />
                  <span>갱신 중</span>
                </span>
              )}
            </div>
            <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
              복무와 강사 일정을 대조하고 차시와 시간을 바로 조정합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Tabs
              value={activeView}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  setActiveView(value as AuditViewTab)
                }
              }}
            >
              <TabsList variant="segmented">
                <TabsTrigger value="checklist">
                  <UiIcon name="listChecks" size={13.5} />
                  <span>점검표</span>
                </TabsTrigger>
                <TabsTrigger value="calendar">
                  <UiIcon name="calendarDays" size={13.5} />
                  <span>달력</span>
                </TabsTrigger>
                <TabsTrigger value="timeline">
                  <UiIcon name="gantt" size={13.5} />
                  <span>시간표</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setAddSessionDateKey(
                  period.rangeStart <= getTodayKstDateKey() &&
                    getTodayKstDateKey() <= period.rangeEnd
                    ? getTodayKstDateKey()
                    : period.rangeStart,
                )
                setIsAddSessionOpen(true)
              }}
            >
              <UiIcon name="plus" size={14} />
              <span>일정 추가</span>
            </Button>
          </div>
        </header>

        <SurfacePanel className="px-3.5 py-2.5 shadow-[var(--ct-shadow-xs)] flex flex-wrap items-center justify-between gap-2.5">
          <AuditPeriodControl
            yearBasis={yearBasis}
            academicYear={academicYear}
            yearOptions={yearOptions}
            currentDefaultYear={currentDefaultYear}
            scope={scope}
            selectedMonth={selectedMonth}
            customStart={customStart}
            customEnd={customEnd}
            numberingMode={numberingMode}
            onYearBasisChange={handleYearBasisChange}
            onAcademicYearChange={handleAcademicYearChange}
            onScopeChange={handleScopeChange}
            onSelectedMonthChange={(ym) => {
              setSelectedMonth(ym)
              setCalendarMonth(ym)
            }}
            onCustomRangeChange={(start, end) => {
              setCustomStart(start)
              setCustomEnd(end)
              if (start && /^\d{4}-\d{2}/.test(start)) {
                setCalendarMonth(start.slice(0, 7))
              }
            }}
            onNumberingModeChange={(mode) => updatePrefs({ numberingMode: mode })}
          />

          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="max-w-[240px] gap-2"
                  />
                }
              >
                <span
                  className="size-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: activeTemplate
                      ? normalizeCategoryColor(activeTemplate.hex_color)
                      : 'var(--ct-accent)',
                  }}
                />
                <span className="truncate">
                  {activeTemplate ? activeTemplate.title : '전체 활동'}
                </span>
                {activeTemplate && (
                  <span className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum shrink-0">
                    {activeTemplate.custom_unit_enabled
                      ? `${activeTemplate.custom_unit_minutes}분`
                      : '60분'}
                  </span>
                )}
                <UiIcon name="chevronDown" size={13} className="text-[var(--ct-text-muted)]" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem onClick={() => setSelectedTemplateId('ALL')}>
                  <span className="size-2 rounded-full bg-[var(--ct-accent)] shrink-0" />
                  <span className="flex-1 truncate font-medium">전체 활동</span>
                  <span className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
                    {evaluatedAll.reduce((sum, s) => sum + s.units, 0)}차시
                  </span>
                </DropdownMenuItem>

                {templates.map((tpl) => {
                  const tplSessions = evaluatedAll.filter((s) => s.templateId === tpl.id)
                  const tplUnits = tplSessions.reduce((sum, s) => sum + s.units, 0)
                  const hasDanger = tplSessions.some((s) => s.severity === 'danger')
                  const safeColor = normalizeCategoryColor(tpl.hex_color)

                  return (
                    <DropdownMenuItem
                      key={tpl.id}
                      onClick={() => setSelectedTemplateId(tpl.id)}
                    >
                      <span
                        className="size-2 rounded-full shrink-0"
                        style={{ backgroundColor: safeColor }}
                      />
                      <span className="flex-1 truncate">{tpl.title}</span>
                      <span className="flex items-center gap-1.5 text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
                        {hasDanger && (
                          <span className="size-1.5 rounded-full bg-[var(--ct-danger)]" />
                        )}
                        <span>{tplUnits}차시</span>
                      </span>
                    </DropdownMenuItem>
                  )
                })}

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onClick={() => {
                    setEditingTemplate(null)
                    setIsTemplateFormOpen(true)
                  }}
                >
                  <UiIcon name="plus" size={14} className="text-[var(--ct-accent)]" />
                  <span className="font-semibold text-[var(--ct-accent)]">새 템플릿</span>
                </DropdownMenuItem>

                {activeTemplate && (
                  <DropdownMenuItem
                    onClick={() =>
                      setLinkerTemplate({
                        id: activeTemplate.id,
                        title: activeTemplate.title,
                      })
                    }
                  >
                    <UiIcon name="calendarPlus" size={14} className="text-[var(--ct-text-muted)]" />
                    <span>기존 일정 연결</span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            <Popover>
              <PopoverTrigger
                render={<Button type="button" variant="outline" size="sm" />}
              >
                <UiIcon name="sliders" size={13.5} />
                <span>설정</span>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 space-y-3.5 p-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ct-micro font-semibold text-[var(--ct-text-primary)]">
                      조회 연도 기준
                    </span>
                    <span className="text-[11px] text-[var(--ct-text-muted)] ct-tnum">
                      {yearBasis === 'academic' ? '3월 ~ 익년 2월' : '1월 ~ 12월'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2px]">
                    {(
                      [
                        { id: 'academic', label: '학년도 (3~2월)' },
                        { id: 'calendar', label: '연도 (1~12월)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleYearBasisChange(opt.id)}
                        className={cn(
                          'h-7 rounded-[5.5px] text-ct-micro transition-all',
                          yearBasis === opt.id
                            ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                            : 'font-medium text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-2.5 border-t border-[var(--ct-border-hairline)]">
                  <div className="text-ct-micro font-semibold text-[var(--ct-text-primary)]">
                    복무 앞뒤 여유
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[0, 10, 20, 30].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updatePrefs({ bufferMinutes: m })}
                        className={cn(
                          'h-7 rounded-[var(--ct-radius-control)] border text-ct-micro ct-tnum transition-colors',
                          bufferMinutes === m
                            ? 'border-[var(--ct-cta-bg)] bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] font-semibold'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
                        )}
                      >
                        {m === 0 ? '없음' : `${m}분`}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--ct-border-hairline)] cursor-pointer select-none">
                  <span className="text-ct-micro font-medium text-[var(--ct-text-primary)]">
                    조퇴·연가 뒤 일정도 겹침 처리
                  </span>
                  <Switch
                    checked={strictEarlyLeave}
                    onCheckedChange={(checked) => updatePrefs({ strictEarlyLeave: checked })}
                  />
                </label>

                <div className="space-y-1.5 pt-2.5 border-t border-[var(--ct-border-hairline)]">
                  <div className="text-ct-micro font-semibold text-[var(--ct-text-primary)]">
                    복무 카테고리
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {Array.from(
                      new Set([
                        ...DEFAULT_DUTY_CATEGORIES,
                        ...categories.map((c) => c.name),
                      ]),
                    ).map((name) => {
                      const checked = dutyCategoryNames.includes(name)
                      return (
                        <label
                          key={name}
                          className="flex items-center gap-2 text-ct-micro text-[var(--ct-text-secondary)] cursor-pointer select-none"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleDutyCategory(name)}
                          />
                          <span className="truncate">{name}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </SurfacePanel>

        <SurfacePanel className="overflow-hidden shadow-[var(--ct-shadow-xs)]">
          <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[var(--ct-border-hairline)]">
            {(
              [
                {
                  id: 'ALL',
                  label: '전체',
                  value: `${totalUnits}차시`,
                  sub: `${templateScoped.length}회`,
                  dot: null,
                  accent: 'var(--ct-text-primary)',
                  valueColor: 'text-[var(--ct-text-primary)]',
                  subPillClass:
                    'bg-[var(--ct-bg-subtle)] text-[var(--ct-text-secondary)]',
                },
                {
                  id: 'danger',
                  label: '시간 겹침',
                  value: `${dangerCount}건`,
                  sub: dangerCount > 0 ? '조정 필요' : '없음',
                  dot: 'var(--ct-danger)',
                  accent: 'var(--ct-danger)',
                  valueColor:
                    dangerCount > 0
                      ? 'text-[var(--ct-danger)]'
                      : 'text-[var(--ct-text-primary)]',
                  subPillClass:
                    dangerCount > 0
                      ? 'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] font-semibold'
                      : 'bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]',
                },
                {
                  id: 'warning',
                  label: '주의',
                  value: `${warningCount}건`,
                  sub: '당일 복무·여유',
                  dot: 'var(--ct-warning)',
                  accent: 'var(--ct-warning)',
                  valueColor:
                    warningCount > 0
                      ? 'text-[var(--ct-warning)]'
                      : 'text-[var(--ct-text-primary)]',
                  subPillClass:
                    warningCount > 0
                      ? 'bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
                      : 'bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]',
                },
                {
                  id: 'ok',
                  label: '정상',
                  value: `${okCount}건`,
                  sub: '충돌 없음',
                  dot: 'var(--ct-success)',
                  accent: 'var(--ct-success)',
                  valueColor: 'text-[var(--ct-text-primary)]',
                  subPillClass:
                    'bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
                },
              ] as const
            ).map((item) => {
              const active = statusFilter === item.id
              const totalSessionsCount = templateScoped.length
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className={cn(
                    'group relative text-left px-4 py-3.5 transition-colors hover:bg-[var(--ct-bg-hover)]',
                    active && 'bg-[var(--ct-bg-well)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-ct-micro font-medium text-[var(--ct-text-secondary)]">
                      {item.dot && (
                        <span
                          className="size-2 rounded-full"
                          style={{ backgroundColor: item.dot }}
                        />
                      )}
                      <span>{item.label}</span>
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-[1px] text-[11px] font-medium ct-tnum',
                        item.subPillClass,
                      )}
                    >
                      {item.sub}
                    </span>
                  </div>

                  <div
                    className={cn(
                      'mt-1.5 font-display text-[24px] leading-tight font-bold tracking-[-0.03em] ct-tnum',
                      item.valueColor,
                    )}
                  >
                    {item.value}
                  </div>

                  {item.id === 'ALL' && totalSessionsCount > 0 && (
                    <div
                      aria-hidden="true"
                      className="mt-2 flex h-[3px] w-full overflow-hidden rounded-full bg-[var(--ct-bg-subtle)] gap-[1px]"
                    >
                      {okCount > 0 && (
                        <span
                          className="h-full bg-[var(--ct-success)] transition-all"
                          style={{ width: `${(okCount / totalSessionsCount) * 100}%` }}
                        />
                      )}
                      {warningCount > 0 && (
                        <span
                          className="h-full bg-[var(--ct-warning)] transition-all"
                          style={{ width: `${(warningCount / totalSessionsCount) * 100}%` }}
                        />
                      )}
                      {dangerCount > 0 && (
                        <span
                          className="h-full bg-[var(--ct-danger)] transition-all"
                          style={{ width: `${(dangerCount / totalSessionsCount) * 100}%` }}
                        />
                      )}
                    </div>
                  )}

                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2.5px]"
                      style={{ backgroundColor: item.accent }}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </SurfacePanel>

        <InspectorSplit
          inspectorWidthClass="lg:grid-cols-[minmax(0,1fr)_364px]"
          inspectorTitle="선택 일정"
          inspectorOpenMobile={mobileInspectorOpen}
          onInspectorOpenMobileChange={setMobileInspectorOpen}
          main={
            <SurfacePanel className="overflow-hidden shadow-[var(--ct-shadow-xs)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <UiIcon
                    name={
                      activeView === 'checklist'
                        ? 'listChecks'
                        : activeView === 'calendar'
                          ? 'calendarDays'
                          : 'gantt'
                    }
                    size={14}
                    className="text-[var(--ct-text-muted)]"
                  />
                  <span className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                    {activeView === 'checklist'
                      ? '차시 점검표'
                      : activeView === 'calendar'
                        ? '월간 달력'
                        : '시간 비교'}
                  </span>
                  <span className="rounded-full bg-[var(--ct-bg-subtle)] px-2 py-[1px] text-[11px] font-medium text-[var(--ct-text-secondary)] ct-tnum">
                    {activeView === 'calendar'
                      ? `${templateScoped.length}건`
                      : `${visibleItems.length}건`}
                  </span>
                  {statusFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter('ALL')}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 py-[1px] text-[11px] font-medium text-[var(--ct-text-secondary)] transition-colors hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]"
                    >
                      <span>필터 해제</span>
                      <UiIcon name="close" size={10.5} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 text-ct-micro text-[var(--ct-text-muted)]">
                  {activeView === 'checklist' && (
                    <span className="hidden sm:inline text-[11.5px] text-[var(--ct-text-muted)]">
                      차시 클릭으로 빠른 조정
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-[var(--ct-danger)]" />
                    <span>겹침</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-[var(--ct-warning)]" />
                    <span>주의</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-full bg-[var(--ct-success)]" />
                    <span>정상</span>
                  </span>
                </div>
              </div>

              {activeView === 'checklist' && (
                <AuditChecklistView
                  items={visibleItems}
                  allSessions={evaluatedAll}
                  calendarEvents={data?.calendarEvents ?? []}
                  dutyCategoryNames={dutyCategoryNames}
                  bufferMinutes={bufferMinutes}
                  strictEarlyLeave={strictEarlyLeave}
                  selectedActivityId={selectedSession?.activityId ?? null}
                  statusFilter={statusFilter}
                  isSaving={isUpdating}
                  onSelectSession={handleSelectSession}
                  onApplyInlineUnits={(session, nextStart, nextEnd, nextUnits) =>
                    void handleSaveTimeChange(
                      session,
                      session.dateKey,
                      nextStart,
                      nextEnd,
                      `${nextUnits}차시(${nextStart}–${nextEnd})로 조정했습니다.`,
                    )
                  }
                />
              )}

              {activeView === 'calendar' && (
                <AuditCalendarView
                  monthKey={calendarMonth}
                  sessions={templateScoped}
                  calendarEvents={data?.calendarEvents ?? []}
                  dutyCategoryNames={dutyCategoryNames}
                  selectedActivityId={selectedSession?.activityId ?? null}
                  onMonthChange={setCalendarMonth}
                  onSelectSession={handleSelectSession}
                  onClickEmptyDate={(dateKey) => {
                    setAddSessionDateKey(dateKey)
                    setIsAddSessionOpen(true)
                  }}
                />
              )}

              {activeView === 'timeline' && (
                <AuditTimelineView
                  items={visibleItems}
                  selectedActivityId={selectedSession?.activityId ?? null}
                  onSelectSession={handleSelectSession}
                />
              )}
            </SurfacePanel>
          }
          inspector={
            <AuditInspectorPanel
              session={selectedSession}
              allSessions={evaluatedAll}
              calendarEvents={data?.calendarEvents ?? []}
              rangeStart={period.rangeStart}
              rangeEnd={period.rangeEnd}
              dutyCategoryNames={dutyCategoryNames}
              bufferMinutes={bufferMinutes}
              strictEarlyLeave={strictEarlyLeave}
              isSaving={isUpdating}
              isDeleting={isDeleting}
              onSave={(session, nextDate, nextStart, nextEnd) =>
                void handleSaveTimeChange(
                  session,
                  nextDate,
                  nextStart,
                  nextEnd,
                  `${nextDate.slice(5).replace('-', '.')} ${nextStart}–${nextEnd}로 저장했습니다.`,
                )
              }
              onDelete={(session) => void handleDeleteSession(session)}
              onEditTemplate={handleOpenTemplateEdit}
            />
          }
        />
      </div>

      <AddInstructorSessionDialog
        open={isAddSessionOpen}
        onClose={() => setIsAddSessionOpen(false)}
        templates={templates}
        defaultTemplateId={validSelectedTemplateId === 'ALL' ? (templates[0]?.id ?? '') : validSelectedTemplateId}
        defaultDateKey={addSessionDateKey}
        allSessions={evaluatedAll}
        calendarEvents={data?.calendarEvents ?? []}
        dutyCategoryNames={dutyCategoryNames}
        bufferMinutes={bufferMinutes}
        strictEarlyLeave={strictEarlyLeave}
        isPending={isCreating}
        onCreateTemplateClick={() => {
          setEditingTemplate(null)
          setIsTemplateFormOpen(true)
        }}
        onSubmit={(payload) => {
          void createSession(payload)
            .then((created) => {
              setIsAddSessionOpen(false)
              if (created?.id) setSelectedActivityId(created.id)
              toast.success('일정을 추가했습니다.')
            })
            .catch((err) => {
              toast.error(err instanceof Error ? err.message : '일정 추가에 실패했습니다.')
            })
        }}
      />

      <LazyTemplateFormDialog
        isOpen={isTemplateFormOpen}
        onClose={() => {
          setIsTemplateFormOpen(false)
          setEditingTemplate(null)
        }}
        editingTemplate={editingTemplate}
        mode="manage"
        defaultCustomUnitEnabled
      />

      {linkerTemplate && (
        <LazyTemplateActivityLinker
          isOpen
          onClose={() => setLinkerTemplate(null)}
          templateId={linkerTemplate.id}
          templateTitle={linkerTemplate.title}
        />
      )}
    </PageShell>
  )
}
