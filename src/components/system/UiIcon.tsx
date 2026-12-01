'use client'

import { cn } from '@/lib/utils'
import { NAV_MONO_PATHS, UI_GLYPH_MAP, type NavMonoIconKey, type UiGlyphKey } from './icons'

interface UiIconProps {
  name: UiGlyphKey
  size?: number
  strokeWidth?: number
  className?: string
}

function isNavMonoKey(key: string): key is NavMonoIconKey {
  return key in NAV_MONO_PATHS
}

/**
 * 1.55px 모노크롬 SF-Symbols 스타일 표준 벡터 심볼
 */
export function UiIcon({ name, size = 15, strokeWidth = 1.55, className }: UiIconProps) {
  if (isNavMonoKey(name)) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cn('block shrink-0', className)}
        dangerouslySetInnerHTML={{ __html: NAV_MONO_PATHS[name] }}
      />
    )
  }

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
