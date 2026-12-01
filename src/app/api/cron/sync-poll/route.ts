import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import pLimit from 'p-limit'
import { createAdminClient } from '@/lib/supabase/server'
import {
  isMissingRelationError,
  isNaverCalDavEnabledForUser,
  isSyncV2Enabled,
} from '@/lib/sync/flags'
import { runConnectionSync } from '@/lib/sync/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const POLL_INTERVAL_MS = 30 * 60 * 1000

function isValidCronAuth(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || !authHeader) return false
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
  const received = Buffer.from(authHeader, 'utf8')
  if (expected.length !== received.length) return false
  return timingSafeEqual(expected, received)
}

/**
 * 외부 크론(Supabase pg_cron 등)이 30분 주기로 호출해 웹훅이 없는 CalDAV 및 지연 Outbox를 폴링한다.
 */
async function handleSyncPoll(request: Request) {
  const authHeader = request.headers.get('authorization')
  if (!isValidCronAuth(authHeader)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (!isSyncV2Enabled()) {
    return NextResponse.json({ ok: true, skipped: true, reason: 'sync_v2_off' })
  }

  const admin = createAdminClient()
  const nowIso = new Date().toISOString()
  const budgetEnd = Date.now() + 45_000

  const { data: dueConns, error } = await admin
    .from('calendar_connections')
    .select('id, user_id, provider, next_poll_at')
    .eq('engine_version', 2)
    .eq('status', 'active')
    .or(`next_poll_at.is.null,next_poll_at.lte.${nowIso}`)
    .order('next_poll_at', { ascending: true, nullsFirst: true })
    .limit(50)

  if (error) {
    if (isMissingRelationError(error)) {
      return NextResponse.json({ ok: true, skipped: true, reason: 'schema_not_migrated' })
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const eligible = (dueConns || []).filter(
    (c) => c.provider !== 'naver_caldav' || isNaverCalDavEnabledForUser(c.user_id)
  )

  const limit = pLimit(3)
  let ran = 0
  let changed = 0
  let failed = 0

  await Promise.allSettled(
    eligible.map((conn) =>
      limit(async () => {
        if (Date.now() > budgetEnd) return
        try {
          const nextPoll = new Date(Date.now() + POLL_INTERVAL_MS).toISOString()
          await admin
            .from('calendar_connections')
            .update({ next_poll_at: nextPoll })
            .eq('id', conn.id)

          const res = await runConnectionSync(conn.id, 'cron', {
            deadlineMs: Math.max(5_000, budgetEnd - Date.now()),
          })
          if (res.ran) ran++
          changed += res.appliedCount + res.pushedCount
        } catch (err) {
          failed++
          console.error(`[Cron sync-poll] failed for conn ${conn.id}:`, err)
        }
      })
    )
  )

  return NextResponse.json({
    ok: true,
    eligible: eligible.length,
    ran,
    changed,
    failed,
  })
}

export async function GET(request: Request) {
  return handleSyncPoll(request)
}

export async function POST(request: Request) {
  return handleSyncPoll(request)
}
