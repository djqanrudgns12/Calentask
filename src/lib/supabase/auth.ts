import 'server-only'
import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

export interface RequestAuthUser {
  id: string
  email?: string | null
  /** JWT `app_metadata` (provider·providers). 로그인 수단 판정용, 없을 수 있음 */
  appMetadata?: { provider?: string; providers?: string[] } | null
}

function pickAppMetadata(raw: unknown): RequestAuthUser['appMetadata'] {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { provider?: unknown; providers?: unknown }
  return {
    provider: typeof r.provider === 'string' ? r.provider : undefined,
    providers: Array.isArray(r.providers)
      ? r.providers.filter((p): p is string => typeof p === 'string')
      : undefined,
  }
}

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>

/**
 * 요청 단위 인증 조회(React cache) — ES256 전환 환경에서는 JWKS 로컬 검증(getClaims)으로 네트워크 왕복을 생략한다.
 */
export const getRequestAuthUser = cache(
  async (): Promise<{ supabase: SupabaseServerClient; user: RequestAuthUser | null }> => {
    const supabase = await createClient()

    const auth = supabase.auth as {
      getClaims?: () => Promise<{
        data?: { claims?: { sub?: unknown; email?: unknown; app_metadata?: unknown } | null } | null
        error?: unknown
      }>
      getUser: () => Promise<{
        data: { user: { id: string; email?: string | null; app_metadata?: unknown } | null }
        error?: unknown
      }>
    }

    if (typeof auth.getClaims === 'function') {
      try {
        const { data, error } = await auth.getClaims()
        const sub = data?.claims?.sub
        if (!error && typeof sub === 'string' && sub.length > 0) {
          const email = typeof data?.claims?.email === 'string' ? data.claims.email : null
          return {
            supabase,
            user: { id: sub, email, appMetadata: pickAppMetadata(data?.claims?.app_metadata) },
          }
        }
      } catch {
        // getClaims 실패 시 아래 getUser()로 안전 폴백
      }
    }

    const { data: userData } = await supabase.auth.getUser()
    if (!userData?.user) {
      return { supabase, user: null }
    }

    return {
      supabase,
      user: {
        id: userData.user.id,
        email: userData.user.email ?? null,
        appMetadata: pickAppMetadata(userData.user.app_metadata),
      },
    }
  },
)

export async function requireUserId(
  message = 'Not authenticated',
): Promise<{ supabase: SupabaseServerClient; userId: string }> {
  const { supabase, user } = await getRequestAuthUser()
  if (!user) {
    throw new Error(message)
  }
  return { supabase, userId: user.id }
}
