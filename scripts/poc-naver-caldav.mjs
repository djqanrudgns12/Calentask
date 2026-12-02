#!/usr/bin/env node
/**
 * 네이버 캘린더 CalDAV(https://caldav.calendar.naver.com) 안전 실측 PoC 스크립트.
 *
 * 안전 원칙:
 *  1. 기본 모드는 100% 읽기 전용(--read-only)이며, 어떤 일정도 생성·수정·삭제하지 않습니다.
 *  2. --write 모드는 고유 테스트 UID(calentask-poc-<uuid>) 1건만 생성·수정하고 finally에서 무조건 DELETE 원복합니다.
 *  3. 기존 사용자 일정의 제목/메모/ICS 원문은 절대 조회·출력하지 않습니다(getetag만 요청).
 *  4. 네이버 ID와 애플리케이션 비밀번호는 터미널 숨김 입력으로 받아 메모리에서만 쓰며, 출력 요약에서는 마스킹합니다.
 *  5. (F단계) --probe-mkcalendar / --probe-move는 이름이 calentask-poc-로 시작하는 테스트 캘린더·일정만 만들고 지웁니다.
 *     지울 때는 이 실행이 만든 주소(또는 UID·X-CALENTASK-ID가 일치하는 테스트 일정)인지 다시 확인합니다.
 */

import { randomUUID } from 'node:crypto'
import readline from 'node:readline'

const BASE_ORIGIN = 'https://caldav.calendar.naver.com'
const USER_AGENT = 'Calentask-CalDAV-PoC/1.0'
const REQUEST_TIMEOUT_MS = 15_000

const HELP_TEXT = `
사용법:
  node scripts/poc-naver-caldav.mjs [--read-only | --write | --extended] [--probe-alarm] [--probe-parallel] [--probe-color] [--probe-color-reset] [--probe-mkcalendar] [--probe-move] [--help]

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
  --probe-mkcalendar   (P-10) 테스트 캘린더 1개를 만들고(MKCALENDAR, 안 되면 확장 MKCOL) 이름·색 변경(PROPPATCH),
                       일정 1건 쓰기, 캘린더 삭제를 차례로 검증합니다. 단계마다 네이버 앱·웹에 보이는지 묻습니다.
  --probe-move         (P-11) 쓰기 가능한 두 캘린더 사이 이동을 검증합니다.
                       ① 서버 이동: MOVE 지원 여부, 안 되면 같은 UID로 새 캘린더 PUT + 원본 DELETE 결과
                       ② 앱 이동: 테스트 일정을 만든 뒤 사용자가 네이버 앱에서 옮기면, 원래 위치 404·새 주소·
                          UID·X-CALENTASK-ID 보존 여부를 확인합니다(Calentask의 이동 판정 근거).
  -h, --help           이 도움말을 표시하고 종료합니다.

모든 모드에서 함께 도는 읽기 전용 검사:
  P-9   캘린더 홈의 OPTIONS(Allow·DAV 헤더)와 권한(bind 등) → 캘린더 생성 가능성 판정
  P-12  캘린더 색(calendar-color) 형식·순서(calendar-order)·이름 길이(내용은 출력하지 않음)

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
    mkcalendar: false,
    move: false,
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
    } else if (arg === '--probe-mkcalendar') {
      probes.mkcalendar = true
    } else if (arg === '--probe-move') {
      probes.move = true
    } else {
      throw new Error(`알 수 없는 옵션입니다: ${arg}`)
    }
  }

  const hasNaverWriteProbe =
    probes.alarm || probes.parallel || probes.color || probes.mkcalendar || probes.move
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
  // 네이버는 한글 값(displayname 등)을 CDATA로 감싸 보낸다 → 태그 제거 전에 먼저 푼다
  const unwrapped = blocks[0].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  return decodeXmlEntities(unwrapped.replace(/<[^>]+>/g, '').trim())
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

/** XML 텍스트 노드용 이스케이프 */
function escapeXmlText(raw) {
  return String(raw).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 두 URL이 같은 리소스 경로인지(퍼센트 인코딩·끝 슬래시 차이 무시) */
function samePath(a, b) {
  const norm = (u) => {
    try {
      return decodeURIComponent(new URL(u, BASE_ORIGIN).pathname).replace(/\/+$/, '')
    } catch {
      return String(u).replace(/\/+$/, '')
    }
  }
  return norm(a) === norm(b)
}

/** UID로만 거르는 calendar-query(ETag만 요청) */
function uidQueryXml(uid) {
  return `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
  </D:prop>
  <C:filter>
    <C:comp-filter name="VCALENDAR">
      <C:comp-filter name="VEVENT">
        <C:prop-filter name="UID">
          <C:text-match collation="i;octet">${escapeXmlText(uid)}</C:text-match>
        </C:prop-filter>
      </C:comp-filter>
    </C:comp-filter>
  </C:filter>
</C:calendar-query>`
}

/** 지정 토큰 이후 바뀐 항목(ETag만) */
function syncCollectionXmlFrom(token) {
  return `<?xml version="1.0" encoding="utf-8"?>
<D:sync-collection xmlns:D="DAV:">
  <D:sync-token>${escapeXmlText(token)}</D:sync-token>
  <D:sync-level>1</D:sync-level>
  <D:prop>
    <D:getetag/>
  </D:prop>
</D:sync-collection>`
}

/** 지정 항목의 UID·X-CALENTASK-ID만 부분 조회 */
function multigetUidTagXml(hrefs) {
  const hrefXml = hrefs
    .map((h) => {
      let path = h
      try {
        path = new URL(h, BASE_ORIGIN).pathname
      } catch {
        // 그대로 사용
      }
      return `  <D:href>${escapeXmlText(path)}</D:href>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<C:calendar-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:prop>
    <D:getetag/>
    <C:calendar-data>
      <C:comp name="VCALENDAR">
        <C:comp name="VEVENT">
          <C:prop name="UID"/>
          <C:prop name="X-CALENTASK-ID"/>
        </C:comp>
      </C:comp>
    </C:calendar-data>
  </D:prop>
${hrefXml}
</C:calendar-multiget>`
}

/** 응답 블록의 calendar-data 원문(CDATA 허용) */
function calendarDataOf(respBody) {
  const block = matchTagBlocks(respBody, 'calendar-data')[0]
  if (!block) return ''
  return decodeXmlEntities(block.replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, ''))
}

/** 상태 200인 propstat 안에서만 속성 값을 읽는다(앱의 xmlCore와 같은 규칙, 404 블록의 빈 칸을 집지 않음) */
function okPropText(xml, localName) {
  for (const ps of matchTagBlocks(xml, 'propstat')) {
    if (parseHttpStatusLine(firstTagText(ps, 'status')) !== 200) continue
    const value = firstTagText(ps, localName)
    if (value) return value
  }
  return null
}

/** 사람에게 보여 줄 날짜(한국 시간): 2027년 1월 3일 오전 3시 */
function kstEventLabel(daysAhead) {
  const ymd = getKstYmdAfterDays(daysAhead)
  return `${Number(ymd.slice(0, 4))}년 ${Number(ymd.slice(4, 6))}월 ${Number(ymd.slice(6, 8))}일 오전 3시`
}

/** 사람 확인 질문(y/n). 터미널이 아니면 null(건너뜀). */
async function askYesNo(question) {
  if (!process.stdin.isTTY) return null
  const answer = (await promptLine(`${question} (y/n): `)).toLowerCase()
  if (answer === 'y' || answer === 'yes' || answer === 'ㅇ') return true
  if (answer === 'n' || answer === 'no' || answer === 'ㄴ') return false
  return null
}

/** current-user-privilege-set 안의 권한 이름 목록(bind, write 등) */
function listPrivilegeNames(xml) {
  const block = matchTagBlocks(xml, 'current-user-privilege-set')[0] || ''
  const names = new Set()
  for (const priv of matchTagBlocks(block, 'privilege')) {
    const m = priv.match(/<(?:[A-Za-z_][\w.-]*:)?([A-Za-z-]+)\b[^>]*\/?>/)
    if (m) names.add(m[1].toLowerCase())
  }
  return [...names].sort()
}

/** 헤더 값을 대문자 토큰 목록으로 */
function headerTokens(value) {
  return String(value || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

/** ICS에서 속성 값 하나(접힌 줄 펼침) */
function icsProp(ics, name) {
  const unfolded = String(ics || '').replace(/\r?\n[ \t]/g, '')
  const escaped = name.replace(/[-]/g, '\\-')
  const m = unfolded.match(new RegExp(`^${escaped}(?:;[^:\\r\\n]*)?:(.*)$`, 'im'))
  return m ? m[1].trim() : null
}

/** 색 문자열 형식만 분류(값 자체는 출력하지 않음) */
function classifyColorFormat(color) {
  if (!color) return null
  if (/^#[0-9a-f]{6}$/i.test(color)) return '#RRGGBB'
  if (/^#[0-9a-f]{8}$/i.test(color)) return '#RRGGBBAA'
  if (/^#[0-9a-f]{3}$/i.test(color)) return '#RGB'
  return 'other'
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

  const hasNaverProbe =
    probes.alarm || probes.parallel || probes.color || probes.mkcalendar || probes.move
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
      allow: res.headers.get('allow'),
      dav: res.headers.get('dav'),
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

    // 화면 안내용 이름(요약 JSON에는 넣지 않는다)
    const displayNameByHref = new Map()

    // ── P-9. 캘린더 생성 가능성(읽기 전용): OPTIONS 헤더 + 홈 권한 ──
    if (homeSetUrl) {
      const p9 = {
        optionsStatus: null,
        allowMethods: [],
        davTokens: [],
        allowsMkcalendar: false,
        allowsMkcol: false,
        allowsProppatch: false,
        allowsMove: false,
        extendedMkcol: false,
        homePrivileges: [],
        homeHasBind: false,
        verdictCreateCalendarLikely: false,
      }
      try {
        const opt = await davRequest('OPTIONS', homeSetUrl)
        p9.optionsStatus = opt.status
        p9.allowMethods = headerTokens(opt.allow).map((m) => m.toUpperCase())
        p9.davTokens = headerTokens(opt.dav).map((t) => t.toLowerCase())
        p9.allowsMkcalendar = p9.allowMethods.includes('MKCALENDAR')
        p9.allowsMkcol = p9.allowMethods.includes('MKCOL')
        p9.allowsProppatch = p9.allowMethods.includes('PROPPATCH')
        p9.allowsMove = p9.allowMethods.includes('MOVE')
        p9.extendedMkcol = p9.davTokens.includes('extended-mkcol')

        const privRes = await davRequest('PROPFIND', homeSetUrl, {
          headers: { Depth: '0', 'Content-Type': 'application/xml; charset=utf-8' },
          body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:">
  <D:prop>
    <D:current-user-privilege-set/>
  </D:prop>
</D:propfind>`,
        })
        if (privRes.status === 207 || privRes.status === 200) {
          p9.homePrivileges = listPrivilegeNames(privRes.body)
          p9.homeHasBind = p9.homePrivileges.includes('bind') || p9.homePrivileges.includes('all')
        }
        p9.verdictCreateCalendarLikely =
          (p9.allowsMkcalendar || (p9.allowsMkcol && p9.extendedMkcol)) && p9.homeHasBind
      } catch (err) {
        p9.error = maskText(err instanceof Error ? err.message : String(err))
      }
      summary.probeCreateCapability = p9

      // ── P-12. 캘린더 메타 형식(읽기 전용, 내용은 출력하지 않음) ──
      const p12 = { status: null, calendars: [] }
      try {
        const metaRes = await davRequest('PROPFIND', homeSetUrl, {
          headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
          body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:A="http://apple.com/ns/ical/">
  <D:prop>
    <D:resourcetype/>
    <D:displayname/>
    <A:calendar-color/>
    <A:calendar-order/>
  </D:prop>
</D:propfind>`,
        })
        p12.status = metaRes.status
        if (metaRes.status === 207 || metaRes.status === 200) {
          for (const respBody of matchTagBlocks(metaRes.body, 'response')) {
            const rawHref = firstTagText(respBody, 'href')
            if (!rawHref) continue
            const href = ensureTrailingSlash(new URL(rawHref, homeSetUrl).toString())
            const cal = mappedCalendars.find((c) => c.href && ensureTrailingSlash(c.href) === href)
            if (!cal) continue
            const name = okPropText(respBody, 'displayname') || ''
            const color = okPropText(respBody, 'calendar-color')
            const order = okPropText(respBody, 'calendar-order')
            displayNameByHref.set(href, name)
            p12.calendars.push({
              alias: cal.alias,
              colorFormat: classifyColorFormat(color),
              hasOrder: order !== null && order !== '',
              displayNameLength: [...name].length,
              displayNameHasNonAscii: /[^\x00-\x7f]/.test(name),
            })
          }
        }
      } catch (err) {
        p12.error = maskText(err instanceof Error ? err.message : String(err))
      }
      summary.probeCalendarMeta = p12
    }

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

      // ── P-10. (--probe-mkcalendar) 캘린더 생성 → 확인 → 이름·색 변경 → 일정 1건 → 삭제 ──
      if (probes.mkcalendar) {
        const p10 = {
          attempted: Boolean(homeSetUrl),
          method: null,
          mkcalendarStatus: null,
          mkcolStatus: null,
          created: false,
          verifyIsCalendar: false,
          verifySupportsVevent: false,
          verifyCanWrite: null,
          verifyDisplayNamePreserved: false,
          verifyColorFormat: null,
          listedInHome: false,
          humanVisibleInApp: null,
          proppatchStatus: null,
          proppatchDisplayNameOk: null,
          proppatchColorOk: null,
          humanRenameVisible: null,
          eventPutStatus: null,
          humanEventVisible: null,
          deleteStatus: null,
          deleteVerifyStatus: null,
          deletedVerified: false,
          humanGoneInApp: null,
          verdict: null,
          error: null,
        }
        const collName = `calentask-poc-${randomUUID()}`
        const collUrl = homeSetUrl
          ? new URL(`${collName}/`, ensureTrailingSlash(homeSetUrl)).toString()
          : null
        const createName = '[Calentask PoC] 생성 테스트'
        const renamedName = '[Calentask PoC] 이름 변경 테스트'
        const xmlHeaders = { 'Content-Type': 'application/xml; charset=utf-8' }

        try {
          if (!collUrl) throw new Error('calendar-home-set을 찾지 못해 생성 검증을 건너뜁니다.')

          const mk = await davRequest('MKCALENDAR', collUrl, {
            headers: xmlHeaders,
            body: `<?xml version="1.0" encoding="utf-8"?>
<C:mkcalendar xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">
  <D:set>
    <D:prop>
      <D:displayname>${escapeXmlText(createName)}</D:displayname>
      <A:calendar-color>#2E8B6EFF</A:calendar-color>
      <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>
    </D:prop>
  </D:set>
</C:mkcalendar>`,
          })
          p10.mkcalendarStatus = mk.status
          if (mk.status >= 200 && mk.status < 300) {
            p10.method = 'MKCALENDAR'
            p10.created = true
          } else if (mk.status !== 401) {
            // RFC 5689 확장 MKCOL로 한 번 더
            const mc = await davRequest('MKCOL', collUrl, {
              headers: xmlHeaders,
              body: `<?xml version="1.0" encoding="utf-8"?>
<D:mkcol xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:set>
    <D:prop>
      <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
      <D:displayname>${escapeXmlText(createName)}</D:displayname>
      <C:supported-calendar-component-set><C:comp name="VEVENT"/></C:supported-calendar-component-set>
    </D:prop>
  </D:set>
</D:mkcol>`,
            })
            p10.mkcolStatus = mc.status
            if (mc.status >= 200 && mc.status < 300) {
              p10.method = 'MKCOL'
              p10.created = true
            }
          }

          if (p10.created) {
            const v = await davRequest('PROPFIND', collUrl, {
              headers: { ...xmlHeaders, Depth: '0' },
              body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/">
  <D:prop>
    <D:resourcetype/>
    <C:supported-calendar-component-set/>
    <D:current-user-privilege-set/>
    <D:displayname/>
    <A:calendar-color/>
  </D:prop>
</D:propfind>`,
            })
            if (v.status === 207 || v.status === 200) {
              const r = parseMultistatus(v.body, collUrl).responses[0]
              p10.verifyIsCalendar = Boolean(r?.isCalendar)
              p10.verifySupportsVevent = Boolean(r?.supportsVevent)
              p10.verifyCanWrite = r?.hasPrivilegeSet ? r.canWrite : null
              p10.verifyDisplayNamePreserved = okPropText(v.body, 'displayname') === createName
              p10.verifyColorFormat = classifyColorFormat(okPropText(v.body, 'calendar-color'))
            }

            const list = await davRequest('PROPFIND', homeSetUrl, {
              headers: { ...xmlHeaders, Depth: '1' },
              body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>`,
            })
            if (list.status === 207 || list.status === 200) {
              p10.listedInHome = parseMultistatus(list.body, homeSetUrl).responses.some(
                (r) => r.href && samePath(r.href, collUrl)
              )
            }

            p10.humanVisibleInApp = await askYesNo(
              `\n[사람 확인 1/4] 네이버 캘린더 앱과 웹(calendar.naver.com)에 '${createName}' 캘린더가 보이나요? (앱은 당겨서 새로고침)`
            )

            const pp = await davRequest('PROPPATCH', collUrl, {
              headers: xmlHeaders,
              body: `<?xml version="1.0" encoding="utf-8"?>
<D:propertyupdate xmlns:D="DAV:" xmlns:A="http://apple.com/ns/ical/">
  <D:set>
    <D:prop>
      <D:displayname>${escapeXmlText(renamedName)}</D:displayname>
      <A:calendar-color>#D97706FF</A:calendar-color>
    </D:prop>
  </D:set>
</D:propertyupdate>`,
            })
            p10.proppatchStatus = pp.status
            if (pp.status === 207) {
              for (const ps of matchTagBlocks(pp.body, 'propstat')) {
                const code = parseHttpStatusLine(firstTagText(ps, 'status'))
                if (hasSelfOrOpenTag(ps, 'displayname')) p10.proppatchDisplayNameOk = code === 200
                if (hasSelfOrOpenTag(ps, 'calendar-color')) p10.proppatchColorOk = code === 200
              }
            } else if (pp.status >= 200 && pp.status < 300) {
              p10.proppatchDisplayNameOk = true
              p10.proppatchColorOk = true
            }
            p10.humanRenameVisible = await askYesNo(
              `[사람 확인 2/4] 그 캘린더 이름이 '${renamedName}'(으)로, 색이 주황색으로 바뀌었나요?`
            )

            const evUid = `calentask-poc-${randomUUID()}`
            const put = await davRequest('PUT', new URL(`${evUid}.ics`, collUrl).toString(), {
              headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' },
              body: buildPocIcs({
                uid: evUid,
                summary: '[Calentask PoC] 생성 캘린더 일정',
                ymd: getKstYmdAfterDays(30),
                sequence: 0,
              }),
            })
            p10.eventPutStatus = put.status
            p10.humanEventVisible = await askYesNo(
              `[사람 확인 3/4] 그 캘린더 안에 30일 뒤 '[Calentask PoC] 생성 캘린더 일정'이 보이나요?`
            )
          }
        } catch (err) {
          p10.error = maskText(err instanceof Error ? err.message : String(err))
        } finally {
          if (p10.created && collUrl) {
            try {
              // 이 실행이 만든 테스트 캘린더 주소인지 다시 확인한 뒤에만 지운다(안의 테스트 일정도 함께 삭제됨)
              if (!collUrl.includes(`/${collName}/`)) {
                throw new Error('테스트 캘린더 주소가 아니어서 삭제하지 않았습니다.')
              }
              const del = await davRequest('DELETE', collUrl)
              p10.deleteStatus = del.status
              const chk = await davRequest('PROPFIND', collUrl, {
                headers: { ...xmlHeaders, Depth: '0' },
                body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>`,
              })
              p10.deleteVerifyStatus = chk.status
              p10.deletedVerified = chk.status === 404 || chk.status === 410
              if (p10.deletedVerified) {
                p10.humanGoneInApp = await askYesNo(
                  '[사람 확인 4/4] 네이버 앱·웹에서 테스트 캘린더가 사라졌나요?'
                )
              }
            } catch (cleanupErr) {
              p10.error = `${p10.error ? `${p10.error} | ` : ''}cleanup: ${maskText(
                cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
              )}`
            }
            if (!p10.deletedVerified) {
              console.error(
                `\n[주의] 테스트 캘린더 삭제를 확인하지 못했습니다. 네이버 캘린더에서 '${renamedName}' 또는 '${createName}' 캘린더를 직접 지워 주세요.`
              )
            }
          }
          p10.verdict = !p10.created
            ? 'NO-GO'
            : p10.humanVisibleInApp === true && p10.deletedVerified && p10.humanGoneInApp !== false
              ? p10.proppatchDisplayNameOk && p10.humanRenameVisible !== false
                ? 'GO'
                : 'CONDITIONAL(생성·삭제만)'
              : 'CONDITIONAL(앱 표시·삭제 확인 필요)'
        }
        summary.probeMkcalendar = p10
      }

      // ── P-11. (--probe-move) 쓰기 가능한 두 캘린더 사이 이동 ──
      if (probes.move) {
        const writableCals = mappedCalendars.filter(
          (c) => c.href && c.supportsVevent && c.canWrite !== false
        )
        const calA = writableCals.find((c) => c.alias === targetCal.alias) || writableCals[0] || null
        const calB = writableCals.find((c) => c !== calA) || null
        const p11 = {
          attempted: Boolean(calA && calB),
          fromAlias: calA?.alias ?? null,
          toAlias: calB?.alias ?? null,
          skippedReason: null,
          serverMove: null,
          appMove: null,
        }

        if (!calA || !calB) {
          p11.skippedReason =
            '쓰기 가능한 VEVENT 캘린더가 둘 이상 있어야 합니다. 네이버 앱에서 테스트용 캘린더를 하나 만든 뒤 다시 실행하세요.'
        } else {
          const hrefA = ensureTrailingSlash(calA.href)
          const hrefB = ensureTrailingSlash(calB.href)
          const nameOf = (cal) => displayNameByHref.get(ensureTrailingSlash(cal.href)) || cal.alias
          const xmlHeaders = { 'Content-Type': 'application/xml; charset=utf-8', Depth: '1' }
          const icsHeaders = { 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' }
          const isGone = (status) => status === 404 || status === 410

          // ① 서버 이동: MOVE → 안 되면 같은 UID PUT + 원본 DELETE
          const sm = {
            createStatus: null,
            moveStatus: null,
            moveSupported: false,
            fallbackPutStatus: null,
            fallbackPutUidConflict: false,
            fallbackDeleteStatus: null,
            oldGetStatus: null,
            newGetStatus: null,
            uidPreserved: null,
            tagPreserved: null,
            uidQueryStatus: null,
            uidPropFilterSupported: null,
            copiesFoundByUidQuery: null,
            humanSingleCopy: null,
            cleanupVerified: false,
            error: null,
          }
          const uid1 = `calentask-poc-move-${randomUUID()}`
          const url1A = new URL(`${uid1}.ics`, hrefA).toString()
          const url1B = new URL(`${uid1}.ics`, hrefB).toString()
          try {
            const c = await davRequest('PUT', url1A, {
              headers: icsHeaders,
              body: buildPocIcs({
                uid: uid1,
                summary: '[Calentask PoC] 서버 이동 테스트',
                ymd: getKstYmdAfterDays(31),
                sequence: 0,
              }),
            })
            sm.createStatus = c.status
            if (c.status >= 200 && c.status < 300) {
              const mv = await davRequest('MOVE', url1A, {
                headers: { Destination: url1B, Overwrite: 'F' },
              })
              sm.moveStatus = mv.status
              sm.moveSupported = mv.status === 201 || mv.status === 204
              if (!sm.moveSupported) {
                const fp = await davRequest('PUT', url1B, {
                  headers: icsHeaders,
                  body: buildPocIcs({
                    uid: uid1,
                    summary: '[Calentask PoC] 서버 이동 테스트',
                    ymd: getKstYmdAfterDays(31),
                    sequence: 1,
                  }),
                })
                sm.fallbackPutStatus = fp.status
                sm.fallbackPutUidConflict = fp.status === 409 || /no-uid-conflict/i.test(fp.body || '')
                if (fp.status >= 200 && fp.status < 300) {
                  sm.fallbackDeleteStatus = (await davRequest('DELETE', url1A)).status
                }
              }

              sm.oldGetStatus = (await davRequest('GET', url1A)).status
              const gb = await davRequest('GET', url1B)
              sm.newGetStatus = gb.status
              if (gb.status === 200) {
                sm.uidPreserved = icsProp(gb.body, 'UID') === uid1
                sm.tagPreserved = icsProp(gb.body, 'X-CALENTASK-ID') === uid1
              }

              let copies = 0
              let queryStatus = null
              for (const h of [hrefA, hrefB]) {
                const r = await davRequest('REPORT', h, { headers: xmlHeaders, body: uidQueryXml(uid1) })
                if (queryStatus === null || r.status !== 207) queryStatus = r.status
                if (r.status === 207) {
                  copies += parseMultistatus(r.body, h).responses.filter(
                    (x) => x.href && x.status !== 404 && !samePath(x.href, h)
                  ).length
                }
              }
              sm.uidQueryStatus = queryStatus
              if (queryStatus === 207) {
                // 걸러지지 않고 전체가 오면(2건 초과) UID 필터를 무시하는 서버다
                sm.uidPropFilterSupported = copies <= 2
                sm.copiesFoundByUidQuery = copies <= 2 ? copies : null
              }

              sm.humanSingleCopy = await askYesNo(
                `\n[사람 확인] 네이버 캘린더 ${kstEventLabel(31)}에 '[Calentask PoC] 서버 이동 테스트' 일정이 딱 한 개만 보이나요? 들어 있는 캘린더: '${nameOf(calB)}'\n  (앱은 늦게 보일 수 있어 당겨서 새로고침하세요. 웹 calendar.naver.com이 더 빠릅니다. 두 개 보이거나 안 보이면 n)`
              )
            }
          } catch (err) {
            sm.error = maskText(err instanceof Error ? err.message : String(err))
          } finally {
            // 두 주소 모두 이 실행의 고유 UID 이름이라 사용자 일정이 아니다
            for (const u of [url1A, url1B]) {
              await davRequest('DELETE', u).catch(() => {})
            }
            const after = await Promise.all(
              [url1A, url1B].map((u) => davRequest('GET', u).catch(() => ({ status: 0 })))
            )
            sm.cleanupVerified = after.every((r) => isGone(r.status))
          }
          p11.serverMove = sm

          // ② 앱 이동: 사용자가 네이버 앱에서 옮긴 결과를 CalDAV로 관찰(Calentask 이동 판정의 근거)
          const am = {
            skipped: false,
            reason: null,
            createStatus: null,
            markerCreateStatus: null,
            syncTokenBeforeA: false,
            syncTokenBeforeB: false,
            userMoved: null,
            oldGetStatus: null,
            aSyncReportsOldHrefGone: null,
            bChangedHrefCount: null,
            foundInB: false,
            hrefKeptSameName: null,
            uidPreserved: null,
            tagPreserved: null,
            copiesTotal: null,
            cleanupVerified: false,
            manualCleanupNeeded: false,
            error: null,
          }
          if (!process.stdin.isTTY) {
            am.skipped = true
            am.reason = '사람 작업(앱에서 옮기기)이 필요해 터미널이 아닌 실행에서는 건너뜁니다.'
          } else {
            const uid2 = `calentask-poc-appmove-${randomUUID()}`
            const url2A = new URL(`${uid2}.ics`, hrefA).toString()
            // 캘린더 이름을 몰라도 옮길 곳을 알 수 있게, 도착 캘린더에 같은 시각 표시 일정을 둔다
            const markerUid = `calentask-poc-marker-${randomUUID()}`
            const markerUrl = new URL(`${markerUid}.ics`, hrefB).toString()
            let foundHrefB = null
            try {
              const c2 = await davRequest('PUT', url2A, {
                headers: icsHeaders,
                body: buildPocIcs({
                  uid: uid2,
                  summary: '[Calentask PoC] 앱 이동 테스트',
                  ymd: getKstYmdAfterDays(32),
                  sequence: 0,
                }),
              })
              am.createStatus = c2.status
              if (c2.status >= 200 && c2.status < 300) {
                const mk = await davRequest('PUT', markerUrl, {
                  headers: icsHeaders,
                  body: buildPocIcs({
                    uid: markerUid,
                    summary: '[Calentask PoC] 이 캘린더로 옮기세요',
                    ymd: getKstYmdAfterDays(32),
                    sequence: 0,
                  }),
                })
                am.markerCreateStatus = mk.status
                const tokenOf = async (h) => {
                  const r = await davRequest('PROPFIND', h, {
                    headers: { 'Content-Type': 'application/xml; charset=utf-8', Depth: '0' },
                    body: `<?xml version="1.0" encoding="utf-8"?>
<D:propfind xmlns:D="DAV:"><D:prop><D:sync-token/></D:prop></D:propfind>`,
                  })
                  if (r.status !== 207 && r.status !== 200) return null
                  return parseMultistatus(r.body, h).responses[0]?.syncToken || null
                }
                const tokA = await tokenOf(hrefA)
                const tokB = await tokenOf(hrefB)
                am.syncTokenBeforeA = Boolean(tokA)
                am.syncTokenBeforeB = Boolean(tokB)

                const answer = await promptLine(
                  [
                    '',
                    `[사람 작업] 네이버 캘린더 ${kstEventLabel(32)}에 일정 두 개가 생겼습니다(앱은 새로고침, 웹이 더 빠름).`,
                    `  ① '[Calentask PoC] 앱 이동 테스트'  — 지금 '${nameOf(calA)}' 캘린더에 있음`,
                    `  ② '[Calentask PoC] 이 캘린더로 옮기세요' — 도착할 '${nameOf(calB)}' 캘린더 표시`,
                    '  ①을 열어 [수정] → [캘린더]에서 ②와 같은 캘린더를 골라 저장한 뒤 Enter를 누르세요.',
                    '  (모르겠으면 s 입력 후 Enter — 건너뛰고 테스트 일정은 자동으로 지웁니다): ',
                  ].join('\n')
                )
                am.userMoved = answer.toLowerCase() !== 's'

                if (am.userMoved) {
                  am.oldGetStatus = (await davRequest('GET', url2A)).status

                  if (tokA) {
                    const r = await davRequest('REPORT', hrefA, {
                      headers: xmlHeaders,
                      body: syncCollectionXmlFrom(tokA),
                    })
                    if (r.status === 207) {
                      am.aSyncReportsOldHrefGone = parseMultistatus(r.body, hrefA).responses.some(
                        (x) => x.href && samePath(x.href, url2A) && isGone(x.status)
                      )
                    }
                  }

                  if (tokB) {
                    const r = await davRequest('REPORT', hrefB, {
                      headers: xmlHeaders,
                      body: syncCollectionXmlFrom(tokB),
                    })
                    if (r.status === 207) {
                      const changed = parseMultistatus(r.body, hrefB)
                        .responses.filter((x) => x.href && !isGone(x.status) && !samePath(x.href, hrefB))
                        .map((x) => x.href)
                      am.bChangedHrefCount = changed.length
                      // 바뀐 항목만, UID·X-CALENTASK-ID 두 속성만 부분 조회(제목·메모는 요청하지 않음)
                      if (changed.length > 0) {
                        const mg = await davRequest('REPORT', hrefB, {
                          headers: xmlHeaders,
                          body: multigetUidTagXml(changed.slice(0, 10)),
                        })
                        if (mg.status === 207) {
                          for (const respBody of matchTagBlocks(mg.body, 'response')) {
                            const raw = firstTagText(respBody, 'href')
                            const data = calendarDataOf(respBody)
                            const u = icsProp(data, 'UID')
                            const t = icsProp(data, 'X-CALENTASK-ID')
                            if (raw && (u === uid2 || t === uid2)) {
                              foundHrefB = new URL(raw, hrefB).toString()
                              am.uidPreserved = u === uid2
                              am.tagPreserved = t === uid2
                            }
                          }
                        }
                      }
                    }
                  }

                  if (!foundHrefB) {
                    // 동기화 토큰을 못 얻었거나 부분 조회가 안 될 때: 같은 파일 이름으로 옮겨졌는지만 확인
                    const sameNameB = new URL(`${uid2}.ics`, hrefB).toString()
                    const gb2 = await davRequest('GET', sameNameB)
                    if (
                      gb2.status === 200 &&
                      (icsProp(gb2.body, 'UID') === uid2 || icsProp(gb2.body, 'X-CALENTASK-ID') === uid2)
                    ) {
                      foundHrefB = sameNameB
                      am.uidPreserved = icsProp(gb2.body, 'UID') === uid2
                      am.tagPreserved = icsProp(gb2.body, 'X-CALENTASK-ID') === uid2
                    }
                  }

                  am.foundInB = Boolean(foundHrefB)
                  am.hrefKeptSameName = foundHrefB
                    ? samePath(foundHrefB, new URL(`${uid2}.ics`, hrefB).toString())
                    : null
                  am.copiesTotal = (am.oldGetStatus === 200 ? 1 : 0) + (foundHrefB ? 1 : 0)
                }
              }
            } catch (err) {
              am.error = maskText(err instanceof Error ? err.message : String(err))
            } finally {
              // 지우는 대상: 원래 주소·표시 일정(이 실행의 고유 UID 이름) + B에서 UID·X-CALENTASK-ID로 확인한 주소뿐
              await davRequest('DELETE', markerUrl).catch(() => {})
              await davRequest('DELETE', url2A).catch(() => {})
              if (foundHrefB) await davRequest('DELETE', foundHrefB).catch(() => {})
              const checks = await Promise.all(
                [url2A, markerUrl, ...(foundHrefB ? [foundHrefB] : [])].map((u) =>
                  davRequest('GET', u).catch(() => ({ status: 0 }))
                )
              )
              am.cleanupVerified = checks.every((r) => isGone(r.status))
              if (am.userMoved && !foundHrefB && am.oldGetStatus !== 200) {
                am.manualCleanupNeeded = true
                console.error(
                  "\n[주의] 옮긴 테스트 일정을 찾지 못했습니다(UID·X-CALENTASK-ID가 모두 바뀌었을 수 있음). 네이버 앱에서 '[Calentask PoC] 앱 이동 테스트' 일정을 직접 지워 주세요."
                )
              }
            }
          }
          p11.appMove = am
        }
        summary.probeMove = p11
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
