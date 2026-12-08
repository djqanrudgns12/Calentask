'use client'

import { useState } from 'react'
import { SpotIllustration, UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  computeAdjustedTimeRange,
  evaluateDraftSessionConflict,
  type AuditAdjustDirection,
  type AuditCalendarEventInput,
  type EvaluatedInstructorSession,
} from '@/lib/instructorAudit'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'

interface AuditChecklistViewProps {
  items: EvaluatedInstructorSession[]
  allSessions: EvaluatedInstructorSession[]
  calendarEvents: AuditCalendarEventInput[]
  dutyCategoryNames: string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
  selectedActivityId: string | null
  statusFilter: 'ALL' | 'danger' | 'warning' | 'ok'
  isSaving: boolean
  onSelectSession: (activityId: string) => void
  onApplyInlineUnits: (
    session: EvaluatedInstructorSession,
    nextStartHHMM: string,
    nextEndHHMM: string,
    targetUnits: number,
  ) => void
}

function formatDateShort(dateKey: string, includeYear = false): string {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const [y, m, d] = dateKey.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  const md = `${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`
  return includeYear
    ? `${String(y).slice(-2)}.${md} (${days[dow]})`
    : `${md} (${days[dow]})`
}

interface InlineChasiPopoverProps {
  session: EvaluatedInstructorSession
  allSessions: EvaluatedInstructorSession[]
  calendarEvents: AuditCalendarEventInput[]
  dutyCategoryNames: string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
  isSaving: boolean
  onApply: (nextStartHHMM: string, nextEndHHMM: string, targetUnits: number) => void
}

function InlineChasiPopover({
  session,
  allSessions,
  calendarEvents,
  dutyCategoryNames,
  bufferMinutes,
  strictEarlyLeave,
  isSaving,
  onApply,
}: InlineChasiPopoverProps) {
  const [open, setOpen] = useState(false)
  const [draftUnits, setDraftUnits] = useState(session.units)
  const [direction, setDirection] = useState<AuditAdjustDirection>('adjustEnd')

  const safeColor = normalizeCategoryColor(session.color)
  const adjusted = computeAdjustedTimeRange(
    session.startHHMM,
    session.endHHMM,
    draftUnits,
    session.unitMinutes,
    direction,
  )
  const preview = evaluateDraftSessionConflict({
    activityId: session.activityId,
    dateKey: session.dateKey,
    startHHMM: adjusted.start,
    endHHMM: adjusted.end,
    calendarEvents,
    allSessions,
    dutyCategoryNames,
    bufferMinutes,
    strictEarlyLeave,
  })

  const nextEndNo = session.startNo + draftUnits - 1
  const nextChasiLabel =
    draftUnits === 1 ? `${session.startNo}차시` : `${session.startNo}~${nextEndNo}차시`

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setDraftUnits(session.units)
        }
        setOpen(nextOpen)
      }}
    >
      <PopoverTrigger
        type="button"
        title="클릭해 차시 빠르게 조정"
        onClick={(e) => e.stopPropagation()}
        style={{
          borderColor: `color-mix(in srgb, ${safeColor} 32%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${safeColor} 9%, transparent)`,
          color: safeColor,
        }}
        className="inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-ct-micro font-semibold ct-tnum transition-all hover:border-[var(--ct-text-primary)] hover:shadow-[var(--ct-shadow-xs)]"
      >
        <span>{session.chasiLabel}</span>
        {!session.isExactMultiple && <span className="opacity-70">*</span>}
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[300px] p-3.5 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between text-ct-micro">
          <span className="font-semibold text-[var(--ct-text-primary)]">차시 조정</span>
          <span className="text-[var(--ct-text-muted)] ct-tnum">
            {session.unitMinutes}분/차시
            {!session.isUnitConfigured ? ' (기본)' : ''}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-0.5">
            <button
              type="button"
              aria-label="차시 줄이기"
              onClick={() => setDraftUnits((u) => Math.max(1, u - 1))}
              className="inline-flex size-7 items-center justify-center rounded-[4px] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]"
            >
              <UiIcon name="minus" size={13} />
            </button>
            <span className="px-2.5 text-ct-control font-bold text-[var(--ct-text-primary)] ct-tnum">
              {draftUnits}차시
            </span>
            <button
              type="button"
              aria-label="차시 늘리기"
              onClick={() => setDraftUnits((u) => Math.min(12, u + 1))}
              className="inline-flex size-7 items-center justify-center rounded-[4px] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]"
            >
              <UiIcon name="plus" size={13} />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setDraftUnits(n)}
                className={cn(
                  'size-7 rounded-[var(--ct-radius-control)] border text-ct-micro ct-tnum transition-colors',
                  draftUnits === n
                    ? 'border-[var(--ct-cta-bg)] bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] font-semibold'
                    : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-[7px] bg-[var(--ct-bg-subtle)] p-[2px]">
          {(
            [
              { id: 'adjustEnd', label: '끝 시간 조정' },
              { id: 'adjustStart', label: '시작 시간 조정' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDirection(opt.id)}
              className={cn(
                'h-7 rounded-[5.5px] text-ct-micro transition-all',
                direction === opt.id
                  ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                  : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div
          className={cn(
            'rounded-[var(--ct-radius-control)] border px-2.5 py-2 space-y-1 text-ct-micro',
            preview.severity === 'danger'
              ? 'border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
              : preview.severity === 'warning'
                ? 'border-[color-mix(in_srgb,var(--ct-warning)_28%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
                : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)]',
          )}
        >
          <div className="flex items-center justify-between gap-1.5 font-semibold ct-tnum">
            <span>
              {session.startHHMM}–{session.endHHMM}
            </span>
            <UiIcon name="arrowRight" size={12} />
            <span>
              {adjusted.start}–{adjusted.end} ({nextChasiLabel})
            </span>
          </div>
          <div className="opacity-90">
            {preview.severity === 'danger'
              ? preview.reasons[0]?.tag
              : preview.severity === 'warning'
                ? preview.reasons[0]?.tag
                : '복무 겹침 없음'}
            {adjusted.clamped ? ' · 자정 제한으로 조정됨' : ''}
          </div>
        </div>

        <div className="flex items-center justify-end gap-1.5">
          <Button type="button" variant="outline" size="xs" onClick={() => setOpen(false)}>
            취소
          </Button>
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={isSaving}
            onClick={() => {
              onApply(adjusted.start, adjusted.end, draftUnits)
              setOpen(false)
            }}
          >
            적용
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function AuditChecklistView({
  items,
  allSessions,
  calendarEvents,
  dutyCategoryNames,
  bufferMinutes,
  strictEarlyLeave,
  selectedActivityId,
  statusFilter,
  isSaving,
  onSelectSession,
  onApplyInlineUnits,
}: AuditChecklistViewProps) {
  if (items.length === 0) {
    const isDangerEmpty = statusFilter === 'danger'
    return (
      <div className="flex flex-col items-center justify-center px-6 py-14 text-center gap-3">
        <SpotIllustration name="audit-clear" size={76} alt="이상 없음" />
        <div className="space-y-1">
          <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
            {isDangerEmpty ? '겹치는 일정이 없습니다' : '표시할 일정이 없습니다'}
          </p>
          <p className="text-ct-meta text-[var(--ct-text-muted)]">
            {isDangerEmpty
              ? '선택한 기간의 강사 일정이 복무와 겹치지 않습니다.'
              : '기간이나 템플릿 조건을 바꾸거나 일정을 추가해 보세요.'}
          </p>
        </div>
      </div>
    )
  }

  const spansMultipleYears = new Set(items.map((item) => item.dateKey.slice(0, 4))).size > 1

  return (
    <div className="divide-y divide-[var(--ct-border-hairline)]">
      <div className="hidden md:grid md:grid-cols-[90px_112px_108px_minmax(0,1fr)_184px_116px] items-center gap-3 bg-[var(--ct-bg-well)] px-4 py-2 text-[11.5px] font-semibold text-[var(--ct-text-muted)]">
        <div>차시</div>
        <div>날짜</div>
        <div>시간</div>
        <div>활동</div>
        <div>당일 복무</div>
        <div className="text-right">상태</div>
      </div>

      {items.map((session) => {
        const isSelected = session.activityId === selectedActivityId
        const safeColor = normalizeCategoryColor(session.color)
        const leftBar =
          session.severity === 'danger'
            ? 'var(--ct-danger)'
            : session.severity === 'warning'
              ? 'var(--ct-warning)'
              : isSelected
                ? 'var(--ct-accent)'
                : 'transparent'

        const verdictNode =
          session.severity === 'danger' ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--ct-danger-soft)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ct-danger)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--ct-danger)_24%,transparent)]">
              <UiIcon name="alertCircle" size={12} />
              <span className="truncate">{session.reasons[0]?.tag}</span>
            </span>
          ) : session.severity === 'warning' ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--ct-warning-soft)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--ct-warning)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--ct-warning)_24%,transparent)]">
              <UiIcon name="alert" size={12} />
              <span className="truncate">{session.reasons[0]?.tag}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ct-success-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ct-success)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--ct-success)_22%,transparent)]">
              <UiIcon name="checkCircle" size={12} />
              <span>정상</span>
            </span>
          )

        return (
          <div
            key={`${session.templateId}:${session.activityId}`}
            role="button"
            tabIndex={0}
            onClick={() => onSelectSession(session.activityId)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelectSession(session.activityId)
              }
            }}
            style={{ boxShadow: `inset 3px 0 0 ${leftBar}` }}
            className={cn(
              'relative flex flex-col gap-2 px-4 py-3 text-left transition-colors cursor-pointer hover:bg-[var(--ct-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] md:grid md:grid-cols-[90px_112px_108px_minmax(0,1fr)_184px_116px] md:items-center md:gap-3',
              isSelected
                ? 'bg-[var(--ct-bg-active-row)]'
                : session.severity === 'danger'
                  ? 'bg-[color-mix(in_srgb,var(--ct-danger)_3.5%,transparent)]'
                  : '',
            )}
          >
            <div className="flex items-center justify-between md:block">
              <InlineChasiPopover
                session={session}
                allSessions={allSessions}
                calendarEvents={calendarEvents}
                dutyCategoryNames={dutyCategoryNames}
                bufferMinutes={bufferMinutes}
                strictEarlyLeave={strictEarlyLeave}
                isSaving={isSaving}
                onApply={(nextStart, nextEnd, nextUnits) =>
                  onApplyInlineUnits(session, nextStart, nextEnd, nextUnits)
                }
              />
              <div className="md:hidden">{verdictNode}</div>
            </div>

            <div className="text-ct-micro font-medium text-[var(--ct-text-primary)] ct-tnum">
              {formatDateShort(session.dateKey, spansMultipleYears)}
            </div>

            <div className="text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
              {session.startHHMM}–{session.endHHMM}
            </div>

            <div className="min-w-0 flex items-center gap-2">
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: safeColor }}
              />
              <span className="truncate text-ct-control font-semibold text-[var(--ct-text-primary)]">
                {session.title}
              </span>
            </div>

            <div className="min-w-0 space-y-1">
              {session.sameDayEvents.length === 0 ? (
                <span className="text-ct-micro text-[var(--ct-text-muted)] opacity-60">—</span>
              ) : (
                <>
                  {session.sameDayEvents.slice(0, 2).map((ev) => (
                    <div
                      key={ev.id}
                      title={`${ev.kind} · ${ev.title} (${ev.startLabel}–${ev.endLabel})`}
                      className={cn(
                        'flex items-center gap-1 min-w-0 text-[11.5px]',
                        ev.isDuty
                          ? 'font-medium text-[var(--ct-cat-violet)]'
                          : 'text-[var(--ct-text-muted)]',
                      )}
                    >
                      <UiIcon name={ev.isDuty ? 'lock' : 'calendar'} size={11} />
                      <span className="truncate">{ev.kind}</span>
                      <span className="shrink-0 ct-tnum opacity-85">
                        {ev.startLabel}–{ev.endLabel}
                      </span>
                    </div>
                  ))}
                  {session.sameDayEvents.length > 2 && (
                    <span className="inline-block text-[11px] font-medium text-[var(--ct-text-muted)]">
                      +{session.sameDayEvents.length - 2}건 더
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="hidden md:flex justify-end min-w-0">{verdictNode}</div>
          </div>
        )
      })}
    </div>
  )
}
