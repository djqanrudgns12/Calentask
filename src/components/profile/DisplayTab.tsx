'use client'

import { useSyncExternalStore } from 'react'
import { useTheme } from 'next-themes'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useGlobalUIStore, type UiFontScalePreset } from '@/store/useGlobalUIStore'
import type { CalendarFontSize } from '@/lib/calendarFontSize'
import { SurfacePanel, PanelHeader, HairlineRow, UiIcon } from '@/components/system'
import type { UiGlyphKey } from '@/components/system'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

type ThemeChoice = 'system' | 'light' | 'dark'

const THEME_OPTIONS: readonly {
  id: ThemeChoice
  label: string
  hint: string
  icon: UiGlyphKey
}[] = [
  { id: 'system', label: '시스템 설정', hint: 'macOS · OS 자동 전환', icon: 'monitor' },
  { id: 'light', label: '라이트', hint: '밝은 스튜디오 캔버스', icon: 'sun' },
  { id: 'dark', label: '다크', hint: 'Sequoia 차콜 서피스', icon: 'moon' },
]

const FONT_SIZE_OPTIONS: readonly { value: CalendarFontSize; label: string }[] = [
  { value: 'x-small', label: '매우 작게' },
  { value: 'small', label: '작게' },
  { value: 'normal', label: '보통' },
  { value: 'large', label: '크게' },
  { value: 'x-large', label: '매우 크게' },
]

const UI_FONT_SCALE_OPTIONS: readonly { value: UiFontScalePreset; label: string }[] = [
  { value: 'compact', label: '컴팩트' },
  { value: 'default', label: '표준' },
  { value: 'comfortable', label: '여유 있게' },
]

function ThemeWireframe({ mode }: { mode: ThemeChoice }) {
  if (mode === 'system') {
    return (
      <div className="relative h-20 w-full overflow-hidden rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] flex">
        <div
          className="w-1/2 h-full p-2 flex flex-col gap-1.5"
          style={{ backgroundColor: '#f4f5f7', borderRight: '1px solid rgba(15,23,42,0.08)' }}
        >
          <span className="h-2 w-8 rounded-full" style={{ backgroundColor: '#0071e3' }} />
          <span className="flex-1 rounded-[4px]" style={{ backgroundColor: '#ffffff', border: '1px solid rgba(15,23,42,0.08)' }} />
        </div>
        <div className="w-1/2 h-full p-2 flex flex-col gap-1.5" style={{ backgroundColor: '#1b1c20' }}>
          <span className="h-2 w-8 rounded-full" style={{ backgroundColor: '#409cff' }} />
          <span className="flex-1 rounded-[4px]" style={{ backgroundColor: '#25272d', border: '1px solid rgba(255,255,255,0.1)' }} />
        </div>
      </div>
    )
  }

  const isDark = mode === 'dark'
  const bgShell = isDark ? '#1b1c20' : '#f4f5f7'
  const bgCard = isDark ? '#25272d' : '#ffffff'
  const accent = isDark ? '#409cff' : '#0071e3'
  const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)'
  const mutedBar = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.12)'

  return (
    <div
      className="h-20 w-full overflow-hidden rounded-[var(--ct-radius-control)] p-2 flex gap-1.5"
      style={{ backgroundColor: bgShell, border: `1px solid ${border}` }}
    >
      <div className="w-7 h-full flex flex-col gap-1 pt-0.5">
        <span className="h-1.5 w-full rounded-full" style={{ backgroundColor: accent }} />
        <span className="h-1.5 w-5 rounded-full" style={{ backgroundColor: mutedBar }} />
        <span className="h-1.5 w-6 rounded-full" style={{ backgroundColor: mutedBar }} />
      </div>
      <div
        className="flex-1 h-full rounded-[4px] p-1.5 flex flex-col gap-1"
        style={{ backgroundColor: bgCard, border: `1px solid ${border}` }}
      >
        <div className="flex items-center justify-between">
          <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: mutedBar }} />
          <span className="h-1.5 w-4 rounded-full" style={{ backgroundColor: accent }} />
        </div>
        <div className="flex-1 grid grid-cols-3 gap-1 pt-1">
          <span className="rounded-[3px]" style={{ backgroundColor: bgShell }} />
          <span className="rounded-[3px]" style={{ backgroundColor: bgShell }} />
          <span className="rounded-[3px]" style={{ backgroundColor: bgShell }} />
        </div>
      </div>
    </div>
  )
}

export function DisplayTab() {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const calendarFontSize = useCalendarStore((s) => s.calendarFontSize)
  const setCalendarFontSize = useCalendarStore((s) => s.setCalendarFontSize)
  const uiFontScale = useGlobalUIStore((s) => s.uiFontScale)
  const setUiFontScale = useGlobalUIStore((s) => s.setUiFontScale)

  const activeTheme: ThemeChoice =
    mounted && (theme === 'light' || theme === 'dark' || theme === 'system') ? theme : 'system'

  return (
    <div className="flex flex-col gap-4 w-full">
      {/* 테마 선택 (시스템 / 라이트 / 다크 3-카드) */}
      <SurfacePanel>
        <PanelHeader
          icon="sun"
          title="화면 테마"
          meta="시스템 · 라이트 · 다크"
        />
        <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {THEME_OPTIONS.map((option) => {
            const selected = mounted && activeTheme === option.id
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setTheme(option.id)}
                className={`flex flex-col gap-2.5 rounded-[var(--ct-radius-card)] border p-2.5 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[var(--ct-accent)] bg-[var(--ct-accent-soft)]'
                    : 'border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] hover:bg-[var(--ct-bg-hover)] hover:border-[var(--ct-border-strong)]'
                }`}
              >
                <ThemeWireframe mode={option.id} />
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <UiIcon
                        name={option.icon}
                        size={14}
                        className={selected ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-secondary)]'}
                      />
                      <span className="text-ct-body font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                        {option.label}
                      </span>
                    </div>
                    <p className="text-ct-meta text-[var(--ct-text-muted)] truncate mt-0.5">
                      {option.hint}
                    </p>
                  </div>
                  {selected && (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--ct-accent)] text-[var(--ct-accent-fg)]">
                      <UiIcon name="check" size={11} strokeWidth={2.3} />
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </SurfacePanel>

      {/* 4-Zone 타이포그래피 & 화면/캘린더 글자 크기 */}
      <SurfacePanel>
        <PanelHeader icon="fileText" title="타이포그래피 · 가독성" />
        <div className="px-4">
          <HairlineRow className="py-3 flex-col items-start sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0 sm:pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                화면 글자 크기
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                사이드바·메뉴·목록 등 앱 전체 UI 글자 배율을 조정합니다.
              </p>
            </div>
            <Tabs
              value={uiFontScale}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  setUiFontScale(value as UiFontScalePreset)
                }
              }}
              className="shrink-0"
            >
              <TabsList variant="segmented" aria-label="화면 글자 크기">
                {UI_FONT_SCALE_OPTIONS.map((opt) => (
                  <TabsTrigger key={opt.value} value={opt.value}>
                    {opt.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </HairlineRow>

          <HairlineRow className="py-3">
            <div className="min-w-0 pr-3">
              <p className="text-ct-body font-semibold text-[var(--ct-text-primary)]">
                캘린더 글자 크기
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-0.5 leading-snug">
                월간·주간 격자와 일정 칩의 기본 글자 크기를 조정합니다.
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

          <div className="py-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3">
              <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                Display · Paperlogy
              </span>
              <p className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] mt-1 truncate">
                오늘의 일정 브리핑
              </p>
            </div>
            <div className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3">
              <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
                Editorial · Eulyoo1945
              </span>
              <p className="font-editorial text-ct-panel font-semibold text-[var(--ct-text-primary)] mt-1 truncate">
                깊이 있는 노트 기록의 여백
              </p>
            </div>
          </div>
        </div>
      </SurfacePanel>
    </div>
  )
}
