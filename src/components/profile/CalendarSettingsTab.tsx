'use client'

import { useCalendarStore } from '@/store/useCalendarStore'
import type { CalendarFontSize } from '@/lib/calendarFontSize'
import { SurfacePanel, PanelHeader, HairlineRow } from '@/components/system'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const FONT_SIZE_OPTIONS: readonly { value: CalendarFontSize; label: string }[] = [
  { value: 'x-small', label: '매우 작게' },
  { value: 'small', label: '작게' },
  { value: 'normal', label: '보통' },
  { value: 'large', label: '크게' },
  { value: 'x-large', label: '매우 크게' },
]

export function CalendarSettingsTab() {
  const showHolidays = useCalendarStore((s) => s.showHolidays)
  const setShowHolidays = useCalendarStore((s) => s.setShowHolidays)
  const showHolidaysAsTags = useCalendarStore((s) => s.showHolidaysAsTags)
  const setShowHolidaysAsTags = useCalendarStore((s) => s.setShowHolidaysAsTags)
  const showNationalDays = useCalendarStore((s) => s.showNationalDays)
  const setShowNationalDays = useCalendarStore((s) => s.setShowNationalDays)
  const showAnniversaries = useCalendarStore((s) => s.showAnniversaries)
  const setShowAnniversaries = useCalendarStore((s) => s.setShowAnniversaries)
  const showTraditionalTerms = useCalendarStore((s) => s.showTraditionalTerms)
  const setShowTraditionalTerms = useCalendarStore((s) => s.setShowTraditionalTerms)
  const calendarFontSize = useCalendarStore((s) => s.calendarFontSize)
  const setCalendarFontSize = useCalendarStore((s) => s.setCalendarFontSize)
  const weekStartsOn = useCalendarStore((s) => s.weekStartsOn)
  const setWeekStartsOn = useCalendarStore((s) => s.setWeekStartsOn)
  const showSaturdayBlue = useCalendarStore((s) => s.showSaturdayBlue)
  const setShowSaturdayBlue = useCalendarStore((s) => s.setShowSaturdayBlue)

  return (
    <div className="flex flex-col gap-4 w-full">
      {/* 화면 표시 설정 */}
      <SurfacePanel>
        <PanelHeader icon="calendar" title="화면 표시 설정" meta="공휴일 · 기념일 · 절기" />
        <div className="px-4">
          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                대한민국 공휴일 표시
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                대체공휴일을 포함한 법정 공휴일을 달력에 표시합니다.
              </p>
            </div>
            <Switch
              checked={showHolidays}
              onCheckedChange={setShowHolidays}
              aria-label="대한민국 공휴일 표시"
            />
          </HairlineRow>

          <HairlineRow className={`py-3 ${!showHolidays ? 'opacity-50' : ''}`}>
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                공휴일을 태그로 표시
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                공휴일을 일반 일정과 같은 태그 칩 형태로 강조합니다.
              </p>
            </div>
            <Switch
              checked={showHolidaysAsTags}
              onCheckedChange={setShowHolidaysAsTags}
              disabled={!showHolidays}
              aria-label="공휴일을 태그로 표시"
            />
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                국경일 표시
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                제헌절 등 쉬지 않는 국가 경축일을 달력에 표시합니다.
              </p>
            </div>
            <Switch
              checked={showNationalDays}
              onCheckedChange={setShowNationalDays}
              aria-label="국경일 표시"
            />
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                기념일 표시
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                어버이날·식목일 등 법정 기념일을 달력에 표시합니다.
              </p>
            </div>
            <Switch
              checked={showAnniversaries}
              onCheckedChange={setShowAnniversaries}
              aria-label="기념일 표시"
            />
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                24절기 및 잡절 표시
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                입춘·동지 등 24절기와 초복·한식 등 세시풍속을 표시합니다.
              </p>
            </div>
            <Switch
              checked={showTraditionalTerms}
              onCheckedChange={setShowTraditionalTerms}
              aria-label="24절기 및 잡절 표시"
            />
          </HairlineRow>
        </div>
      </SurfacePanel>

      {/* 달력 표시 옵션 */}
      <SurfacePanel>
        <PanelHeader icon="sliders" title="달력 표시 옵션" />
        <div className="px-4">
          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                달력 글자 크기
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                날짜 숫자와 일정 제목의 표시 크기를 선택합니다.
              </p>
            </div>
            <Select
              value={calendarFontSize}
              onValueChange={(value) => {
                if (value) setCalendarFontSize(value as CalendarFontSize)
              }}
            >
              <SelectTrigger size="sm" className="w-[132px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {FONT_SIZE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                한 주의 시작
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                달력에서 한 주가 시작되는 첫 요일을 지정합니다.
              </p>
            </div>
            <Select
              value={String(weekStartsOn)}
              onValueChange={(value) => {
                if (value !== null) setWeekStartsOn(Number(value) as 0 | 1)
              }}
            >
              <SelectTrigger size="sm" className="w-[132px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="0">일요일</SelectItem>
                <SelectItem value="1">월요일</SelectItem>
              </SelectContent>
            </Select>
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                토요일 파란색으로 보기
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                토요일 날짜와 요일 헤더를 코발트 블루 톤으로 강조합니다.
              </p>
            </div>
            <Switch
              checked={showSaturdayBlue}
              onCheckedChange={setShowSaturdayBlue}
              aria-label="토요일 파란색으로 보기"
            />
          </HairlineRow>
        </div>
      </SurfacePanel>
    </div>
  )
}
