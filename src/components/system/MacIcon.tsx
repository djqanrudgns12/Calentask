'use client'

import Image from 'next/image'
import { cn } from '@/lib/utils'
import { APP_ICON_URL, APP_LOGO_WEBP_URL } from '@/lib/appVersion'

export type MacIconKind =
  | 'app-logo'
  | 'app-icon'
  | 'google'
  | 'naver'
  | 'board-document'
  | 'board-canvas'
  | 'board-gallery'
  | 'board-sheet'
  | 'board-media'
  | 'board-journal'
  | 'board-graph'
  | 'board-calendar'

interface MacIconProps {
  kind: MacIconKind
  size?: number
  className?: string
  alt?: string
  priority?: boolean
}

const SQUIRCLE_META: Record<
  Exclude<MacIconKind, 'app-logo' | 'app-icon'>,
  { label: string; bg: string; fg: string }
> = {
  google: { label: 'G', bg: '#3b74d4', fg: '#ffffff' },
  naver: { label: 'N', bg: '#1f845a', fg: '#ffffff' },
  'board-document': { label: '문', bg: '#3b74d4', fg: '#ffffff' },
  'board-canvas': { label: '화', bg: '#6b63b5', fg: '#ffffff' },
  'board-gallery': { label: '갤', bg: '#c94a5a', fg: '#ffffff' },
  'board-sheet': { label: '표', bg: '#2e8b6e', fg: '#ffffff' },
  'board-media': { label: '미', bg: '#c97a2b', fg: '#ffffff' },
  'board-journal': { label: '일', bg: '#4e5462', fg: '#ffffff' },
  'board-graph': { label: '망', bg: '#18191c', fg: '#ffffff' },
  'board-calendar': { label: '달', bg: '#0071e3', fg: '#ffffff' },
}

/**
 * Tier 1 포컬 스퀴클 에셋 컴포넌트
 * - app-logo / app-icon 은 06번 Paper Flip Sheet 단일 원본 사용 (rounded-xl 재클리핑 금지, unoptimized 필수)
 */
export function MacIcon({
  kind,
  size = 24,
  className,
  alt = 'Calentask',
  priority = false,
}: MacIconProps) {
  if (kind === 'app-logo' || kind === 'app-icon') {
    const src = kind === 'app-logo' ? APP_LOGO_WEBP_URL : APP_ICON_URL
    return (
      <Image
        src={src}
        alt={alt}
        width={size}
        height={size}
        unoptimized
        priority={priority}
        className={cn(
          'shrink-0 object-contain drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)] dark:drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]',
          className,
        )}
      />
    )
  }

  const meta = SQUIRCLE_META[kind]
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundColor: meta.bg,
        color: meta.fg,
        borderRadius: Math.max(5, Math.round(size * 0.225)),
        fontSize: Math.max(10, Math.round(size * 0.44)),
      }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-display font-bold tracking-tight select-none shadow-[var(--ct-shadow-xs)] border border-[var(--ct-border-hairline)]',
        className,
      )}
    >
      {meta.label}
    </span>
  )
}
