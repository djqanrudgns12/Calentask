'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)'

export function shouldOpenMobileInspectorSheet(
  inspectorOpenMobile: boolean,
  isDesktop: boolean,
): boolean {
  return Boolean(inspectorOpenMobile && !isDesktop)
}

function subscribeDesktopMediaQuery(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const mq = window.matchMedia(DESKTOP_MEDIA_QUERY)
  mq.addEventListener('change', onStoreChange)
  return () => mq.removeEventListener('change', onStoreChange)
}

function getDesktopSnapshot(): boolean {
  if (typeof window === 'undefined') return true
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches
}

function getDesktopServerSnapshot(): boolean {
  return true
}

interface InspectorSplitProps {
  main: React.ReactNode
  inspector: React.ReactNode
  inspectorTitle?: string
  inspectorOpenMobile?: boolean
  onInspectorOpenMobileChange?: (open: boolean) => void
  inspectorWidthClass?: string
  className?: string
}

/**
 * 데스크톱(≥1024px) 좌·우 2컬럼 분할 + 태블릿/모바일(<1024px) 자동 Sheet 드로어 폴백
 */
export function InspectorSplit({
  main,
  inspector,
  inspectorTitle = '상세 정보',
  inspectorOpenMobile = false,
  onInspectorOpenMobileChange,
  inspectorWidthClass = 'lg:grid-cols-[minmax(0,1fr)_340px]',
  className,
}: InspectorSplitProps) {
  const isDesktop = React.useSyncExternalStore(
    subscribeDesktopMediaQuery,
    getDesktopSnapshot,
    getDesktopServerSnapshot,
  )

  React.useEffect(() => {
    if (isDesktop && inspectorOpenMobile) {
      onInspectorOpenMobileChange?.(false)
    }
  }, [isDesktop, inspectorOpenMobile, onInspectorOpenMobileChange])

  const sheetOpen = shouldOpenMobileInspectorSheet(inspectorOpenMobile, isDesktop)

  return (
    <>
      <div className={cn('grid grid-cols-1 gap-4 min-h-0 flex-1', inspectorWidthClass, className)}>
        <div className="min-w-0 min-h-0 flex flex-col">{main}</div>
        <aside className="hidden lg:flex flex-col min-w-0 min-h-0">{inspector}</aside>
      </div>

      {onInspectorOpenMobileChange && (
        <Sheet open={sheetOpen} onOpenChange={onInspectorOpenMobileChange}>
          <SheetContent
            side="right"
            overlayClassName="lg:hidden"
            className="p-0 lg:hidden flex flex-col"
          >
            <SheetHeader>
              <SheetTitle>{inspectorTitle}</SheetTitle>
            </SheetHeader>
            <div className="flex-1 min-h-0 overflow-y-auto p-4">{inspector}</div>
          </SheetContent>
        </Sheet>
      )}
    </>
  )
}
