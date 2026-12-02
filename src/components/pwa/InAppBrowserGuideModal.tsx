'use client'

import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Copy, Check, MoreVertical } from 'lucide-react'
import { toast } from 'sonner'
import type { Platform } from '@/hooks/usePwaInstall'
import { MacIcon } from '@/components/system'

interface InAppBrowserGuideModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  platform: Platform
}

/**
 * 인앱(내장) 브라우저 안내 모달
 */
export function InAppBrowserGuideModal({ open, onOpenChange, platform }: InAppBrowserGuideModalProps) {
  const [copied, setCopied] = useState(false)
  const targetBrowser = platform === 'ios' ? 'Safari' : 'Chrome'

  const handleCopyUrl = async () => {
    try {
      const url = window.location.href
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      } else {
        const ta = document.createElement('textarea')
        ta.value = url
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopied(true)
      toast.success('주소가 복사되었어요. 브라우저 주소창에 붙여넣어 주세요.')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('주소 복사에 실패했어요. 주소창을 길게 눌러 복사해 주세요.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[92vw] max-w-sm p-0 overflow-hidden">
        <DialogHeader className="px-6 py-5 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] flex flex-col items-center text-center gap-2">
          <MacIcon kind="app-icon" size={44} alt="Calentask" />
          <DialogTitle className="font-display text-ct-toolbar font-bold tracking-[-0.02em] text-[var(--ct-text-primary)]">
            {targetBrowser}에서 열어주세요
          </DialogTitle>
          <p className="text-ct-meta text-[var(--ct-text-secondary)] leading-relaxed">
            내장 브라우저에서는 설치가 지원되지 않아 <strong>{targetBrowser}</strong>에서 여셔야 합니다.
          </p>
        </DialogHeader>

        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] text-ct-micro font-bold text-[var(--ct-warning)] ct-tnum">
              1
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              화면 오른쪽 위{' '}
              <span className="inline-flex items-center gap-1 rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] px-1.5 py-0.5 text-ct-control-sm font-semibold whitespace-nowrap">
                <MoreVertical className="w-3.5 h-3.5" /> 메뉴
              </span>
              를 누르세요.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] text-ct-micro font-bold text-[var(--ct-warning)] ct-tnum">
              2
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              {platform === 'ios' ? (
                <>
                  <strong>&ldquo;기본 브라우저로 열기&rdquo;</strong> 또는{' '}
                  <strong>&ldquo;Safari로 열기&rdquo;</strong>를 선택하세요.
                </>
              ) : (
                <>
                  <strong>&ldquo;다른 브라우저로 열기&rdquo;</strong> 또는{' '}
                  <strong>&ldquo;Chrome으로 열기&rdquo;</strong>를 선택하세요.
                </>
              )}
            </p>
          </div>
          <div className="flex items-start gap-3">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-warning)]/25 bg-[var(--ct-warning-soft)] text-ct-micro font-bold text-[var(--ct-warning)] ct-tnum">
              3
            </span>
            <p className="flex-1 text-ct-body font-medium text-[var(--ct-text-primary)] leading-snug">
              열린 브라우저에서 다시 <strong className="text-[var(--ct-accent)]">앱 설치</strong>를 눌러주세요.
            </p>
          </div>

          <p className="text-ct-meta text-[var(--ct-text-muted)] leading-relaxed">
            메뉴가 보이지 않으면 주소를 복사해 {targetBrowser} 주소창에 직접 붙여넣어 주세요.
          </p>
        </div>

        <div className="px-5 pb-5 space-y-2">
          <Button variant="accent" onClick={handleCopyUrl} className="w-full h-9">
            {copied ? (
              <>
                <Check className="w-4 h-4 mr-1.5" /> 복사됨
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 mr-1.5" /> 주소 복사하기
              </>
            )}
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="w-full h-9">
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
