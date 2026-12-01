'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { isChunkLoadError } from '@/lib/chunkLoadError'
import { reloadAppResources } from '@/lib/pwaResources'

export default function ErrorBoundary({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string }
  unstable_retry: () => void
}) {
  const chunkFailed = isChunkLoadError(error)
  const [reloading, setReloading] = useState(false)
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[var(--ct-bg-well)] text-[var(--ct-text-primary)] font-sans p-4">
      <div className="w-full max-w-md rounded-[var(--ct-radius-panel)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] p-7 shadow-[var(--ct-shadow-modal)] text-center space-y-5">
        <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[var(--ct-danger)]">
          {chunkFailed ? '화면을 불러오지 못했습니다' : '오류가 발생했습니다'}
        </h2>
        <p className="text-[13.5px] leading-relaxed text-[var(--ct-text-secondary)]">
          {chunkFailed ? '연결을 확인한 뒤 최신 화면을 다시 불러와 주세요.' : error.message || '데이터를 불러오는 중 문제가 발생했습니다.'}
        </p>
        <div className="flex justify-center gap-2.5">
          <Button
            disabled={reloading}
            onClick={() => {
              if (chunkFailed) {
                setReloading(true)
                void reloadAppResources()
              } else {
                unstable_retry()
              }
            }}
          >
            {reloading ? '불러오는 중…' : chunkFailed ? '다시 불러오기' : '다시 시도'}
          </Button>
          <Button
            variant="outline"
            onClick={() => (window.location.href = '/')}
          >
            홈으로 이동
          </Button>
        </div>
      </div>
    </div>
  )
}
