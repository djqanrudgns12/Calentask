import type { CSSProperties } from 'react'
import { SCHOOL_PALETTE_SWATCHES } from '@/config/palette'
import {
  getCategoryBadgeStyle,
  getCategoryLeftStripStyle,
  getCategoryTintVars,
  normalizeCategoryColor,
} from '@/lib/colorTokens'

export const CARD_COLORS: readonly string[] = [...SCHOOL_PALETTE_SWATCHES]

const LEGACY_THEME_TO_HEX: Record<string, string> = {
  'theme-orange': SCHOOL_PALETTE_SWATCHES[0],
  'theme-blue': SCHOOL_PALETTE_SWATCHES[1],
  'theme-mint': SCHOOL_PALETTE_SWATCHES[2],
  'theme-purple': SCHOOL_PALETTE_SWATCHES[3],
  'theme-pink': SCHOOL_PALETTE_SWATCHES[4],
  'theme-yellow': SCHOOL_PALETTE_SWATCHES[5],
}

export function resolveSchoolColorHex(themeOrHex?: string | null): string {
  if (!themeOrHex) return SCHOOL_PALETTE_SWATCHES[0]
  if (themeOrHex in LEGACY_THEME_TO_HEX) {
    return LEGACY_THEME_TO_HEX[themeOrHex]
  }
  return normalizeCategoryColor(themeOrHex)
}

export function getAvailableColor(existingColors: string[]): string {
  const used = new Set(existingColors.map((c) => resolveSchoolColorHex(c).toLowerCase()))
  const available = CARD_COLORS.filter((c) => !used.has(c.toLowerCase()))
  if (available.length > 0) {
    return available[0]
  }
  return CARD_COLORS[existingColors.length % CARD_COLORS.length]
}

export function getSchoolTintVars(themeOrHex?: string | null): CSSProperties {
  const hex = resolveSchoolColorHex(themeOrHex)
  return getCategoryTintVars(hex, 'var(--ct-bg-canvas)', 10)
}

export function getSchoolBadgeStyle(themeOrHex?: string | null): CSSProperties {
  const hex = resolveSchoolColorHex(themeOrHex)
  return getCategoryBadgeStyle(hex)
}

export function getSchoolLeftStripStyle(themeOrHex?: string | null): CSSProperties {
  const hex = resolveSchoolColorHex(themeOrHex)
  return getCategoryLeftStripStyle(hex)
}
