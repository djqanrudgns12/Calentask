import { NextResponse, after } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import {
  startOrResumeJob,
  runExportJob,
  cancelJob,
  getLatestJob,
  type JobMode,
} from '@/lib/google/exportJob'
import { getJobSoftDeadlineMs, isMissingRelationError, isSyncV2Enabled } from '@/lib/sync/flags'
import { todayKstMidnightIso, type ConnectionSettings } from '@/lib/sync/types'
import { runConnectionSync } from '@/lib/sync/worker'

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Internal Server Error'
  return NextResponse.json({ error: message }, { status: 500 })
}

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const action = typeof body.action === 'string' ? body.action : 'start'
    const connectionId = typeof body.connectionId === 'string' ? body.connectionId : null
    const admin = createAdminClient()

    // ── Sync v2 연결별 잡 제어 ──
    if (isSyncV2Enabled() && connectionId) {
      const { data: conn, error: connErr } = await admin
        .from('calendar_connections')
        .select('id, user_id, provider, engine_version, status, settings')
        .eq('id', connectionId)
        .eq('user_id', user.id)
        .maybeSingle()

      if (connErr && isMissingRelationError(connErr)) {
        // v2 스키마 미적용 시 v1 경로 폴백
      } else {
        if (!conn) {
          return NextResponse.json({ error: '동기화 연결을 찾을 수 없습니다.' }, { status: 404 })
        }

        if (action === 'cancel') {
          const targetJobId = typeof body.jobId === 'string' ? body.jobId : null
          let cancelQuery = admin
            .from('calendar_sync_jobs')
            .update({ status: 'CANCELLED', finished_at: new Date().toISOString() })
            .eq('connection_id', connectionId)
            .eq('user_id', user.id)
            .in('status', ['RUNNING', 'PAUSED'])
          if (targetJobId) cancelQuery = cancelQuery.eq('id', targetJobId)
          await cancelQuery

          if (targetJobId) {
            await admin
              .from('calendar_sync_outbox')
              .update({ status: 'CANCELLED', locked_by: null, locked_at: null })
              .eq('connection_id', connectionId)
              .eq('job_id', targetJobId)
              .eq('status', 'PENDING')
          }
          return NextResponse.json({ ok: true })
        }

        const requestedMode = typeof body.mode === 'string' ? body.mode : typeof body.kind === 'string' ? body.kind : 'FULL'
        const v2Kind =
          requestedMode === 'RETRY' || requestedMode === 'EXPORT_RETRY'
            ? 'RETRY'
            : requestedMode === 'FORCE' || requestedMode === 'EXPORT_FORCE'
              ? 'FORCE'
              : requestedMode === 'SEED_PULL'
                ? 'SEED_PULL'
                : requestedMode === 'SEED_PUSH'
                  ? 'SEED_PUSH'
                  : requestedMode === 'ROUTE_MIGRATE'
                    ? 'ROUTE_MIGRATE'
                    : 'FULL'

        const connSettings = (conn.settings as ConnectionSettings | null) || {}
        const direction = connSettings.direction || 'TWO_WAY'
        if (
          direction === 'IMPORT_ONLY' &&
          ['FULL', 'FORCE', 'SEED_PUSH', 'ROUTE_MIGRATE', 'RETRY'].includes(v2Kind)
        ) {
          return NextResponse.json(
            {
              error:
                '현재 동기화 방향이 "가져오기 전용(IMPORT_ONLY)"이라 내보내기 잡을 실행할 수 없습니다.',
            },
            { status: 400 }
          )
        }
        if (
          connSettings.mirrorGate?.status === 'pending' &&
          ['FULL', 'FORCE', 'SEED_PUSH', 'ROUTE_MIGRATE'].includes(v2Kind)
        ) {
          return NextResponse.json(
            {
              error:
                '네이버 중복 방지 확인이 완료된 뒤 일정을 내보낼 수 있습니다.',
            },
            { status: 400 }
          )
        }

        const activityIds = Array.isArray(body.activityIds)
          ? body.activityIds.filter((x): x is string => typeof x === 'string')
          : null

        if (v2Kind === 'RETRY' && (!activityIds || activityIds.length === 0)) {
          return NextResponse.json({ error: '재시도할 항목이 없습니다.' }, { status: 400 })
        }

        const { data: existingActive } = await admin
          .from('calendar_sync_jobs')
          .select('*')
          .eq('connection_id', connectionId)
          .in('status', ['RUNNING', 'PAUSED'])
          .maybeSingle()

        let jobRow = existingActive
        let started = false

        if (existingActive) {
          if (existingActive.status === 'PAUSED') {
            // 크론↔클라이언트 동시 재개 경합 직렬화: status='PAUSED'일 때만 RUNNING 전이 (BUG-07)
            const { data: resumed } = await admin
              .from('calendar_sync_jobs')
              .update({ status: 'RUNNING', heartbeat_at: new Date().toISOString() })
              .eq('id', existingActive.id)
              .eq('status', 'PAUSED')
              .select('*')
              .maybeSingle()
            if (resumed) {
              jobRow = resumed
              started = true
            } else {
              const { data: latest } = await admin
                .from('calendar_sync_jobs')
                .select('*')
                .eq('id', existingActive.id)
                .maybeSingle()
              jobRow = latest || existingActive
              started = false
            }
          } else {
            const staleMs = Date.now() - Date.parse(existingActive.heartbeat_at)
            started = staleMs > 120_000
          }
        } else {
          const rangeMode = body.rangeMode === 'from_now' ? 'from_now' : null
          const pSince =
            typeof body.since === 'string'
              ? body.since
              : rangeMode === 'from_now'
                ? todayKstMidnightIso()
                : null

          const { data: newJobId, error: enqErr } = await admin.rpc('sync_enqueue_job', {
            p_conn: connectionId,
            p_kind: v2Kind,
            p_force: v2Kind === 'FORCE' || v2Kind === 'ROUTE_MIGRATE',
            p_activity_ids: activityIds,
            p_since: pSince,
          })
          if (enqErr || !newJobId) {
            throw new Error(enqErr?.message || '동기화 잡 생성에 실패했습니다.')
          }

          const { data: loadedJob } = await admin
            .from('calendar_sync_jobs')
            .select('*')
            .eq('id', newJobId)
            .single()
          jobRow = loadedJob
          started = jobRow?.status === 'RUNNING'
        }

        if (started && jobRow) {
          const deadlineMs = getJobSoftDeadlineMs()
          after(async () => {
            try {
              await runConnectionSync(connectionId, 'job', {
                jobId: jobRow.id,
                deadlineMs,
              })
            } catch (err) {
              console.error('[sync/job v2] runner crashed:', err)
            }
          })
        }

        // calendar_sync_jobs에는 provider 열이 없어, 그대로 주면 진행 창이 첫 화면을 기본값(Google)으로 그린다
        return NextResponse.json({
          ok: true,
          job: jobRow ? { ...jobRow, provider: conn.provider } : jobRow,
          started,
        })
      }
    }

    // ── Legacy v1 경로 ──
    if (action === 'cancel') {
      if (typeof body.jobId !== 'string' || !body.jobId) {
        return NextResponse.json({ error: 'jobId가 필요합니다.' }, { status: 400 })
      }
      await cancelJob(user.id, body.jobId)
      return NextResponse.json({ ok: true })
    }

    const mode: JobMode =
      body.mode === 'RETRY' ? 'RETRY' : body.mode === 'FORCE' ? 'FORCE' : 'FULL'
    const activityIds: string[] = Array.isArray(body.activityIds)
      ? body.activityIds.filter((x): x is string => typeof x === 'string')
      : []

    if (mode === 'RETRY' && activityIds.length === 0) {
      return NextResponse.json({ error: '재시도할 항목이 없습니다.' }, { status: 400 })
    }

    const { job, started } = await startOrResumeJob(user.id, {
      mode,
      activityIds,
      restart: body.restart === true,
    })

    if (started) {
      after(async () => {
        try {
          await runExportJob(job.id, user.id)
        } catch (err) {
          console.error('[sync/job] runner crashed:', err)
        }
      })
    }

    return NextResponse.json({ job, started })
  } catch (error) {
    console.error('[sync/job] POST error:', error)
    return errorResponse(error)
  }
}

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

    const admin = createAdminClient()

    if (isSyncV2Enabled()) {
      const { data: v2Jobs, error: v2Err } = await admin
        .from('calendar_sync_jobs')
        .select('*, calendar_connections(provider, account_display)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20)

      if (!v2Err && v2Jobs) {
        // 연결별 최신 잡 1건씩 정리
        const byConn = new Map<string, (typeof v2Jobs)[number]>()
        for (const row of v2Jobs) {
          if (!byConn.has(row.connection_id)) {
            byConn.set(row.connection_id, row)
          }
        }
        const jobs = Array.from(byConn.values())
        const v1Fallback = jobs.length === 0 ? await getLatestJob(admin, user.id) : null
        return NextResponse.json({
          jobs,
          job: jobs[0] || v1Fallback,
        })
      }

      if (v2Err && !isMissingRelationError(v2Err)) {
        console.warn('[sync/job GET] v2 query warn:', v2Err.message)
      }
    }

    const job = await getLatestJob(admin, user.id)
    return NextResponse.json({ job, jobs: [] })
  } catch (error) {
    console.error('[sync/job] GET error:', error)
    return errorResponse(error)
  }
}
