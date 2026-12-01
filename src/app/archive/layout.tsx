import { ReactNode } from 'react'
import { CommandPaletteProvider } from '@/providers/CommandPaletteProvider'
import { ArchiveSidebar } from '@/components/archive/ArchiveSidebar'

// PIN 잠금(PinPadOverlay)은 레이아웃이 아니라 각 화면(노트 보기·아젠다 페이지)이 한 번씩만 감싼다.
// 레이아웃에서도 감싸면 잠금 판정이 이중으로 마운트된다.
export default function ArchiveLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen overflow-hidden bg-[var(--ct-bg-canvas)] text-[var(--ct-text-primary)] font-sans">
      <CommandPaletteProvider />
      <ArchiveSidebar />
      <main className="flex-1 flex flex-col min-w-0 relative">{children}</main>
    </div>
  )
}
