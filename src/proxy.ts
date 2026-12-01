import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    // PWA 필수 리소스(manifest.json, sw.js)와 공개 공휴일 API(/api/holidays)는 프록시 세션 갱신(Set-Cookie)을 건너뛴다.
    // 세션이 필요 없는 외부 웹훅·크론(/api/webhooks, /api/cron)도 제외해 요청마다 인증 서버를 다녀오지 않게 한다.
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|api/holidays(?:/|$)|api/webhooks(?:/|$)|api/cron(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
