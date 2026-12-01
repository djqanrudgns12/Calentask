import { NextResponse } from 'next/server'
import { google } from 'googleapis'
import { createClient } from '@/lib/supabase/server'
import {
  buildSafeRedirect,
  createSignedOAuthState,
  setOAuthStateCookie,
} from '@/lib/sync/oauthState'

export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // S3: Host 헤더를 신뢰하지 않고 서버 허용 origin만 사용
    const redirectUri = buildSafeRedirect('/api/auth/google/callback')

    const oauth2Client = new google.auth.OAuth2(
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      redirectUri
    )

    const scopes = [
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
    ]

    const { state, cookieValue } = createSignedOAuthState(user.id, 'google')

    const authorizationUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: scopes,
      include_granted_scopes: true,
      state,
    })

    const response = NextResponse.redirect(authorizationUrl)
    setOAuthStateCookie(response, cookieValue)
    return response
  } catch (error) {
    console.error('Google Sync Auth Error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
