'use client'

import dynamic from 'next/dynamic'
import { useEffect } from 'react'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'

const GlobalCommandPalette = dynamic(
  () =>
    import('@/components/shell/GlobalCommandPalette').then(
      (module) => module.GlobalCommandPalette,
    ),
  { ssr: false },
)

interface CommandPaletteProviderProps {
  canViewTidyStats?: boolean
  onOpenSettings?: () => void
}

export function CommandPaletteProvider({
  canViewTidyStats = false,
  onOpenSettings,
}: CommandPaletteProviderProps) {
  const open = useGlobalUIStore((s) => s.isCommandPaletteOpen)
  const setOpen = useGlobalUIStore((s) => s.setCommandPaletteOpen)
  const toggleCommandPalette = useGlobalUIStore((s) => s.toggleCommandPalette)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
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
      onOpenSettings={onOpenSettings}
    />
  ) : null
}
