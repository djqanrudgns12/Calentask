import { canonicalizeCalDavHref } from '@/lib/sync/types'

/**
 * Naver CalDAV는 PUT 시 <UID>.ics로 저장·인덱싱하는 경향이 있으므로
 * 경로 순회/특수문자가 없는 안전한 UID면 `${uid}.ics`를, 아니면 `${activityId}.ics`를 사용한다.
 */
export function buildCalDavEventFilename(uid: string, activityId: string): string {
  const trimmed = uid.trim()
  if (
    trimmed.length >= 1 &&
    trimmed.length <= 180 &&
    !trimmed.includes('..') &&
    /^[A-Za-z0-9._@-]+$/.test(trimmed)
  ) {
    return trimmed.endsWith('.ics') ? trimmed : `${trimmed}.ics`
  }
  return `${activityId}.ics`
}

/**
 * CalDAV PUT 응답 Location 헤더가 실제 이벤트 리소스 경로를 가리키면 정규화해 채택한다.
 */
export function resolveCalDavPutLocationHref(
  locationHeader: string | null | undefined,
  targetCollection: string,
  fallbackHref: string
): string {
  if (!locationHeader || !locationHeader.trim()) return fallbackHref
  const norm = canonicalizeCalDavHref(locationHeader)
  const normColl = canonicalizeCalDavHref(targetCollection)
  if (!norm || norm === '/' || norm === normColl) return fallbackHref
  return norm
}
