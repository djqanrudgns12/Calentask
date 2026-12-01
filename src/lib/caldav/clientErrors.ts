import type { PushError } from '@/lib/sync/types'

export function parseRetryAfterMs(headerVal: string | null | undefined): number | undefined {
  if (!headerVal) return undefined
  const trimmed = headerVal.trim()
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000
  }
  const dateMs = Date.parse(trimmed)
  if (Number.isFinite(dateMs)) {
    return Math.max(1000, dateMs - Date.now())
  }
  return undefined
}

export function classifyCalDavHttpError(
  status: number,
  options?: { retryAfterHeader?: string | null; isWritableResource?: boolean; body?: string }
): PushError {
  if (status === 401) {
    return { type: 'auth', message: '네이버 인증이 만료되었거나 앱 비밀번호가 올바르지 않습니다 (401).' }
  }
  if (status === 403) {
    if (options?.isWritableResource === false) {
      return { type: 'permanent', reason: 'read_only', message: '쓰기 권한이 없는 캘린더입니다 (403).' }
    }
    if (options?.body?.includes('valid-sync-token')) {
      return { type: 'stale', message: 'CalDAV sync-token이 만료되었습니다 (403).' }
    }
    return {
      type: 'transient',
      retryAfterMs: parseRetryAfterMs(options?.retryAfterHeader) ?? 60_000,
      message: '네이버 CalDAV 접근이 일시 거부되었습니다 (403).',
    }
  }
  if (status === 409) {
    return { type: 'stale', message: '리소스 또는 동기화 토큰 충돌 (409).' }
  }
  if (status === 412) {
    return { type: 'stale', message: '조건부 쓰기 충돌 (412).' }
  }
  if (status === 429 || status === 503 || status === 502 || status === 504 || status === 500) {
    return {
      type: 'transient',
      retryAfterMs: parseRetryAfterMs(options?.retryAfterHeader),
      message: `네이버 CalDAV 일시 오류 (HTTP ${status})`,
    }
  }
  if (status >= 400 && status < 500) {
    return { type: 'permanent', reason: 'invalid', message: `요청 거부 (HTTP ${status})` }
  }
  return { type: 'transient', message: `CalDAV 오류 (HTTP ${status})` }
}
