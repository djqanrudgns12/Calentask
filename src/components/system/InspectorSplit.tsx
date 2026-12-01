'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'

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
  return (
    <>
      <div className={cn('grid grid-cols-1 gap-4 min-h-0 flex-1', inspectorWidthClass, className)}>
        <div className="min-w-0 min-h-0 flex flex-col">{main}</div>
        <aside className="hidden lg:flex flex-col min-w-0 min-h-0">{inspector}</aside>
      </div>

      {onInspectorOpenMobileChange && (
        <Sheet open={inspectorOpenMobile} onOpenChange={onInspectorOpenMobileChange}>
          <SheetContent side="right" className="p-0 lg:hidden flex flex-col">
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
