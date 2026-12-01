'use client'

import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { MacIcon, UiIcon } from '@/components/system'
import { SEQUOIA_NAV_GROUPS, isNavItemActive } from '@/config/navigation'
import { useCalendarStore, type ViewMode } from '@/store/useCalendarStore'
import { useSyncConnections } from '@/hooks/useCalendarQueries'
import { UpcomingAnniversaryWidget } from '@/components/anniversary/UpcomingAnniversaryWidget'
import { logout } from '@/app/actions/auth'
import { useInstallAction } from '@/components/pwa/useInstallAction'
import { APP_VERSION_LABEL } from '@/lib/appVersion'
import { tidyStatsWarmup } from '@/components/tidy-stats/useTidyStats'
import { shookshokStatsWarmup } from '@/components/shookshok-stats/useShookshokStats'
import { cn } from '@/lib/utils'

interface MobileSidebarProps {
  canViewTidyStats?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenSettings: () => void
}

export function MobileSidebar({
  open,
  onOpenChange,
  onOpenSettings,
  canViewTidyStats = false,
}: MobileSidebarProps) {
  const viewMode = useCalendarStore((s) => s.viewMode)
  const setViewMode = useCalendarStore((s) => s.setViewMode)
  const resetStore = useCalendarStore((s) => s.resetStore)
  const queryClient = useQueryClient()

  const tidyStatsWarm = useMemo(
    () =>
      tidyStatsWarmup(queryClient, () => import('@/components/tidy-stats/TidyStatsDashboard')),
    [queryClient],
  )
  const shookshokStatsWarm = useMemo(
    () =>
      shookshokStatsWarmup(
        queryClient,
        () => import('@/components/shookshok-stats/ShookshokStatsDashboard'),
      ),
    [queryClient],
  )
  const { onInstallClick, isStandalone } = useInstallAction()

  const { data: hubState } = useSyncConnections(true)
  const syncStatusDot: 'critical' | 'warning' | null = hubState?.connections.some(
    (c) => c.status === 'needs_reauth' || c.status === 'paused' || c.errorCount > 0,
  )
    ? 'critical'
    : hubState?.mirrorGatePending
      ? 'warning'
      : null

  const navigate = (mode: ViewMode) => {
    if ((mode === 'tidy_stats' || mode === 'shookshok_stats') && !canViewTidyStats) return
    if (mode === 'tidy_stats') tidyStatsWarm.warm()
    if (mode === 'shookshok_stats') shookshokStatsWarm.warm()
    setViewMode(mode)
    onOpenChange(false)
  }

  const handleLogout = async () => {
    onOpenChange(false)
    resetStore()
    queryClient.clear()
    await logout()
  }

  const handleOpenSettings = () => {
    onOpenChange(false)
    onOpenSettings()
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={true}
        className="w-[280px] max-w-[85vw] p-0 flex flex-col overflow-hidden bg-[var(--ct-bg-sidebar)]"
      >
        <SheetHeader className="px-4 py-3.5 shrink-0 border-b border-[var(--ct-border-hairline)]">
          <SheetTitle className="flex items-center gap-2.5">
            <MacIcon kind="app-icon" size={26} alt="Calentask" />
            <span className="font-display text-[15px] font-bold tracking-[-0.02em] text-[var(--ct-text-primary)] truncate whitespace-nowrap">
              Calentask
            </span>
          </SheetTitle>
        </SheetHeader>

        <div
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="mb-3">
            <UpcomingAnniversaryWidget compact />
          </div>

          <div className="space-y-4">
            {SEQUOIA_NAV_GROUPS.map((group) => {
              const visibleItems = group.items.filter(
                (item) => !item.adminOnly || canViewTidyStats,
              )
              if (visibleItems.length === 0) return null

              return (
                <div key={group.id}>
                  <div className="px-2.5 mb-1 text-[11px] font-semibold tracking-[0.01em] text-[var(--ct-text-muted)] select-none whitespace-nowrap">
                    {group.label}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {visibleItems.map((item) => {
                      const active = isNavItemActive(item, viewMode)
                      const showSyncDot = item.id === 'integrations' && syncStatusDot

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className={cn(
                            'flex h-10 w-full items-center gap-2.5 rounded-[var(--ct-radius-control)] px-2.5 text-left text-[13.5px] transition-colors duration-[120ms]',
                            active
                              ? 'bg-[var(--ct-bg-active-row)] font-semibold text-[var(--ct-text-primary)]'
                              : 'font-medium text-[var(--ct-text-secondary)] hover:bg-[var(--ct-bg-hover)] hover:text-[var(--ct-text-primary)]',
                          )}
                        >
                          <UiIcon
                            name={item.iconKey}
                            size={16}
                            className={
                              active
                                ? 'text-[var(--ct-accent)]'
                                : 'text-[var(--ct-text-muted)]'
                            }
                          />
                          <span className="flex-1 min-w-0 truncate whitespace-nowrap">
                            {item.label}
                          </span>
                          {showSyncDot && (
                            <span
                              className={cn(
                                'size-2 shrink-0 rounded-full',
                                syncStatusDot === 'critical'
                                  ? 'bg-[var(--ct-danger)]'
                                  : 'bg-[var(--ct-warning)]',
                              )}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div
          className="shrink-0 border-t border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)] px-3 py-3 space-y-1.5"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          {!isStandalone && (
            <Button
              variant="default"
              onClick={onInstallClick}
              className="w-full h-9 text-[13px] justify-center"
            >
              <UiIcon name="download" size={14} />
              <span>앱 설치</span>
            </Button>
          )}
          <Button
            variant="outline"
            onClick={handleOpenSettings}
            className="w-full h-9 text-[13px] justify-center"
          >
            <UiIcon name="settings" size={14} />
            <span>설정</span>
          </Button>
          <Button
            variant="ghost"
            onClick={handleLogout}
            className="w-full h-9 text-[13px] justify-center text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] hover:text-[var(--ct-danger)]"
          >
            <UiIcon name="logout" size={14} />
            <span>로그아웃</span>
          </Button>
          <div className="pt-1 text-center font-mono text-[11px] text-[var(--ct-text-muted)] select-none">
            Calentask {APP_VERSION_LABEL}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
