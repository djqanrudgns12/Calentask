'use client'

import { UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import {
  clipEventsToKstDate,
  type AuditCalendarEventInput,
  type EvaluatedInstructorSession,
} from '@/lib/instructorAudit'
import { cn } from '@/lib/utils'

interface AuditCalendarViewProps {
  monthKey: string
  sessions: EvaluatedInstructorSession[]
  calendarEvents: AuditCalendarEventInput[]
  dutyCategoryNames: string[]
  selectedActivityId: string | null
  onMonthChange: (nextMonthKey: string) => void
  onSelectSession: (activityId: string) => void
  onClickEmptyDate: (dateKey: string) => void
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

function shiftMonthKey(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function AuditCalendarView({
  monthKey,
  sessions,
  calendarEvents,
  dutyCategoryNames,
  selectedActivityId,
  onMonthChange,
  onSelectSession,
  onClickEmptyDate,
}: AuditCalendarViewProps) {
  const [year, month] = monthKey.split('-').map(Number)
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const dutySet = new Set(dutyCategoryNames)
  const linkedIdSet = new Set(sessions.map((s) => s.activityId))

  return (
    <div className="p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            aria-label="이전 달"
            onClick={() => onMonthChange(shiftMonthKey(monthKey, -1))}
          >
            <UiIcon name="chevronLeft" size={14} />
          </Button>
          <span className="px-2 text-ct-control font-bold text-[var(--ct-text-primary)] ct-tnum">
            {year}년 {month}월
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            aria-label="다음 달"
            onClick={() => onMonthChange(shiftMonthKey(monthKey, 1))}
          >
            <UiIcon name="chevronRight" size={14} />
          </Button>
        </div>
        <span className="text-ct-micro text-[var(--ct-text-muted)]">
          빈 날짜를 누르면 일정을 바로 추가합니다
        </span>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-ct-micro font-medium text-[var(--ct-text-muted)]">
        {WEEKDAYS.map((day, idx) => (
          <div
            key={day}
            className={cn(
              'py-1',
              idx === 0 ? 'text-[var(--ct-danger)]' : idx === 6 ? 'text-[var(--ct-accent)]' : '',
            )}
          >
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: firstDow }).map((_, idx) => (
          <div
            key={`pad-${idx}`}
            className="min-h-[84px] rounded-[var(--ct-radius-card)] bg-[var(--ct-bg-well)] opacity-45"
          />
        ))}

        {Array.from({ length: daysInMonth }).map((_, idx) => {
          const day = idx + 1
          const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const dayEvents = clipEventsToKstDate(dateKey, calendarEvents, dutySet).filter(
            (ev) => ev.isDuty || !linkedIdSet.has(ev.id),
          )
          const daySessions = sessions.filter((s) => s.dateKey === dateKey)
          const hasDanger = daySessions.some((s) => s.severity === 'danger')
          const hasWarning = daySessions.some((s) => s.severity === 'warning')
          const hasSelected = daySessions.some((s) => s.activityId === selectedActivityId)

          return (
            <div
              key={dateKey}
              role="button"
              tabIndex={0}
              onClick={() => onClickEmptyDate(dateKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onClickEmptyDate(dateKey)
                }
              }}
              className={cn(
                'group min-h-[84px] rounded-[var(--ct-radius-card)] border bg-[var(--ct-bg-canvas)] p-1.5 flex flex-col gap-1 transition-colors cursor-pointer hover:bg-[var(--ct-bg-hover)]',
                hasDanger
                  ? 'border-[color-mix(in_srgb,var(--ct-danger)_55%,transparent)]'
                  : hasWarning
                    ? 'border-[color-mix(in_srgb,var(--ct-warning)_50%,transparent)]'
                    : 'border-[var(--ct-border-hairline)]',
                hasSelected && 'ring-2 ring-[var(--ct-text-primary)]',
              )}
            >
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    'text-ct-micro font-semibold ct-tnum',
                    dayEvents.length === 0 && daySessions.length === 0
                      ? 'text-[var(--ct-text-muted)]'
                      : 'text-[var(--ct-text-primary)]',
                  )}
                >
                  {day}
                </span>
                <UiIcon
                  name="plus"
                  size={11}
                  className="text-[var(--ct-text-muted)] opacity-0 group-hover:opacity-100 transition-opacity"
                />
              </div>

              <div className="space-y-1 flex-1 min-w-0">
                {dayEvents.slice(0, 2).map((ev) => (
                  <div
                    key={ev.id}
                    title={`${ev.kind} · ${ev.title} (${ev.startLabel}–${ev.endLabel})`}
                    className={cn(
                      'flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] leading-tight truncate',
                      ev.isDuty
                        ? 'border border-[color-mix(in_srgb,var(--ct-cat-violet)_30%,transparent)] bg-[color-mix(in_srgb,var(--ct-cat-violet)_10%,transparent)] text-[var(--ct-cat-violet)] font-medium'
                        : 'bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]',
                    )}
                  >
                    <UiIcon name={ev.isDuty ? 'lock' : 'calendar'} size={10} />
                    <span className="truncate">{ev.kind}</span>
                  </div>
                ))}

                {daySessions.map((session) => (
                  <button
                    key={`${session.templateId}:${session.activityId}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectSession(session.activityId)
                    }}
                    className={cn(
                      'w-full text-left rounded-[4px] border px-1.5 py-0.5 text-[11px] leading-tight font-semibold truncate ct-tnum transition-opacity hover:opacity-85',
                      session.severity === 'danger'
                        ? 'border-[color-mix(in_srgb,var(--ct-danger)_32%,transparent)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
                        : session.severity === 'warning'
                          ? 'border-[color-mix(in_srgb,var(--ct-warning)_32%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
                          : 'border-[color-mix(in_srgb,var(--ct-success)_28%,transparent)] bg-[var(--ct-success-soft)] text-[var(--ct-success)]',
                    )}
                  >
                    {session.chasiLabel} {session.startHHMM}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
