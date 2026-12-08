'use client'

import { useMemo, useState } from 'react'
import { TimeSelect } from '@/components/shared/TimeSelect'
import { ConfirmAlertDialog, SurfacePanel, UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  computeAdjustedTimeRange,
  evaluateDraftSessionConflict,
  parseHHMMToMinutes,
  suggestSafeAlternatives,
  type AuditAdjustDirection,
  type AuditCalendarEventInput,
  type EvaluatedInstructorSession,
} from '@/lib/instructorAudit'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'

interface AuditInspectorPanelProps {
  session: EvaluatedInstructorSession | null
  allSessions: EvaluatedInstructorSession[]
  calendarEvents: AuditCalendarEventInput[]
  rangeStart: string
  rangeEnd: string
  dutyCategoryNames: string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
  isSaving: boolean
  isDeleting: boolean
  onSave: (
    session: EvaluatedInstructorSession,
    nextDateKey: string,
    nextStartHHMM: string,
    nextEndHHMM: string,
  ) => void
  onDelete: (session: EvaluatedInstructorSession) => void
  onEditTemplate: (templateId: string) => void
}

function formatDateFull(dateKey: string): string {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const [y, m, d] = dateKey.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')} (${days[dow]})`
}

function formatDateCompact(dateKey: string): string {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const [y, m, d] = dateKey.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')} (${days[dow]})`
}

function InspectorBody({
  session,
  allSessions,
  calendarEvents,
  rangeStart,
  rangeEnd,
  dutyCategoryNames,
  bufferMinutes,
  strictEarlyLeave,
  isSaving,
  isDeleting,
  onSave,
  onDelete,
  onEditTemplate,
}: Omit<AuditInspectorPanelProps, 'session'> & { session: EvaluatedInstructorSession }) {
  const [draftDate, setDraftDate] = useState(session.dateKey)
  const [draftStart, setDraftStart] = useState(session.startHHMM)
  const [draftEnd, setDraftEnd] = useState(session.endHHMM === '24:00' ? '23:50' : session.endHHMM)
  const [direction, setDirection] = useState<AuditAdjustDirection>('adjustEnd')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const safeColor = normalizeCategoryColor(session.color)
  const unitMin = session.unitMinutes

  const startMin = parseHHMMToMinutes(draftStart)
  const endMin = parseHHMMToMinutes(draftEnd)
  const draftDuration = endMin - startMin
  const isTimeValid = draftDuration > 0 && Boolean(draftDate)
  const draftExactUnits = isTimeValid ? draftDuration / unitMin : session.units
  const draftUnits = Math.max(1, Math.round(draftExactUnits))
  const isDraftExactMultiple = isTimeValid && draftDuration % unitMin === 0
  const floorUnits = Math.max(1, Math.floor(Math.max(1, draftDuration) / unitMin))
  const ceilUnits = Math.max(1, Math.ceil(Math.max(1, draftDuration) / unitMin))

  const liveConflict = useMemo(
    () =>
      evaluateDraftSessionConflict({
        activityId: session.activityId,
        dateKey: draftDate,
        startHHMM: draftStart,
        endHHMM: draftEnd,
        calendarEvents,
        allSessions,
        dutyCategoryNames,
        bufferMinutes,
        strictEarlyLeave,
      }),
    [
      session.activityId,
      draftDate,
      draftStart,
      draftEnd,
      calendarEvents,
      allSessions,
      dutyCategoryNames,
      bufferMinutes,
      strictEarlyLeave,
    ],
  )

  const alternatives = useMemo(() => {
    if (session.severity === 'ok') return { afterDutyTime: null, safeDates: [] }
    return suggestSafeAlternatives({
      session,
      calendarEvents,
      allSessions,
      rangeStart,
      rangeEnd,
      dutyCategoryNames,
      bufferMinutes,
      strictEarlyLeave,
    })
  }, [
    session,
    calendarEvents,
    allSessions,
    rangeStart,
    rangeEnd,
    dutyCategoryNames,
    bufferMinutes,
    strictEarlyLeave,
  ])

  const applyUnits = (targetUnits: number) => {
    const adjusted = computeAdjustedTimeRange(
      draftStart,
      draftEnd,
      targetUnits,
      unitMin,
      direction,
    )
    setDraftStart(adjusted.start)
    setDraftEnd(adjusted.end)
  }

  const initialEndHHMM = session.endHHMM === '24:00' ? '23:50' : session.endHHMM
  const isDirty =
    draftDate !== session.dateKey ||
    draftStart !== session.startHHMM ||
    draftEnd !== initialEndHHMM

  const resetDraft = () => {
    setDraftDate(session.dateKey)
    setDraftStart(session.startHHMM)
    setDraftEnd(initialEndHHMM)
  }

  return (
    <>
      <div className="p-4 space-y-4">
        {/* 선택 일정 요약 히어로 카드 */}
        <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-ct-micro">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ct-text-secondary)] min-w-0">
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: safeColor }}
              />
              <span className="truncate">{session.templateTitle}</span>
            </span>
            <button
              type="button"
              onClick={() => onEditTemplate(session.templateId)}
              className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ct-text-secondary)] ct-tnum transition-colors hover:border-[var(--ct-border-strong)] hover:text-[var(--ct-accent)]"
            >
              <span>
                {unitMin}분/차시{!session.isUnitConfigured ? ' (기본)' : ''}
              </span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span>편집</span>
            </button>
          </div>

          <h3 className="text-ct-body font-bold text-[var(--ct-text-primary)] leading-snug">
            {session.title}
          </h3>

          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
            <p className="text-[12px] text-[var(--ct-text-muted)] ct-tnum">
              {formatDateFull(session.dateKey)} · {session.startHHMM}–{session.endHHMM}
            </p>
            <span
              style={{
                borderColor: `color-mix(in srgb, ${safeColor} 30%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${safeColor} 10%, transparent)`,
                color: safeColor,
              }}
              className="rounded-[5px] border px-1.5 py-0.5 text-[11px] font-semibold ct-tnum"
            >
              {session.chasiLabel}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-[var(--ct-text-muted)]">
              복무 대조
            </span>
            {session.sameDayEvents.length > 0 && (
              <span className="text-[11px] text-[var(--ct-text-muted)] ct-tnum">
                당일 일정 {session.sameDayEvents.length}건
              </span>
            )}
          </div>
          {session.reasons.length === 0 ? (
            <div className="flex items-center gap-2 rounded-[var(--ct-radius-card)] border border-[color-mix(in_srgb,var(--ct-success)_26%,transparent)] bg-[var(--ct-success-soft)] px-3 py-2 text-ct-micro font-medium text-[var(--ct-success)]">
              <UiIcon name="checkCircle" size={14} />
              <span>겹치는 복무가 없습니다.</span>
            </div>
          ) : (
            <div className="space-y-1.5">
              {session.reasons.map((reason, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'rounded-[var(--ct-radius-card)] border px-3 py-2 space-y-0.5 text-ct-micro',
                    reason.level === 'danger'
                      ? 'border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
                      : 'border-[color-mix(in_srgb,var(--ct-warning)_28%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <UiIcon
                        name={reason.level === 'danger' ? 'alertCircle' : 'alert'}
                        size={13}
                      />
                      <span>{reason.tag}</span>
                    </span>
                    {reason.isDuty && (
                      <span className="inline-flex items-center gap-1 opacity-80 font-medium">
                        <UiIcon name="lock" size={11} />
                        <span>고정</span>
                      </span>
                    )}
                  </div>
                  <p className="opacity-90 leading-snug">{reason.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {(alternatives.afterDutyTime || alternatives.safeDates.length > 0) && (
          <div className="space-y-1.5">
            <div className="text-[11.5px] font-semibold text-[var(--ct-text-muted)]">빠른 이동</div>
            <div className="flex flex-wrap gap-1.5">
              {alternatives.afterDutyTime && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="ct-tnum border-[var(--ct-accent-border)] text-[var(--ct-accent)]"
                  onClick={() => {
                    setDraftDate(session.dateKey)
                    setDraftStart(alternatives.afterDutyTime!.start)
                    setDraftEnd(alternatives.afterDutyTime!.end)
                  }}
                >
                  복무 뒤로 ({alternatives.afterDutyTime.start}–{alternatives.afterDutyTime.end})
                </Button>
              )}
              {alternatives.safeDates.map((d) => (
                <Button
                  key={d}
                  type="button"
                  variant="outline"
                  size="xs"
                  className="ct-tnum"
                  onClick={() => setDraftDate(d)}
                >
                  {formatDateCompact(d)}
                </Button>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!isTimeValid || isSaving) return
            onSave(session, draftDate, draftStart, draftEnd)
          }}
          className="pt-3.5 border-t border-[var(--ct-border-hairline)] space-y-3"
        >
          <div className="flex items-center justify-between text-ct-micro">
            <span className="font-semibold text-[var(--ct-text-primary)]">시간·차시 변경</span>
            <span className="rounded-full bg-[var(--ct-bg-subtle)] px-2 py-[1px] text-[11px] font-medium text-[var(--ct-text-secondary)] ct-tnum">
              {isTimeValid
                ? isDraftExactMultiple
                  ? `${draftUnits}차시 · ${draftDuration}분`
                  : `${draftExactUnits.toFixed(2)}차시 · ${draftDuration}분`
                : '시간 확인 필요'}
            </span>
          </div>

          <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-0.5 shadow-[var(--ct-shadow-xs)]">
                <button
                  type="button"
                  aria-label="차시 줄이기"
                  onClick={() => applyUnits(draftUnits - 1)}
                  className="inline-flex size-6 items-center justify-center rounded-[4px] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]"
                >
                  <UiIcon name="minus" size={12} />
                </button>
                <span className="px-2.5 text-ct-micro font-bold text-[var(--ct-text-primary)] ct-tnum">
                  {draftUnits}차시
                </span>
                <button
                  type="button"
                  aria-label="차시 늘리기"
                  onClick={() => applyUnits(draftUnits + 1)}
                  className="inline-flex size-6 items-center justify-center rounded-[4px] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]"
                >
                  <UiIcon name="plus" size={12} />
                </button>
              </div>

              <div className="flex items-center gap-1">
                {[1, 2, 3, 4].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => applyUnits(n)}
                    className={cn(
                      'size-7 rounded-[var(--ct-radius-control)] border text-[11.5px] ct-tnum transition-colors',
                      draftUnits === n && isDraftExactMultiple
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
                  { id: 'adjustEnd', label: '끝 시간 자동' },
                  { id: 'adjustStart', label: '시작 시간 자동' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDirection(opt.id)}
                  className={cn(
                    'h-6 rounded-[5px] text-ct-micro transition-all',
                    direction === opt.id
                      ? 'bg-[var(--ct-bg-elevated)] font-semibold text-[var(--ct-text-primary)] shadow-[var(--ct-shadow-xs)]'
                      : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {isTimeValid && !isDraftExactMultiple && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-[var(--ct-border-hairline)] text-ct-micro">
                <span className="text-[var(--ct-warning)] font-medium">
                  {unitMin}분 단위 맞추기
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyUnits(floorUnits)}
                    className="rounded-[5px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 py-0.5 text-ct-micro font-medium text-[var(--ct-text-primary)] ct-tnum hover:bg-[var(--ct-bg-hover)]"
                  >
                    {floorUnits * unitMin}분({floorUnits}차시)
                  </button>
                  {ceilUnits !== floorUnits && (
                    <button
                      type="button"
                      onClick={() => applyUnits(ceilUnits)}
                      className="rounded-[5px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 py-0.5 text-ct-micro font-medium text-[var(--ct-text-primary)] ct-tnum hover:bg-[var(--ct-bg-hover)]"
                    >
                      {ceilUnits * unitMin}분({ceilUnits}차시)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="audit-inspector-date"
              className="text-ct-micro font-medium text-[var(--ct-text-secondary)]"
            >
              날짜
            </label>
            <Input
              id="audit-inspector-date"
              type="date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              className="h-9 ct-tnum"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="audit-inspector-start"
                className="text-ct-micro font-medium text-[var(--ct-text-secondary)]"
              >
                시작
              </label>
              <TimeSelect
                id="audit-inspector-start"
                aria-label="시작 시간"
                value={draftStart}
                onChange={setDraftStart}
                required
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="audit-inspector-end"
                className="text-ct-micro font-medium text-[var(--ct-text-secondary)]"
              >
                종료
              </label>
              <TimeSelect
                id="audit-inspector-end"
                aria-label="종료 시간"
                value={draftEnd}
                onChange={setDraftEnd}
                required
              />
            </div>
          </div>

          {(isDirty || !isTimeValid) && (
            <div
              className={cn(
                'rounded-[var(--ct-radius-control)] border px-3 py-2 space-y-0.5 text-ct-micro',
                !isTimeValid || liveConflict.severity === 'danger'
                  ? 'border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
                  : liveConflict.severity === 'warning'
                    ? 'border-[color-mix(in_srgb,var(--ct-warning)_28%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
                    : 'border-[color-mix(in_srgb,var(--ct-success)_26%,transparent)] bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
              )}
            >
              <div className="text-[11px] font-semibold opacity-80">변경 후 복무 대조</div>
              <div className="font-medium">
                {!isTimeValid
                  ? '종료 시간은 시작 시간보다 늦어야 합니다.'
                  : liveConflict.severity === 'danger'
                    ? `${liveConflict.reasons[0]?.tag} · ${liveConflict.reasons[0]?.detail}`
                    : liveConflict.severity === 'warning'
                      ? `${liveConflict.reasons[0]?.tag} · ${liveConflict.reasons[0]?.detail}`
                      : '변경 후 겹치는 복무가 없습니다.'}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {isDirty && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                title="변경 내용 되돌리기"
                aria-label="변경 내용 되돌리기"
                onClick={resetDraft}
                className="shrink-0"
              >
                <UiIcon name="restore" size={14} />
              </Button>
            )}
            <Button
              type="submit"
              variant="default"
              size="default"
              disabled={!isTimeValid || !isDirty || isSaving}
              className="flex-1"
            >
              {isSaving ? '저장 중...' : isDirty ? '변경 저장' : '저장'}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="default"
              disabled={isDeleting}
              onClick={() => setConfirmDeleteOpen(true)}
              className="border-[var(--ct-border-hairline)] text-[var(--ct-text-secondary)] hover:border-[color-mix(in_srgb,var(--ct-danger)_38%,transparent)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)]"
            >
              삭제
            </Button>
          </div>
        </form>
      </div>

      <ConfirmAlertDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="일정 삭제"
        description={`「${session.title}」 일정을 휴지통으로 이동할까요?`}
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          setConfirmDeleteOpen(false)
          onDelete(session)
        }}
      />
    </>
  )
}

export function AuditInspectorPanel(props: AuditInspectorPanelProps) {
  const { session } = props

  return (
    <SurfacePanel className="overflow-hidden shadow-[var(--ct-shadow-xs)] lg:sticky lg:top-4">
      <div className="flex items-center justify-between border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-4 py-2.5">
        <span className="inline-flex items-center gap-1.5 text-ct-control font-semibold text-[var(--ct-text-primary)]">
          <UiIcon name="sliders" size={13.5} className="text-[var(--ct-text-muted)]" />
          <span>선택 일정</span>
        </span>
        {session && (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset',
              session.severity === 'danger'
                ? 'bg-[var(--ct-danger-soft)] text-[var(--ct-danger)] ring-[color-mix(in_srgb,var(--ct-danger)_24%,transparent)]'
                : session.severity === 'warning'
                  ? 'bg-[var(--ct-warning-soft)] text-[var(--ct-warning)] ring-[color-mix(in_srgb,var(--ct-warning)_24%,transparent)]'
                  : 'bg-[var(--ct-success-soft)] text-[var(--ct-success)] ring-[color-mix(in_srgb,var(--ct-success)_22%,transparent)]',
            )}
          >
            <UiIcon
              name={
                session.severity === 'danger'
                  ? 'alertCircle'
                  : session.severity === 'warning'
                    ? 'alert'
                    : 'checkCircle'
              }
              size={12}
            />
            <span>
              {session.severity === 'danger'
                ? '시간 겹침'
                : session.severity === 'warning'
                  ? '주의'
                  : '정상'}
            </span>
          </span>
        )}
      </div>

      {!session ? (
        <div className="px-4 py-12 text-center space-y-2">
          <div className="mx-auto inline-flex size-9 items-center justify-center rounded-full bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]">
            <UiIcon name="calendarDays" size={16} />
          </div>
          <p className="text-ct-meta text-[var(--ct-text-muted)]">
            일정을 선택하면 복무 대조와 시간 조정을 할 수 있습니다.
          </p>
        </div>
      ) : (
        <InspectorBody
          key={`${session.templateId}:${session.activityId}:${session.startMs}:${session.endMs}`}
          session={session}
          allSessions={props.allSessions}
          calendarEvents={props.calendarEvents}
          rangeStart={props.rangeStart}
          rangeEnd={props.rangeEnd}
          dutyCategoryNames={props.dutyCategoryNames}
          bufferMinutes={props.bufferMinutes}
          strictEarlyLeave={props.strictEarlyLeave}
          isSaving={props.isSaving}
          isDeleting={props.isDeleting}
          onSave={props.onSave}
          onDelete={props.onDelete}
          onEditTemplate={props.onEditTemplate}
        />
      )}
    </SurfacePanel>
  )
}
