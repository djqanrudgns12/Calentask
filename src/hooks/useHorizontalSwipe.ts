'use client'

import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_SWIPE_THRESHOLDS,
  HorizontalSwipeTracker,
  isSwipeBlocked,
  type SwipeElementLike,
  type SwipeThresholds,
} from '@/lib/horizontalSwipe'

interface UseHorizontalSwipeOptions {
  onSwipeLeft?: () => void
  onSwipeRight?: () => void
  /** false면 리스너를 달지 않는다. */
  enabled?: boolean
  /** 이 미디어 조건이 맞을 때만 동작한다(예: 모바일 폭). */
  mediaQuery?: string
  /** 열린 대화상자·시트가 있으면 추적하지 않는다(뒤 화면이 넘어가는 사고 방지). */
  ignoreWhenOverlayOpen?: boolean
  thresholds?: SwipeThresholds
}

const OVERLAY_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"]'

function readOverflowX(element: SwipeElementLike): string {
  return window.getComputedStyle(element as unknown as Element).overflowX
}

function hasVisibleOverlay(): boolean {
  for (const el of document.querySelectorAll(OVERLAY_SELECTOR)) {
    if (el.getClientRects().length > 0) return true
  }
  return false
}

function selectionText(): string {
  const selection = window.getSelection()
  return selection && !selection.isCollapsed ? selection.toString() : ''
}

function findTouch(list: TouchList, id: number): Touch | null {
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].identifier === id) return list[i]
  }
  return null
}

/**
 * 컨테이너에 한 손가락 가로 스와이프를 단다. 판정 규칙은 `@/lib/horizontalSwipe` 참고.
 * 리스너는 모두 passive라 세로 스크롤을 방해하지 않는다.
 * 돌려준 콜백 ref를 컨테이너에 달면, 나중에 그려지는 요소에도 리스너가 붙는다.
 */
export function useHorizontalSwipe<T extends HTMLElement>({
  onSwipeLeft,
  onSwipeRight,
  enabled = true,
  mediaQuery,
  ignoreWhenOverlayOpen = false,
  thresholds = DEFAULT_SWIPE_THRESHOLDS,
}: UseHorizontalSwipeOptions) {
  const [container, setContainer] = useState<T | null>(null)
  const handlersRef = useRef({ onSwipeLeft, onSwipeRight })
  useEffect(() => {
    handlersRef.current = { onSwipeLeft, onSwipeRight }
  })

  useEffect(() => {
    if (!enabled || !container) return

    const media = mediaQuery ? window.matchMedia(mediaQuery) : null
    const tracker = new HorizontalSwipeTracker(thresholds)
    let activeId = -1

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.changedTouches[0]
      if (!touch) return
      activeId = touch.identifier
      const blocked =
        (media !== null && !media.matches) ||
        (ignoreWhenOverlayOpen && hasVisibleOverlay()) ||
        isSwipeBlocked(
          event.target instanceof Element ? (event.target as unknown as SwipeElementLike) : null,
          container as unknown as SwipeElementLike,
          readOverflowX,
        )
      tracker.start({
        id: touch.identifier,
        x: touch.clientX,
        y: touch.clientY,
        t: event.timeStamp,
        touchCount: event.touches.length,
        viewportWidth: window.innerWidth,
        blocked,
        selectionText: selectionText(),
      })
    }

    const onTouchMove = (event: TouchEvent) => {
      if (!tracker.isTracking) return
      const touch = findTouch(event.touches, activeId)
      if (!touch) return
      tracker.move({
        id: activeId,
        x: touch.clientX,
        y: touch.clientY,
        t: event.timeStamp,
        touchCount: event.touches.length,
        defaultPrevented: event.defaultPrevented,
      })
    }

    const onTouchEnd = (event: TouchEvent) => {
      const touch = findTouch(event.changedTouches, activeId)
      if (!touch) return
      const direction = tracker.end({
        id: activeId,
        x: touch.clientX,
        y: touch.clientY,
        t: event.timeStamp,
        viewportWidth: window.innerWidth,
        selectionText: selectionText(),
      })
      if (direction === 'left') handlersRef.current.onSwipeLeft?.()
      else if (direction === 'right') handlersRef.current.onSwipeRight?.()
    }

    const onTouchCancel = () => tracker.cancel()

    const options: AddEventListenerOptions = { passive: true }
    container.addEventListener('touchstart', onTouchStart, options)
    container.addEventListener('touchmove', onTouchMove, options)
    container.addEventListener('touchend', onTouchEnd, options)
    container.addEventListener('touchcancel', onTouchCancel, options)
    return () => {
      container.removeEventListener('touchstart', onTouchStart)
      container.removeEventListener('touchmove', onTouchMove)
      container.removeEventListener('touchend', onTouchEnd)
      container.removeEventListener('touchcancel', onTouchCancel)
      tracker.cancel()
    }
  }, [container, enabled, ignoreWhenOverlayOpen, mediaQuery, thresholds])

  return setContainer
}
