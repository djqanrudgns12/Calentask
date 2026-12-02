'use client'

import { useMemo, useState } from 'react'
import { addMonths, addWeeks, endOfWeek, format, startOfWeek, subMonths, subWeeks } from 'date-fns'
import { Loader2 } from 'lucide-react'
import type { Activity } from '@/app/actions/calendar'
import { useAcademicEvents } from '@/hooks/useCalendarQueries'
import { useCalendarStore } from '@/store/useCalendarStore'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  EmptyState,
  PageShell,
  PanelHeader,
  SurfacePanel,
  SurfaceWell,
  UiIcon,
} from '@/components/system'
import { AcademicEventDetailPopover } from './AcademicEventDetailPopover'
import { AcademicMonthlyView } from './AcademicMonthlyView'

type ScheduleSubView = 'monthly' | 'weekly' | 'semester'

export function SchoolScheduleClient() {
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  const [currentDate, setCurrentDate] = useState(() => new Date())
  const [subView, setSubView] = useState<ScheduleSubView>('monthly')
  const [selectedEvent, setSelectedEvent] = useState<Activity | null>(null)

  const from = useMemo(() => format(subMonths(currentDate, 1), 'yyyy-MM-dd'), [currentDate])
  const to = useMemo(() => format(addMonths(currentDate, 2), 'yyyy-MM-dd'), [currentDate])

  const { data: events = [], isFetching } = useAcademicEvents(from, to)

  const handlePrev = () => {
    if (subView === 'monthly') setCurrentDate((prev) => subMonths(prev, 1))
    else if (subView === 'weekly') setCurrentDate((prev) => subWeeks(prev, 1))
    else setCurrentDate((prev) => subMonths(prev, 6))
  }

  const handleNext = () => {
    if (subView === 'monthly') setCurrentDate((prev) => addMonths(prev, 1))
    else if (subView === 'weekly') setCurrentDate((prev) => addWeeks(prev, 1))
    else setCurrentDate((prev) => addMonths(prev, 6))
  }

  const handleToday = () => setCurrentDate(new Date())

  const headerText = useMemo(() => {
    if (subView === 'monthly') return format(currentDate, 'yyyy년 M월')
    if (subView === 'weekly') {
      const wStart = startOfWeek(currentDate, { weekStartsOn })
      const wEnd = endOfWeek(currentDate, { weekStartsOn })
      if (wStart.getMonth() !== wEnd.getMonth()) {
        return `${format(wStart, 'M월 d일')} ~ ${format(wEnd, 'M월 d일')}`
      }
      return `${format(currentDate, 'yyyy년 M월')} ${Math.ceil(currentDate.getDate() / 7)}주차`
    }
    const m = currentDate.getMonth() + 1
    const isFirstSemester = m >= 3 && m <= 8
    return `${currentDate.getFullYear()}학년도 ${isFirstSemester ? '1학기' : '2학기'}`
  }, [currentDate, subView, weekStartsOn])

  const isEmpty = !isFetching && events.length === 0

  return (
    <PageShell archetype="full" innerClassName="gap-2.5">
      {/* 상단 제어 바 */}
      <SurfacePanel className="shrink-0 overflow-hidden">
        <PanelHeader
          icon="school"
          title="학사일정"
          meta={
            <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
              {events.length}건
            </Badge>
          }
          actions={
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setViewMode('academic_data')}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="sheet" size={12.5} />
              데이터 관리
            </Button>
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              onClick={handlePrev}
              aria-label="이전 기간"
            >
              <UiIcon name="chevronLeft" size={13} />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={handleToday}
              className="whitespace-nowrap shrink-0"
            >
              오늘
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              onClick={handleNext}
              aria-label="다음 기간"
            >
              <UiIcon name="chevronRight" size={13} />
            </Button>
            <span className="font-display ml-1.5 text-ct-panel font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] ct-tnum whitespace-nowrap">
              {headerText}
            </span>
            {isFetching && (
              <Loader2 className="ml-1 size-3.5 animate-spin text-[var(--ct-accent)] shrink-0" />
            )}
          </div>

          <Tabs
            value={subView}
            onValueChange={(value) => {
              if (typeof value === 'string') setSubView(value as ScheduleSubView)
            }}
            className="shrink-0"
          >
            <TabsList variant="segmented">
              <TabsTrigger value="monthly" className="whitespace-nowrap shrink-0">월</TabsTrigger>
              <TabsTrigger value="weekly" className="whitespace-nowrap shrink-0">주</TabsTrigger>
              <TabsTrigger value="semester" className="whitespace-nowrap shrink-0">학기</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </SurfacePanel>

      {/* 메인 캘린더 영역 */}
      <div className="relative flex flex-1 flex-col min-h-0">
        {subView === 'monthly' && (
          <>
            <AcademicMonthlyView
              currentDate={currentDate}
              events={events}
              onEventClick={setSelectedEvent}
            />
            {isEmpty && (
              <div className="pointer-events-none absolute inset-x-0 top-10 flex justify-center px-4">
                <SurfaceWell className="pointer-events-auto flex items-center gap-3 px-3.5 py-2 shadow-[var(--ct-shadow-popover)]">
                  <span className="text-ct-control font-medium text-[var(--ct-text-secondary)]">
                    등록된 학사일정이 없습니다
                  </span>
                  <Button
                    type="button"
                    variant="accent"
                    size="xs"
                    onClick={() => setViewMode('academic_data')}
                    className="whitespace-nowrap shrink-0"
                  >
                    <UiIcon name="sheet" size={12} />
                    시트 등록하기
                  </Button>
                </SurfaceWell>
              </div>
            )}
          </>
        )}

        {subView === 'weekly' && (
          <SurfacePanel className="flex flex-1 items-center justify-center">
            <EmptyState
              icon="calendar"
              title="주간 학사일정 뷰 준비 중"
              description="현재 월간 뷰에서 전체 학사일정을 확인하고 내 캘린더에 추가할 수 있습니다."
            />
          </SurfacePanel>
        )}

        {subView === 'semester' && (
          <SurfacePanel className="flex flex-1 items-center justify-center">
            <EmptyState
              icon="school"
              title="학기 학사일정 뷰 준비 중"
              description="현재 월간 뷰에서 전체 학사일정을 확인하고 내 캘린더에 추가할 수 있습니다."
            />
          </SurfacePanel>
        )}
      </div>

      {/* 상세 팝오버 */}
      {selectedEvent && (
        <AcademicEventDetailPopover
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
        />
      )}
    </PageShell>
  )
}
