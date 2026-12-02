'use client'

import { motion } from 'framer-motion'
import { UiIcon, type UiGlyphKey } from '@/components/system'
import { type ViewMode } from '@/store/useCalendarStore'
import { useSyncConnections } from '@/hooks/useCalendarQueries'
import { cn } from '@/lib/utils'

interface BottomNavigationProps {
  viewMode: ViewMode
  setViewMode: (mode: ViewMode) => void
  onOpenSettings?: () => void
  onOpenTags?: () => void
  onOpenMobileSidebar?: () => void
}

interface NavTabSpec {
  id: 'home' | 'monthly' | 'archive_agenda' | 'archive_notes' | 'more'
  icon: UiGlyphKey
  label: string
}

const MOBILE_TABS: readonly NavTabSpec[] = [
  { id: 'home', icon: 'home', label: '홈' },
  { id: 'monthly', icon: 'calendar', label: '캘린더' },
  { id: 'archive_agenda', icon: 'agenda', label: '할 일' },
  { id: 'archive_notes', icon: 'notes', label: '노트' },
  { id: 'more', icon: 'menu', label: '더보기' },
]

export function BottomNavigation({
  viewMode,
  setViewMode,
  onOpenMobileSidebar,
}: BottomNavigationProps) {
  const { data: hubState } = useSyncConnections(true)
  const syncAlertSeverity = hubState?.connections.some(
    (c) => c.status === 'needs_reauth' || c.status === 'paused' || c.errorCount > 0,
  )
    ? 'critical'
    : hubState?.mirrorGatePending
      ? 'warning'
      : null

  const handleTabClick = (id: NavTabSpec['id']) => {
    if (id === 'more') {
      onOpenMobileSidebar?.()
      return
    }
    setViewMode(id as ViewMode)
  }

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]">
      <div className="flex h-16 items-center justify-around px-2">
        {MOBILE_TABS.map((tab) => {
          const isActive =
            tab.id !== 'more' &&
            ((tab.id === 'home' && viewMode === 'home') ||
              (tab.id === 'archive_notes' && viewMode === 'archive_notes') ||
              (tab.id === 'archive_agenda' && viewMode === 'archive_agenda') ||
              (tab.id === 'monthly' &&
                ['monthly', 'weekly', 'list', 'semester'].includes(viewMode)))

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabClick(tab.id)}
              className="relative flex h-full w-16 flex-col items-center justify-center gap-1 transition-colors duration-[120ms]"
            >
              {isActive && (
                <motion.div
                  layoutId="bottom-nav-indicator"
                  className="absolute top-0 h-[2px] w-9 rounded-b-full bg-[var(--ct-accent)]"
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                />
              )}

              <div className="relative">
                <UiIcon
                  name={tab.icon}
                  size={19}
                  className={cn(
                    'transition-colors',
                    isActive ? 'text-[var(--ct-accent)]' : 'text-[var(--ct-text-muted)]',
                  )}
                />
                {tab.id === 'more' && syncAlertSeverity && (
                  <span
                    className={cn(
                      'absolute -top-0.5 -right-1 size-2 rounded-full ring-2 ring-[var(--ct-bg-canvas)]',
                      syncAlertSeverity === 'critical'
                        ? 'bg-[var(--ct-danger)]'
                        : 'bg-[var(--ct-warning)]',
                    )}
                  />
                )}
              </div>

              <span
                className={cn(
                  'whitespace-nowrap text-[12px] font-medium leading-none',
                  isActive
                    ? 'font-semibold text-[var(--ct-accent)]'
                    : 'text-[var(--ct-text-muted)]',
                )}
              >
                {tab.label}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
