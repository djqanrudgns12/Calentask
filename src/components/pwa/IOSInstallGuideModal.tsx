'use client'

import React from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Share, PlusSquare } from 'lucide-react'
import { MacIcon } from '@/components/system'

interface IOSInstallGuideModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function IOSInstallGuideModal({ open, onOpenChange }: IOSInstallGuideModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-sm p-0 overflow-hidden">
        <DialogHeader className="px-6 py-5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] flex flex-col items-center text-center gap-2">
          <MacIcon kind="app-icon" size={44} alt="Calentask" />
          <DialogTitle className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)]">
            홈 화면에 앱 추가하기
          </DialogTitle>
          <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
            Safari에서 한 번 추가하면 전체화면 앱처럼 실행할 수 있습니다.
          </p>
        </DialogHeader>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              1
            </span>
            <div className="flex-1">
              <p className="text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
                화면 하단 중앙의{' '}
                <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] px-1.5 py-0.5 text-ct-control-sm font-semibold text-[var(--ct-accent)] whitespace-nowrap">
                  <Share className="w-3.5 h-3.5" /> 공유
                </span>{' '}
                버튼을 눌러주세요.
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-1">
                네모 위로 화살표가 있는 아이콘입니다.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              2
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              메뉴에서{' '}
              <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-0.5 text-ct-control-sm font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                <PlusSquare className="w-3.5 h-3.5" /> 홈 화면에 추가
              </span>
              를 선택하세요.
            </p>
          </div>

          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              3
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              오른쪽 위 <strong className="text-[var(--ct-accent)]">추가</strong>를 누르면 완료됩니다.
            </p>
          </div>
        </div>

        <div className="px-5 pb-5">
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="w-full h-9">
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
