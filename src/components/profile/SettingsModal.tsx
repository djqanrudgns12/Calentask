'use client'

import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { ProfileTab } from './ProfileTab'
import { CalendarSettingsTab } from './CalendarSettingsTab'
import { DisplayTab } from './DisplayTab'
import { PinPadOverlay } from '@/components/archive/PinPadOverlay'
import { useCalendarStore } from '@/store/useCalendarStore'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import { MacIcon, UiIcon } from '@/components/system'
import type { UiGlyphKey } from '@/components/system'

interface SettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialTab?: TabKey
}

type TabKey = 'profile' | 'calendar' | 'display'

const TABS: readonly { id: TabKey; label: string; icon: UiGlyphKey }[] = [
  { id: 'profile', label: '프로필 · 계정', icon: 'user' },
  { id: 'calendar', label: '캘린더 설정', icon: 'calendar' },
  { id: 'display', label: '디스플레이 · 테마', icon: 'monitor' },
]

export function SettingsModal({ open, onOpenChange, initialTab = 'profile' }: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  useEffect(() => {
    if (open && initialTab) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveTab(initialTab)
    }
  }, [open, initialTab])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={true}
        className="w-[95vw] sm:max-w-[820px] h-[min(86dvh,680px)] p-0 overflow-hidden gap-0 flex flex-col"
      >
        <DialogHeader className="px-4 py-3 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] flex flex-row items-center justify-between gap-2 shrink-0 pr-11">
          <div className="flex items-center gap-2 min-w-0">
            <DialogTitle className="font-display text-ct-panel font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] whitespace-nowrap">
              환경설정
            </DialogTitle>
            <span className="shrink-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-0.5 font-mono text-ct-micro font-medium text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
              {APP_VERSION_LABEL}
            </span>
          </div>
          <DialogDescription className="sr-only">
            사용자 프로필, 캘린더 표시 옵션, 디스플레이와 테마를 설정합니다.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0 min-w-0">
          {/* macOS Sequoia 좌측 설정 레일 */}
          <aside className="w-full md:w-[200px] shrink-0 bg-[var(--ct-bg-sidebar)] border-b md:border-b-0 md:border-r border-[var(--ct-border-hairline)] p-2 md:p-2.5 flex flex-row md:flex-col justify-between gap-2 overflow-x-auto md:overflow-visible">
            <nav aria-label="설정 항목" className="flex flex-row md:flex-col gap-1 min-w-0">
              {TABS.map((tab) => {
                const isActive = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex h-9 items-center gap-2 rounded-[var(--ct-radius-control)] px-2.5 text-ct-nav transition-colors whitespace-nowrap shrink-0 text-left ${
                      isActive
                        ? 'bg-[var(--ct-bg-active-row)] font-semibold text-[var(--ct-text-primary)]'
                        : 'font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]'
                    }`}
                  >
                    <UiIcon
                      name={tab.icon}
                      size={15.5}
                      className={
                        isActive ? 'text-[var(--ct-text-primary)]' : 'text-[var(--ct-text-muted)]'
                      }
                    />
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </nav>

            <div className="hidden md:flex items-center gap-2 border-t border-[var(--ct-border-hairline)] pt-2.5 px-1 select-none">
              <MacIcon kind="app-icon" size={26} alt="Calentask" />
              <div className="min-w-0 flex flex-col leading-tight">
                <span className="font-display text-ct-control font-bold text-[var(--ct-text-primary)] truncate">
                  Calentask
                </span>
                <span className="font-mono text-ct-meta text-[var(--ct-text-muted)] ct-tnum">
                  {APP_VERSION_LABEL}
                </span>
              </div>
            </div>
          </aside>

          {/* 우측 설정 본문 */}
          <div className="flex-1 min-w-0 min-h-0 relative flex flex-col bg-[var(--ct-bg-well)]">
            <PinPadOverlay>
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div className="max-w-2xl mx-auto">
                  {activeTab === 'profile' && (
                    <ProfileTab
                      onNavigateIntegrations={() => {
                        onOpenChange(false)
                        setViewMode('integrations')
                      }}
                    />
                  )}
                  {activeTab === 'calendar' && <CalendarSettingsTab />}
                  {activeTab === 'display' && <DisplayTab />}
                </div>
              </div>
            </PinPadOverlay>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
