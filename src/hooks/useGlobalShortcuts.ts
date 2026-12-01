'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'

export function useGlobalShortcuts() {
  const router = useRouter()
  const { toggleShortcutsModal, closeShortcutsModal, toggleSidebar, closeCommandPalette } =
    useGlobalUIStore()
  const { isPinLocked } = useArchiveStore()
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isProtectedRoute =
        window.location.pathname.startsWith('/archive') ||
        window.location.pathname.startsWith('/profile')

      if (isPinLocked && isProtectedRoute) {
        if (e.key === 'Escape') {
          closeShortcutsModal()
          closeCommandPalette()
        }
        return
      }

      const target = e.target as HTMLElement
      const isInputFocused =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable

      if (isInputFocused) {
        if (e.key === 'Escape') {
          target.blur()
        }
        return
      }

      if (e.key === 'Escape') {
        closeShortcutsModal()
        closeCommandPalette()
        return
      }

      const isMod = e.metaKey || e.ctrlKey
      if (!isMod) return

      switch (e.key.toLowerCase()) {
        case '\\':
          e.preventDefault()
          toggleSidebar()
          break
        case '/':
          e.preventDefault()
          toggleShortcutsModal()
          break
        case 'n':
          e.preventDefault()
          if (window.location.pathname === '/calendar' || window.location.pathname === '/') {
            openAddEvent()
          }
          break
        case '1':
          e.preventDefault()
          setViewMode('monthly')
          if (window.location.pathname !== '/') router.push('/')
          break
        case '2':
          e.preventDefault()
          setViewMode('archive_notes')
          if (window.location.pathname !== '/') router.push('/')
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    isPinLocked,
    toggleShortcutsModal,
    closeShortcutsModal,
    closeCommandPalette,
    toggleSidebar,
    router,
    openAddEvent,
    setViewMode,
  ])
}
