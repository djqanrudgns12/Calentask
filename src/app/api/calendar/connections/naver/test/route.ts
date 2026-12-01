import { NextResponse } from 'next/server'
import { createAdminClient, createClient } from '@/lib/supabase/server'
import { CalDavClient } from '@/lib/caldav/client'
import { discoverNaverCalendars } from '@/lib/caldav/discovery'
import { isMissingRelationError, isNaverCalDavEnabledForUser } from '@/lib/sync/flags'
import { maskNaverId, sha256Hex } from '@/lib/sync/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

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

function getClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) {
    const first = fwd.split(',')[0]?.trim()
    if (first) return first
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown'
}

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

    if (!isNaverCalDavEnabledForUser(user.id)) {
      return NextResponse.json(
        { code: 'FEATURE_DISABLED', error: '네이버 CalDAV 연동 기능이 아직 활성화되지 않았습니다.' },
        { status: 403 }
      )
    }

    const admin = createAdminClient()

    // DB 기반 레이트 리밋 (10분당 5회: 사용자 버킷 + IP 해시 버킷)
    const ipHash = sha256Hex(getClientIp(request)).slice(0, 24)
    const buckets = [`naver_test:u:${user.id}`, `naver_test:ip:${ipHash}`]
    for (const bucketKey of buckets) {
      const { data: rlData, error: rlErr } = await admin.rpc('sync_check_rate_limit', {
        p_bucket_key: bucketKey,
        p_window_s: 600,
        p_max_hits: 5,
      })
      if (rlErr) {
        if (!isMissingRelationError(rlErr)) {
          console.warn('[naver/test] rate limit rpc warn:', rlErr.message)
        }
        continue
      }
      const rl = rlData as { allowed?: boolean; retry_after_s?: number } | null
      if (rl && rl.allowed === false) {
        const retryAfterSeconds = Number(rl.retry_after_s || 600)
        return NextResponse.json(
          {
            code: 'RATE_LIMITED',
            retryAfterSeconds,
            error: `시도 횟수가 많습니다. ${retryAfterSeconds}초 후 다시 시도해 주세요.`,
          },
          { status: 429 }
        )
      }
    }

    const body = (await request.json().catch(() => ({}))) as {
      naverId?: string
      appPassword?: string
    }
    const naverId = (body.naverId || '').trim()
    const appPassword = (body.appPassword || '').trim()

    if (!naverId || !appPassword) {
      return NextResponse.json(
        { code: 'INVALID_INPUT', error: '네이버 아이디와 애플리케이션 비밀번호를 모두 입력해 주세요.' },
        { status: 400 }
      )
    }

    const client = new CalDavClient({ username: naverId, password: appPassword })
    let discovery
    try {
      discovery = await discoverNaverCalendars(client, naverId)
    } catch (err) {
      const status = (err as { status?: number })?.status
      const msg = err instanceof Error ? err.message : ''
      if (status === 401) {
        return NextResponse.json(
          {
            code: 'AUTH_FAILED',
            error: '아이디 또는 애플리케이션 비밀번호가 올바르지 않습니다. 네이버 2단계 인증 후 앱 비밀번호를 발급해 주세요.',
          },
          { status: 401 }
        )
      }
      if (status === 403) {
        return NextResponse.json(
          { code: 'FORBIDDEN', error: '네이버 캘린더 CalDAV 사용 권한이 차단되었습니다 (403).' },
          { status: 403 }
        )
      }
      if (status === 429) {
        return NextResponse.json(
          { code: 'NAVER_RATE_LIMITED', error: '네이버 서버가 일시적으로 요청을 제한했습니다. 잠시 후 다시 시도해 주세요.' },
          { status: 429 }
        )
      }
      if (msg.includes('시간이 초과') || msg.includes('Timeout') || msg.includes('AbortError')) {
        return NextResponse.json(
          { code: 'TIMEOUT', error: '네이버 서버 응답이 지연되고 있습니다 (시간 초과). 잠시 후 다시 시도해 주세요.' },
          { status: 504 }
        )
      }
      if (status && status >= 500) {
        return NextResponse.json(
          { code: 'SERVER_ERROR', error: `네이버 서버 일시 오류입니다 (HTTP ${status}).` },
          { status: 502 }
        )
      }
      return NextResponse.json(
        { code: 'NETWORK_ERROR', error: '네이버 서버에 연결하지 못했습니다. 네트워크 상태를 확인해 주세요.' },
        { status: 502 }
      )
    }

    const veventCalendars = discovery.calendars.filter((c) => c.supportsVevent)
    if (veventCalendars.length === 0) {
      return NextResponse.json(
        {
          code: 'EMPTY_VEVENT',
          error: '동기화할 수 있는 네이버 일정(VEVENT) 캘린더를 찾지 못했습니다. 네이버 캘린더에서 기본 내 일정을 확인해 주세요.',
        },
        { status: 422 }
      )
    }

    const todayIso = todayKstMidnightIso()
    const [upcomingRes, allRes] = await Promise.all([
      admin
        .from('activities')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .is('parent_activity_id', null)
        .is('deleted_at', null)
        .gte('end_time', todayIso),
      admin
        .from('activities')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .is('parent_activity_id', null)
        .is('deleted_at', null),
    ])

    return NextResponse.json({
      ok: true,
      maskedAccount: maskNaverId(naverId),
      calendars: veventCalendars.map((c) => ({
        remoteKey: c.remoteKey,
        displayName: c.displayName,
        color: c.color ?? '#03C75A',
        isWritable: c.isWritable,
        isPrimary: c.isPrimary,
        mirrorSuspect: c.mirrorSuspect,
      })),
      localPreview: {
        fromNowCount: upcomingRes.count ?? 0,
        allCount: allRes.count ?? 0,
      },
    })
  } catch (error) {
    console.error('[naver/test] error:', error)
    return NextResponse.json(
      { code: 'SERVER_ERROR', error: '연결 테스트 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
