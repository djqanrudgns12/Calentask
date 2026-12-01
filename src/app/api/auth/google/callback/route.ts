import { cookies } from 'next/headers'
import { NextResponse, after } from 'next/server'
import { google } from 'googleapis'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { GoogleAdapter } from '@/lib/sync/google/adapter'
import {
  buildSafeRedirect,
  clearOAuthStateCookie,
  getOAuthStateCookieName,
  verifySignedOAuthState,
} from '@/lib/sync/oauthState'
import { loadOrMigrateConnectionCredentials, saveConnectionSecret } from '@/lib/sync/secrets'
import {
  sha256Hex,
  type ConnectionRow,
  type ConnectionSettings,
  type SyncContext,
} from '@/lib/sync/types'
import { runConnectionSync } from '@/lib/sync/worker'

function redirectWithClearedCookie(pathAndQuery: string) {
  const response = NextResponse.redirect(buildSafeRedirect(pathAndQuery))
  clearOAuthStateCookie(response)
  return response
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const stateParam = searchParams.get('state')
    const errorParam = searchParams.get('error')

    if (errorParam) {
      console.error('Google OAuth Error:', errorParam)
      return redirectWithClearedCookie('/?panel=integrations&error=google_oauth_failed')
    }

    if (!code || !stateParam) {
      return redirectWithClearedCookie('/?panel=integrations&error=missing_code')
    }

    const supabase = await createClient()
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return redirectWithClearedCookie('/?panel=integrations&error=unauthorized_callback')
    }

    // S3: 서명 쿠키 + nonce + userId 검증
    const cookieStore = await cookies()
    const cookieName = getOAuthStateCookieName()
    const cookieValue = cookieStore.get(cookieName)?.value
    const verified = verifySignedOAuthState(cookieValue, stateParam, user.id)
    if (!verified.ok) {
      console.warn('[Google Callback] OAuth state verification failed:', verified.reason)
      return redirectWithClearedCookie(`/?panel=integrations&error=${encodeURIComponent(verified.reason)}`)
    }

    const redirectUri = buildSafeRedirect('/api/auth/google/callback')
    const oauth2Client = new google.auth.OAuth2(
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
      process.env.GOOGLE_CLIENT_SECRET,
      redirectUri
    )

    const { tokens } = await oauth2Client.getToken(code)
    oauth2Client.setCredentials(tokens)

    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client })
    const { data: userInfo } = await oauth2.userinfo.get()

    const adminClient = createAdminClient()

    const updatePayload: Record<string, unknown> = {
      is_google_linked: true,
      google_email: userInfo.email,
      google_name: userInfo.name,
      google_avatar_url: userInfo.picture,
    }

    if (tokens.refresh_token) {
      updatePayload.google_refresh_token = tokens.refresh_token
    }

    const { error: updateError } = await adminClient
      .from('users')
      .update(updatePayload)
      .eq('id', user.id)

    if (updateError) {
      console.error('[Google Callback] DB Update Error:', updateError.message)
      return redirectWithClearedCookie('/?panel=integrations&error=db_update_failed')
    }

    // P2~P4: v2 연결·비밀·다른 계정 전환·Path B 미러 게이트 반영(테이블 미존재/플래그 off 시 안전 스킵)
    let resultParam = 'google_linked'
    if (isSyncV2Enabled()) {
      try {
        const normalizedEmail = (userInfo.email || '').trim().toLowerCase()
        const accountRefHash = normalizedEmail ? sha256Hex(normalizedEmail) : null

        const { data: existingConns, error: connQueryErr } = await adminClient
          .from('calendar_connections')
          .select('*')
          .eq('user_id', user.id)

        if (connQueryErr) {
          if (!isMissingRelationError(connQueryErr)) {
            throw new Error(connQueryErr.message)
          }
        } else {
          const googleConn = (existingConns || []).find((c) => c.provider === 'google') as
            | ConnectionRow
            | undefined
          const naverActive = (existingConns || []).some(
            (c) => c.provider === 'naver_caldav' && c.status === 'active'
          )

          let connectionId = googleConn?.id || null
          const accountChanged = Boolean(
            googleConn?.account_ref_hash &&
              accountRefHash &&
              googleConn.account_ref_hash !== accountRefHash
          )

          if (googleConn && accountChanged) {
            // D3: 다른 Google 계정으로 교체 시 기존 Watch 중지 + 커서/캘린더/링크 초기화
            try {
              const oldCreds = await loadOrMigrateConnectionCredentials(adminClient, googleConn)
              const adapter = new GoogleAdapter()
              const oldCtx: SyncContext = {
                userId: user.id,
                connection: googleConn,
                credentials: oldCreds,
                fence: { owner: googleConn.id, generation: googleConn.generation + 1 },
                deadlineAt: Date.now() + 15_000,
                log: { info: () => {}, warn: () => {}, error: () => {} },
              }
              const { data: oldCals } = await adminClient
                .from('calendar_calendars')
                .select('watch_channel_id, watch_resource_id')
                .eq('connection_id', googleConn.id)
                .not('watch_channel_id', 'is', null)
              for (const oc of oldCals || []) {
                if (oc.watch_channel_id && oc.watch_resource_id) {
                  await adapter.stopWatchChannel(oldCtx, oc.watch_channel_id, oc.watch_resource_id)
                }
              }
              await adapter.teardown(oldCtx).catch(() => {})
            } catch {
              // 이전 자격증명이 이미 무효화된 경우 무시
            }
            await adminClient.rpc('sync_reset_connection', { p_conn: googleConn.id })
            await adminClient.from('calendar_event_links').delete().eq('connection_id', googleConn.id)
            await adminClient.from('calendar_calendars').delete().eq('connection_id', googleConn.id)
          }

          const prevSettings = ((googleConn?.settings as ConnectionSettings | null) || {}) as ConnectionSettings
          const nextSettings: ConnectionSettings = {
            ...prevSettings,
            ...(accountChanged ? { routes: [] } : {}),
            ...(naverActive
              ? {
                  mirrorGate: {
                    status: 'pending' as const,
                    trigger: 'naver_then_google' as const,
                    updatedAt: new Date().toISOString(),
                  },
                }
              : {}),
          }

          let nextConnStatus: 'active' | 'needs_reauth' = tokens.refresh_token ? 'active' : 'needs_reauth'

          if (googleConn) {
            let hasExistingSecret = Boolean(tokens.refresh_token)
            if (!hasExistingSecret && !accountChanged) {
              const { data: secRow } = await adminClient
                .from('calendar_connection_secrets')
                .select('connection_id')
                .eq('connection_id', googleConn.id)
                .maybeSingle()
              hasExistingSecret = Boolean(secRow)
            }
            nextConnStatus = hasExistingSecret ? 'active' : 'needs_reauth'

            await adminClient
              .from('calendar_connections')
              .update({
                status: nextConnStatus,
                account_display: userInfo.email ?? null,
                account_ref_hash: accountRefHash,
                consecutive_failures: 0,
                last_error: null,
                settings: nextSettings,
              })
              .eq('id', googleConn.id)
            connectionId = googleConn.id
          } else {
            const { data: inserted } = await adminClient
              .from('calendar_connections')
              .insert({
                user_id: user.id,
                provider: 'google',
                status: nextConnStatus,
                engine_version: 2,
                account_display: userInfo.email ?? null,
                account_ref_hash: accountRefHash,
                settings: nextSettings,
                capabilities: {
                  etag_reliable: true,
                  conditional_write: true,
                  reminders: true,
                  supports_multiget: false,
                  can_create_calendar: true,
                  can_edit_calendar_meta: true,
                },
              })
              .select('id')
              .single()
            connectionId = inserted?.id ?? null
          }

          if (connectionId && tokens.refresh_token) {
            await saveConnectionSecret(adminClient, connectionId, {
              refresh_token: tokens.refresh_token,
            })
          }

          if (connectionId && nextConnStatus === 'active') {
            const targetConnId = connectionId
            after(async () => {
              await runConnectionSync(targetConnId, 'refresh').catch((err) =>
                console.warn('[Google Callback] initial pull error:', err)
              )
            })
          }

          if (naverActive) {
            resultParam = 'google_linked_mirror_check'
          }
        }
      } catch (v2Err) {
        console.error('[Google Callback] v2 connection sync warning:', v2Err)
      }
    }

    return redirectWithClearedCookie(`/?panel=integrations&result=${resultParam}`)
  } catch (error) {
    console.error('Google Callback Processing Error:', error)
    return redirectWithClearedCookie('/?panel=integrations&error=internal_server_error')
  }
}
