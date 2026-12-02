'use client'

import dynamic from 'next/dynamic'
import { useEffect } from 'react'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'

const GlobalCommandPalette = dynamic(
  () =>
    import('@/components/shell/GlobalCommandPalette').then(
      (module) => module.GlobalCommandPalette,
    ),
  { ssr: false },
)

interface CommandPaletteProviderProps {
  canViewTidyStats?: boolean
  canViewShookshokStats?: boolean
  onOpenSettings?: () => void
}

export function CommandPaletteProvider({
  canViewTidyStats = false,
  canViewShookshokStats = canViewTidyStats,
  onOpenSettings,
}: CommandPaletteProviderProps) {
  const open = useGlobalUIStore((s) => s.isCommandPaletteOpen)
  const setOpen = useGlobalUIStore((s) => s.setCommandPaletteOpen)
  const toggleCommandPalette = useGlobalUIStore((s) => s.toggleCommandPalette)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        // 2차 비밀번호로 잠긴 아카이브 화면에서는 팔레트를 열지 않는다(옛 아카이브 팔레트와 같은 동작).
        // SPA 아카이브는 '/' 경로에서 viewMode로 열리므로 경로와 보기 모드를 함께 본다.
        const path = window.location.pathname
        const isArchiveView =
          path.startsWith('/archive') ||
          (path === '/' && useCalendarStore.getState().viewMode === 'archive_notes')
        if (isArchiveView && useArchiveStore.getState().isPinLocked) return
        toggleCommandPalette()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [toggleCommandPalette])

  return open ? (
    <GlobalCommandPalette
      open={open}
      onOpenChange={setOpen}
      canViewTidyStats={canViewTidyStats}
      canViewShookshokStats={canViewShookshokStats}
      onOpenSettings={onOpenSettings}
    />
  ) : null
}
