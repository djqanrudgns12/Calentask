import type { CSSProperties } from 'react'

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const FALLBACK_COLOR = '#3b74d4'

/**
 * 동적 카테고리·학교·기념일 색상을 CSS `color-mix()` 기반 시맨틱 커스텀 프로퍼티로 변환한다.
 */
export function normalizeCategoryColor(hex?: string | null): string {
  if (typeof hex !== 'string') return FALLBACK_COLOR
  const trimmed = hex.trim()
  return HEX_COLOR_RE.test(trimmed) ? trimmed : FALLBACK_COLOR
}

export function getCategoryTintVars(
  hex?: string | null,
  surfaceVar = 'var(--ct-bg-canvas)',
  strengthPercent = 11,
): CSSProperties {
  const safeHex = normalizeCategoryColor(hex)
  return {
    '--item-color': safeHex,
    '--cal-event-color': safeHex,
    '--cal-event-stripe': safeHex,
    '--item-bg-soft': `color-mix(in srgb, ${safeHex} ${strengthPercent}%, ${surfaceVar})`,
    '--item-border-soft': `color-mix(in srgb, ${safeHex} 24%, transparent)`,
  } as CSSProperties
}

export function getCategoryBadgeStyle(hex?: string | null): CSSProperties {
  const safeHex = normalizeCategoryColor(hex)
  return {
    color: safeHex,
    backgroundColor: `color-mix(in srgb, ${safeHex} 11%, var(--ct-bg-canvas))`,
    borderColor: `color-mix(in srgb, ${safeHex} 24%, transparent)`,
  }
}

export function getCategoryLeftStripStyle(hex?: string | null): CSSProperties {
  const safeHex = normalizeCategoryColor(hex)
  return {
    borderLeftColor: safeHex,
  }
}
