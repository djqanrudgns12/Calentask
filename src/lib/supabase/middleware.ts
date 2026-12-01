import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const keepLoggedIn = request.cookies.get('sb-keep-logged-in')?.value === 'true'

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) => {
            const cookieOptions = { ...options }
            if (keepLoggedIn) {
              // Actively extend cookie lifetime to 1 year
              cookieOptions.maxAge = ONE_YEAR_SECONDS
              delete cookieOptions.expires
            } else {
              // Session cookie: browser will delete on close
              delete cookieOptions.maxAge
              delete cookieOptions.expires
            }
            supabaseResponse.cookies.set(name, value, cookieOptions)
          })
        },
      },
    }
  )

  // getClaims(): 세션을 먼저 갱신(쿠키 기록)한 뒤 JWT 서명을 JWKS로 검증한다. 비대칭 서명 키면 인증 서버 왕복이 없고,
  // 대칭 키면 내부적으로 getUser()와 같게 동작한다(@supabase/auth-js GoTrueClient.getClaims).
  const { data: claimsData } = await supabase.auth.getClaims()
  const user = claimsData?.claims?.sub ? claimsData.claims : null

  const pathname = request.nextUrl.pathname
  // 로그인하지 않아도 열 수 있는 화면(계정 복구 포함)
  const isAuthPage =
    pathname.startsWith('/login') ||
    pathname.startsWith('/signup') ||
    pathname.startsWith('/recovery') ||
    pathname.startsWith('/auth')
  // 이미 로그인한 사용자를 홈으로 돌려보낼 화면. /auth/callback 등은 코드 교환을 마쳐야 하므로 제외한다.
  const isGuestOnlyPage =
    pathname.startsWith('/login') ||
    pathname.startsWith('/signup') ||
    pathname.startsWith('/recovery')
    
  const isPublicApi =
    request.nextUrl.pathname.startsWith('/api/webhooks') ||
    request.nextUrl.pathname.startsWith('/api/cron')
  
  if (!user && !isAuthPage && !isPublicApi) {
    if (request.nextUrl.pathname === '/api/view-data') {
      const response = NextResponse.json({ error: '다시 로그인해 주세요.' }, {
        status: 401, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' },
      })
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie.name, cookie.value))
      return response
    }
    if (request.nextUrl.pathname === '/api/tidy-stats') {
      const response = NextResponse.json(
        { code: 'UNAUTHENTICATED', error: '다시 로그인한 뒤 통계를 열어 주세요.' },
        { status: 401, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } }
      )
      supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie.name, cookie.value))
      return response
    }
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    const redirectResponse = NextResponse.redirect(url)
    // Set cookies for the redirected response
    supabaseResponse.cookies.getAll().forEach(cookie => {
      redirectResponse.cookies.set(cookie.name, cookie.value)
    })
    return redirectResponse
  }

  if (user && isGuestOnlyPage) {
    const url = request.nextUrl.clone()
    url.pathname = '/'
    const redirectResponse = NextResponse.redirect(url)
    // Set cookies for the redirected response
    supabaseResponse.cookies.getAll().forEach(cookie => {
      redirectResponse.cookies.set(cookie.name, cookie.value)
    })
    return redirectResponse
  }

  return supabaseResponse
}
