'use client'

import React from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { MoreVertical, Download } from 'lucide-react'
import { MacIcon } from '@/components/system'

interface AndroidInstallGuideModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Android 설치 가이드 모달
 */
export function AndroidInstallGuideModal({ open, onOpenChange }: AndroidInstallGuideModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-sm p-0 overflow-hidden">
        <DialogHeader className="px-6 py-5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] flex flex-col items-center text-center gap-2">
          <MacIcon kind="app-icon" size={44} alt="Calentask" />
          <DialogTitle className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)]">
            홈 화면에 앱 추가하기
          </DialogTitle>
          <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
            매번 검색할 필요 없이 홈 화면에서 바로 실행하세요.
          </p>
        </DialogHeader>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              1
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              브라우저 오른쪽 위의{' '}
              <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] px-1.5 py-0.5 text-ct-control-sm font-semibold text-[var(--ct-accent)] whitespace-nowrap">
                <MoreVertical className="w-3.5 h-3.5" /> 더보기
              </span>{' '}
              메뉴를 눌러주세요.
            </p>
          </div>

          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              2
            </span>
            <div className="flex-1">
              <p className="text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
                <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-0.5 text-ct-control-sm font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                  <Download className="w-3.5 h-3.5" /> 앱 설치
                </span>{' '}
                또는 <strong>홈 화면에 추가</strong>를 눌러주세요.
              </p>
              <p className="text-ct-meta text-[var(--ct-text-muted)] mt-1">
                메뉴 이름은 브라우저에 따라 다를 수 있습니다.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
              3
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              나타나는 창에서 <strong className="text-[var(--ct-accent)]">설치 / 추가</strong>를 누르면 완료됩니다.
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
