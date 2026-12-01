'use client'

import { unstable_isUnrecognizedActionError } from 'next/navigation'
import { toast } from 'sonner'

/**
 * 배포 직후 열려 있던 탭이 이전 빌드의 서버 액션 ID로 호출해 실패했는지 판단한다.
 * (node_modules/next/dist/docs/01-app/04-glossary.md "Version skew")
 */
export function isDeploymentSkewError(error: unknown): boolean {
  if (unstable_isUnrecognizedActionError(error)) return true
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /Failed to find Server Action|was not found on the server/i.test(message)
}

let skewNotified = false

/** 새 버전 안내를 한 번만 띄운다. 저장하지 못한 입력이 있을 수 있어 자동으로 새로고침하지 않는다. */
export function notifyDeploymentSkew() {
  if (skewNotified || typeof window === 'undefined') return
  skewNotified = true
  toast.error('앱이 새 버전으로 업데이트되었습니다. 새로고침한 뒤 다시 시도해 주세요.', {
    duration: Infinity,
    action: { label: '새로고침', onClick: () => window.location.reload() },
  })
}

/** 오류가 배포 불일치면 안내를 띄우고 true를 돌려준다. */
export function handleDeploymentSkew(error: unknown): boolean {
  if (!isDeploymentSkewError(error)) return false
  notifyDeploymentSkew()
  return true
}
