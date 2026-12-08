'use client'

import { useMemo, useState } from 'react'
import { TimeSelect } from '@/components/shared/TimeSelect'
import { UiIcon } from '@/components/system'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  computeAdjustedTimeRange,
  evaluateDraftSessionConflict,
  kstDateTimeToIso,
  type AuditCalendarEventInput,
  type AuditTemplateInfo,
  type EvaluatedInstructorSession,
} from '@/lib/instructorAudit'
import { cn } from '@/lib/utils'

interface AddInstructorSessionDialogProps {
  open: boolean
  onClose: () => void
  templates: AuditTemplateInfo[]
  defaultTemplateId: string
  defaultDateKey: string
  allSessions: EvaluatedInstructorSession[]
  calendarEvents: AuditCalendarEventInput[]
  dutyCategoryNames: string[]
  bufferMinutes: number
  strictEarlyLeave: boolean
  isPending: boolean
  onCreateTemplateClick: () => void
  onSubmit: (payload: {
    templateId: string
    customStartDate: Date
    customDurationMinutes: number
    customTitle?: string
  }) => void
}

function InnerForm({
  onClose,
  templates,
  defaultTemplateId,
  defaultDateKey,
  allSessions,
  calendarEvents,
  dutyCategoryNames,
  bufferMinutes,
  strictEarlyLeave,
  isPending,
  onSubmit,
}: Omit<AddInstructorSessionDialogProps, 'open' | 'onCreateTemplateClick'>) {
  const initialTemplate =
    templates.find((t) => t.id === defaultTemplateId) ?? templates[0]
  const [templateId, setTemplateId] = useState(initialTemplate.id)
  const [title, setTitle] = useState('')
  const [dateKey, setDateKey] = useState(defaultDateKey)
  const [startHHMM, setStartHHMM] = useState(
    initialTemplate.default_start_time || '15:30',
  )
  const [units, setUnits] = useState(() => {
    const unitMin =
      initialTemplate.custom_unit_enabled && (initialTemplate.custom_unit_minutes ?? 0) > 0
        ? Number(initialTemplate.custom_unit_minutes)
        : 60
    return Math.max(1, Math.min(5, Math.round(initialTemplate.duration_minutes / unitMin)))
  })

  const activeTemplate =
    templates.find((t) => t.id === templateId) ?? templates[0]
  const unitMinutes =
    activeTemplate.custom_unit_enabled && (activeTemplate.custom_unit_minutes ?? 0) > 0
      ? Number(activeTemplate.custom_unit_minutes)
      : 60

  const timeRange = computeAdjustedTimeRange(
    startHHMM,
    startHHMM,
    units,
    unitMinutes,
    'adjustEnd',
  )

  const conflict = useMemo(
    () =>
      evaluateDraftSessionConflict({
        activityId: '__new__',
        dateKey,
        startHHMM: timeRange.start,
        endHHMM: timeRange.end,
        calendarEvents,
        allSessions,
        dutyCategoryNames,
        bufferMinutes,
        strictEarlyLeave,
      }),
    [
      dateKey,
      timeRange.start,
      timeRange.end,
      calendarEvents,
      allSessions,
      dutyCategoryNames,
      bufferMinutes,
      strictEarlyLeave,
    ],
  )

  const templateItems = templates.map((t) => ({
    value: t.id,
    label: t.title,
  }))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!dateKey || !timeRange.start || isPending) return
        const startDate = new Date(kstDateTimeToIso(dateKey, timeRange.start))
        onSubmit({
          templateId: activeTemplate.id,
          customStartDate: startDate,
          customDurationMinutes: timeRange.durationMinutes,
          customTitle: title.trim() || undefined,
        })
      }}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label className="text-ct-micro font-semibold text-[var(--ct-text-secondary)]">
          루틴 템플릿
        </Label>
        <Select
          items={templateItems}
          value={activeTemplate.id}
          onValueChange={(value) => {
            if (typeof value !== 'string') return
            setTemplateId(value)
            const nextTpl = templates.find((t) => t.id === value)
            if (nextTpl?.default_start_time) {
              setStartHHMM(nextTpl.default_start_time)
            }
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue>{activeTemplate.title}</SelectValue>
          </SelectTrigger>
          <SelectContent align="start">
            {templateItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="add-session-title"
          className="text-ct-micro font-semibold text-[var(--ct-text-secondary)]"
        >
          활동 이름
        </Label>
        <Input
          id="add-session-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={activeTemplate.title}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label
            htmlFor="add-session-date"
            className="text-ct-micro font-semibold text-[var(--ct-text-secondary)]"
          >
            날짜
          </Label>
          <Input
            id="add-session-date"
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            required
            className="ct-tnum"
          />
        </div>
        <div className="space-y-1.5">
          <Label
            htmlFor="add-session-start"
            className="text-ct-micro font-semibold text-[var(--ct-text-secondary)]"
          >
            시작 시간
          </Label>
          <TimeSelect
            id="add-session-start"
            aria-label="시작 시간"
            value={startHHMM}
            onChange={setStartHHMM}
            required
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-ct-micro">
          <span className="font-semibold text-[var(--ct-text-secondary)]">차시 수</span>
          <span className="text-[var(--ct-text-muted)] ct-tnum">
            {unitMinutes}분/차시 · {timeRange.durationMinutes}분
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setUnits(n)}
              className={cn(
                'h-8 rounded-[var(--ct-radius-control)] border text-ct-micro ct-tnum transition-colors',
                units === n
                  ? 'border-[var(--ct-cta-bg)] bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] font-semibold'
                  : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)]',
              )}
            >
              {n}차시
            </button>
          ))}
        </div>
      </div>

      <div
        className={cn(
          'rounded-[var(--ct-radius-card)] border px-3 py-2.5 space-y-1 text-ct-micro',
          conflict.severity === 'danger'
            ? 'border-[color-mix(in_srgb,var(--ct-danger)_28%,transparent)] bg-[var(--ct-danger-soft)] text-[var(--ct-danger)]'
            : conflict.severity === 'warning'
              ? 'border-[color-mix(in_srgb,var(--ct-warning)_28%,transparent)] bg-[var(--ct-warning-soft)] text-[var(--ct-warning)]'
              : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)]',
        )}
      >
        <div className="font-semibold ct-tnum">
          {timeRange.start}–{timeRange.end} ({units}차시)
        </div>
        <div className="opacity-90">
          {conflict.severity === 'danger'
            ? `${conflict.reasons[0]?.tag} · ${conflict.reasons[0]?.detail}`
            : conflict.severity === 'warning'
              ? `${conflict.reasons[0]?.tag} · ${conflict.reasons[0]?.detail}`
              : '겹치는 복무가 없습니다.'}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          취소
        </Button>
        <Button type="submit" variant="default" disabled={isPending}>
          {isPending ? '추가 중...' : '추가'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function AddInstructorSessionDialog(props: AddInstructorSessionDialogProps) {
  const { open, onClose, templates, onCreateTemplateClick } = props

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>일정 추가</DialogTitle>
          <DialogDescription>
            시작 시간과 차시를 고르면 끝 시간이 맞춰집니다.
          </DialogDescription>
        </DialogHeader>

        {templates.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <div className="mx-auto inline-flex size-10 items-center justify-center rounded-full bg-[var(--ct-bg-well)] text-[var(--ct-text-muted)]">
              <UiIcon name="templates" size={18} />
            </div>
            <p className="text-ct-control text-[var(--ct-text-secondary)]">
              먼저 강사 활동 템플릿을 만들어 주세요.
            </p>
            <Button
              type="button"
              variant="default"
              onClick={() => {
                onClose()
                onCreateTemplateClick()
              }}
            >
              새 템플릿 만들기
            </Button>
          </div>
        ) : (
          <InnerForm
            key={`${props.defaultTemplateId}-${props.defaultDateKey}`}
            onClose={onClose}
            templates={templates}
            defaultTemplateId={props.defaultTemplateId}
            defaultDateKey={props.defaultDateKey}
            allSessions={props.allSessions}
            calendarEvents={props.calendarEvents}
            dutyCategoryNames={props.dutyCategoryNames}
            bufferMinutes={props.bufferMinutes}
            strictEarlyLeave={props.strictEarlyLeave}
            isPending={props.isPending}
            onSubmit={props.onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
