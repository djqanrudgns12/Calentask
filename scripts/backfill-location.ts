#!/usr/bin/env tsx
/**
 * Phase 3 일회성 무손실 location(장소) 백필 스크립트.
 *
 * 동작:
 *  - 기본 모드는 --dry-run (DB 쓰기 없음). --apply 를 명시해야만 실제 반영한다.
 *  - Naver 링크: raw_payload 를 ical.js(ICAL.parse)로 파싱해 마스터 VEVENT 의 LOCATION 추출.
 *  - Google 링크: status = 'active' 연결만 대상으로 Google Calendar API events.list 조회
 *    (needs_reauth / paused 계정은 안전하게 스킵).
 *  - 대상 링크의 activities.location(비어 있을 때만), base_snapshot.master.location,
 *    재계산된 base_hash 를 동시에 정렬해 백필 직후 대규모 불필요 재푸시/충돌을 막는다.
 *
 * 실행 예시:
 *   ~/Desktop/Architecture/calentask/secretctl exec ... -- npx tsx scripts/backfill-location.ts --dry-run
 *   ... -- npx tsx scripts/backfill-location.ts --apply
 */

import ICAL from 'ical.js'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { google } from 'googleapis'
import { decryptSecretJson, type EncryptedSecretRecord } from '../src/lib/sync/secretsCore'
import { hashProjection, normalizeLocation, type ProjectedSeries } from '../src/lib/sync/projection'

interface CliOptions {
  apply: boolean
  help: boolean
  limitConn?: string
}

function parseArgs(argv: string[]): CliOptions {
  let apply = false
  let help = false
  let limitConn: string | undefined

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') help = true
    else if (arg === '--apply') apply = true
    else if (arg === '--dry-run') apply = false
    else if (arg === '--connection-id' && argv[i + 1]) limitConn = argv[++i]
    else throw new Error(`알 수 없는 옵션입니다: ${arg}`)
  }

  return { apply, help, limitConn }
}

function extractMasterLocationFromIcs(rawPayload: string | null | undefined): string {
  if (!rawPayload || !rawPayload.includes('BEGIN:VEVENT')) return ''
  try {
    const jcal = ICAL.parse(rawPayload)
    const comp = new ICAL.Component(jcal)
    const vevents = comp.getAllSubcomponents('vevent')
    const master =
      vevents.find((v) => !v.hasProperty('recurrence-id')) ?? vevents[0] ?? null
    if (!master) return ''
    const rawLoc = master.getFirstPropertyValue('location')
    return typeof rawLoc === 'string' ? normalizeLocation(rawLoc) : ''
  } catch {
    return ''
  }
}

async function applyLocationBackfill(params: {
  admin: SupabaseClient
  apply: boolean
  linkId: string
  activityId: string
  userId: string
  remoteLocation: string
  currentActivityLocation: string | null
  baseSnapshot: ProjectedSeries | null
  currentBaseHash: string | null
}): Promise<'updated' | 'dry_run' | 'unchanged'> {
  const {
    admin,
    apply,
    linkId,
    activityId,
    userId,
    remoteLocation,
    currentActivityLocation,
    baseSnapshot,
    currentBaseHash,
  } = params

  const normLoc = normalizeLocation(remoteLocation)
  if (!normLoc) return 'unchanged'

  const existingLocalLoc = normalizeLocation(currentActivityLocation)
  const needsActivityPatch = !existingLocalLoc
  const prevBaseLoc = normalizeLocation(baseSnapshot?.master?.location)

  let nextSnapshot = baseSnapshot
  let nextHash = currentBaseHash

  if (baseSnapshot?.master && prevBaseLoc !== normLoc) {
    nextSnapshot = {
      ...baseSnapshot,
      master: {
        ...baseSnapshot.master,
        location: normLoc,
      },
    }
    nextHash = hashProjection(nextSnapshot)
  }

  const needsLinkPatch = Boolean(
    nextSnapshot &&
      (prevBaseLoc !== normLoc || (nextHash && nextHash !== currentBaseHash))
  )

  if (!needsActivityPatch && !needsLinkPatch) {
    return 'unchanged'
  }

  if (!apply) return 'dry_run'

  if (needsActivityPatch) {
    const { error: actErr } = await admin
      .from('activities')
      .update({ location: normLoc })
      .eq('id', activityId)
      .eq('user_id', userId)
      .is('location', null)
    if (actErr) {
      throw new Error(`activities(${activityId}) location 갱신 실패: ${actErr.message}`)
    }
  }

  if (needsLinkPatch && nextSnapshot) {
    const { error: linkErr } = await admin
      .from('calendar_event_links')
      .update({
        base_snapshot: nextSnapshot,
        base_hash: nextHash,
      })
      .eq('id', linkId)
    if (linkErr) {
      throw new Error(`link(${linkId}) base_snapshot 갱신 실패: ${linkErr.message}`)
    }
  }

  return 'updated'
}

async function fetchGoogleCalendarLocations(params: {
  refreshToken: string
  calendarId: string
}): Promise<Map<string, string>> {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID 또는 GOOGLE_CLIENT_SECRET 환경변수가 없습니다.')
  }

  const auth = new google.auth.OAuth2(clientId, clientSecret)
  auth.setCredentials({ refresh_token: params.refreshToken })
  const calApi = google.calendar({ version: 'v3', auth })

  const locMap = new Map<string, string>()
  let pageToken: string | undefined

  do {
    const res = await calApi.events.list({
      calendarId: params.calendarId,
      singleEvents: false,
      showDeleted: false,
      maxResults: 2500,
      pageToken,
    })

    for (const ev of res.data.items || []) {
      if (ev.id && typeof ev.location === 'string' && ev.location.trim()) {
        locMap.set(ev.id, normalizeLocation(ev.location))
      }
    }
    pageToken = res.data.nextPageToken ?? undefined
  } while (pageToken)

  return locMap
}

async function run() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    console.log(
      [
        '사용법: npx tsx scripts/backfill-location.ts [--dry-run | --apply] [--connection-id <uuid>]',
        '',
        '  --dry-run          (기본값) DB를 수정하지 않고 백필 예정 건수만 점검합니다.',
        '  --apply            실제 activities.location 및 base_snapshot/base_hash 를 백필합니다.',
        '  --connection-id    특정 calendar_connections.id 만 대상으로 실행합니다.',
      ].join('\n')
    )
    return
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL 및 SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다.')
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Phase 3 location 컬럼 존재 여부 사전 점검
  const { error: probeErr } = await admin.from('activities').select('location').limit(1)
  if (probeErr) {
    throw new Error(
      `activities.location 컬럼 조회 실패 (20261205000000 마이그레이션 적용 필요): ${probeErr.message}`
    )
  }

  let connQuery = admin
    .from('calendar_connections')
    .select('id, user_id, provider, status, engine_version')
    .eq('engine_version', 2)
    .order('created_at', { ascending: true })

  if (opts.limitConn) {
    connQuery = connQuery.eq('id', opts.limitConn)
  }

  const { data: connections, error: connErr } = await connQuery
  if (connErr) throw new Error(`연결 목록 조회 실패: ${connErr.message}`)

  const stats = {
    mode: opts.apply ? 'apply' : 'dry-run',
    connectionsScanned: 0,
    connectionsSkippedStatus: 0,
    naverLinksScanned: 0,
    naverUpdatedOrPlanned: 0,
    googleLinksScanned: 0,
    googleUpdatedOrPlanned: 0,
    unchanged: 0,
    errors: 0,
  }

  for (const conn of connections || []) {
    stats.connectionsScanned++

    if (conn.provider === 'naver_caldav') {
      const links: Array<{
        id: string
        activity_id: string
        base_snapshot: unknown
        base_hash: string | null
        raw_payload: string | null
      }> = []
      const pageSize = 1000
      let linkFetchFailed = false
      for (let offset = 0; ; offset += pageSize) {
        const { data: page, error: linkErr } = await admin
          .from('calendar_event_links')
          .select('id, activity_id, base_snapshot, base_hash, raw_payload')
          .eq('connection_id', conn.id)
          .neq('sync_state', 'detached')
          .neq('sync_state', 'remote_deleted')
          .not('raw_payload', 'is', null)
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1)

        if (linkErr) {
          linkFetchFailed = true
          stats.errors++
          console.warn(`[Naver conn=${conn.id}] 링크 조회 실패: ${linkErr.message}`)
          break
        }
        if (!page || page.length === 0) break
        links.push(...page)
        if (page.length < pageSize) break
      }

      if (linkFetchFailed) {
        continue
      }

      const actIds = [...new Set(links.map((l) => l.activity_id))]
      const actLocMap = new Map<string, string | null>()
      for (let i = 0; i < actIds.length; i += 200) {
        const chunkIds = actIds.slice(i, i + 200)
        const { data: acts } = await admin
          .from('activities')
          .select('id, location')
          .in('id', chunkIds)
        for (const a of acts || []) {
          actLocMap.set(a.id, (a as { id: string; location: string | null }).location ?? null)
        }
      }

      for (const link of links || []) {
        stats.naverLinksScanned++
        const parsedLoc = extractMasterLocationFromIcs(link.raw_payload)
        if (!parsedLoc) {
          stats.unchanged++
          continue
        }
        try {
          const outcome = await applyLocationBackfill({
            admin,
            apply: opts.apply,
            linkId: link.id,
            activityId: link.activity_id,
            userId: conn.user_id,
            remoteLocation: parsedLoc,
            currentActivityLocation: actLocMap.get(link.activity_id) ?? null,
            baseSnapshot: (link.base_snapshot as ProjectedSeries | null) ?? null,
            currentBaseHash: link.base_hash ?? null,
          })
          if (outcome === 'updated' || outcome === 'dry_run') stats.naverUpdatedOrPlanned++
          else stats.unchanged++
        } catch (err) {
          stats.errors++
          console.warn(
            `[Naver link=${link.id}] 오류:`,
            err instanceof Error ? err.message : String(err)
          )
        }
      }
      continue
    }

    if (conn.provider === 'google') {
      if (conn.status !== 'active') {
        stats.connectionsSkippedStatus++
        continue
      }

      const { data: secretRow } = await admin
        .from('calendar_connection_secrets')
        .select('key_version, iv_b64, tag_b64, ciphertext_b64')
        .eq('connection_id', conn.id)
        .maybeSingle()

      let refreshToken: string | null = null
      if (secretRow) {
        try {
          const parsed = decryptSecretJson<{ refresh_token: string }>(
            conn.id,
            secretRow as EncryptedSecretRecord
          )
          refreshToken = parsed.refresh_token
        } catch {
          refreshToken = null
        }
      }
      if (!refreshToken) {
        const { data: uRow } = await admin
          .from('users')
          .select('google_refresh_token')
          .eq('id', conn.user_id)
          .maybeSingle()
        refreshToken = (uRow as { google_refresh_token?: string | null } | null)?.google_refresh_token ?? null
      }

      if (!refreshToken) {
        stats.connectionsSkippedStatus++
        continue
      }

      const links: Array<{
        id: string
        activity_id: string
        remote_calendar_key: string | null
        remote_event_id: string | null
        base_snapshot: unknown
        base_hash: string | null
      }> = []
      const pageSize = 1000
      let linkFetchFailed = false
      for (let offset = 0; ; offset += pageSize) {
        const { data: page, error: linkErr } = await admin
          .from('calendar_event_links')
          .select('id, activity_id, remote_calendar_key, remote_event_id, base_snapshot, base_hash')
          .eq('connection_id', conn.id)
          .neq('sync_state', 'detached')
          .neq('sync_state', 'remote_deleted')
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1)

        if (linkErr) {
          linkFetchFailed = true
          stats.errors++
          console.warn(`[Google conn=${conn.id}] 링크 조회 실패: ${linkErr.message}`)
          break
        }
        if (!page || page.length === 0) break
        links.push(...page)
        if (page.length < pageSize) break
      }

      if (linkFetchFailed) {
        continue
      }

      const calendarKeys = [
        ...new Set(
          links
            .map((l) => l.remote_calendar_key)
            .filter((k): k is string => Boolean(k))
        ),
      ]
      const remoteLocByCal = new Map<string, Map<string, string>>()

      for (const calKey of calendarKeys) {
        try {
          const map = await fetchGoogleCalendarLocations({ refreshToken, calendarId: calKey })
          remoteLocByCal.set(calKey, map)
        } catch (err) {
          stats.errors++
          console.warn(
            `[Google conn=${conn.id} cal=${calKey}] events.list 실패:`,
            err instanceof Error ? err.message : String(err)
          )
        }
      }

      const actIds = [...new Set((links || []).map((l) => l.activity_id))]
      const actLocMap = new Map<string, string | null>()
      for (let i = 0; i < actIds.length; i += 200) {
        const chunkIds = actIds.slice(i, i + 200)
        const { data: acts } = await admin
          .from('activities')
          .select('id, location')
          .in('id', chunkIds)
        for (const a of acts || []) {
          actLocMap.set(a.id, (a as { id: string; location: string | null }).location ?? null)
        }
      }

      for (const link of links || []) {
        stats.googleLinksScanned++
        if (!link.remote_calendar_key || !link.remote_event_id) {
          stats.unchanged++
          continue
        }
        const calLocs = remoteLocByCal.get(link.remote_calendar_key)
        const remoteLoc = calLocs?.get(link.remote_event_id) || ''
        if (!remoteLoc) {
          stats.unchanged++
          continue
        }
        try {
          const outcome = await applyLocationBackfill({
            admin,
            apply: opts.apply,
            linkId: link.id,
            activityId: link.activity_id,
            userId: conn.user_id,
            remoteLocation: remoteLoc,
            currentActivityLocation: actLocMap.get(link.activity_id) ?? null,
            baseSnapshot: (link.base_snapshot as ProjectedSeries | null) ?? null,
            currentBaseHash: link.base_hash ?? null,
          })
          if (outcome === 'updated' || outcome === 'dry_run') stats.googleUpdatedOrPlanned++
          else stats.unchanged++
        } catch (err) {
          stats.errors++
          console.warn(
            `[Google link=${link.id}] 오류:`,
            err instanceof Error ? err.message : String(err)
          )
        }
      }
    }
  }

  console.log('\n=== LOCATION BACKFILL SUMMARY (비밀·원문 비출력) ===')
  console.log(JSON.stringify(stats, null, 2))
}

run().catch((err) => {
  console.error('location 백필 실행 오류:', err instanceof Error ? err.message : String(err))
  process.exitCode = 1
})
