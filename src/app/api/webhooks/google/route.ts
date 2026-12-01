import { timingSafeEqual } from 'node:crypto'
import { NextResponse, after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { handleGoogleCalendarSync } from '@/lib/google-calendar'
import { isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { sha256Hex } from '@/lib/sync/types'
import { runConnectionSync } from '@/lib/sync/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length === 0 || bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/**
 * Google Calendar Push Notification(Webhook) 수신 엔드포인트.
 * - Sync v2: calendar_calendars.watch_channel_id + SHA-256 토큰 해시 검증 후 연결 단위 워커 실행
 * - Legacy v1: users.google_channel_id / google_channels 검증 후 handleGoogleCalendarSync 실행
 */
export async function POST(request: Request) {
  try {
    const channelId = request.headers.get('x-goog-channel-id')
    const channelToken = request.headers.get('x-goog-channel-token')
    const resourceId = request.headers.get('x-goog-resource-id')
    const resourceState = request.headers.get('x-goog-resource-state') // 'sync' | 'exists' | 'not_exists'

    if (resourceState === 'sync') {
      return NextResponse.json({ status: 'ok' })
    }

    if (!channelId) {
      return NextResponse.json({ error: 'Missing channel ID' }, { status: 400 })
    }

    const supabase = createAdminClient()

    // 1) Sync v2 경로 우선 조회
    if (isSyncV2Enabled()) {
      const { data: v2Cal, error: v2Err } = await supabase
        .from('calendar_calendars')
        .select(
          `id, connection_id, remote_key, watch_channel_id, watch_resource_id, watch_token_hash, watch_expires_at,
           calendar_connections!inner(id, user_id, provider, status, engine_version)`
        )
        .eq('watch_channel_id', channelId)
        .maybeSingle()

      if (v2Err && !isMissingRelationError(v2Err)) {
        console.warn('[Google Webhook] v2 lookup warning:', v2Err.message)
      }

      if (v2Cal) {
        const conn = (Array.isArray(v2Cal.calendar_connections)
          ? v2Cal.calendar_connections[0]
          : v2Cal.calendar_connections) as {
          id: string
          user_id: string
          provider: string
          status: string
          engine_version: number
        } | null

        if (!conn || conn.engine_version !== 2 || conn.status !== 'active') {
          return NextResponse.json({ status: 'ignored' })
        }

        if (v2Cal.watch_resource_id && resourceId && v2Cal.watch_resource_id !== resourceId) {
          return NextResponse.json({ status: 'ignored' })
        }

        if (v2Cal.watch_expires_at && Date.parse(v2Cal.watch_expires_at) <= Date.now()) {
          return NextResponse.json({ status: 'ignored' })
        }

        if (
          !v2Cal.watch_token_hash ||
          !channelToken ||
          !timingSafeHexEqual(sha256Hex(channelToken), v2Cal.watch_token_hash)
        ) {
          console.warn(`[Google Webhook] Token mismatch on v2 channel ${channelId}`)
          return NextResponse.json({ status: 'ignored' })
        }

        if (resourceState === 'not_exists') {
          // BUG-19: not_exists 웹훅만으로 즉시 removed_at=now() 금지 → watch만 해제 후 pull로 실제 404 검증
          await supabase
            .from('calendar_calendars')
            .update({
              watch_channel_id: null,
              watch_resource_id: null,
              watch_token_hash: null,
              watch_expires_at: null,
            })
            .eq('id', v2Cal.id)
          after(async () => {
            try {
              await runConnectionSync(conn.id, 'webhook', {
                targetCalendarKeys: [v2Cal.remote_key],
              })
            } catch (err) {
              console.error(`[Google Webhook v2] not_exists check sync error for conn ${conn.id}:`, err)
            }
          })
          return NextResponse.json({ status: 'recheck_scheduled' })
        }

        after(async () => {
          try {
            await runConnectionSync(conn.id, 'webhook', {
              targetCalendarKeys: [v2Cal.remote_key],
            })
          } catch (err) {
            console.error(`[Google Webhook v2] Sync error for conn ${conn.id}:`, err)
          }
        })

        return NextResponse.json({ status: 'success' })
      }
    }

    // 2) Legacy v1 하위호환 경로
    let userId = channelToken
    if (!userId && channelId.startsWith('calentask-sync-')) {
      userId = channelId.substring(15, 51)
    }

    if (!userId) {
      return NextResponse.json({ status: 'ignored' })
    }

    const { data: user } = await supabase
      .from('users')
      .select('google_channel_id, google_channels')
      .eq('id', userId)
      .maybeSingle()

    if (!user) {
      return NextResponse.json({ status: 'ignored' })
    }

    const knownChannelIds = new Set<string>()
    if (user.google_channel_id) knownChannelIds.add(user.google_channel_id)
    if (user.google_channels && typeof user.google_channels === 'object') {
      for (const ch of Object.values(user.google_channels as Record<string, { channelId?: string }>)) {
        if (ch?.channelId) knownChannelIds.add(ch.channelId)
      }
    }

    if (!knownChannelIds.has(channelId)) {
      console.warn(`[Google Webhook] Unknown channel ${channelId} for user ${userId}; ignoring.`)
      return NextResponse.json({ status: 'ignored' })
    }

    after(async () => {
      try {
        await handleGoogleCalendarSync(userId as string, supabase)
      } catch (err) {
        console.error(`[Google Webhook] Sync error for user ${userId}:`, err)
      }
    })

    return NextResponse.json({ status: 'success' })
  } catch (error) {
    console.error('Google Webhook Error:', error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}
