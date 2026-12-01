'use client'

import { cn } from '@/lib/utils'
import { UI_GLYPH_MAP, type UiGlyphKey } from './icons'

interface UiIconProps {
  name: UiGlyphKey
  size?: number
  strokeWidth?: number
  className?: string
}

/**
 * 전 화면 단일 Lucide 24×24 광학 정렬 모노크롬 벡터 심볼
 */
export function UiIcon({ name, size = 15.5, strokeWidth = 1.65, className }: UiIconProps) {
  const LucideGlyph = UI_GLYPH_MAP[name]
  if (!LucideGlyph) return null
  return (
    <LucideGlyph
      size={size}
      strokeWidth={strokeWidth}
      aria-hidden="true"
      className={cn('shrink-0', className)}
    />
  )
}
