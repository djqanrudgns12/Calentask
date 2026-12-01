'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useArchiveStore } from '@/store/useArchiveStore'
import { useCalendarStore } from '@/store/useCalendarStore'

export function useGlobalShortcuts() {
  const router = useRouter()
  // 필요한 값만 구독한다(루트 레이아웃에 상주하므로 노트 입력마다 다시 그리지 않게).
  const toggleShortcutsModal = useGlobalUIStore(s => s.toggleShortcutsModal)
  const closeShortcutsModal = useGlobalUIStore(s => s.closeShortcutsModal)
  const isPinLocked = useArchiveStore(s => s.isPinLocked)
  const openAddEvent = useCalendarStore(s => s.openAddEvent)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. Block shortcuts if security PIN is locked AND we are on a protected route
      // SPA 아카이브는 '/' 경로에서 viewMode로 열리므로 경로만 보면 잠금 중 단축키가 새어 나간다.
      const isSpaArchive = window.location.pathname === '/' && useCalendarStore.getState().viewMode === 'archive_notes'
      const isProtectedRoute = isSpaArchive || window.location.pathname.startsWith('/archive') || window.location.pathname.startsWith('/profile')
      
      if (isPinLocked && isProtectedRoute) {
        // Except Escape to close any modals if somehow open
        if (e.key === 'Escape') {
          closeShortcutsModal()
        }
        return
      }

      // 2. Prevent interference with input fields
      const target = e.target as HTMLElement
      const isInputFocused = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable

      // Only Esc should work when input is focused (to clear focus)
      if (isInputFocused) {
        if (e.key === 'Escape') {
          target.blur()
        }
        return
      }

      // 3. Process Shortcuts
      const isMod = e.metaKey || e.ctrlKey // Cmd on Mac, Ctrl on Windows

      if (e.key === 'Escape') {
        closeShortcutsModal()
        return
      }

      if (isMod) {
        switch (e.key.toLowerCase()) {
          case '/':
            e.preventDefault()
            toggleShortcutsModal()
            break
          
          case 'n':
            // 아카이브 노트 보기에서는 Cmd+N이 '새 노트'다(ArchiveNotesView가 처리). 일정 추가 창을 함께 열지 않는다.
            if (isSpaArchive) break
            e.preventDefault()
            // Depending on current route, we might do different things.
            // For now, if we are in calendar, open Add Event.
            if (window.location.pathname === '/calendar' || window.location.pathname === '/') {
              openAddEvent()
            }
            break
            
          case '1':
            e.preventDefault()
            router.push('/')
            break
            
          case '2':
            e.preventDefault()
            router.push('/archive')
            break
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isPinLocked, toggleShortcutsModal, closeShortcutsModal, router, openAddEvent])
}
