export interface HoverTooltipStore<T> {
  getSnapshot: () => T | null
  subscribe: (listener: () => void) => () => void
  show: (next: T) => void
  hideIf: (predicate: (current: T) => boolean) => void
  clear: () => void
}

/**
 * 호버 툴팁 상태를 부모 컴포넌트 리렌더 없이 구독자 1곳에만 전달하기 위한 외부 스토어.
 */
export function createHoverTooltipStore<T>(): HoverTooltipStore<T> {
  let current: T | null = null
  const listeners = new Set<() => void>()

  const emit = () => {
    listeners.forEach((listener) => listener())
  }

  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    show: (next) => {
      if (Object.is(current, next)) return
      current = next
      emit()
    },
    hideIf: (predicate) => {
      if (current === null || !predicate(current)) return
      current = null
      emit()
    },
    clear: () => {
      if (current === null) return
      current = null
      emit()
    },
  }
}
