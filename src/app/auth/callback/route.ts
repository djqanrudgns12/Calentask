import { NextResponse } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { isSyncV2Enabled } from '@/lib/sync/flags'
import { buildSafeRedirect } from '@/lib/sync/oauthState'

function sanitizeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/'
  return raw
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const next = sanitizeNextPath(searchParams.get('next'))

  if (code) {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error && data?.session) {
      const providerRefreshToken = data.session.provider_refresh_token

      if (data.session.user) {
        const googleIdentity = data.session.user.identities?.find((i) => i.provider === 'google')
        const adminClient = createAdminClient()

        // N18: 로그인 콜백은 기존 google_refresh_token(특히 캘린더 스코프 토큰)을 절대 덮어쓰지 않는다.
        const updatePayload: Record<string, unknown> = {}

        if (googleIdentity) {
          updatePayload.google_email = googleIdentity.identity_data?.email
          updatePayload.google_name =
            googleIdentity.identity_data?.full_name || googleIdentity.identity_data?.name
          updatePayload.google_avatar_url =
            googleIdentity.identity_data?.avatar_url || googleIdentity.identity_data?.picture
        }

        if (providerRefreshToken && !isSyncV2Enabled()) {
          const { data: existingUser } = await adminClient
            .from('users')
            .select('google_refresh_token')
            .eq('id', data.session.user.id)
            .maybeSingle()

          if (!existingUser?.google_refresh_token) {
            updatePayload.google_refresh_token = providerRefreshToken
            if (googleIdentity) {
              updatePayload.is_google_linked = true
            }
          }
        }

        if (Object.keys(updatePayload).length > 0) {
          const { error: updateError } = await adminClient
            .from('users')
            .update(updatePayload)
            .eq('id', data.session.user.id)

          if (updateError) {
            console.error('[Auth Callback] Failed to update user profile:', updateError.message)
          }
        }
      }

      // S3: 신뢰할 수 없는 x-forwarded-host 대신 서버 허용 origin 사용
      return NextResponse.redirect(buildSafeRedirect(next))
    }
  }

  const errorParam = searchParams.get('error')
  const errorDescription = searchParams.get('error_description')

  if (errorParam === 'server_error' && errorDescription?.includes('Identity is already linked')) {
    return NextResponse.redirect(buildSafeRedirect('/?panel=integrations&error=identity_already_linked'))
  }

  return NextResponse.redirect(buildSafeRedirect('/login?error=oauth_failed'))
}
