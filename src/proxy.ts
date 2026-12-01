import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    // PWA 필수 리소스(manifest.json, sw.js)와 공개 공휴일 API(/api/holidays)는 프록시 세션 갱신(Set-Cookie)을 건너뛴다.
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|api/holidays(?:/|$)|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
