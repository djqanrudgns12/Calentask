#!/usr/bin/env node
/**
 * 네이버 캘린더 CalDAV(https://caldav.calendar.naver.com) 안전 실측 PoC 스크립트.
 *
 * 안전 원칙:
 *  1. 기본 모드는 100% 읽기 전용(--read-only)이며, 어떤 일정도 생성·수정·삭제하지 않습니다.
 *  2. --write 모드는 고유 테스트 UID(calentask-poc-<uuid>) 1건만 생성·수정하고 finally에서 무조건 DELETE 원복합니다.
 *  3. 기존 사용자 일정의 제목/메모/ICS 원문은 절대 조회·출력하지 않습니다(getetag만 요청).
 *  4. 네이버 ID와 애플리케이션 비밀번호는 터미널 숨김 입력으로 받아 메모리에서만 쓰며, 출력 요약에서는 마스킹합니다.
 */

import { randomUUID } from 'node:crypto'
import readline from 'node:readline'

const BASE_ORIGIN = 'https://caldav.calendar.naver.com'
const USER_AGENT = 'Calentask-CalDAV-PoC/1.0'
const REQUEST_TIMEOUT_MS = 15_000

const HELP_TEXT = `
사용법:
  node scripts/poc-naver-caldav.mjs [--read-only | --write | --extended] [--probe-alarm] [--probe-parallel] [--probe-color] [--probe-color-reset] [--help]

옵션:
  --read-only          (기본값) 100% 읽기 전용 프로브만 실행합니다.
                       principal, calendar-home-set, 멀티 캘린더, CTag/sync-token,
                       7일 이내 calendar-query(ETag 개수만)를 점검합니다.
  --write              읽기 프로브 + 고유 테스트 일정 1건(calentask-poc-<uuid>) 왕복 검증 후
                       finally 블록에서 무조건 DELETE로 원복합니다.
  --extended           --write + P3-0 확장 프로브(P-1~P-8) 후 원복합니다.
  --probe-alarm        시간(-PT10M)·종일(-PT15H)·VALUE=DATE-TIME VALARM PUT→GET 변형 여부를 검증 후 원복합니다.
  --probe-parallel     동일 컬렉션 다른 UID .ics 3건 동시 PUT 시 429/500 여부를 검증 후 모두 삭제합니다.
  --probe-color        X-NAVER-CATEGORY-COLOR:1..10 PUT→GET 보존 여부를 검증 후 원복합니다.
  --probe-color-reset  (Google API) GOOGLE_TEST_ACCESS_TOKEN 환경변수로 colorId null/"" 초기화 수용 여부를 검증 후 삭제합니다.
  -h, --help           이 도움말을 표시하고 종료합니다.

인증 입력:
  실행 시 터미널에서 네이버 ID와 애플리케이션 비밀번호(2단계 인증용)를 직접 입력받습니다.
  (선택) 환경변수 NAVER_ID, NAVER_APP_PASSWORD가 설정돼 있으면 프롬프트 없이 사용합니다.

안전 보장:
  - 기존 일정의 제목·메모·ICS 내용은 요청하거나 출력하지 않습니다.
  - 비밀번호는 화면·출력 JSON에 절대 남지 않으며, 네이버 ID는 <NAVER_ID>로 마스킹됩니다.
`.trim()

function parseCliArgs(argv) {
  let mode = 'read-only'
  let sawReadOnly = false
  let sawWrite = false
  const probes = {
    alarm: false,
    parallel: false,
    color: false,
    colorReset: false,
  }

  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') {
      return { help: true, mode, probes, hasProbes: false }
    }
    if (arg === '--read-only') {
      sawReadOnly = true
      mode = 'read-only'
    } else if (arg === '--write') {
      sawWrite = true
      mode = 'write'
    } else if (arg === '--extended') {
      sawWrite = true
      mode = 'extended'
    } else if (arg === '--probe-alarm') {
      probes.alarm = true
    } else if (arg === '--probe-parallel') {
      probes.parallel = true
    } else if (arg === '--probe-color') {
      probes.color = true
    } else if (arg === '--probe-color-reset') {
      probes.colorReset = true
    } else {
      throw new Error(`알 수 없는 옵션입니다: ${arg}`)
    }
  }

  const hasNaverWriteProbe = probes.alarm || probes.parallel || probes.color
  if (sawReadOnly && (sawWrite || hasNaverWriteProbe)) {
    throw new Error('--read-only 와 쓰기 프로브(--write/--extended/--probe-*)는 동시에 지정할 수 없습니다.')
  }

  return {
    help: false,
    mode,
    probes,
    hasProbes: hasNaverWriteProbe || probes.colorReset,
  }
}

function promptLine(question) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
    rl.on('error', reject)
  })
}

function promptHidden(question) {
  if (!process.stdin.isTTY) {
    return promptLine(question)
  }

  return new Promise((resolve, reject) => {
    process.stdout.write(question)
    const stdin = process.stdin
    const prevRaw = stdin.isRaw
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    let value = ''

    const cleanup = () => {
      stdin.removeListener('data', onData)
      try {
        stdin.setRawMode(Boolean(prevRaw))
      } catch {
        // 무시
      }
      stdin.pause()
    }

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup()
          process.stdout.write('\n')
          reject(new Error('사용자가 입력을 취소했습니다(Ctrl+C).'))
          return
        }
        if (ch === '\r' || ch === '\n') {
          cleanup()
          process.stdout.write('\n')
          resolve(value.trim())
          return
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) value = value.slice(0, -1)
          continue
        }
        // 제어 문자 제외(붙여넣기 다중 문자 청크 허용)
        if (ch >= ' ') {
          value += ch
        }
      }
    }

    stdin.on('data', onData)
  })
}

function normalizeNaverId(rawInput) {
  const trimmed = rawInput.trim()
  if (!trimmed) throw new Error('네이버 ID가 비어 있습니다.')
  const atIndex = trimmed.indexOf('@')
  if (atIndex > 0) {
    const shortId = trimmed.slice(0, atIndex)
    return { shortId, fullEmail: trimmed }
  }
  return { shortId: trimmed, fullEmail: `${trimmed}@naver.com` }
}

function createMasker(shortId, fullEmail, secret) {
  const targets = [
    fullEmail,
    encodeURIComponent(fullEmail),
    shortId,
    encodeURIComponent(shortId),
  ].filter((t) => typeof t === 'string' && t.length >= 2)

  return function maskText(input) {
    if (input === null || input === undefined) return input
    let out = String(input)
    if (secret) {
      out = out.split(secret).join('<SECRET>')
    }
    for (const token of targets) {
      out = out.split(token).join('<NAVER_ID>')
    }
    return out
  }
}

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
}

function matchTagBlocks(xml, localName) {
  const re = new RegExp(
    `<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?${localName}>`,
    'gi'
  )
  const blocks = []
  let m
  while ((m = re.exec(xml)) !== null) {
    blocks.push(m[1])
  }
  return blocks
}

function firstTagText(xml, localName) {
  const blocks = matchTagBlocks(xml, localName)
  if (blocks.length === 0) return null
  return decodeXmlEntities(blocks[0].replace(/<[^>]+>/g, '').trim())
}

function hasSelfOrOpenTag(xml, localName) {
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${localName}\\b[^>]*(?:\\/>|>)`, 'i')
  return re.test(xml)
}

function parseHttpStatusLine(statusText) {
  const m = String(statusText || '').match(/\b(\d{3})\b/)
  return m ? Number.parseInt(m[1], 10) : 0
}

/**
 * WebDAV Multi-Status(207) XML을 네임스페이스 접두사 무관하게 파싱한다.
 * 반드시 status 200인 <propstat> 내 속성만 유효 값으로 채택한다.
 */
function parseMultistatus(xml, baseUrl) {
  const responses = []
  for (const respBody of matchTagBlocks(xml, 'response')) {
    const rawHref = firstTagText(respBody, 'href')
    let resolvedHref = null
    if (rawHref) {
      try {
        resolvedHref = new URL(rawHref, baseUrl).toString()
      } catch {
        resolvedHref = rawHref
      }
    }

    const okPropBodies = []
    for (const psBody of matchTagBlocks(respBody, 'propstat')) {
      const code = parseHttpStatusLine(firstTagText(psBody, 'status'))
      if (code === 200) {
        okPropBodies.push(...matchTagBlocks(psBody, 'prop'))
      }
    }

    const combinedOkProps = okPropBodies.join('\n')
    const principalBlock = matchTagBlocks(combinedOkProps, 'current-user-principal')[0] || ''
    const homeSetBlock = matchTagBlocks(combinedOkProps, 'calendar-home-set')[0] || ''
    const resourceTypeBlock = matchTagBlocks(combinedOkProps, 'resourcetype')[0] || ''
    const supportedCompBlock = matchTagBlocks(combinedOkProps, 'supported-calendar-component-set')[0] || ''
    const privilegeBlock = matchTagBlocks(combinedOkProps, 'current-user-privilege-set')[0] || ''

    const principalHrefRaw = principalBlock ? firstTagText(principalBlock, 'href') : null
    const homeSetHrefRaw = homeSetBlock ? firstTagText(homeSetBlock, 'href') : null

    const resolveHref = (raw) => {
      if (!raw) return null
      try {
        return new URL(raw, baseUrl).toString()
      } catch {
        return raw
      }
    }

    const supportsVevent = /\bname\s*=\s*["']VEVENT["']/i.test(supportedCompBlock)
    const isCalendar = hasSelfOrOpenTag(resourceTypeBlock, 'calendar')
    const isCollection = hasSelfOrOpenTag(resourceTypeBlock, 'collection')
    const hasPrivilegeSet = privilegeBlock.length > 0
    const canWrite =
      hasSelfOrOpenTag(privilegeBlock, 'write') ||
      hasSelfOrOpenTag(privilegeBlock, 'write-content') ||
      hasSelfOrOpenTag(privilegeBlock, 'bind') ||
      hasSelfOrOpenTag(privilegeBlock, 'all')

    const ctag = firstTagText(combinedOkProps, 'getctag')
    const syncToken = firstTagText(combinedOkProps, 'sync-token')
    const etag = firstTagText(combinedOkProps, 'getetag')
    const respStatus = parseHttpStatusLine(firstTagText(respBody, 'status'))

    responses.push({
      href: resolvedHref,
      status: respStatus,
      principalHref: resolveHref(principalHrefRaw),
      homeSetHref: resolveHref(homeSetHrefRaw),
      isCalendar,
      isCollection,
      supportsVevent,
      hasPrivilegeSet,
      canWrite,
      ctag: ctag || null,
      syncToken: syncToken || null,
      etag: etag || null,
    })
  }

  // RFC 6578 sync-collection은 최상위 <multistatus> 바로 아래에 <sync-token>을 둔다.
  const withoutResponses = xml.replace(
    /<(?:[A-Za-z_][\w.-]*:)?response\b[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?response>/gi,
    ''
  )
  const topLevelSyncToken = firstTagText(withoutResponses, 'sync-token') || null

  return { responses, topLevelSyncToken }
}

function ensureTrailingSlash(url) {
  return url.endsWith('/') ? url : `${url}/`
}

function toPathname(urlStr, maskText) {
  try {
    return maskText(new URL(urlStr).pathname)
  } catch {
    return maskText(urlStr)
  }
}

function formatIcalUtc(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function getKstYmdAfterDays(daysAhead) {
  const target = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target)
  const get = (t) => parts.find((p) => p.type === t)?.value || ''
  return `${get('year')}${get('month')}${get('day')}`
}

function buildPocIcs({ uid, summary, ymd, sequence }) {
  const stamp = formatIcalUtc(new Date())
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Calentask//Naver CalDAV PoC//KO',
    'CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZNAME:KST',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `CREATED:${stamp}`,
    `LAST-MODIFIED:${stamp}`,
    `SEQUENCE:${sequence}`,
    `DTSTART;TZID=Asia/Seoul:${ymd}T030000`,
    `DTEND;TZID=Asia/Seoul:${ymd}T033000`,
    `SUMMARY:${summary}`,
    'DESCRIPTION:Calentask CalDAV PoC temp event (auto-deleted)',
    'RRULE:FREQ=DAILY;COUNT=1',
    `X-CALENTASK-ID:${uid}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}

function buildPocExtendedIcs({ uid, summary, ymdMaster, ymdSecond, ymdExdate, sequence }) {
  const stamp = formatIcalUtc(new Date())
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Calentask//Naver CalDAV PoC//KO',
    'CALSCALE:GREGORIAN',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZNAME:KST',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${sequence}`,
    `DTSTART;TZID=Asia/Seoul:${ymdMaster}T030000`,
    `DTEND;TZID=Asia/Seoul:${ymdMaster}T033000`,
    `SUMMARY:${summary}`,
    'LOCATION:PoC 회의실 301호',
    'ATTENDEE;CN=PoC Tester;PARTSTAT=NEEDS-ACTION:mailto:poc-noreply@example.invalid',
    'RRULE:FREQ=DAILY;COUNT=4',
    `EXDATE;TZID=Asia/Seoul:${ymdExdate}T030000`,
    'STATUS:CONFIRMED',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Reminder',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${sequence}`,
    `RECURRENCE-ID;TZID=Asia/Seoul:${ymdSecond}T030000`,
    `DTSTART;TZID=Asia/Seoul:${ymdSecond}T040000`,
    `DTEND;TZID=Asia/Seoul:${ymdSecond}T043000`,
    `SUMMARY:${summary} (예외회차)`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}

async function runGoogleColorResetProbe() {
  const token = process.env.GOOGLE_TEST_ACCESS_TOKEN?.trim()
  const calendarId = encodeURIComponent(process.env.GOOGLE_TEST_CALENDAR_ID?.trim() || 'primary')
  if (!token) {
    return {
      skipped: true,
      reason: 'GOOGLE_TEST_ACCESS_TOKEN 미설정 (Google colorId reset 검증은 해당 토큰 제공 시 실행)',
    }
  }

  const base = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  }
  let createdEventId = null
  const result = {
    createStatus: null,
    initialColorId: null,
    patchNullStatus: null,
    colorIdAfterNullPatch: undefined,
    patchEmptyStringStatus: null,
    colorIdAfterEmptyPatch: undefined,
    deleteStatus: null,
    deletedVerified: false,
    error: null,
  }

  try {
    const startDay = new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10)
    const endDay = new Date(Date.now() + 32 * 86_400_000).toISOString().slice(0, 10)
    const createRes = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        summary: '[Calentask PoC] Google colorId reset test',
        start: { date: startDay },
        end: { date: endDay },
        colorId: '11',
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    result.createStatus = createRes.status
    const createdJson = await createRes.json().catch(() => null)
    createdEventId = createdJson?.id || null
    result.initialColorId = createdJson?.colorId ?? null

    if (createdEventId) {
      const patchNullRes = await fetch(`${base}/${encodeURIComponent(createdEventId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ colorId: null }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      result.patchNullStatus = patchNullRes.status
      const afterNull = await patchNullRes.json().catch(() => null)
      result.colorIdAfterNullPatch = afterNull?.colorId ?? null

      // 다시 colorId='11' 설정 후 빈 문자열 테스트
      await fetch(`${base}/${encodeURIComponent(createdEventId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ colorId: '11' }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch(() => {})

      const patchEmptyRes = await fetch(`${base}/${encodeURIComponent(createdEventId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ colorId: '' }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      result.patchEmptyStringStatus = patchEmptyRes.status
      const afterEmpty = await patchEmptyRes.json().catch(() => null)
      result.colorIdAfterEmptyPatch = afterEmpty?.colorId ?? null
    }
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err)
  } finally {
    if (createdEventId) {
      try {
        const delRes = await fetch(`${base}/${encodeURIComponent(createdEventId)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        result.deleteStatus = delRes.status
        result.deletedVerified = delRes.status === 204 || delRes.status === 200 || delRes.status === 410
      } catch (delErr) {
        result.error = `${result.error ? `${result.error} | ` : ''}cleanup: ${delErr instanceof Error ? delErr.message : String(delErr)}`
      }
    }
  }

  return result
}

async function run() {
  const { help, mode, probes } = parseCliArgs(process.argv.slice(2))
  if (help) {
    console.log(HELP_TEXT)
    return
  }

  const hasNaverProbe = probes.alarm || probes.parallel || probes.color
  if (probes.colorReset && !hasNaverProbe && mode === 'read-only') {
    console.error('\n[Calentask PoC] Google colorId reset 검증(--probe-color-reset) 실행')
    const probeColorReset = await runGoogleColorResetProbe()
    console.log('\n=== POC SUMMARY (공유 안전 — 비밀/개인일정 없음) ===')
    console.log(JSON.stringify({ mode: 'probe-color-reset', probeColorReset }, null, 2))
    return
  }

  console.error(
    `\n[Calentask Naver CalDAV PoC] 실행 모드: ${
      mode === 'extended'
        ? '읽기 + P-1~P-8 확장 왕복 후 자동 삭제(--extended)'
        : mode === 'write'
          ? '읽기 + 1건 쓰기 왕복 후 자동 삭제(--write)'
          : hasNaverProbe
            ? '선택형 신규 PoC 프로브 후 자동 삭제'
            : '100% 읽기 전용(--read-only)'
    }`
  )

  const rawId = process.env.NAVER_ID?.trim() || (await promptLine('네이버 ID (예: myid 또는 myid@naver.com): '))
  const { shortId, fullEmail } = normalizeNaverId(rawId)
  const password =
    process.env.NAVER_APP_PASSWORD?.trim() ||
    (await promptHidden('네이버 애플리케이션 비밀번호 (입력 내용은 화면에 표시되지 않습니다): '))

  if (!password) {
    throw new Error('애플리케이션 비밀번호가 비어 있습니다.')
  }

  const maskText = createMasker(shortId, fullEmail, password)

  const metrics = {
    requestsCount: 0,
    latenciesMs: [],
    httpStatuses: {},
    rateLimited429: false,
    blocked403: false,
  }

  let activeUsername = shortId
  const makeAuthHeader = (user) =>
    `Basic ${Buffer.from(`${user}:${password}`, 'utf8').toString('base64')}`

  async function davRequest(method, url, { headers = {}, body } = {}) {
    const start = Date.now()
    const res = await fetch(url, {
      method,
      headers: {
        'User-Agent': USER_AGENT,
        Authorization: makeAuthHeader(activeUsername),
        ...headers,
      },
      body,
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    const latency = Date.now() - start
    const text = await res.text()

    metrics.requestsCount++
    metrics.latenciesMs.push(latency)
    metrics.httpStatuses[String(res.status)] = (metrics.httpStatuses[String(res.status)] || 0) + 1
    if (res.status === 429) metrics.rateLimited429 = true
    if (res.status === 403) metrics.blocked403 = true

    return {
      status: res.status,
      etag: res.headers.get('etag'),
      contentType: res.headers.get('content-type') || '',
      body: text,
      latencyMs: latency,
    }
  }

  const summary = {
    mode,
    origin: BASE_ORIGIN,
    authFormatAccepted: null,
    discovery: {
      principalFound: false,
      principalEndpointUsed: null,
      principalPath: null,
      calendarHomeSetFound: false,
      calendarHomeSetPath: null,
      calendarCount: 0,
      veventCalendarCount: 0,
      calendars: [],
    },
    changeDetection: {
      targetCalendarAlias: null,
      hasCtag: false,
      propfindSyncTokenPresent: false,
      syncCollectionStatus: null,
      syncCollectionSupported: false,
      syncCollectionTokenReturned: false,
      syncCollectionItemCount: null,
    },
    readQuery: {
      calendarQueryStatus: null,
      calendarQuery7dSupported: false,
      calendarQuery7dEtagCount: null,
    },
    writeRoundTrip:
      mode === 'write' || mode === 'extended'
        ? {
            attempted: false,
            targetCalendarAlias: null,
            createStatus: null,
            createdWithIfNoneMatch: false,
            getStatus: null,
            getEtagPresent: false,
            preservedKoreanSummary: false,
            preservedAsiaSeoulTz: false,
            preservedXCalentaskId: false,
            staleEtagPutStatus: null,
            ifMatchRejectsStaleEtag412: false,
            updateStatus: null,
            updateSucceeded: false,
            etagChangedAfterUpdate: false,
            deleteStatus: null,
            deleteVerifyGetStatus: null,
            deletedVerified: false,
            error: null,
          }
        : { skipped: true, reason: 'read-only mode' },
    stability: {
      requestsCount: 0,
      avgLatencyMs: 0,
      maxLatencyMs: 0,
      httpStatuses: {},
      rateLimited429: false,
      blocked403: false,
    },
    fatalError: null,
  }

  try {
    // ── 1. Principal 탐색 (shortId / fullEmail 401 자동 판별) ──
    const propfindPrincipalXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:current-user-principal/>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>`

    const candidatePrincipalUrls = [
      `${BASE_ORIGIN}/`,
      `${BASE_ORIGIN}/principals/`,
      `${BASE_ORIGIN}/principals/users/${encodeURIComponent(shortId)}/`,
      `${BASE_ORIGIN}/caldav/users/${encodeURIComponent(shortId)}/`,
    ]

    let principalUrl = null
    let homeSetUrl = null

    for (const candidateUrl of candidatePrincipalUrls) {
      let res = await davRequest('PROPFIND', candidateUrl, {
        headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
        body: propfindPrincipalXml,
      })

      if (res.status === 401 && activeUsername === shortId && fullEmail !== shortId) {
        activeUsername = fullEmail
        res = await davRequest('PROPFIND', candidateUrl, {
          headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
          body: propfindPrincipalXml,
        })
        if (res.status !== 401) {
          summary.authFormatAccepted = 'fullEmail'
        } else {
          activeUsername = shortId
        }
      } else if (res.status >= 200 && res.status < 300 && !summary.authFormatAccepted) {
        summary.authFormatAccepted = activeUsername === shortId ? 'shortId' : 'fullEmail'
      }

      if (res.status === 207 || res.status === 200) {
        const parsed = parseMultistatus(res.body, candidateUrl)
        const foundPrincipal = parsed.responses.find((r) => r.principalHref)?.principalHref
        const foundHome = parsed.responses.find((r) => r.homeSetHref)?.homeSetHref
        if (foundPrincipal) {
          principalUrl = foundPrincipal
          summary.discovery.principalFound = true
          summary.discovery.principalEndpointUsed = toPathname(candidateUrl, maskText)
          summary.discovery.principalPath = toPathname(principalUrl, maskText)
        }
        if (foundHome) {
          homeSetUrl = foundHome
        }
        if (principalUrl || homeSetUrl) break
      }
    }

    // ── 2. calendar-home-set 조회 ──
    if (!homeSetUrl && principalUrl) {
      const propfindHomeXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <C:calendar-home-set/>
  </D:prop>
</D:propfind>`
      const res = await davRequest('PROPFIND', principalUrl, {
        headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
        body: propfindHomeXml,
      })
      if (res.status === 207 || res.status === 200) {
        const parsed = parseMultistatus(res.body, principalUrl)
        homeSetUrl = parsed.responses.find((r) => r.homeSetHref)?.homeSetHref || null
      }
    }

    // principal 응답이 막힌 경우를 대비한 관용 home-set 폴백
    const fallbackHomes = [
      ...(homeSetUrl ? [homeSetUrl] : []),
      `${BASE_ORIGIN}/caldav/users/${encodeURIComponent(shortId)}/`,
      `${BASE_ORIGIN}/calendars/${encodeURIComponent(shortId)}/`,
    ]

    const listCalendarsXml = `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/">
  <D:prop>
    <D:resourcetype/>
    <C:supported-calendar-component-set/>
    <CS:getctag/>
    <D:sync-token/>
    <D:current-user-privilege-set/>
  </D:prop>
</D:propfind>`

    let calendarItems = []
    for (const homeCandidate of fallbackHomes) {
      const res = await davRequest('PROPFIND', homeCandidate, {
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: listCalendarsXml,
      })
      if (res.status !== 207 && res.status !== 200) continue

      const parsed = parseMultistatus(res.body, homeCandidate)
      const normalizedHome = ensureTrailingSlash(homeCandidate)
      const cals = parsed.responses.filter((r) => {
        if (!r.isCalendar) return false
        const normalizedHref = r.href ? ensureTrailingSlash(r.href) : ''
        // home-set 자체가 캘린더가 아닌 컨테이너라면 자기 자신은 제외
        if (normalizedHref === normalizedHome && parsed.responses.length > 1) return false
        return true
      })

      if (cals.length > 0) {
        homeSetUrl = homeCandidate
        calendarItems = cals
        break
      }
    }

    if (homeSetUrl) {
      summary.discovery.calendarHomeSetFound = true
      summary.discovery.calendarHomeSetPath = toPathname(homeSetUrl, maskText)
    }

    const mappedCalendars = calendarItems.map((cal, idx) => ({
      alias: `calendar_${idx + 1}`,
      href: cal.href,
      supportsVevent: cal.supportsVevent,
      hasPrivilegeSet: cal.hasPrivilegeSet,
      canWrite: cal.hasPrivilegeSet ? cal.canWrite : null,
      hasCtag: Boolean(cal.ctag),
      hasPropfindSyncToken: Boolean(cal.syncToken),
    }))

    summary.discovery.calendarCount = mappedCalendars.length
    summary.discovery.veventCalendarCount = mappedCalendars.filter((c) => c.supportsVevent).length
    summary.discovery.calendars = mappedCalendars.map(({ href: _omit, ...rest }) => rest)

    const targetCal =
      mappedCalendars.find((c) => c.supportsVevent && c.canWrite === true) ||
      mappedCalendars.find((c) => c.supportsVevent) ||
      mappedCalendars[0] ||
      null

    if (targetCal?.href) {
      summary.changeDetection.targetCalendarAlias = targetCal.alias
      summary.changeDetection.hasCtag = targetCal.hasCtag
      summary.changeDetection.propfindSyncTokenPresent = targetCal.hasPropfindSyncToken

      // ── 3. REPORT sync-collection (ETag만 요청) ──
      const syncCollectionXml = `<?xml version="1.0" encoding="utf-8"?>
<D:sync-collection xmlns:D="DAV:">
  <D:sync-token/>
  <D:sync-level>1</D:sync-level>
  <D:prop>
    <D:getetag/>
  </D:prop>
</D:sync-collection>`

      const syncRes = await davRequest('REPORT', targetCal.href, {
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: syncCollectionXml,
      })
      summary.changeDetection.syncCollectionStatus = syncRes.status
      if (syncRes.status === 207) {
        const parsedSync = parseMultistatus(syncRes.body, targetCal.href)
        summary.changeDetection.syncCollectionSupported = true
        summary.changeDetection.syncCollectionTokenReturned = Boolean(
          parsedSync.topLevelSyncToken || parsedSync.responses.some((r) => r.syncToken)
        )
        summary.changeDetection.syncCollectionItemCount = parsedSync.responses.length
      }

      // ── 4. REPORT calendar-query (향후 7일, DAV:getetag만 요청 — 일정 내용 미조회) ──
      const now = new Date()
      const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
      const queryXml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${formatIcalUtc(now)}" end="${formatIcalUtc(sevenDaysLater)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`

      const queryRes = await davRequest('REPORT', targetCal.href, {
        headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
        body: queryXml,
      })
      summary.readQuery.calendarQueryStatus = queryRes.status
      if (queryRes.status === 207) {
        const parsedQuery = parseMultistatus(queryRes.body, targetCal.href)
        summary.readQuery.calendarQuery7dSupported = true
        summary.readQuery.calendarQuery7dEtagCount = parsedQuery.responses.filter((r) => r.etag).length
      }

      // ── 5. (--write / --extended) 안전 쓰기 왕복 검증 ──
      if (mode === 'write' || mode === 'extended') {
        const wr = summary.writeRoundTrip
        wr.attempted = true
        wr.targetCalendarAlias = targetCal.alias

        const uid = `calentask-poc-${randomUUID()}`
        const ymd = getKstYmdAfterDays(30)
        const resourceUrl = new URL(`${uid}.ics`, ensureTrailingSlash(targetCal.href)).toString()
        const initialSummary = '[Calentask PoC] 자동삭제테스트'
        const updatedSummary = '[Calentask PoC] 수정테스트'
        const initialIcs = buildPocIcs({ uid, summary: initialSummary, ymd, sequence: 0 })

        let created = false
        let currentEtag = null

        try {
          let createRes = await davRequest('PUT', resourceUrl, {
            headers: {
              'Content-Type': 'text/calendar; charset=utf-8',
              'If-None-Match': '*',
            },
            body: initialIcs,
          })

          if (createRes.status === 201 || createRes.status === 204 || createRes.status === 200) {
            created = true
            wr.createdWithIfNoneMatch = true
          } else if (createRes.status === 412 || createRes.status === 400 || createRes.status === 501) {
            // 서버가 If-None-Match: * 를 지원하지 않는 경우를 확인하기 위한 1회 폴백(고유 UUID 경로라 덮어쓰기 위험 없음)
            createRes = await davRequest('PUT', resourceUrl, {
              headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
              body: initialIcs,
            })
            if (createRes.status === 201 || createRes.status === 204 || createRes.status === 200) {
              created = true
            }
          }
          wr.createStatus = createRes.status
          currentEtag = createRes.etag

          if (created) {
            const getRes = await davRequest('GET', resourceUrl)
            wr.getStatus = getRes.status
            if (getRes.etag) currentEtag = getRes.etag
            wr.getEtagPresent = Boolean(currentEtag)
            if (getRes.status === 200) {
              const unfolded = getRes.body.replace(/\r?\n[ \t]/g, '')
              wr.preservedKoreanSummary = unfolded.includes(initialSummary)
              wr.preservedAsiaSeoulTz = unfolded.includes('Asia/Seoul')
              wr.preservedXCalentaskId = new RegExp(`^X-CALENTASK-ID(?:;[^:]*)?:${uid}$`, 'im').test(
                unfolded
              )
            }

            // 잘못된 ETag로 412 낙관적 락 검증
            const updatedIcs = buildPocIcs({ uid, summary: updatedSummary, ymd, sequence: 1 })
            const staleRes = await davRequest('PUT', resourceUrl, {
              headers: {
                'Content-Type': 'text/calendar; charset=utf-8',
                'If-Match': '"calentask-invalid-etag"',
              },
              body: updatedIcs,
            })
            wr.staleEtagPutStatus = staleRes.status
            wr.ifMatchRejectsStaleEtag412 = staleRes.status === 412

            // 실제 ETag로 수정 검증
            const updateHeaders = { 'Content-Type': 'text/calendar; charset=utf-8' }
            if (currentEtag) updateHeaders['If-Match'] = currentEtag
            const updateRes = await davRequest('PUT', resourceUrl, {
              headers: updateHeaders,
              body: updatedIcs,
            })
            wr.updateStatus = updateRes.status
            wr.updateSucceeded = updateRes.status >= 200 && updateRes.status < 300

            const afterUpdateGet = await davRequest('GET', resourceUrl)
            const nextEtag = updateRes.etag || afterUpdateGet.etag
            if (nextEtag) {
              wr.etagChangedAfterUpdate = Boolean(currentEtag && nextEtag !== currentEtag)
              currentEtag = nextEtag
            }

            if (mode === 'extended') {
              // P-1~P-8 확장 실측 (고유 UID 1건 + finally DELETE 안전 규약 유지, 일정 내용 미출력)
              const propZeroXml = `<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:" xmlns:CS="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/"><D:prop><D:getetag/><D:displayname/><A:calendar-color/></D:prop></D:propfind>`
              const pRes = await davRequest('PROPFIND', resourceUrl, {
                headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
                body: propZeroXml,
              })
              const cPropRes = await davRequest('PROPFIND', targetCal.href, {
                headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
                body: propZeroXml,
              })
              const multigetXml = `<?xml version="1.0" encoding="utf-8"?><C:calendar-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/><C:calendar-data/></D:prop><D:href>${new URL(resourceUrl).pathname}</D:href></C:calendar-multiget>`
              const mgRes = await davRequest('REPORT', targetCal.href, {
                headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
                body: multigetXml,
              })
              const mgParsed = parseMultistatus(mgRes.body, targetCal.href)
              const pParsed = parseMultistatus(pRes.body, resourceUrl)
              const cParsed = parseMultistatus(cPropRes.body, targetCal.href)

              const validMatchHeaders = { 'Content-Type': 'text/calendar; charset=utf-8' }
              if (currentEtag) validMatchHeaders['If-Match'] = currentEtag
              const validMatchRes = currentEtag
                ? await davRequest('PUT', resourceUrl, {
                    headers: validMatchHeaders,
                    body: buildPocIcs({ uid, summary: updatedSummary, ymd, sequence: 2 }),
                  })
                : null

              if (validMatchRes?.etag) currentEtag = validMatchRes.etag

              // P-4 / P-5: VALARM + LOCATION + ATTENDEE + 반복(RRULE+EXDATE+RECURRENCE-ID) + 과거 시작 time-range
              const ymdMaster = getKstYmdAfterDays(-3)
              const ymdSecond = getKstYmdAfterDays(-2)
              const ymdExdate = getKstYmdAfterDays(-1)
              const extIcs = buildPocExtendedIcs({
                uid,
                summary: '[Calentask PoC] 확장반복테스트',
                ymdMaster,
                ymdSecond,
                ymdExdate,
                sequence: 3,
              })
              const extPutHeaders = { 'Content-Type': 'text/calendar; charset=utf-8' }
              if (currentEtag) extPutHeaders['If-Match'] = currentEtag
              const extPutRes = await davRequest('PUT', resourceUrl, {
                headers: extPutHeaders,
                body: extIcs,
              })
              if (extPutRes.etag) currentEtag = extPutRes.etag

              const extGetRes = await davRequest('GET', resourceUrl)
              if (extGetRes.etag) currentEtag = extGetRes.etag
              const extUnfolded = (extGetRes.body || '').replace(/\r?\n[ \t]/g, '')

              // 오늘 ~ +3일 time-range 조회로 3일 전 시작 반복이 반환되는지 확인(ETag만 요청)
              const rangeStart = new Date()
              const rangeEnd = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
              const recurQueryXml = `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop><D:getetag/></D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:time-range start="${formatIcalUtc(rangeStart)}" end="${formatIcalUtc(rangeEnd)}"/>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`
              const recurQueryRes = await davRequest('REPORT', targetCal.href, {
                headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
                body: recurQueryXml,
              })
              const recurQueryParsed = parseMultistatus(recurQueryRes.body, targetCal.href)
              const targetPathname = new URL(resourceUrl).pathname
              const pastMasterMatchedInWindow = recurQueryParsed.responses.some(
                (r) => r.href && new URL(r.href).pathname === targetPathname
              )

              summary.extended = {
                p1_propfindGetetagPresent: Boolean(pParsed.responses[0]?.etag),
                p4_extPutStatus: extPutRes.status,
                p4_preservedLocation: /LOCATION:/i.test(extUnfolded),
                p4_preservedAttendee: /ATTENDEE[;:]/i.test(extUnfolded),
                p4_preservedValarm: /BEGIN:VALARM/i.test(extUnfolded),
                p5_preservedRrule: /RRULE:/i.test(extUnfolded),
                p5_preservedExdate: /EXDATE[;:]/i.test(extUnfolded),
                p5_preservedRecurrenceId: /RECURRENCE-ID[;:]/i.test(extUnfolded),
                p5_pastMasterMatchedInFutureWindow: pastMasterMatchedInWindow,
                p6_validIfMatchStatus: validMatchRes ? validMatchRes.status : null,
                p7_multigetStatus: mgRes.status,
                p7_multigetReturnedData: Boolean(
                  mgParsed.responses[0]?.rawXml?.includes('calendar-data') || mgRes.body.includes('calendar-data')
                ),
                p8_hasDisplayName: Boolean(cPropRes.body.includes('displayname')),
                p8_hasCalendarColor: Boolean(cPropRes.body.includes('calendar-color')),
                p8_calendarCount: cParsed.responses.length,
              }
            }
          }
        } catch (err) {
          wr.error = maskText(err instanceof Error ? err.message : String(err))
        } finally {
          // 성공/실패와 무관하게 생성 시도한 테스트 리소스를 무조건 원복 삭제
          if (created || wr.createStatus) {
            try {
              const delHeaders = {}
              if (currentEtag) delHeaders['If-Match'] = currentEtag
              let delRes = await davRequest('DELETE', resourceUrl, { headers: delHeaders })
              if (delRes.status === 412) {
                delRes = await davRequest('DELETE', resourceUrl)
              }
              wr.deleteStatus = delRes.status
              const verifyRes = await davRequest('GET', resourceUrl)
              wr.deleteVerifyGetStatus = verifyRes.status
              wr.deletedVerified = verifyRes.status === 404 || verifyRes.status === 410
            } catch (delErr) {
              wr.error = maskText(
                `${wr.error ? `${wr.error} | ` : ''}cleanup error: ${
                  delErr instanceof Error ? delErr.message : String(delErr)
                }`
              )
            }
          }
        }
      }

      // ── 6. (--probe-alarm) 시간/종일/ABSOLUTE VALARM 보존·변형 프로브 ──
      if (probes.alarm) {
        const alarmResults = []
        const ymd = getKstYmdAfterDays(32)
        const nextYmd = getKstYmdAfterDays(33)
        const stamp = formatIcalUtc(new Date())
        const cases = [
          {
            name: 'timed_minus_10m',
            ics: [
              'BEGIN:VCALENDAR',
              'VERSION:2.0',
              'PRODID:-//Calentask//Naver CalDAV PoC//KO',
              'BEGIN:VTIMEZONE',
              'TZID:Asia/Seoul',
              'BEGIN:STANDARD',
              'DTSTART:19700101T000000',
              'TZNAME:KST',
              'TZOFFSETFROM:+0900',
              'TZOFFSETTO:+0900',
              'END:STANDARD',
              'END:VTIMEZONE',
              'BEGIN:VEVENT',
              `UID:calentask-poc-alarm-t-${randomUUID()}`,
              `DTSTAMP:${stamp}`,
              `DTSTART;TZID=Asia/Seoul:${ymd}T100000`,
              `DTEND;TZID=Asia/Seoul:${ymd}T110000`,
              'SUMMARY:[Calentask PoC] Alarm Timed Test',
              'BEGIN:VALARM',
              'ACTION:DISPLAY',
              'DESCRIPTION:Reminder',
              'TRIGGER:-PT10M',
              'END:VALARM',
              'END:VEVENT',
              'END:VCALENDAR',
              '',
            ].join('\r\n'),
          },
          {
            name: 'allday_minus_15h_and_datetime',
            ics: [
              'BEGIN:VCALENDAR',
              'VERSION:2.0',
              'PRODID:-//Calentask//Naver CalDAV PoC//KO',
              'BEGIN:VEVENT',
              `UID:calentask-poc-alarm-ad-${randomUUID()}`,
              `DTSTAMP:${stamp}`,
              `DTSTART;VALUE=DATE:${ymd}`,
              `DTEND;VALUE=DATE:${nextYmd}`,
              'SUMMARY:[Calentask PoC] Alarm AllDay Test',
              'BEGIN:VALARM',
              'ACTION:DISPLAY',
              'DESCRIPTION:AllDay Reminder',
              'TRIGGER:-PT15H',
              'END:VALARM',
              'BEGIN:VALARM',
              'ACTION:DISPLAY',
              'DESCRIPTION:Absolute Reminder',
              `TRIGGER;VALUE=DATE-TIME:${ymd}T000000Z`,
              'END:VALARM',
              'END:VEVENT',
              'END:VCALENDAR',
              '',
            ].join('\r\n'),
          },
        ]

        for (const c of cases) {
          const uidMatch = c.ics.match(/UID:([^\r\n]+)/)
          const uid = uidMatch[1]
          const url = new URL(`${uid}.ics`, ensureTrailingSlash(targetCal.href)).toString()
          const item = { name: c.name, putStatus: null, getStatus: null, valarmCount: 0, triggers: [], deleteVerified: false, error: null }
          let createdFlag = false
          try {
            const putRes = await davRequest('PUT', url, {
              headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
              body: c.ics,
            })
            item.putStatus = putRes.status
            createdFlag = putRes.status >= 200 && putRes.status < 300
            if (createdFlag) {
              const getRes = await davRequest('GET', url)
              item.getStatus = getRes.status
              const unfolded = (getRes.body || '').replace(/\r?\n[ \t]/g, '')
              const valarmMatches = unfolded.match(/BEGIN:VALARM/gi) || []
              item.valarmCount = valarmMatches.length
              item.triggers = [...unfolded.matchAll(/^TRIGGER([^:\r\n]*):([^\r\n]+)/gim)].map(
                (m) => `${m[1]}:${m[2]}`
              )
            }
          } catch (err) {
            item.error = maskText(err instanceof Error ? err.message : String(err))
          } finally {
            if (createdFlag || item.putStatus) {
              await davRequest('DELETE', url).catch(() => {})
              const verify = await davRequest('GET', url).catch(() => ({ status: 0 }))
              item.deleteVerified = verify.status === 404 || verify.status === 410
            }
          }
          alarmResults.push(item)
        }
        summary.probeAlarm = alarmResults
      }

      // ── 7. (--probe-parallel) 3건 동시 PUT 병렬성 프로브 ──
      if (probes.parallel) {
        const ymd = getKstYmdAfterDays(34)
        const parallelUrls = []
        const parallelReport = { count: 3, results: [], allDeletedVerified: false, error: null }
        try {
          const payloads = Array.from({ length: 3 }, (_, i) => {
            const uid = `calentask-poc-par-${i}-${randomUUID()}`
            const url = new URL(`${uid}.ics`, ensureTrailingSlash(targetCal.href)).toString()
            parallelUrls.push(url)
            return {
              idx: i,
              url,
              body: buildPocIcs({ uid, summary: `[Calentask PoC] Parallel ${i}`, ymd, sequence: 0 }),
            }
          })
          const responses = await Promise.all(
            payloads.map(async (p) => {
              const res = await davRequest('PUT', p.url, {
                headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
                body: p.body,
              })
              return { idx: p.idx, status: res.status, latencyMs: res.latencyMs }
            })
          )
          parallelReport.results = responses
        } catch (err) {
          parallelReport.error = maskText(err instanceof Error ? err.message : String(err))
        } finally {
          const delStatuses = []
          for (const url of parallelUrls) {
            await davRequest('DELETE', url).catch(() => {})
            const v = await davRequest('GET', url).catch(() => ({ status: 0 }))
            delStatuses.push(v.status === 404 || v.status === 410)
          }
          parallelReport.allDeletedVerified = delStatuses.length === 3 && delStatuses.every(Boolean)
        }
        summary.probeParallel = parallelReport
      }

      // ── 8. (--probe-color) X-NAVER-CATEGORY-COLOR 보존 프로브 ──
      if (probes.color) {
        const ymd = getKstYmdAfterDays(35)
        const stamp = formatIcalUtc(new Date())
        const uid = `calentask-poc-color-${randomUUID()}`
        const url = new URL(`${uid}.ics`, ensureTrailingSlash(targetCal.href)).toString()
        const colorReport = {
          putStatus: null,
          getStatus: null,
          preservedXNaverCategoryColor: false,
          returnedValue: null,
          deleteVerified: false,
          error: null,
        }
        let createdFlag = false
        try {
          const ics = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//Calentask//Naver CalDAV PoC//KO',
            'BEGIN:VEVENT',
            `UID:${uid}`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${ymd}`,
            `DTEND;VALUE=DATE:${getKstYmdAfterDays(36)}`,
            'SUMMARY:[Calentask PoC] Color Header Test',
            'X-NAVER-CATEGORY-COLOR:1',
            'END:VEVENT',
            'END:VCALENDAR',
            '',
          ].join('\r\n')
          const putRes = await davRequest('PUT', url, {
            headers: { 'Content-Type': 'text/calendar; charset=utf-8' },
            body: ics,
          })
          colorReport.putStatus = putRes.status
          createdFlag = putRes.status >= 200 && putRes.status < 300
          if (createdFlag) {
            const getRes = await davRequest('GET', url)
            colorReport.getStatus = getRes.status
            const unfolded = (getRes.body || '').replace(/\r?\n[ \t]/g, '')
            const m = unfolded.match(/^X-NAVER-CATEGORY-COLOR(?:;[^:]*)?:([^\r\n]+)/im)
            colorReport.preservedXNaverCategoryColor = Boolean(m)
            colorReport.returnedValue = m ? m[1].trim() : null
          }
        } catch (err) {
          colorReport.error = maskText(err instanceof Error ? err.message : String(err))
        } finally {
          if (createdFlag || colorReport.putStatus) {
            await davRequest('DELETE', url).catch(() => {})
            const v = await davRequest('GET', url).catch(() => ({ status: 0 }))
            colorReport.deleteVerified = v.status === 404 || v.status === 410
          }
        }
        summary.probeColor = colorReport
      }
    }

    if (probes.colorReset) {
      summary.probeColorReset = await runGoogleColorResetProbe()
    }
  } catch (err) {
    summary.fatalError = maskText(err instanceof Error ? err.message : String(err))
  } finally {
    const count = metrics.latenciesMs.length
    const sum = metrics.latenciesMs.reduce((a, b) => a + b, 0)
    summary.stability = {
      requestsCount: metrics.requestsCount,
      avgLatencyMs: count > 0 ? Math.round(sum / count) : 0,
      maxLatencyMs: count > 0 ? Math.max(...metrics.latenciesMs) : 0,
      httpStatuses: metrics.httpStatuses,
      rateLimited429: metrics.rateLimited429,
      blocked403: metrics.blocked403,
    }
  }

  console.log('\n=== POC SUMMARY (공유 안전 — 비밀/개인일정 없음) ===')
  console.log(JSON.stringify(summary, null, 2))
}

run().catch((err) => {
  console.error('PoC 실행 중 오류가 발생했습니다:', err instanceof Error ? err.message : String(err))
  process.exitCode = 1
})
