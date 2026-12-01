/**
 * 하이브리드 캘린더 동기화 기능 플래그 및 환경변수 계약.
 * 무중단 배포 계약에 따라 미설정 시 v2/Naver는 기본적으로 비활성화(안전 폴백)된다.
 */

export function isSyncV2Enabled(): boolean {
  return process.env.CALENTASK_SYNC_V2?.trim().toLowerCase() === 'on'
}

export type NaverFeatureMode = 'off' | 'beta' | 'on'

export function getNaverCalDavMode(): NaverFeatureMode {
  const raw = process.env.CALENTASK_NAVER_CALDAV?.trim().toLowerCase()
  if (raw === 'on') return 'on'
  if (raw === 'beta') return 'beta'
  return 'off'
}

export function isNaverCalDavEnabledForUser(userId?: string | null): boolean {
  const mode = getNaverCalDavMode()
  if (mode === 'off') return false
  if (mode === 'on') return true
  if (!userId) return false
  const allowList = (process.env.CALENTASK_NAVER_BETA_USER_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return allowList.includes(userId)
}

export function getJobSoftDeadlineMs(defaultMs = 240_000): number {
  const parsed = Number(process.env.SYNC_JOB_SOFT_DEADLINE_MS)
  if (Number.isFinite(parsed) && parsed >= 10_000 && parsed <= 290_000) {
    return parsed
  }
  return defaultMs
}

export function getShortRouteSoftDeadlineMs(): number {
  const configured = Number(process.env.SYNC_SHORT_SOFT_DEADLINE_MS)
  if (Number.isFinite(configured) && configured >= 5_000 && configured <= 55_000) {
    return configured
  }
  return 45_000
}

/**
 * 구 DB 스키마 상태에서 신규 테이블/컬럼/RPC 조회 시 발생하는
 * Postgres/PostgREST 미존재 에러를 안전하게 감지한다.
 */
export function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string; message?: string; hint?: string }
  const code = String(e.code || '')
  const msg = String(e.message || '')
  return (
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === 'PGRST202' ||
    msg.includes('does not exist') ||
    msg.includes('Could not find the table') ||
    msg.includes('Could not find the function') ||
    msg.includes('Could not find the')
  )
}
