/**
 * 쓰기용 Route Handler의 교차 출처 요청을 막는다.
 * 서버 액션은 Next.js가 Origin과 Host를 비교하지만 Route Handler에는 그 검사가 없다
 * (node_modules/next/dist/docs/01-app/02-guides/data-security.md "Allowed origins").
 */
export function isSameOriginRequest(request: Request): boolean {
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))?.split(',')[0]?.trim()
  const origin = request.headers.get('origin')
  if (origin) {
    if (!host) return false
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  // Origin을 보내지 않는 오래된 브라우저는 Fetch Metadata로 판단한다. 둘 다 없으면 거부한다.
  return request.headers.get('sec-fetch-site') === 'same-origin'
}
