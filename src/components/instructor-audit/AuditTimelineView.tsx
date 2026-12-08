'use client'

import { useState } from 'react'
import { SpotIllustration, UiIcon } from '@/components/system'
import { Switch } from '@/components/ui/switch'
import { type EvaluatedInstructorSession } from '@/lib/instructorAudit'
import { normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'

interface AuditTimelineViewProps {
  items: EvaluatedInstructorSession[]
  selectedActivityId: string | null
  onSelectSession: (activityId: string) => void
}

const MIN_MINUTE = 8 * 60
const MAX_MINUTE = 20 * 60
const SPAN_MINUTES = MAX_MINUTE - MIN_MINUTE

function toPercent(minuteOfDay: number): number {
  return Math.max(0, Math.min(100, ((minuteOfDay - MIN_MINUTE) / SPAN_MINUTES) * 100))
}

function formatDateShort(dateKey: string): string {
  const days = ['일', '월', '화', '수', '목', '금', '토']
  const [y, m, d] = dateKey.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')} (${days[dow]})`
}

export function AuditTimelineView({
  items,
  selectedActivityId,
  onSelectSession,
}: AuditTimelineViewProps) {
  const [issuesOnly, setIssuesOnly] = useState(true)

  const issueCount = items.filter((s) => s.severity !== 'ok').length
  const visible = issuesOnly ? items.filter((s) => s.severity !== 'ok') : items

  return (
    <div className="p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--ct-border-hairline)]">
        <label className="inline-flex items-center gap-2 text-ct-control-sm font-medium text-[var(--ct-text-primary)] cursor-pointer select-none">
          <Switch checked={issuesOnly} onCheckedChange={setIssuesOnly} />
          <span>문제 일정만 보기 ({issueCount}건)</span>
        </label>

        <div className="flex items-center gap-4 text-ct-micro text-[var(--ct-text-muted)] ct-tnum">
          <span>08:00</span>
          <span>11:00</span>
          <span>14:00</span>
          <span>17:00</span>
          <span>20:00</span>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center gap-2.5">
          <SpotIllustration name="audit-clear" size={72} alt="이상 없음" />
          <p className="text-ct-control-sm font-medium text-[var(--ct-text-muted)]">
            {issuesOnly ? '겹치거나 주의가 필요한 일정이 없습니다.' : '표시할 일정이 없습니다.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((session) => {
            const isSelected = session.activityId === selectedActivityId
            const safeColor = normalizeCategoryColor(session.color)
            const sLeft = toPercent(session.startMin)
            const sRight = toPercent(session.endMin)
            const sWidth = Math.max(3, sRight - sLeft)
            const barColor =
              session.severity === 'danger'
                ? 'var(--ct-danger)'
                : session.severity === 'warning'
                  ? 'var(--ct-warning)'
                  : 'var(--ct-success)'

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
                className={cn(
                  'rounded-[var(--ct-radius-card)] border p-3 space-y-2 transition-colors cursor-pointer',
                  isSelected
                    ? 'border-[var(--ct-text-primary)] bg-[var(--ct-bg-active-row)]'
                    : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)]',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-ct-micro font-semibold text-[var(--ct-text-primary)] ct-tnum">
                      {formatDateShort(session.dateKey)}
                    </span>
                    <span
                      className="rounded-[5px] border px-1.5 py-0.5 text-ct-micro font-semibold ct-tnum"
                      style={{
                        color: safeColor,
                        borderColor: `color-mix(in srgb, ${safeColor} 30%, transparent)`,
                        backgroundColor: `color-mix(in srgb, ${safeColor} 8%, transparent)`,
                      }}
                    >
                      {session.chasiLabel}
                    </span>
                    <span className="truncate text-ct-control-sm font-semibold text-[var(--ct-text-primary)]">
                      {session.title}
                    </span>
                  </div>

                  <span
                    className={cn(
                      'inline-flex items-center gap-1 text-ct-micro font-semibold',
                      session.severity === 'danger'
                        ? 'text-[var(--ct-danger)]'
                        : session.severity === 'warning'
                          ? 'text-[var(--ct-warning)]'
                          : 'text-[var(--ct-success)]',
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
                    <span>{session.reasons[0]?.tag ?? '정상'}</span>
                  </span>
                </div>

                <div className="relative overflow-hidden rounded-[7px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]">
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-12 opacity-30">
                    {Array.from({ length: 12 }).map((_, idx) => (
                      <div key={idx} className="border-r border-[var(--ct-border-hairline)]" />
                    ))}
                  </div>

                  {session.reasons
                    .filter(
                      (r) => r.overlapStartMin !== undefined && r.overlapEndMin !== undefined,
                    )
                    .map((r, idx) => {
                      const oLeft = toPercent(r.overlapStartMin!)
                      const oRight = toPercent(r.overlapEndMin!)
                      const oWidth = Math.max(1.5, oRight - oLeft)
                      return (
                        <div
                          key={idx}
                          className="pointer-events-none absolute inset-y-0 border-x border-[var(--ct-danger)]"
                          style={{
                            left: `${oLeft}%`,
                            width: `${oWidth}%`,
                            backgroundImage:
                              'repeating-linear-gradient(-45deg, color-mix(in srgb, var(--ct-danger) 24%, transparent), color-mix(in srgb, var(--ct-danger) 24%, transparent) 4px, color-mix(in srgb, var(--ct-danger) 8%, transparent) 4px, color-mix(in srgb, var(--ct-danger) 8%, transparent) 8px)',
                          }}
                        />
                      )
                    })}

                  <div className="relative h-8 border-b border-[var(--ct-border-hairline)]">
                    <span className="pointer-events-none absolute left-2 top-2 text-ct-micro text-[var(--ct-text-muted)]">
                      복무
                    </span>
                    {session.sameDayEvents.map((ev) => {
                      const lLeft = toPercent(ev.startMin)
                      const lRight = toPercent(ev.endMin)
                      const lWidth = Math.max(3, lRight - lLeft)
                      return (
                        <div
                          key={ev.id}
                          style={{ left: `${lLeft}%`, width: `${lWidth}%` }}
                          className={cn(
                            'absolute top-1 bottom-1 flex items-center gap-1 rounded-[4px] border px-1.5 text-ct-micro font-medium truncate',
                            ev.isDuty
                              ? 'border-[color-mix(in_srgb,var(--ct-cat-violet)_32%,transparent)] bg-[color-mix(in_srgb,var(--ct-cat-violet)_12%,transparent)] text-[var(--ct-cat-violet)]'
                              : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-muted)]',
                          )}
                        >
                          <UiIcon name={ev.isDuty ? 'lock' : 'calendar'} size={10.5} />
                          <span className="truncate ct-tnum">
                            {ev.kind} {ev.startLabel}–{ev.endLabel}
                          </span>
                        </div>
                      )
                    })}
                  </div>

                  <div className="relative h-8">
                    <span className="pointer-events-none absolute left-2 top-2 text-ct-micro text-[var(--ct-text-muted)]">
                      강사
                    </span>
                    <div
                      style={{
                        left: `${sLeft}%`,
                        width: `${sWidth}%`,
                        backgroundColor: barColor,
                      }}
                      className="absolute top-1 bottom-1 flex items-center rounded-[4px] px-2 text-ct-micro font-semibold text-white truncate ct-tnum"
                    >
                      {session.startHHMM}–{session.endHHMM}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
