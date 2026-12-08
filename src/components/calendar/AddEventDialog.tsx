/* eslint-disable react-hooks/set-state-in-effect */
'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { format, parseISO } from 'date-fns'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  PopoverHeader,
  PopoverTitle,
} from '@/components/ui/popover'
import { ConfirmAlertDialog, SurfaceWell, UiIcon } from '@/components/system'
import {
  useCategories,
  useCreateActivity,
  useUpdateActivity,
  useUpdateRecurringActivity,
  useCreateCategory,
  useDeleteCategory,
  useSyncConnections,
} from '@/hooks/useCalendarQueries'
import { describeRRuleKo, isSimpleRRule, parseMasterActivityId } from '@/lib/sync/rrule'
import { toZonedYmd } from '@/lib/google/eventTime'
import { createClient } from '@/lib/supabase/client'
import { useActivityTemplates } from '@/hooks/useInsightsQueries'
import type { ActivityTemplate } from '@/app/actions/insights'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useAgendaStore } from '@/store/useAgendaStore'
import { TimeSelect } from '@/components/shared/TimeSelect'
import { SessionUnitRow } from '@/components/shared/SessionUnitRow'
import { resolveLinkedSessionUnitMinutes } from '@/lib/templateSessionUnits'
import { SEQUOIA_CATEGORY_SWATCHES, DEFAULT_CATEGORY_HEX } from '@/config/palette'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { cn } from '@/lib/utils'

function useKeyboardAwareDialog(isOpen: boolean) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const vv = window.visualViewport
    if (!vv) return
    const el = dialogRef.current

    const handleResize = () => {
      if (!el) return
      const viewportHeight = vv.height
      const maxH = viewportHeight * 0.95
      el.style.maxHeight = `${maxH}px`
      const centerY = vv.offsetTop + viewportHeight / 2
      el.style.top = `${centerY}px`
    }

    handleResize()
    vv.addEventListener('resize', handleResize)
    vv.addEventListener('scroll', handleResize)

    return () => {
      vv.removeEventListener('resize', handleResize)
      vv.removeEventListener('scroll', handleResize)
      if (el) {
        el.style.maxHeight = ''
        el.style.top = ''
      }
    }
  }, [isOpen])

  const handleFocusScroll = useCallback((e: React.FocusEvent) => {
    const target = e.target as HTMLElement
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      setTimeout(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 300)
    }
  }, [])

  return { dialogRef, scrollRef, handleFocusScroll }
}

/** 시각 정보가 없을 때 사용하는 기본 시작 시각(오후 5시). 종료는 +1시간. */
const DEFAULT_START_HOUR = 17

const REMINDER_OPTIONS = [
  { value: 'none', label: '알림 없음' },
  { value: '0', label: '정각' },
  { value: '10', label: '10분 전' },
  { value: '30', label: '30분 전' },
  { value: '60', label: '1시간 전' },
  { value: '1440', label: '1일 전' },
] as const

const REMINDER_LABEL_MAP: Record<string, string> = Object.fromEntries(
  REMINDER_OPTIONS.map((opt) => [opt.value, opt.label])
)

type Attachment = { id: string; type: 'link' | 'image' | 'file'; url: string; name: string }

const FIELD_LABEL =
  'text-ct-control font-semibold text-[var(--ct-text-secondary)] flex items-center gap-1.5 whitespace-nowrap shrink-0'

export function AddEventDialog({ children }: { children?: React.ReactNode }) {
  const isAddEventOpen = useCalendarStore((s) => s.isAddEventOpen)
  const closeAddEvent = useCalendarStore((s) => s.closeAddEvent)
  const addEventDate = useCalendarStore((s) => s.addEventDate)
  const prefillEventData = useCalendarStore((s) => s.prefillEventData)
  const prefillAgendaTaskId = useCalendarStore((s) => s.prefillAgendaTaskId)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const editingEvent = useCalendarStore((s) => s.editingEvent)
  const openEditCategory = useCalendarStore((s) => s.openEditCategory)
  const { dialogRef, scrollRef, handleFocusScroll } = useKeyboardAwareDialog(isAddEventOpen)
  const { data: hubState } = useSyncConnections(isAddEventOpen)

  const [title, setTitle] = useState('')
  const [location, setLocation] = useState('')
  const [reminderMinutes, setReminderMinutes] = useState<number | null>(null)
  const [reminderDirty, setReminderDirty] = useState(false)
  const [preservedReminders, setPreservedReminders] = useState<
    Array<{ method?: string; minutes?: number }> | null
  >(null)
  const [isAllDay, setIsAllDay] = useState(false)
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [startTime, setStartTime] = useState('09:00')
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [endTime, setEndTime] = useState('10:00')
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [customColor, setCustomColor] = useState<string | null>(null)
  const [memo, setMemo] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [isAddingCategory, setIsAddingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [categoryToDelete, setCategoryToDelete] = useState<{ id: string; name: string } | null>(
    null
  )
  const [isTemplateOpen, setIsTemplateOpen] = useState(false)
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [isAlsoAgenda, setIsAlsoAgenda] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [recurrence, setRecurrence] = useState<string>('NONE')
  const [originalRawRRule, setOriginalRawRRule] = useState<string | null>(null)
  const [isRecurrenceOpen, setIsRecurrenceOpen] = useState(false)
  const [editMode, setEditMode] = useState<'THIS_EVENT' | 'THIS_AND_FOLLOWING' | 'ALL_EVENTS'>(
    'THIS_EVENT'
  )
  const [originalStartTime, setOriginalStartTime] = useState<string | null>(null)
  const [isAddingLink, setIsAddingLink] = useState(false)
  const [newLinkUrl, setNewLinkUrl] = useState('')
  const [newLinkName, setNewLinkName] = useState('')

  /* ── 자동 시간 교정 ── */
  useEffect(() => {
    if (isAllDay) {
      if (startDate > endDate) setEndDate(startDate)
    } else {
      const s = new Date(`${startDate}T${startTime}:00`)
      const e = new Date(`${endDate}T${endTime}:00`)
      if (s.getTime() >= e.getTime()) {
        const ne = new Date(s.getTime() + 3600000)
        setEndDate(format(ne, 'yyyy-MM-dd'))
        setEndTime(format(ne, 'HH:mm'))
      }
    }
  }, [startDate, startTime, endDate, endTime, isAllDay])

  const { data: categories = [] } = useCategories()
  const { data: templates = [] } = useActivityTemplates()
  const { mutate: createActivity, isPending: isCreating } = useCreateActivity()
  const { mutate: updateActivity, isPending: isUpdating } = useUpdateActivity()
  const { mutateAsync: updateRecurring, isPending: isUpdatingRecurring } =
    useUpdateRecurringActivity()
  const { mutate: createCategory } = useCreateCategory()
  const { mutate: deleteCategory } = useDeleteCategory()

  /* ── 초기화 ── */
  useEffect(() => {
    if (!isAddEventOpen) return
    setIsAddingLink(false)
    setNewLinkUrl('')
    setNewLinkName('')
    if (editingEvent) {
      const s = parseISO(editingEvent.start_time)
      const e = parseISO(editingEvent.end_time)
      setStartDate(
        editingEvent.is_all_day
          ? toZonedYmd(editingEvent.start_time, 'Asia/Seoul')
          : format(s, 'yyyy-MM-dd')
      )
      setStartTime(format(s, 'HH:mm'))
      if (editingEvent.is_all_day) {
        const endDateIso = editingEvent.end_time
        const kstHhMm = new Date(Date.parse(endDateIso) + 9 * 60 * 60 * 1000)
          .toISOString()
          .slice(11, 19)
        const kstEndYmd = toZonedYmd(endDateIso, 'Asia/Seoul')
        const kstStartYmd = toZonedYmd(editingEvent.start_time, 'Asia/Seoul')
        if (kstHhMm === '00:00:00' && kstEndYmd > kstStartYmd) {
          const prevDay = new Date(Date.parse(`${kstEndYmd}T00:00:00Z`) - 86400000)
            .toISOString()
            .slice(0, 10)
          setEndDate(prevDay >= kstStartYmd ? prevDay : kstStartYmd)
        } else {
          setEndDate(kstEndYmd >= kstStartYmd ? kstEndYmd : kstStartYmd)
        }
      } else {
        setEndDate(format(e, 'yyyy-MM-dd'))
      }
      setEndTime(format(e, 'HH:mm'))
      setTitle(editingEvent.title)
      setIsAllDay(editingEvent.is_all_day)
      setSelectedCategories(editingEvent.categories?.map((c) => c.id) || [])
      setCustomColor(editingEvent.hex_color)
      setMemo(editingEvent.memo || '')
      setLocation(editingEvent.location || '')
      setTemplateId(editingEvent.template_id || null)
      setAttachments((editingEvent.attachments as Attachment[]) || [])
      let initialReminder: number | null = null
      const rawRems = Array.isArray(editingEvent.reminders)
        ? (editingEvent.reminders as Array<{ method?: string; minutes?: number }>)
        : null
      setPreservedReminders(rawRems)
      setReminderDirty(false)
      if (rawRems && rawRems.length > 0) {
        const popupFirst = rawRems.find((r) => !r.method || r.method === 'popup') ?? rawRems[0]
        initialReminder = typeof popupFirst?.minutes === 'number' ? popupFirst.minutes : null
      }
      setReminderMinutes(initialReminder)
      setIsAddingCategory(false)
      setNewCategoryName('')

      const rrule = editingEvent.recurrence_rule || null
      setOriginalRawRRule(rrule)
      if (rrule) {
        if (!isSimpleRRule(rrule)) {
          setRecurrence('KEEP_ORIGINAL')
        } else {
          const upper = rrule.toUpperCase()
          if (upper.includes('FREQ=DAILY')) setRecurrence('DAILY')
          else if (upper.includes('FREQ=WEEKLY')) setRecurrence('WEEKLY')
          else if (upper.includes('FREQ=MONTHLY')) setRecurrence('MONTHLY')
          else if (upper.includes('FREQ=YEARLY')) setRecurrence('YEARLY')
          else setRecurrence('KEEP_ORIGINAL')
        }
      } else {
        setRecurrence('NONE')
      }
      setEditMode('THIS_EVENT')
      setOriginalStartTime(editingEvent.original_start_time || editingEvent.start_time)
    } else {
      let iS: Date | null = null
      let iE: Date | null = null
      if (prefillEventData?.start_time) {
        iS = new Date(prefillEventData.start_time)
        iE = new Date(iS.getTime() + 3600000)
      } else if (addEventDate) {
        const hasTime = addEventDate.getHours() !== 0 || addEventDate.getMinutes() !== 0
        iS = new Date(addEventDate)
        if (!hasTime) iS.setHours(DEFAULT_START_HOUR, 0, 0, 0)
        iE = new Date(iS.getTime() + 3600000)
      }
      if (iS && iE) {
        setStartDate(format(iS, 'yyyy-MM-dd'))
        setEndDate(format(iE, 'yyyy-MM-dd'))
        setStartTime(format(iS, 'HH:mm'))
        setEndTime(format(iE, 'HH:mm'))
      } else {
        const s = new Date()
        s.setHours(DEFAULT_START_HOUR, 0, 0, 0)
        const e = new Date(s.getTime() + 3600000)
        setStartDate(format(s, 'yyyy-MM-dd'))
        setEndDate(format(e, 'yyyy-MM-dd'))
        setStartTime(format(s, 'HH:mm'))
        setEndTime(format(e, 'HH:mm'))
      }
      setTitle(prefillEventData?.title || '')
      setIsAllDay(false)
      setSelectedCategories(
        (prefillEventData as { category_ids?: string[] } | null)?.category_ids || []
      )
      setCustomColor(null)
      setMemo(prefillEventData?.memo || '')
      setLocation('')
      setTemplateId(prefillEventData?.template_id || null)
      setAttachments([])
      setIsAddingCategory(false)
      setNewCategoryName('')
      setIsTemplateOpen(false)
      setReminderMinutes(null)
      setReminderDirty(false)
      setPreservedReminders(null)
      setOriginalRawRRule(null)
      setIsAlsoAgenda(false)
      setRecurrence('NONE')
      setEditMode('THIS_EVENT')
      setOriginalStartTime(null)
    }
  }, [isAddEventOpen, addEventDate, prefillEventData, editingEvent])

  /* ── 핸들러 ── */
  const handleStartTimeChange = (v: string) => {
    if (isAllDay) {
      setStartTime(v)
      return
    }
    const s = new Date(`${startDate}T${v}:00`)
    const ps = new Date(`${startDate}T${startTime}:00`)
    const e = new Date(`${endDate}T${endTime}:00`)
    const d = e.getTime() - ps.getTime()
    setStartTime(v)
    if (d > 0 && d < 365 * 86400000) {
      const ne = new Date(s.getTime() + d)
      setEndDate(format(ne, 'yyyy-MM-dd'))
      setEndTime(format(ne, 'HH:mm'))
    }
  }

  const applyQuickDuration = (m: number) => {
    const s = new Date(`${startDate}T${startTime}:00`)
    const ne = new Date(s.getTime() + m * 60000)
    setEndDate(format(ne, 'yyyy-MM-dd'))
    setEndTime(format(ne, 'HH:mm'))
  }

  const currentDurationMinutes = Math.round(
    (new Date(`${endDate}T${endTime}:00`).getTime() -
      new Date(`${startDate}T${startTime}:00`).getTime()) /
      60000
  )

  const linkedSessionUnitMinutes = resolveLinkedSessionUnitMinutes(templateId, templates)

  const toggleCategory = (id: string) => {
    setSelectedCategories((p) => {
      const n = p.includes(id) ? p.filter((c) => c !== id) : [...p, id]
      if (!n.length) setCustomColor(null)
      return n
    })
  }

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newCategoryName.trim()
    if (!trimmed) return
    if (categories.some((c) => c.name === trimmed)) {
      toast.error('이미 존재하는 카테고리 이름입니다.')
      return
    }
    const used = new Set(categories.map((c) => normalizeCategoryColor(c.hex_color).toLowerCase()))
    const avail = SEQUOIA_CATEGORY_SWATCHES.filter((s) => !used.has(s.hex.toLowerCase()))
    createCategory({ name: trimmed, hexColor: avail[0]?.hex || DEFAULT_CATEGORY_HEX })
    setNewCategoryName('')
    setIsAddingCategory(false)
  }

  const handleRequestDeleteCategory = (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation()
    setCategoryToDelete({ id, name })
  }

  const confirmDeleteCategory = () => {
    if (!categoryToDelete) return
    const { id } = categoryToDelete
    setCategoryToDelete(null)
    deleteCategory(id)
    setSelectedCategories((p) => p.filter((c) => c !== id))
    toast.success('카테고리를 삭제했습니다.')
  }

  const handleLoadTemplate = (t: ActivityTemplate) => {
    setTitle(t.title)
    setSelectedCategories(
      t.category_ids?.length ? t.category_ids : t.category_id ? [t.category_id] : []
    )
    setCustomColor(t.hex_color || null)
    setMemo(t.memo || '')
    setTemplateId(t.id)
    if (!isAllDay) {
      const est = t.default_start_time || startTime
      if (t.default_start_time) setStartTime(t.default_start_time)
      const s = new Date(`${startDate}T${est}:00`)
      const ne = new Date(s.getTime() + (t.duration_minutes || 60) * 60000)
      setEndDate(format(ne, 'yyyy-MM-dd'))
      setEndTime(format(ne, 'HH:mm'))
    }
    setIsTemplateOpen(false)
  }

  const handleAddLinkSubmit = () => {
    const trimmedUrl = newLinkUrl.trim()
    if (!trimmedUrl) {
      toast.error('링크 URL을 입력해 주세요.')
      return
    }
    setAttachments((p) => [
      ...p,
      { id: crypto.randomUUID(), type: 'link', url: trimmedUrl, name: newLinkName.trim() || '링크' },
    ])
    setNewLinkUrl('')
    setNewLinkName('')
    setIsAddingLink(false)
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setIsUploading(true)
      const supabase = createClient()
      const fileExt = file.name.split('.').pop()
      const filePath = `calendar/${crypto.randomUUID()}.${fileExt}`

      const { error } = await supabase.storage.from('archive_media').upload(filePath, file)

      if (error) throw error

      const {
        data: { publicUrl },
      } = supabase.storage.from('archive_media').getPublicUrl(filePath)

      const type: 'image' | 'file' = file.type.startsWith('image/') ? 'image' : 'file'

      setAttachments((p) => [
        ...p,
        { id: crypto.randomUUID(), type, url: publicUrl, name: file.name },
      ])
    } catch (error) {
      console.error('Upload error:', error)
      toast.error('파일 업로드에 실패했습니다.')
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!title.trim()) {
      toast.error('일정 제목을 입력해 주세요.')
      return
    }
    const sO = isAllDay
      ? new Date(`${startDate}T00:00:00+09:00`)
      : new Date(`${startDate}T${startTime}:00`)
    const eO = isAllDay
      ? new Date(`${endDate}T23:59:59+09:00`)
      : new Date(`${endDate}T${endTime}:00`)
    if (sO.getTime() >= eO.getTime()) {
      toast.error('종료는 시작보다 이후여야 합니다.')
      return
    }

    const reminders =
      editingEvent && !reminderDirty && Array.isArray(preservedReminders)
        ? preservedReminders
        : reminderMinutes !== null
          ? [{ method: 'popup', minutes: reminderMinutes }]
          : []
    const supportsLocation = Boolean(hubState?.locationSupported || editingEvent?.location !== undefined)
    const payload = {
      title,
      start_time: sO.toISOString(),
      end_time: eO.toISOString(),
      is_all_day: isAllDay,
      type: 'EVENT' as const,
      memo,
      ...(supportsLocation ? { location: location.trim() || null } : {}),
      hex_color: customColor,
      template_id: templateId,
      attachments,
      reminders,
      parent_activity_id: null,
      original_start_time: null,
    }

    const onSuccessAction = () => {
      toast.success(editingEvent ? '일정이 성공적으로 수정되었습니다.' : '일정이 등록되었습니다.')
      if (prefillAgendaTaskId)
        useAgendaStore.getState().updateTask(prefillAgendaTaskId, { is_calendar_registered: true })
      closeAddEvent()
      if (isAlsoAgenda) {
        useAgendaStore.getState().openAddDialog({
          title,
          memo: memo || null,
          deadline: sO.toISOString(),
          category_id: selectedCategories[0] || null,
        })
      }
    }

    const getRRuleString = (type: string) => {
      switch (type) {
        case 'KEEP_ORIGINAL':
          return originalRawRRule
        case 'DAILY':
          return 'FREQ=DAILY'
        case 'WEEKLY':
          return 'FREQ=WEEKLY'
        case 'MONTHLY':
          return 'FREQ=MONTHLY'
        case 'YEARLY':
          return 'FREQ=YEARLY'
        default:
          return null
      }
    }
    const finalPayload = { ...payload, recurrence_rule: getRRuleString(recurrence) }

    if (editingEvent) {
      if (editingEvent.recurrence_rule || editingEvent.parent_activity_id) {
        const realId = parseMasterActivityId(editingEvent.id)
        updateRecurring({
          activityId: realId,
          payload: finalPayload as unknown as Parameters<typeof updateRecurring>[0]['payload'],
          categoryIds: selectedCategories,
          editMode,
          originalStartTime: originalStartTime!,
        })
          .then(() => onSuccessAction())
          .catch((err) => toast.error(err.message))
      } else {
        updateActivity(
          { id: editingEvent.id, payload: finalPayload, categoryIds: selectedCategories },
          { onSuccess: onSuccessAction }
        )
      }
    } else {
      createActivity(
        { payload: finalPayload, categoryIds: selectedCategories },
        { onSuccess: onSuccessAction }
      )
    }
  }

  const previewColors = customColor
    ? [normalizeCategoryColor(customColor)]
    : selectedCategories
        .map((id) => categories.find((c) => c.id === id)?.hex_color)
        .filter((hex): hex is string => Boolean(hex))
        .map((hex) => normalizeCategoryColor(hex))

  const hasCustomLegacySwatch =
    Boolean(customColor) &&
    !SEQUOIA_CATEGORY_SWATCHES.some(
      (s) => s.hex.toLowerCase() === normalizeCategoryColor(customColor).toLowerCase()
    )

  return (
    <>
      <Dialog
        open={isAddEventOpen}
        onOpenChange={(open) => (!open ? closeAddEvent() : openAddEvent())}
      >
        {children && <div onClick={() => openAddEvent()}>{children}</div>}

        <DialogContent
          ref={dialogRef}
          className="w-[95vw] sm:max-w-[480px] p-0 gap-0 overflow-hidden flex flex-col max-h-[90dvh] bg-[var(--ct-bg-canvas)]"
        >
          {/* 헤더 */}
          <DialogHeader className="flex-shrink-0 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-5 py-3.5 flex flex-row items-center justify-center relative">
            <DialogTitle className="font-display text-ct-toolbar font-bold text-[var(--ct-text-primary)] tracking-[-0.015em]">
              {editingEvent ? '일정 수정' : '새 일정 추가'}
            </DialogTitle>
            <DialogDescription className="sr-only">일정 추가 다이얼로그</DialogDescription>
          </DialogHeader>

          {/* 스크롤 본문 */}
          <div
            ref={scrollRef}
            onFocusCapture={handleFocusScroll}
            className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3 bg-[var(--ct-bg-canvas)] hide-scrollbar"
          >
            {editingEvent?.isReadOnly && editingEvent.calendar_source !== 'academic' && (
              <div className="flex items-start gap-2 rounded-[var(--ct-radius-card)] border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] px-3.5 py-2.5 text-ct-meta text-[var(--ct-warning)]">
                <UiIcon name="lock" size={14} className="mt-0.5 shrink-0" />
                <span>
                  읽기 전용 외부 캘린더 일정입니다. 수정·삭제는 Calentask에만 반영되며 원격 변경 시 덮어쓰일 수 있습니다.
                </span>
              </div>
            )}

            {editingEvent &&
              (editingEvent.recurrence_rule || editingEvent.parent_activity_id) &&
              (() => {
                const exceptionTotal =
                  (editingEvent.overrideCount ?? 0) + (editingEvent.exdateCount ?? 0)
                const isFirstOcc = Boolean(
                  (!editingEvent.parent_activity_id &&
                    !editingEvent.id.includes('_') &&
                    toZonedYmd(editingEvent.start_time, 'Asia/Seoul') ===
                      toZonedYmd(
                        editingEvent.original_start_time || editingEvent.start_time,
                        'Asia/Seoul'
                      )) ||
                    (editingEvent.master_start_time &&
                      toZonedYmd(editingEvent.master_start_time, 'Asia/Seoul') ===
                        toZonedYmd(
                          editingEvent.original_start_time || editingEvent.start_time,
                          'Asia/Seoul'
                        ))
                )
                const nextRule =
                  recurrence === 'KEEP_ORIGINAL'
                    ? originalRawRRule
                    : recurrence === 'NONE'
                      ? null
                      : `FREQ=${recurrence}`
                const shapeChanged =
                  nextRule !== originalRawRRule || isAllDay !== editingEvent.is_all_day

                return (
                  <SurfaceWell className="px-4 py-3.5 space-y-2.5">
                    <span className="flex items-center gap-1.5 text-ct-control font-semibold text-[var(--ct-warning)]">
                      <UiIcon name="refresh" size={14} />
                      반복 일정 수정 옵션
                    </span>
                    <div className="flex flex-col gap-1.5">
                      {[
                        {
                          value: 'THIS_EVENT' as const,
                          label: '이 회차만',
                          desc: '선택한 일정만 예외로 수정합니다.',
                        },
                        {
                          value: 'THIS_AND_FOLLOWING' as const,
                          label: '이후 모든 일정',
                          desc: isFirstOcc
                            ? "첫 번째 회차이므로 '모든 일정' 수정으로 적용됩니다."
                            : shapeChanged
                              ? exceptionTotal > 0
                                ? `형태 변경 시 이후 개별 수정/삭제된 회차 ${exceptionTotal}건이 초기화됩니다.`
                                : '이 회차부터 새로운 반복 일정으로 분리합니다.'
                              : '이후 개별 수정·삭제 기록도 새 반복 일정으로 함께 옮겨집니다.',
                        },
                        {
                          value: 'ALL_EVENTS' as const,
                          label: '모든 일정',
                          desc:
                            shapeChanged && exceptionTotal > 0
                              ? `반복 형태/시간을 바꾸면 개별 수정/삭제된 회차 ${exceptionTotal}건이 초기화됩니다.`
                              : '과거와 미래의 모든 일정을 한 번에 수정합니다.',
                        },
                      ].map((opt) => {
                        const checked = editMode === opt.value
                        return (
                          <label
                            key={opt.value}
                            className={`flex items-start gap-2.5 rounded-[var(--ct-radius-control)] border p-2.5 cursor-pointer transition-colors ${
                              checked
                                ? 'border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)]'
                                : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="editMode"
                              value={opt.value}
                              checked={checked}
                              onChange={() => setEditMode(opt.value)}
                              className="mt-0.5 accent-[var(--ct-accent)]"
                            />
                            <div className="flex flex-col min-w-0">
                              <span className="text-ct-control font-semibold text-[var(--ct-text-primary)]">
                                {opt.label}
                              </span>
                              <span className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5">
                                {opt.desc}
                              </span>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </SurfaceWell>
                )
              })()}

            {/* 제목 */}
            <SurfaceWell className="px-4 py-3 focus-within:border-[var(--ct-accent)] focus-within:ring-2 focus-within:ring-[var(--ct-accent-soft)] transition-shadow">
              <input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="일정 제목"
                required
                className="w-full bg-transparent text-ct-panel font-semibold text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:outline-none"
              />
            </SurfaceWell>

            {/* 장소 (Phase 3 스키마 배포 또는 기존 장소 보유 시) */}
            {(hubState?.locationSupported || Boolean(editingEvent?.location)) && (
              <SurfaceWell className="px-4 py-1 flex items-center gap-2.5 focus-within:border-[var(--ct-accent)] focus-within:ring-2 focus-within:ring-[var(--ct-accent-soft)] transition-shadow">
                <UiIcon name="mapPin" size={15} className="text-[var(--ct-text-muted)] shrink-0" />
                <input
                  id="location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="장소 (예: 강남역, 회의실 B)"
                  className="w-full min-h-[44px] bg-transparent text-ct-body font-medium text-[var(--ct-text-primary)] placeholder:text-[var(--ct-text-muted)] focus:outline-none"
                />
              </SurfaceWell>
            )}

            {/* 날짜 / 시간 */}
            <SurfaceWell className="px-4 py-1 divide-y divide-[var(--ct-border-hairline)]">
              {/* 종일 */}
              <div className="flex items-center justify-between py-2.5">
                <span className={FIELD_LABEL}>
                  <UiIcon name="clock" size={15} className="text-[var(--ct-text-muted)]" />
                  종일
                </span>
                <Switch checked={isAllDay} onCheckedChange={setIsAllDay} aria-label="종일" />
              </div>

              {/* 시작 */}
              <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className={`${FIELD_LABEL} min-w-[44px]`}>시작</span>
                <div
                  className={cn(
                    'grid gap-2 w-full sm:w-auto sm:flex sm:items-center sm:gap-1.5 sm:flex-nowrap sm:shrink-0',
                    isAllDay ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_116px]',
                  )}
                >
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                    className="h-9 sm:h-8 w-full sm:w-[144px] min-w-0 sm:shrink-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 text-ct-control-sm font-medium text-[var(--ct-text-primary)] ct-tnum [color-scheme:light] dark:[color-scheme:dark] focus:outline-none focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] transition-colors [&::-webkit-calendar-picker-indicator]:scale-[0.85] [&::-webkit-calendar-picker-indicator]:-ml-1"
                  />
                  {!isAllDay && (
                    <div className="w-full sm:w-[116px] shrink-0">
                      <TimeSelect
                        value={startTime}
                        onChange={handleStartTimeChange}
                        required
                        aria-label="시작 시간"
                        className="h-9 sm:h-8"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 종료 */}
              <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className={`${FIELD_LABEL} min-w-[44px]`}>종료</span>
                <div
                  className={cn(
                    'grid gap-2 w-full sm:w-auto sm:flex sm:items-center sm:gap-1.5 sm:flex-nowrap sm:shrink-0',
                    isAllDay ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_116px]',
                  )}
                >
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                    className="h-9 sm:h-8 w-full sm:w-[144px] min-w-0 sm:shrink-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2 text-ct-control-sm font-medium text-[var(--ct-text-primary)] ct-tnum [color-scheme:light] dark:[color-scheme:dark] focus:outline-none focus:border-[var(--ct-accent)] focus:ring-2 focus:ring-[var(--ct-accent-soft)] transition-colors [&::-webkit-calendar-picker-indicator]:scale-[0.85] [&::-webkit-calendar-picker-indicator]:-ml-1"
                  />
                  {!isAllDay && (
                    <div className="w-full sm:w-[116px] shrink-0">
                      <TimeSelect
                        value={endTime}
                        onChange={setEndTime}
                        required
                        aria-label="종료 시간"
                        className="h-9 sm:h-8"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 반복 */}
              <div className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={FIELD_LABEL}>
                    <UiIcon name="refresh" size={15} className="text-[var(--ct-text-muted)]" />
                    반복
                  </span>
                  <Popover open={isRecurrenceOpen} onOpenChange={setIsRecurrenceOpen}>
                    <PopoverTrigger
                      render={
                        <button
                          type="button"
                          className="inline-flex h-8 max-w-[230px] items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 text-ct-control-sm font-medium text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] transition-colors whitespace-nowrap shrink-0"
                        />
                      }
                    >
                      <span className="truncate">
                        {recurrence === 'KEEP_ORIGINAL'
                          ? `기존 유지 (${describeRRuleKo(originalRawRRule)})`
                          : recurrence === 'NONE'
                            ? '반복 안 함'
                            : recurrence === 'DAILY'
                              ? '매일'
                              : recurrence === 'WEEKLY'
                                ? '매주'
                                : recurrence === 'MONTHLY'
                                  ? '매월'
                                  : '매년'}
                      </span>
                      <UiIcon
                        name="chevronDown"
                        size={13.5}
                        className="text-[var(--ct-text-muted)] shrink-0"
                      />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-60 p-1 z-[110]">
                      {originalRawRRule && !isSimpleRRule(originalRawRRule) && (
                        <button
                          type="button"
                          onClick={() => {
                            setRecurrence('KEEP_ORIGINAL')
                            setIsRecurrenceOpen(false)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 text-ct-control-sm font-medium rounded-[var(--ct-radius-control)] transition-colors ${
                            recurrence === 'KEEP_ORIGINAL'
                              ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                              : 'hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)]'
                          }`}
                        >
                          기존 반복 규칙 유지 ({describeRRuleKo(originalRawRRule)})
                        </button>
                      )}
                      {(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setRecurrence(r)
                            setIsRecurrenceOpen(false)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 text-ct-control font-medium rounded-[var(--ct-radius-control)] transition-colors ${
                            recurrence === r
                              ? 'bg-[var(--ct-accent-soft)] text-[var(--ct-accent)] font-semibold'
                              : 'hover:bg-[var(--ct-bg-hover)] text-[var(--ct-text-primary)]'
                          }`}
                        >
                          {r === 'NONE'
                            ? '반복 안 함'
                            : r === 'DAILY'
                              ? '매일'
                              : r === 'WEEKLY'
                                ? '매주'
                                : r === 'MONTHLY'
                                  ? '매월'
                                  : '매년'}
                        </button>
                      ))}
                    </PopoverContent>
                  </Popover>
                </div>
                {originalRawRRule &&
                  !isSimpleRRule(originalRawRRule) &&
                  recurrence !== 'KEEP_ORIGINAL' && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] px-2.5 py-2 text-ct-meta text-[var(--ct-warning)]">
                      <UiIcon name="alert" size={14} className="shrink-0 mt-0.5" />
                      <span>
                        외부 복합 반복 규칙({describeRRuleKo(originalRawRRule)})이 단순 반복 설정으로 대체됩니다.
                      </span>
                    </div>
                  )}
              </div>

              {/* 소요시간 */}
              {!isAllDay && (
                <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className={FIELD_LABEL}>소요시간</span>
                  <div className="inline-flex rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-subtle)] p-0.5">
                    {[30, 60, 90, 120].map((m) => {
                      const active = currentDurationMinutes === m
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => applyQuickDuration(m)}
                          className={`rounded-[5px] px-2 sm:px-2.5 py-1 text-ct-micro font-semibold ct-tnum whitespace-nowrap shrink-0 transition-colors ${
                            active
                              ? 'bg-[var(--ct-bg-canvas)] text-[var(--ct-accent)] shadow-[var(--ct-shadow-xs)]'
                              : 'text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]'
                          }`}
                        >
                          {m === 30 ? '30분' : m === 60 ? '1시간' : m === 90 ? '1.5시간' : '2시간'}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* 진행 차시 (차시 기준이 설정된 루틴 템플릿 연동 시) */}
              {!isAllDay && linkedSessionUnitMinutes !== null && (
                <SessionUnitRow
                  unitMinutes={linkedSessionUnitMinutes}
                  durationMinutes={currentDurationMinutes}
                  onSelectDuration={applyQuickDuration}
                  className="py-2.5"
                />
              )}

              {/* 알림 */}
              <div className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex flex-col min-w-0">
                  <span className={FIELD_LABEL}>
                    <UiIcon name="bell" size={15} className="text-[var(--ct-text-muted)]" />
                    알림
                  </span>
                  {editingEvent &&
                    !reminderDirty &&
                    Array.isArray(preservedReminders) &&
                    (preservedReminders.length > 1 ||
                      preservedReminders.some((r) => r.method && r.method !== 'popup')) && (
                      <span className="text-ct-micro text-[var(--ct-accent)] font-medium mt-0.5">
                        기존 {preservedReminders.length}개(원격/이메일 포함) 알림 보존됨
                      </span>
                    )}
                </div>
                <Select
                  value={reminderMinutes === null ? 'none' : String(reminderMinutes)}
                  onValueChange={(value) => {
                    setReminderDirty(true)
                    if (value === null || value === 'none') setReminderMinutes(null)
                    else setReminderMinutes(Number(value))
                  }}
                >
                  <SelectTrigger size="sm" className="w-[126px] ct-tnum">
                    <SelectValue>
                      {(val) =>
                        REMINDER_LABEL_MAP[val as string] ??
                        (val && val !== 'none' ? `${val}분 전` : '알림 없음')
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent align="end" className="z-[120]">
                    {REMINDER_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="ct-tnum">
                        {opt.label}
                      </SelectItem>
                    ))}
                    {reminderMinutes !== null &&
                      !REMINDER_OPTIONS.some((o) => o.value === String(reminderMinutes)) && (
                        <SelectItem value={String(reminderMinutes)} className="ct-tnum">
                          {reminderMinutes}분 전 (기존 값)
                        </SelectItem>
                      )}
                  </SelectContent>
                </Select>
              </div>
            </SurfaceWell>

            {/* 카테고리 + 색상 */}
            <SurfaceWell className="px-4 py-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className={FIELD_LABEL}>
                  <UiIcon name="tag" size={15} className="text-[var(--ct-text-muted)]" />
                  카테고리
                </span>
                <Popover open={isTemplateOpen} onOpenChange={setIsTemplateOpen}>
                  <PopoverTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="text-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)] whitespace-nowrap shrink-0"
                      />
                    }
                  >
                    <UiIcon name="sparkles" size={13} />
                    템플릿
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-60 p-1.5 z-[110]">
                    <PopoverHeader className="px-2.5 py-1.5 mb-1 border-b border-[var(--ct-border-hairline)]">
                      <PopoverTitle className="text-ct-meta font-semibold text-[var(--ct-text-muted)]">
                        템플릿 목록
                      </PopoverTitle>
                    </PopoverHeader>
                    <div className="max-h-[200px] overflow-y-auto space-y-0.5">
                      {templates.length === 0 ? (
                        <div className="py-4 text-center text-ct-meta text-[var(--ct-text-muted)]">
                          등록된 템플릿이 없습니다.
                        </div>
                      ) : (
                        templates.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleLoadTemplate(t)}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] text-left transition-colors"
                          >
                            <span
                              className="size-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: normalizeCategoryColor(t.hex_color) }}
                            />
                            <span className="text-ct-control font-medium text-[var(--ct-text-primary)] truncate">
                              {t.title}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => {
                  const sel = selectedCategories.includes(cat.id)
                  const safeColor = normalizeCategoryColor(cat.hex_color)
                  return (
                    <div key={cat.id} className="relative group/cat">
                      <button
                        type="button"
                        onClick={() => toggleCategory(cat.id)}
                        style={sel ? getCategoryTintVars(safeColor, 'var(--ct-bg-canvas)', 12) : undefined}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--ct-radius-pill)] border px-3 text-ct-control-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                          sel
                            ? 'border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] text-[var(--ct-text-primary)] font-semibold'
                            : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
                        }`}
                      >
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ backgroundColor: safeColor }}
                        />
                        <span>{cat.name}</span>
                        {sel && (
                          <UiIcon
                            name="close"
                            size={12}
                            className="text-[var(--ct-text-muted)] shrink-0"
                          />
                        )}
                      </button>
                      <div className="absolute -top-2 -right-1.5 flex sm:hidden sm:group-hover/cat:flex sm:group-focus-within/cat:flex items-center gap-0.5 rounded-[var(--ct-radius-pill)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-elevated)] px-1 py-0.5 shadow-[var(--ct-shadow-popover)] z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openEditCategory(cat)
                          }}
                          aria-label={`${cat.name} 수정`}
                          className="p-0.5 rounded-full text-[var(--ct-accent)] hover:bg-[var(--ct-bg-hover)]"
                        >
                          <UiIcon name="edit" size={11} />
                        </button>
                        {!cat.is_default && (
                          <button
                            type="button"
                            onClick={(e) => handleRequestDeleteCategory(e, cat.id, cat.name)}
                            aria-label={`${cat.name} 삭제`}
                            className="p-0.5 rounded-full text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                          >
                            <UiIcon name="close" size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}

                {isAddingCategory ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      autoFocus
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddCategorySubmit(e)
                        if (e.key === 'Escape') setIsAddingCategory(false)
                      }}
                      className="w-32 h-8 text-ct-control-sm px-2.5"
                      placeholder="이름..."
                    />
                    <Button
                      type="button"
                      variant="accent"
                      size="xs"
                      onClick={handleAddCategorySubmit}
                      className="h-8 whitespace-nowrap shrink-0"
                    >
                      추가
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => setIsAddingCategory(false)}
                      aria-label="카테고리 추가 취소"
                    >
                      <UiIcon name="close" size={13} />
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsAddingCategory(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-[var(--ct-radius-pill)] border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-bg-canvas)] px-3 text-ct-control-sm font-medium text-[var(--ct-text-muted)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)] whitespace-nowrap shrink-0 transition-colors"
                  >
                    <UiIcon name="plus" size={13} />
                    추가
                  </button>
                )}
              </div>

              {/* 색상 미리보기 헤어라인 바 */}
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--ct-border-hairline)] flex">
                {previewColors.map((hex, index) => (
                  <span
                    key={`${hex}-${index}`}
                    className="h-full flex-1 transition-all duration-200"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>

              {/* 색상 팔레트 (Sequoia 저채도) */}
              <div className="flex items-center gap-3 pt-0.5">
                <span className={`${FIELD_LABEL} min-w-[54px]`}>색상</span>
                <div className="flex flex-wrap items-center gap-2">
                  {SEQUOIA_CATEGORY_SWATCHES.map((swatch) => {
                    const selected =
                      customColor !== null &&
                      normalizeCategoryColor(customColor).toLowerCase() === swatch.hex.toLowerCase()
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        title={swatch.label}
                        aria-label={swatch.label}
                        onClick={() => setCustomColor(selected ? null : swatch.hex)}
                        className={`size-5 rounded-full transition-transform hover:scale-110 ${
                          selected
                            ? 'ring-2 ring-offset-2 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-well)] scale-110'
                            : 'opacity-85 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    )
                  })}
                  {hasCustomLegacySwatch && customColor && (
                    <button
                      type="button"
                      title="현재 지정 색상"
                      aria-label="현재 지정 색상"
                      onClick={() => setCustomColor(null)}
                      className="size-5 rounded-full ring-2 ring-offset-2 ring-[var(--ct-accent)] ring-offset-[var(--ct-bg-well)]"
                      style={{ backgroundColor: normalizeCategoryColor(customColor) }}
                    />
                  )}
                </div>
              </div>
            </SurfaceWell>

            {/* 메모 */}
            <SurfaceWell className="px-4 py-3 space-y-2 focus-within:border-[var(--ct-accent)] focus-within:ring-2 focus-within:ring-[var(--ct-accent-soft)] transition-shadow">
              <span className={FIELD_LABEL}>
                <UiIcon name="fileText" size={15} className="text-[var(--ct-text-muted)]" />
                상세 메모
              </span>
              <Textarea
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="일정에 대한 추가 메모를 남겨주세요."
                className="min-h-[68px] border-0 bg-transparent px-0 py-0 text-ct-body shadow-none focus-visible:ring-0 focus-visible:border-0 resize-none"
              />
            </SurfaceWell>

            {/* 첨부파일 */}
            <SurfaceWell className="px-4 py-3.5 space-y-2.5">
              <span className={FIELD_LABEL}>
                <UiIcon name="upload" size={15} className="text-[var(--ct-text-muted)]" />
                첨부파일
              </span>

              {attachments.length > 0 && (
                <div className="space-y-1.5">
                  {attachments.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="flex size-7 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-text-secondary)] shrink-0">
                          <UiIcon
                            name={a.type === 'link' ? 'externalLink' : 'fileText'}
                            size={14}
                            className={
                              a.type === 'image' || a.type === 'link'
                                ? 'text-[var(--ct-accent)]'
                                : 'text-[var(--ct-text-muted)]'
                            }
                          />
                        </div>
                        <div className="flex flex-col min-w-0 flex-1">
                          <span className="text-ct-control font-semibold text-[var(--ct-text-primary)] truncate">
                            {a.name}
                          </span>
                          <a
                            href={a.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-ct-micro font-medium text-[var(--ct-accent)] hover:underline truncate"
                          >
                            {a.url}
                          </a>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => setAttachments((p) => p.filter((x) => x.id !== a.id))}
                        aria-label={`${a.name} 첨부 삭제`}
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] shrink-0"
                      >
                        <UiIcon name="close" size={13} />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <Popover>
                <PopoverTrigger
                  disabled={isUploading}
                  className="w-full py-2.5 border border-dashed border-[var(--ct-border-strong)] rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-canvas)] flex items-center justify-center gap-1.5 text-[var(--ct-text-secondary)] hover:text-[var(--ct-accent)] hover:border-[var(--ct-accent-border)] hover:bg-[var(--ct-accent-soft)] transition-colors disabled:opacity-45 cursor-pointer"
                >
                  <UiIcon name="plus" size={15} />
                  <span className="text-ct-control font-semibold whitespace-nowrap">
                    {isUploading ? '업로드 중...' : '첨부파일 추가'}
                  </span>
                </PopoverTrigger>
                <PopoverContent className="w-52 p-1 z-[110]" align="center">
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-2 px-2.5 py-2 text-ct-control font-medium rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] transition-colors text-[var(--ct-text-primary)] text-left"
                    >
                      <UiIcon name="upload" size={14} className="text-[var(--ct-text-secondary)]" />
                      <span>내 컴퓨터에서 업로드</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingLink((v) => !v)}
                      className="flex items-center gap-2 px-2.5 py-2 text-ct-control font-medium rounded-[var(--ct-radius-control)] hover:bg-[var(--ct-bg-hover)] transition-colors text-[var(--ct-text-primary)] text-left"
                    >
                      <UiIcon
                        name="externalLink"
                        size={14}
                        className="text-[var(--ct-text-secondary)]"
                      />
                      <span>URL 링크 추가</span>
                    </button>
                  </div>
                </PopoverContent>
              </Popover>

              {isAddingLink && (
                <div className="p-2.5 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] space-y-2">
                  <Input
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="h-8 text-ct-control-sm"
                  />
                  <div className="flex items-center gap-2">
                    <Input
                      value={newLinkName}
                      onChange={(e) => setNewLinkName(e.target.value)}
                      placeholder="링크 이름 (예: 회의록)"
                      className="h-8 text-ct-control-sm flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="accent"
                      onClick={handleAddLinkSubmit}
                      className="h-8 whitespace-nowrap shrink-0"
                    >
                      추가
                    </Button>
                  </div>
                </div>
              )}
              <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
            </SurfaceWell>

            {/* 아젠다 동시 등록 토글 */}
            <div className="flex items-center justify-between gap-3 rounded-[var(--ct-radius-card)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] px-4 py-3">
              <div className="flex flex-col min-w-0">
                <span className="flex items-center gap-1.5 text-ct-control font-semibold text-[var(--ct-text-primary)]">
                  <UiIcon name="sparkles" size={14.5} className="text-[var(--ct-accent)] shrink-0" />
                  <span className="truncate">아젠다에도 등록하기</span>
                </span>
                <span className="text-ct-meta text-[var(--ct-text-secondary)] mt-0.5">
                  저장 후 아젠다 세부 입력 폼이 열립니다.
                </span>
              </div>
              <Switch
                checked={isAlsoAgenda}
                onCheckedChange={setIsAlsoAgenda}
                aria-label="아젠다에도 등록하기"
              />
            </div>
          </div>

          {/* 하단 고정 푸터 */}
          <div className="flex-shrink-0 flex items-center justify-between gap-2 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-5 py-3.5">
            <Button
              type="button"
              variant="outline"
              onClick={closeAddEvent}
              className="whitespace-nowrap shrink-0"
            >
              취소
            </Button>
            <Button
              type="button"
              variant="accent"
              onClick={() => handleSubmit()}
              disabled={isCreating || isUpdating || isUpdatingRecurring}
              className="px-5 whitespace-nowrap shrink-0"
            >
              {isCreating || isUpdating || isUpdatingRecurring ? '저장 중...' : '저장'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmAlertDialog
        open={Boolean(categoryToDelete)}
        onOpenChange={(open) => {
          if (!open) setCategoryToDelete(null)
        }}
        title="카테고리 삭제"
        description={
          categoryToDelete
            ? `'${categoryToDelete.name}' 카테고리를 삭제하시겠습니까? 관련 일정에서 이 카테고리 지정이 해제됩니다.`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={confirmDeleteCategory}
      />
    </>
  )
}
