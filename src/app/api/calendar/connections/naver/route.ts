import { NextResponse, after } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { CalDavClient } from '@/lib/caldav/client'
import { discoverNaverCalendars } from '@/lib/caldav/discovery'
import {
  getJobSoftDeadlineMs,
  isNaverCalDavEnabledForUser,
  isSyncV2Enabled,
} from '@/lib/sync/flags'
import { loadOrMigrateConnectionCredentials, saveConnectionSecret } from '@/lib/sync/secrets'
import {
  maskNaverId,
  sha256Hex,
  type ConflictStrategy,
  type ConnectionSettings,
  type SyncRole,
} from '@/lib/sync/types'
import {
  disconnectV2Connection,
  runConnectionSync,
} from '@/lib/sync/worker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function todayKstMidnightIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value || ''
  return new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00+09:00`).toISOString()
}

function sinceIsoForPolicy(policy: 'from_now' | 'window' | 'none'): string | null {
  if (policy === 'from_now') return todayKstMidnightIso()
  if (policy === 'window') return new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()
  return null
}

/** POST: Naver CalDAV 연결 생성 + 시드 잡 시작 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser()

    if (userErr || !user) {
      return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
    }
    if (!isSyncV2Enabled() || !isNaverCalDavEnabledForUser(user.id)) {
      return NextResponse.json({ error: '네이버 CalDAV 연동이 비활성화되어 있습니다.' }, { status: 403 })
    }

    const body = (await request.json().catch(() => ({}))) as {
      naverId?: string
      appPassword?: string
      syncRoles?: Record<string, SyncRole>
      defaultWriteCalendarKey?: string
      conflictStrategy?: ConflictStrategy
      importPolicy?: 'from_now' | 'window' | 'none'
      exportPolicy?: 'from_now' | 'window' | 'none'
      mirrorConfirmed?: boolean
    }

    const naverId = (body.naverId || '').trim()
    const appPassword = (body.appPassword || '').trim()
    if (!naverId || !appPassword) {
      return NextResponse.json({ error: '네이버 아이디와 앱 비밀번호가 필요합니다.' }, { status: 400 })
    }

    const shortId = naverId.replace(/@naver\.com$/i, '').toLowerCase()
    const accountRefHash = sha256Hex(shortId)
    const client = new CalDavClient({ username: naverId, password: appPassword })
    const discovery = await discoverNaverCalendars(client, naverId)
    const veventCals = discovery.calendars.filter((c) => c.supportsVevent)
    if (veventCals.length === 0) {
      return NextResponse.json({ error: '사용 가능한 네이버 일정 캘린더가 없습니다.' }, { status: 422 })
    }

    const writableCals = veventCals.filter((c) => c.isWritable)
    const defaultWriteKey =
      body.defaultWriteCalendarKey && writableCals.some((c) => c.remoteKey === body.defaultWriteCalendarKey)
        ? body.defaultWriteCalendarKey
        : writableCals[0]?.remoteKey || veventCals[0].remoteKey

    const importPolicy = body.importPolicy || 'from_now'
    const exportPolicy = body.exportPolicy || 'from_now'
    const direction =
      importPolicy === 'none' && exportPolicy !== 'none'
        ? 'EXPORT_ONLY'
        : exportPolicy === 'none' && importPolicy !== 'none'
          ? 'IMPORT_ONLY'
          : 'TWO_WAY'

    const admin = createAdminClient()

    const { data: existingConns } = await admin
      .from('calendar_connections')
      .select('id, provider, status, account_ref_hash, settings')
      .eq('user_id', user.id)

    const existingNaver = (existingConns || []).find((c) => c.provider === 'naver_caldav')
    const googleActive = (existingConns || []).some((c) => c.provider === 'google' && c.status === 'active')
    const accountSwitched = Boolean(
      existingNaver?.account_ref_hash && existingNaver.account_ref_hash !== accountRefHash
    )

    if (existingNaver && accountSwitched) {
      await admin.rpc('sync_reset_connection', { p_conn: existingNaver.id })
      await admin.from('calendar_event_links').delete().eq('connection_id', existingNaver.id)
      await admin.from('calendar_calendars').delete().eq('connection_id', existingNaver.id)
    }

    const deferExportForMirrorGate = Boolean(
      googleActive && !body.mirrorConfirmed && exportPolicy !== 'none'
    )

    const settings: ConnectionSettings = {
      direction,
      conflictStrategy: body.conflictStrategy || 'LATEST_WINS',
      routes:
        existingNaver && !accountSwitched
          ? ((existingNaver.settings as ConnectionSettings | null)?.routes || [])
          : [],
      importPolicy,
      exportPolicy,
      syncRange: importPolicy === 'window' || exportPolicy === 'window' ? 'window' : 'from_now',
      ...(googleActive
        ? {
            mirrorGate: body.mirrorConfirmed
              ? { status: 'confirmed', confirmedAt: new Date().toISOString() }
              : {
                  status: 'pending',
                  trigger: 'google_then_naver',
                  ...(deferExportForMirrorGate ? { deferredExportPolicy: exportPolicy } : {}),
                  updatedAt: new Date().toISOString(),
                },
          }
        : {}),
    }

    const { data: connRow, error: upsertErr } = await admin
      .from('calendar_connections')
      .upsert(
        {
          user_id: user.id,
          provider: 'naver_caldav',
          status: 'active',
          engine_version: 2,
          account_display: maskNaverId(shortId),
          account_ref_hash: accountRefHash,
          settings,
          capabilities: {
            etag_reliable: false,
            conditional_write: true,
            reminders: true,
            supports_multiget: true,
            can_create_calendar: false,
            can_edit_calendar_meta: false,
          },
          consecutive_failures: 0,
          last_error: null,
          next_poll_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        },
        { onConflict: 'user_id,provider' }
      )
      .select('id')
      .single()

    if (upsertErr || !connRow) {
      throw new Error(upsertErr?.message || '연결 생성에 실패했습니다.')
    }

    await saveConnectionSecret(admin, connRow.id, {
      username: shortId,
      password: appPassword,
    })

    const calRows = veventCals.map((c) => {
      const requestedRole = body.syncRoles?.[c.remoteKey]
      let syncRole: SyncRole = requestedRole || (c.remoteKey === defaultWriteKey ? 'write' : c.mirrorSuspect ? 'ignore' : 'ignore')
      if (!c.isWritable && syncRole === 'write') syncRole = 'import'
      if (c.remoteKey === defaultWriteKey && c.isWritable) syncRole = 'write'

      return {
        user_id: user.id,
        connection_id: connRow.id,
        remote_key: c.remoteKey,
        display_name: c.displayName,
        color: c.color ?? '#03C75A',
        is_writable: c.isWritable,
        supports_vevent: true,
        is_primary: c.isPrimary,
        mirror_suspect: c.mirrorSuspect,
        sync_role: syncRole,
        is_default_write: c.remoteKey === defaultWriteKey && c.isWritable,
        full_resync_required: importPolicy !== 'none',
        removed_at: null,
      }
    })

    await admin
      .from('calendar_calendars')
      .upsert(calRows, { onConflict: 'connection_id,remote_key' })

    let jobId: string | null = null
    if (exportPolicy !== 'none' && !deferExportForMirrorGate) {
      const since = sinceIsoForPolicy(exportPolicy)
      const { data: enqId } = await admin.rpc('sync_enqueue_job', {
        p_conn: connRow.id,
        p_kind: 'SEED_PUSH',
        p_force: false,
        p_activity_ids: null,
        p_since: since,
      })
      jobId = (enqId as string | null) ?? null
    } else if (importPolicy !== 'none') {
      const { data: enqId } = await admin.rpc('sync_enqueue_job', {
        p_conn: connRow.id,
        p_kind: 'SEED_PULL',
        p_force: false,
        p_activity_ids: null,
        p_since: sinceIsoForPolicy(importPolicy),
      })
      jobId = (enqId as string | null) ?? null
    }

    if (jobId) {
      const deadlineMs = getJobSoftDeadlineMs()
      after(async () => {
        try {
          await runConnectionSync(connRow.id, 'job', {
            jobId: jobId ?? undefined,
            deadlineMs,
          })
        } catch (err) {
          console.error('[naver POST] initial sync crashed:', err)
        }
      })
    }

    return NextResponse.json({
      ok: true,
      connectionId: connRow.id,
      jobId,
      needsMirrorGate: Boolean(googleActive && !body.mirrorConfirmed),
    })
  } catch (error) {
    console.error('[naver POST] error:', error)
    const msg = error instanceof Error ? error.message : '네이버 연결 저장 중 오류가 발생했습니다.'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}

/** PATCH: 경량 앱 비밀번호 재설정 (기존 매핑/routes/대기 Outbox 보존) */
export async function PATCH(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser()

    if (userErr || !user) {
      return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
    }
    if (!isSyncV2Enabled() || !isNaverCalDavEnabledForUser(user.id)) {
      return NextResponse.json({ error: '네이버 CalDAV 연동이 비활성화되어 있습니다.' }, { status: 403 })
    }

    const body = (await request.json().catch(() => ({}))) as {
      naverId?: string
      appPassword?: string
      confirmAccountSwitch?: boolean
    }
    const rawNaverId = (body.naverId || '').trim()
    const appPassword = (body.appPassword || '').trim()
    if (!appPassword) {
      return NextResponse.json({ error: '새 애플리케이션 비밀번호를 입력해 주세요.' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data: conn } = await admin
      .from('calendar_connections')
      .select('*')
      .eq('user_id', user.id)
      .eq('provider', 'naver_caldav')
      .maybeSingle()

    if (!conn) {
      return NextResponse.json({ error: '기존 네이버 연결을 찾을 수 없습니다.' }, { status: 404 })
    }

    let resolvedNaverId = rawNaverId
    if (!resolvedNaverId) {
      try {
        const existingCreds = await loadOrMigrateConnectionCredentials(
          admin,
          conn as unknown as import('@/lib/sync/types').ConnectionRow
        )
        if (existingCreds.provider === 'naver_caldav') {
          resolvedNaverId = existingCreds.username
        }
      } catch {
        // 기존 비밀 복호화 실패 시 사용자 입력 필요
      }
    }

    if (!resolvedNaverId) {
      return NextResponse.json({ error: '네이버 아이디를 입력해 주세요.' }, { status: 400 })
    }

    const shortId = resolvedNaverId.replace(/@naver\.com$/i, '').toLowerCase()
    const nextRefHash = sha256Hex(shortId)

    const client = new CalDavClient({ username: shortId, password: appPassword })
    let discovery
    try {
      discovery = await discoverNaverCalendars(client, shortId)
    } catch (err) {
      const status = (err as { status?: number })?.status
      if (status === 401) {
        return NextResponse.json(
          { code: 'AUTH_FAILED', error: '아이디 또는 애플리케이션 비밀번호가 올바르지 않습니다.' },
          { status: 401 }
        )
      }
      return NextResponse.json(
        { code: 'NETWORK_ERROR', error: '네이버 서버 검증에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 502 }
      )
    }

    const accountChanged = Boolean(conn.account_ref_hash && conn.account_ref_hash !== nextRefHash)
    if (accountChanged && body.confirmAccountSwitch !== true) {
      return NextResponse.json(
        {
          code: 'ACCOUNT_CHANGED',
          currentAccount: conn.account_display,
          nextAccount: maskNaverId(shortId),
          error: '기존과 다른 네이버 아이디입니다. 계정을 전환하면 기존 매핑과 대기열이 초기화됩니다.',
        },
        { status: 409 }
      )
    }

    if (accountChanged) {
      await admin.rpc('sync_reset_connection', { p_conn: conn.id })
      await admin.from('calendar_event_links').delete().eq('connection_id', conn.id)
      const veventCals = discovery.calendars.filter((c) => c.supportsVevent)
      await admin.from('calendar_calendars').delete().eq('connection_id', conn.id)
      if (veventCals.length > 0) {
        await admin.from('calendar_calendars').insert(
          veventCals.map((c, idx) => ({
            user_id: user.id,
            connection_id: conn.id,
            remote_key: c.remoteKey,
            display_name: c.displayName,
            color: c.color ?? '#03C75A',
            is_writable: c.isWritable,
            supports_vevent: true,
            is_primary: c.isPrimary,
            mirror_suspect: c.mirrorSuspect,
            sync_role: idx === 0 && c.isWritable ? 'write' : 'ignore',
            is_default_write: idx === 0 && c.isWritable,
            full_resync_required: true,
          }))
        )
      }
    }

    await saveConnectionSecret(admin, conn.id, {
      username: shortId,
      password: appPassword,
    })

    await admin
      .from('calendar_connections')
      .update({
        status: 'active',
        account_display: maskNaverId(shortId),
        account_ref_hash: nextRefHash,
        consecutive_failures: 0,
        last_error: null,
      })
      .eq('id', conn.id)

    after(async () => {
      try {
        await runConnectionSync(conn.id, 'refresh')
      } catch (err) {
        console.error('[naver PATCH] resume sync error:', err)
      }
    })

    return NextResponse.json({
      ok: true,
      connectionId: conn.id,
      accountSwitched: accountChanged,
    })
  } catch (error) {
    console.error('[naver PATCH] error:', error)
    return NextResponse.json({ error: '비밀번호 재설정 중 오류가 발생했습니다.' }, { status: 500 })
  }
}

/** DELETE: 네이버 CalDAV 연결 해제 */
export async function DELETE(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser()

    if (userErr || !user) {
      return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as { deleteRemote?: boolean }
    const deleteRemote = body.deleteRemote === true
    const admin = createAdminClient()

    await disconnectV2Connection(admin, user.id, 'naver_caldav', { deleteRemote })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[naver DELETE] error:', error)
    return NextResponse.json({ error: '네이버 연결 해제 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
