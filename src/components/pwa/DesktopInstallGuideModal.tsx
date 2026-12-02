'use client'

import React from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Monitor, Download, MoreVertical } from 'lucide-react'
import type { BrowserType } from '@/hooks/usePwaInstall'
import { MacIcon, UiIcon } from '@/components/system'

interface DesktopInstallGuideModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  browserType: BrowserType
}

/**
 * 데스크톱 설치 가이드 모달
 */
export function DesktopInstallGuideModal({ open, onOpenChange, browserType }: DesktopInstallGuideModalProps) {
  const guideSteps: Record<BrowserType, React.ReactNode[]> = {
    chrome: [
      <>
        브라우저 <strong>주소창 오른쪽 끝</strong>의{' '}
        <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-0.5 text-ct-control-sm font-medium whitespace-nowrap">
          <Monitor className="w-3 h-3" />↓
        </span>{' '}
        설치 아이콘을 클릭하세요.
      </>,
      <>
        <strong>&ldquo;설치&rdquo;</strong> 또는 <strong>&ldquo;Install&rdquo;</strong> 버튼을 누르면 완료됩니다.
      </>,
    ],
    edge: [
      <>
        브라우저 오른쪽 위 <strong>⋯ (더보기 메뉴)</strong>를 클릭하세요.
      </>,
      <>
        <strong>&ldquo;앱&rdquo;</strong> → <strong>&ldquo;이 사이트를 앱으로 설치&rdquo;</strong>를 선택하세요.
      </>,
    ],
    other: [
      <>
        브라우저 <strong>메뉴</strong> 또는 <strong>주소창</strong>에서 설치 옵션을 찾아주세요.
      </>,
      <>
        최신 <strong>Chrome</strong> 또는 <strong>Edge</strong> 브라우저 사용을 권장합니다.
      </>,
    ],
  }

  const browserLabel: Record<BrowserType, string> = {
    chrome: 'Chrome',
    edge: 'Edge',
    other: '브라우저',
  }

  const steps = guideSteps[browserType]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-sm p-0 overflow-hidden">
        <DialogHeader className="px-6 py-5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] flex flex-col items-center text-center gap-2">
          <MacIcon kind="app-icon" size={44} alt="Calentask" />
          <DialogTitle className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)]">
            데스크톱 앱으로 설치하기
          </DialogTitle>
          <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
            {browserLabel[browserType]}에서 Calentask를 독립 창 앱으로 설치할 수 있습니다.
          </p>
        </DialogHeader>

        {(browserType === 'chrome' || browserType === 'edge') && (
          <div className="px-5 pt-4">
            <div className="rounded-[var(--ct-radius-card)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] p-3">
              <div className="flex items-center gap-2 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 flex-1 min-w-0 text-[var(--ct-text-muted)]">
                  <UiIcon name="lock" size={11} />
                  <span className="text-ct-meta truncate">calentask.vercel.app</span>
                </div>
                <div className="h-6 w-6 shrink-0 rounded-[var(--ct-radius-control)] border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] flex items-center justify-center text-[var(--ct-accent)]">
                  {browserType === 'chrome' ? (
                    <Download className="w-3.5 h-3.5" />
                  ) : (
                    <MoreVertical className="w-3.5 h-3.5" />
                  )}
                </div>
              </div>
              <p className="text-ct-micro font-semibold text-[var(--ct-accent)] mt-2 text-center">
                {browserType === 'chrome' ? '주소창 우측 설치 아이콘 클릭' : '더보기 메뉴 → 앱 → 설치'}
              </p>
            </div>
          </div>
        )}

        <div className="p-5 space-y-3.5">
          {steps.map((text, i) => (
            <div key={i} className="flex items-start gap-3">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-accent-border)] bg-[var(--ct-accent-soft)] text-ct-micro font-bold text-[var(--ct-accent)] ct-tnum">
                {i + 1}
              </span>
              <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
                {text}
              </p>
            </div>
          ))}
          <p className="text-ct-meta text-[var(--ct-text-muted)] leading-relaxed pt-1">
            안내 아이콘이 보이지 않으면 주소창 왼쪽 사이트 정보 버튼에서도 설치할 수 있습니다.
          </p>
        </div>

        <div className="px-5 pb-5">
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="w-full h-9">
            확인
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
