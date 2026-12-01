import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { watchGoogleCalendar, handleGoogleCalendarSync } from '@/lib/google-calendar'
import { isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { loadOrMigrateConnectionCredentials } from '@/lib/sync/secrets'
import type { ConnectionRow } from '@/lib/sync/types'
import {
  ensureGoogleWatchChannelsForConnection,
  runConnectionSync,
} from '@/lib/sync/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function isValidCronAuth(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || !authHeader) return false
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
  const received = Buffer.from(authHeader, 'utf8')
  if (expected.length !== received.length) return false
  return timingSafeEqual(expected, received)
}

export async function GET(request: Request) {
  const authHeader = request.headers.get('authorization')
  if (!isValidCronAuth(authHeader)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createAdminClient()
  const budgetEnd = Date.now() + 45_000

  let v2Renewed = 0
  let v2Pulled = 0
  let v2Failed = 0
  const v2GoogleUserIds = new Set<string>()

  // ── 1) Sync v2 Google 연결 확인 (needs_reauth/paused 포함 전원을 v1 경로에서 제외 BUG-19) ──
  if (isSyncV2Enabled()) {
    const { data: allV2Conns, error: v2Err } = await supabase
      .from('calendar_connections')
      .select('*')
      .eq('provider', 'google')
      .eq('engine_version', 2)
      .order('last_pull_at', { ascending: true, nullsFirst: true })

    if (v2Err) {
      if (!isMissingRelationError(v2Err)) {
        console.error('[Cron renew-watch] v2 load error:', v2Err.message)
      }
    } else if (allV2Conns && allV2Conns.length > 0) {
      for (const c of allV2Conns) v2GoogleUserIds.add(c.user_id)
      const conns = allV2Conns.filter((c) => c.status === 'active')

      if (conns.length > 0) {
        // 1-a) 만료 임박/누락 채널이 있는 연결을 만료시각 ASC 순으로 먼저 처리
        const { data: expCals } = await supabase
          .from('calendar_calendars')
          .select('connection_id, watch_expires_at')
          .in('connection_id', conns.map((c) => c.id))
          .neq('sync_role', 'ignore')
          .is('removed_at', null)
          .order('watch_expires_at', { ascending: true, nullsFirst: true })

        const earliestExpByConn = new Map<string, number>()
        for (const cal of expCals || []) {
          const expMs = cal.watch_expires_at ? Date.parse(cal.watch_expires_at) : 0
          const prev = earliestExpByConn.get(cal.connection_id)
          if (prev === undefined || expMs < prev) {
            earliestExpByConn.set(cal.connection_id, expMs)
          }
        }

        const sortedByExp = [...conns].sort((a, b) => {
          const ea = earliestExpByConn.get(a.id) ?? 0
          const eb = earliestExpByConn.get(b.id) ?? 0
          return ea - eb
        })

        for (const row of sortedByExp) {
          if (Date.now() > budgetEnd) break
          const conn = row as unknown as ConnectionRow
          try {
            const creds = await loadOrMigrateConnectionCredentials(supabase, conn)
            const res = await ensureGoogleWatchChannelsForConnection(supabase, conn, creds)
            v2Renewed += res.renewed
          } catch (err) {
            v2Failed++
            console.error(`[Cron renew-watch v2] watch renew failed for ${conn.id}:`, err)
          }
        }

        // 1-b) 안전망 pull (last_pull_at 오래된 순)
        for (const row of conns) {
          if (Date.now() > budgetEnd) break
          try {
            await runConnectionSync(row.id, 'cron', {
              deadlineMs: Math.max(5_000, budgetEnd - Date.now()),
            })
            v2Pulled++
          } catch (err) {
            console.warn(`[Cron renew-watch v2] safety pull failed for ${row.id}:`, err)
          }
        }
      }

      // 1-c) 14일 지난 SKIPPED/CANCELLED Outbox + 만료 sync_rate_limits 청소
      if (Date.now() < budgetEnd) {
        const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
        await Promise.allSettled([
          supabase
            .from('calendar_sync_outbox')
            .delete()
            .in('status', ['SKIPPED', 'CANCELLED'])
            .lt('updated_at', fourteenDaysAgo),
          supabase.from('sync_rate_limits').delete().lt('window_start', oneDayAgo),
        ])
      }
    }
  }

  // ── 2) Legacy v1 사용자 갱신 (engine_version=1 또는 v2 미이행 사용자) ──
  const { data: users, error } = await supabase
    .from('users')
    .select('id')
    .not('google_refresh_token', 'is', null)
    .not('google_sync_calendar_id', 'is', null)

  if (error) {
    console.error('[Cron renew-watch] Failed to load users:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  let renewed = 0
  let failed = 0

  for (const user of users || []) {
    if (v2GoogleUserIds.has(user.id)) continue
    if (Date.now() > budgetEnd) break
    try {
      await watchGoogleCalendar(user.id)
      renewed++
    } catch (err) {
      failed++
      console.error(`[Cron renew-watch] Failed for user ${user.id}:`, err)
      try {
        await handleGoogleCalendarSync(user.id)
      } catch {
        // 무시
      }
    }
  }

  return NextResponse.json({
    ok: true,
    v2: { total: v2GoogleUserIds.size, renewed: v2Renewed, pulled: v2Pulled, failed: v2Failed },
    v1: { total: (users || []).filter((u) => !v2GoogleUserIds.has(u.id)).length, renewed, failed },
  })
}
