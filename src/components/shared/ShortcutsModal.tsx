'use client'

import { useSyncExternalStore } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'

const subscribeNoop = () => () => {}

export function ShortcutsModal() {
  const { isShortcutsModalOpen, closeShortcutsModal } = useGlobalUIStore(
    useShallow((s) => ({
      isShortcutsModalOpen: s.isShortcutsModalOpen,
      closeShortcutsModal: s.closeShortcutsModal,
    })),
  )
  const isMac = useSyncExternalStore(
    subscribeNoop,
    () => navigator.platform.toUpperCase().includes('MAC'),
    () => true,
  )

  const modLabel = isMac ? '⌘' : 'Ctrl'

  const groups = [
    {
      category: '전역 제어',
      items: [
        { label: '통합 빠른 검색 · 명령', keys: [modLabel, 'K'] },
        { label: '사이드바 접기 · 펼치기', keys: [modLabel, '\\'] },
        { label: '단축키 안내 보기', keys: [modLabel, '/'] },
        { label: '모달 · 포커스 닫기', keys: ['ESC'] },
      ],
    },
    {
      category: '작성 · 이동',
      items: [
        { label: '새 일정 추가', keys: [modLabel, 'N'] },
        { label: '캘린더 화면 이동', keys: [modLabel, '1'] },
        { label: '노트 아카이브 이동', keys: [modLabel, '2'] },
      ],
    },
  ]

  return (
    <Dialog open={isShortcutsModalOpen} onOpenChange={closeShortcutsModal}>
      <DialogContent className="sm:max-w-[440px] p-0 overflow-hidden gap-0">
        <div className="px-5 py-3.5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-sidebar)]">
          <DialogHeader>
            <DialogTitle>키보드 단축키</DialogTitle>
            <DialogDescription className="text-ct-meta">
              전역 탐색 및 빠른 생성 단축키
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-5 max-h-[60vh] overflow-y-auto space-y-5 bg-[var(--ct-bg-canvas)]">
          {groups.map((group) => (
            <div key={group.category} className="space-y-1.5">
              <div className="px-1 text-ct-control-sm font-semibold text-[var(--ct-text-muted)]">
                {group.category}
              </div>
              <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] divide-y divide-[var(--ct-border-hairline)]">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-ct-body"
                  >
                    <span className="truncate font-medium text-[var(--ct-text-primary)]">
                      {item.label}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 font-mono text-[11px] font-semibold text-[var(--ct-text-secondary)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
