'use client'

import Image from 'next/image'
import { cn } from '@/lib/utils'

export type SpotName = 'empty-calendar' | 'import-tray' | 'audit-clear'

const SPOT_SRC: Record<SpotName, string> = {
  'empty-calendar': '/assets/spots/spot-empty-calendar.webp',
  'import-tray': '/assets/spots/spot-import-tray.webp',
  'audit-clear': '/assets/spots/spot-audit-clear.svg',
}

interface SpotIllustrationProps {
  name: SpotName
  size?: number
  alt?: string
  className?: string
}

/**
 * Tier 2 빈 상태·드롭존 전용 3D 스팟 일러스트 컴포넌트 (라이트 캔버스 자연 융화)
 */
export function SpotIllustration({
  name,
  size = 64,
  alt = '',
  className,
}: SpotIllustrationProps) {
  return (
    <div
      style={{ width: size, height: size }}
      className={cn(
        'shrink-0 overflow-hidden rounded-[var(--ct-radius-card)] bg-transparent dark:border dark:border-[var(--ct-border-hairline)] dark:bg-[var(--ct-bg-well)]',
        className,
      )}
    >
      <Image
        src={SPOT_SRC[name]}
        alt={alt}
        width={size}
        height={size}
        unoptimized
        className="size-full object-contain mix-blend-multiply dark:mix-blend-normal"
      />
    </div>
  )
}
