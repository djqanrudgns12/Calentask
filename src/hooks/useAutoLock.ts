'use client'

import { useEffect, useRef, useCallback } from 'react'
import { useArchiveStore } from '@/store/useArchiveStore'

const AUTO_LOCK_TIMEOUT = 30 * 60 * 1000 // 30분
// mousemove·scroll은 초당 수십 번 발생하므로 타이머 재설정은 1초에 한 번만 한다.
const ACTIVITY_THROTTLE_MS = 1000

export function useAutoLock(isEnabled: boolean) {
  const isPinLocked = useArchiveStore(state => state.isPinLocked)
  const setPinLocked = useArchiveStore(state => state.setPinLocked)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastResetRef = useRef(0)

  const lockNow = useCallback(() => {
    // 잠그면 본문이 사라지므로, 디바운스 중인 노트 저장을 먼저 내보낸다.
    void useArchiveStore.getState().flushPendingUpdates()
    setPinLocked(true)
  }, [setPinLocked])

  const resetTimer = useCallback((force = false) => {
    if (!isEnabled || isPinLocked) return
    const now = Date.now()
    if (!force && now - lastResetRef.current < ACTIVITY_THROTTLE_MS) return
    lastResetRef.current = now

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(lockNow, AUTO_LOCK_TIMEOUT)
  }, [isEnabled, isPinLocked, lockNow])

  useEffect(() => {
    if (!isEnabled) return

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll', 'click']
    const onActivity = () => resetTimer()

    // 초기 타이머 시작
    resetTimer(true)

    events.forEach(event =>
      window.addEventListener(event, onActivity, { passive: true })
    )

    // 탭 전환 감지: 브라우저 탭을 숨겼다 돌아왔을 때도 타이머 체크
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        resetTimer(true)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = null
      events.forEach(event => window.removeEventListener(event, onActivity))
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [isEnabled, resetTimer])
}
