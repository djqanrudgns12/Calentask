import { NextResponse } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { handleGoogleCalendarSync } from '@/lib/google-calendar'
import {
  isMissingRelationError,
  isSyncV2Enabled,
} from '@/lib/sync/flags'
import { loadOrMigrateConnectionCredentials } from '@/lib/sync/secrets'
import type { ConnectionRow } from '@/lib/sync/types'
import {
  ensureGoogleWatchChannelsForConnection,
  getUserSyncEngineInfo,
  kickUserConnections,
  type SyncKickReason,
} from '@/lib/sync/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * 포커스 복귀 / 수동 새로고침 시 모든 활성 외부 캘린더 연결을 즉시 동기화한다.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser()

    if (authErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as { reason?: string }
    const reason: SyncKickReason = body.reason === 'refresh' ? 'refresh' : 'focus'
    const admin = createAdminClient()

    if (!isSyncV2Enabled()) {
      if (reason === 'refresh') {
        await handleGoogleCalendarSync(user.id, admin)
      }
      return NextResponse.json({
        ok: true,
        changedCount: 0,
        connectionIds: [],
        needsReauthProviders: [],
      })
    }

    const engine = await getUserSyncEngineInfo(admin, user.id)
    let changedCount = 0
    let connectionIds: string[] = []

    if (engine.hasAnyActiveV2) {
      const kickRes = await kickUserConnections(user.id, reason, {
        deadlineMs: 45_000,
        onlyActiveFocusCooldown: reason === 'focus',
      })
      changedCount = kickRes.totalChanged
      connectionIds = kickRes.connectionIds

      // 수동 새로고침 시 만료 임박 Google v2 채널도 즉시 복구
      if (reason === 'refresh' && engine.hasGoogleV2) {
        const { data: gConn } = await admin
          .from('calendar_connections')
          .select('*')
          .eq('user_id', user.id)
          .eq('provider', 'google')
          .eq('engine_version', 2)
          .eq('status', 'active')
          .maybeSingle()

        if (gConn) {
          const typed = gConn as unknown as ConnectionRow
          const creds = await loadOrMigrateConnectionCredentials(admin, typed).catch(() => null)
          if (creds) {
            await ensureGoogleWatchChannelsForConnection(admin, typed, creds).catch(() => {})
          }
        }
      }
    }

    // Google이 v1이면 수동 새로고침 때 레거시 pull도 병행
    if (!engine.hasGoogleV2 && reason === 'refresh') {
      await handleGoogleCalendarSync(user.id, admin)
    }

    let needsReauthProviders: string[] = []
    const { data: warnConns, error: warnErr } = await admin
      .from('calendar_connections')
      .select('provider, status')
      .eq('user_id', user.id)
      .in('status', ['needs_reauth', 'paused'])

    if (!warnErr && warnConns) {
      needsReauthProviders = warnConns.map((c) => `${c.provider}:${c.status}`)
    } else if (warnErr && !isMissingRelationError(warnErr)) {
      console.warn('[sync/kick] warnConns query failed:', warnErr.message)
    }

    return NextResponse.json({
      ok: true,
      changedCount,
      connectionIds,
      needsReauthProviders,
    })
  } catch (error) {
    console.error('[sync/kick] error:', error)
    const msg = error instanceof Error ? error.message : 'Internal Server Error'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
