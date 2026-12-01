'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'

export function useGlobalShortcuts() {
  const router = useRouter()
  // 필요한 값만 구독한다(루트 레이아웃에 상주하므로 노트 입력마다 다시 그리지 않게).
  const toggleShortcutsModal = useGlobalUIStore((s) => s.toggleShortcutsModal)
  const closeShortcutsModal = useGlobalUIStore((s) => s.closeShortcutsModal)
  const toggleSidebar = useGlobalUIStore((s) => s.toggleSidebar)
  const closeCommandPalette = useGlobalUIStore((s) => s.closeCommandPalette)
  const isPinLocked = useArchiveStore((s) => s.isPinLocked)
  const openAddEvent = useCalendarStore((s) => s.openAddEvent)
  const setViewMode = useCalendarStore((s) => s.setViewMode)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // SPA 아카이브는 '/' 경로에서 viewMode로 열리므로 경로만 보면 잠금 중 단축키가 새어 나간다.
      const isSpaArchive =
        window.location.pathname === '/' && useCalendarStore.getState().viewMode === 'archive_notes'
      const isProtectedRoute =
        isSpaArchive ||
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
          // 아카이브 노트 보기에서는 Cmd+N이 '새 노트'다(ArchiveNotesView가 처리). 일정 추가 창을 함께 열지 않는다.
          if (isSpaArchive) break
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
