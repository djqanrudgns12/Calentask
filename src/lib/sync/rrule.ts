import { RRule, rrulestr, type RRuleSet } from 'rrule'
import { shiftYmd, toZonedYmd, zonedYmdToUtcIso } from '@/lib/google/eventTime'

export const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 86_400_000
const MAX_RRULE_CACHE = 256

const parsedRuleCache = new Map<string, RRule | RRuleSet>()

function getOrParseRRule(spec: string): RRule | RRuleSet {
  const cached = parsedRuleCache.get(spec)
  if (cached) {
    parsedRuleCache.delete(spec)
    parsedRuleCache.set(spec, cached)
    return cached
  }
  const parsed = rrulestr(spec, { cache: false })
  if (parsedRuleCache.size >= MAX_RRULE_CACHE) {
    const oldestKey = parsedRuleCache.keys().next().value
    if (oldestKey !== undefined) {
      parsedRuleCache.delete(oldestKey)
    }
  }
  parsedRuleCache.set(spec, parsed)
  return parsed
}

export function clearRRuleParseCacheForTest(): void {
  parsedRuleCache.clear()
}

export function getRRuleParseCacheSizeForTest(): number {
  return parsedRuleCache.size
}

const SIMPLE_RRULE_REGEX = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;INTERVAL=1)?(;WKST=(MO|SU))?$/i
const RRULE_KEY_ORDER = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYMONTH', 'BYWEEKNO', 'BYYEARDAY', 'BYMONTHDAY', 'BYDAY', 'BYHOUR', 'BYMINUTE', 'BYSECOND', 'BYSETPOS', 'WKST']

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function formatCompactUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  )
}

export function parseMasterActivityId(id: string): string {
  if (!id) return ''
  const idx = id.indexOf('_')
  return idx === -1 ? id : id.slice(0, idx)
}

export function stripRRulePrefix(raw: string): string {
  return raw.trim().replace(/^RRULE:/i, '').trim()
}

/**
 * rrule 직렬화 후처리 + 정규 키 순서 정렬.
 * - 종일 일정의 `UNTIL=YYYYMMDDTHHMMSSZ` -> `UNTIL=YYYYMMDD`
 * - 시간 일정의 `UNTIL=YYYYMMDD` -> KST 23:59:59 UTC `UNTIL=...Z`
 */
export function normalizeRRuleString(raw: string | null | undefined, isAllDay: boolean): string | null {
  if (!raw || !raw.trim()) return null
  const body = stripRRulePrefix(raw)
  const parts = body
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)

  const kv = new Map<string, string>()
  for (const part of parts) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const key = part.slice(0, eq).toUpperCase()
    let val = part.slice(eq + 1).trim()
    if (key === 'UNTIL') {
      const mDateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val)
      const mDateTime = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/i.exec(val)
      if (isAllDay) {
        if (mDateTime) {
          // Z 유무에 따라 KST 날짜 결정
          if (val.toUpperCase().endsWith('Z')) {
            const iso = `${mDateTime[1]}-${mDateTime[2]}-${mDateTime[3]}T${mDateTime[4]}:${mDateTime[5]}:${mDateTime[6]}Z`
            val = toZonedYmd(iso, 'Asia/Seoul').replace(/-/g, '')
          } else {
            val = `${mDateTime[1]}${mDateTime[2]}${mDateTime[3]}`
          }
        } else if (mDateOnly) {
          val = `${mDateOnly[1]}${mDateOnly[2]}${mDateOnly[3]}`
        }
      } else {
        if (mDateOnly) {
          const ymd = `${mDateOnly[1]}-${mDateOnly[2]}-${mDateOnly[3]}`
          val = formatCompactUtc(new Date(zonedYmdToUtcIso(ymd, 'end', 'Asia/Seoul')))
        } else if (mDateTime && !val.toUpperCase().endsWith('Z')) {
          const ymd = `${mDateTime[1]}-${mDateTime[2]}-${mDateTime[3]}`
          const t = `${mDateTime[4]}:${mDateTime[5]}:${mDateTime[6]}+09:00`
          val = formatCompactUtc(new Date(`${ymd}T${t}`))
        } else if (mDateTime) {
          val = `${mDateTime[1]}${mDateTime[2]}${mDateTime[3]}T${mDateTime[4]}${mDateTime[5]}${mDateTime[6]}Z`
        }
      }
    } else if (key === 'INTERVAL') {
      if (val === '1') continue
    } else if (key === 'FREQ' || key === 'WKST') {
      val = val.toUpperCase()
    } else if (key === 'BYDAY') {
      const dayOrder: Record<string, number> = {
        MO: 1,
        TU: 2,
        WE: 3,
        TH: 4,
        FR: 5,
        SA: 6,
        SU: 7,
      }
      val = val
        .toUpperCase()
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean)
        .sort((a, b) => {
          const da = dayOrder[a.slice(-2)] ?? 99
          const db = dayOrder[b.slice(-2)] ?? 99
          return da !== db ? da - db : a.localeCompare(b)
        })
        .join(',')
    }
    kv.set(key, val)
  }

  // COUNT와 UNTIL 공존 금지 (R3②: UNTIL 우선)
  if (kv.has('UNTIL') && kv.has('COUNT')) {
    kv.delete('COUNT')
  }

  const ordered: string[] = []
  for (const key of RRULE_KEY_ORDER) {
    const val = kv.get(key)
    if (val !== undefined) {
      ordered.push(`${key}=${val}`)
      kv.delete(key)
    }
  }
  for (const [key, val] of [...kv.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    ordered.push(`${key}=${val}`)
  }
  return ordered.length > 0 ? ordered.join(';') : null
}

/**
 * rrule.between()에 넣기 위해 +9h(KST 벽시계 가짜 UTC)로 변환한 RRULE 문자열을 만든다.
 */
function toFloatingKstRRule(rruleBody: string): string {
  const parts = stripRRulePrefix(rruleBody)
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)

  return parts
    .map((part) => {
      const eq = part.indexOf('=')
      if (eq === -1) return part
      const key = part.slice(0, eq).toUpperCase()
      const val = part.slice(eq + 1).trim()
      if (key !== 'UNTIL') return part

      const mDateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val)
      if (mDateOnly) {
        return `UNTIL=${mDateOnly[1]}${mDateOnly[2]}${mDateOnly[3]}T235959Z`
      }
      const mUtc = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i.exec(val)
      if (mUtc) {
        const ms = Date.UTC(
          Number(mUtc[1]),
          Number(mUtc[2]) - 1,
          Number(mUtc[3]),
          Number(mUtc[4]),
          Number(mUtc[5]),
          Number(mUtc[6])
        )
        return `UNTIL=${formatCompactUtc(new Date(ms + SEOUL_OFFSET_MS))}`
      }
      const mFloating = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/i.exec(val)
      if (mFloating) {
        return `UNTIL=${mFloating[1]}${mFloating[2]}${mFloating[3]}T${mFloating[4]}${mFloating[5]}${mFloating[6]}Z`
      }
      return part
    })
    .join(';')
}

const SIMPLE_ARITHMETIC_KEYS = new Set(['FREQ', 'INTERVAL', 'UNTIL', 'WKST'])

function parseCompactUtcMs(raw: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(raw)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = Number(m[6])
  const ms = Date.UTC(year, month - 1, day, hour, minute, second)
  const check = new Date(ms)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null
  }
  return ms
}

function tryExpandSimpleDailyWeeklyKst(
  adjustedRRule: string,
  alignedFakeDtstartMs: number,
  fakeRangeStartMs: number,
  fakeRangeEndMs: number,
): Date[] | null {
  if (!adjustedRRule) return null
  const parts = adjustedRRule
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) return null

  const seenKeys = new Set<string>()
  let freq: 'DAILY' | 'WEEKLY' | null = null
  let interval = 1
  let untilMs: number | null = null

  for (const part of parts) {
    const eq = part.indexOf('=')
    if (eq <= 0) return null
    const key = part.slice(0, eq).toUpperCase()
    const val = part.slice(eq + 1).trim()
    if (!SIMPLE_ARITHMETIC_KEYS.has(key) || seenKeys.has(key)) return null
    seenKeys.add(key)

    if (key === 'FREQ') {
      const upper = val.toUpperCase()
      if (upper !== 'DAILY' && upper !== 'WEEKLY') return null
      freq = upper
    } else if (key === 'INTERVAL') {
      if (!/^[1-9]\d*$/.test(val)) return null
      interval = Number(val)
      if (!Number.isSafeInteger(interval) || interval <= 0) return null
    } else if (key === 'UNTIL') {
      const parsedUntil = parseCompactUtcMs(val.toUpperCase())
      if (parsedUntil === null) return null
      untilMs = parsedUntil
    } else if (key === 'WKST') {
      if (!/^(MO|TU|WE|TH|FR|SA|SU)$/i.test(val)) return null
    }
  }

  if (!freq) return null

  const stepMs = (freq === 'WEEKLY' ? 7 : 1) * interval * DAY_MS
  const effectiveEndMs = untilMs !== null ? Math.min(fakeRangeEndMs, untilMs) : fakeRangeEndMs
  if (alignedFakeDtstartMs > effectiveEndMs) return []

  let k = 0
  if (fakeRangeStartMs > alignedFakeDtstartMs) {
    const diff = fakeRangeStartMs - alignedFakeDtstartMs
    const q = Math.floor(diff / stepMs)
    k = alignedFakeDtstartMs + q * stepMs >= fakeRangeStartMs ? q : q + 1
  }

  const out: Date[] = []
  for (let t = alignedFakeDtstartMs + k * stepMs; t <= effectiveEndMs; t += stepMs) {
    out.push(new Date(t - SEOUL_OFFSET_MS))
  }
  return out
}

/**
 * KST(+09:00 고정) 부동 시각으로 반복 인스턴스 시작 Date(실제 UTC) 목록을 전개한다.
 * DTSTART, UNTIL뿐 아니라 rangeStart, rangeEnd도 모두 +9h 이동해 월초/월말 경계를 정확히 맞춘다.
 * - 단순 DAILY/WEEKLY 규칙은 O(k) 산술 점프로 직접 전개한다.
 * - 복합 규칙은 최대 256엔트리 LRU 캐시(`{ cache: false }`)로 재파싱 비용을 줄인다.
 */
export function expandOccurrencesKst(
  dtstartIso: string,
  rruleBody: string,
  rangeStart: Date,
  rangeEnd: Date
): Date[] {
  const startMs = Date.parse(dtstartIso)
  const rangeStartMs = rangeStart.getTime()
  const rangeEndMs = rangeEnd.getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(rangeStartMs) || !Number.isFinite(rangeEndMs)) {
    return []
  }
  const alignedFakeDtstartMs = Math.floor((startMs + SEOUL_OFFSET_MS) / 1000) * 1000
  const fakeRangeStartMs = rangeStartMs + SEOUL_OFFSET_MS
  const fakeRangeEndMs = rangeEndMs + SEOUL_OFFSET_MS
  if (rangeStartMs > rangeEndMs || alignedFakeDtstartMs > fakeRangeEndMs) {
    return []
  }

  const fakeDtstart = new Date(alignedFakeDtstartMs)
  const adjustedRRule = toFloatingKstRRule(rruleBody)

  const fastResult = tryExpandSimpleDailyWeeklyKst(
    adjustedRRule,
    alignedFakeDtstartMs,
    fakeRangeStartMs,
    fakeRangeEndMs,
  )
  if (fastResult !== null) {
    return fastResult
  }

  const rule = getOrParseRRule(`DTSTART:${formatCompactUtc(fakeDtstart)}\nRRULE:${adjustedRRule}`)
  return rule
    .between(new Date(fakeRangeStartMs), new Date(fakeRangeEndMs), true)
    .map((d) => new Date(d.getTime() - SEOUL_OFFSET_MS))
}

/**
 * `THIS_AND_FOLLOWING` 수정/삭제 시 기존 마스터 RRULE을 `occIso` 직전까지로 자른다.
 * - COUNT는 제거하고 UNTIL로 변환한다(COUNT/UNTIL 공존 금지).
 * - 종일: occ 전날 KST `UNTIL=YYYYMMDD`
 * - 시간: `occ - 1초 UTC` `UNTIL=...Z`
 */
export function truncateBefore(rruleBody: string, occIso: string, isAllDay: boolean): string {
  const clean = stripRRulePrefix(rruleBody)
  const targetUntilYmd = shiftYmd(toZonedYmd(occIso, 'Asia/Seoul'), -1)
  const targetUntilDate = isAllDay
    ? new Date(zonedYmdToUtcIso(targetUntilYmd, 'end', 'Asia/Seoul'))
    : new Date(Date.parse(occIso) - 1000)

  try {
    const parsed = rrulestr(`RRULE:${clean}`) as RRule
    const opts = { ...parsed.origOptions }
    delete opts.count
    // 기존 UNTIL이 이미 더 이르면 그 값을 유지한다.
    const nextUntil =
      opts.until && opts.until.getTime() < targetUntilDate.getTime() ? opts.until : targetUntilDate
    const next = new RRule({ ...opts, until: nextUntil })
    const line =
      next
        .toString()
        .split('\n')
        .find((l) => l.toUpperCase().startsWith('RRULE:')) || next.toString()
    return normalizeRRuleString(line, isAllDay) || stripRRulePrefix(line)
  } catch {
    const fallbackUntil = isAllDay
      ? targetUntilYmd.replace(/-/g, '')
      : formatCompactUtc(targetUntilDate)
    const filtered = clean
      .split(';')
      .filter((p) => !/^COUNT=/i.test(p) && !/^UNTIL=/i.test(p))
    filtered.push(`UNTIL=${fallbackUntil}`)
    return filtered.join(';')
  }
}

/**
 * `THIS_AND_FOLLOWING` 분할 시 새 마스터에 남은 `COUNT`를 계산한다(원래 COUNT가 있을 때만).
 */
export function computeRemainingCount(
  rruleBody: string,
  dtstartIso: string,
  occIso: string
): number | null {
  const m = /(?:^|;)COUNT=(\d+)(?:;|$)/i.exec(stripRRulePrefix(rruleBody))
  if (!m) return null
  const origCount = Number(m[1])
  if (!Number.isFinite(origCount) || origCount <= 0) return null

  const startMs = Date.parse(dtstartIso)
  const occMs = Date.parse(occIso)
  if (!Number.isFinite(startMs) || !Number.isFinite(occMs)) return null

  const beforeEnd = new Date(occMs - 1)
  const beforeCount = expandOccurrencesKst(dtstartIso, rruleBody, new Date(startMs), beforeEnd).length
  return Math.max(1, origCount - beforeCount)
}

export function applyRemainingCountIfPresent(
  newRRule: string,
  oldRRule: string,
  oldDtstartIso: string,
  occIso: string,
  isAllDay: boolean
): string {
  const remaining = computeRemainingCount(oldRRule, oldDtstartIso, occIso)
  if (remaining === null) return newRRule
  const clean = stripRRulePrefix(newRRule)
  if (!/(?:^|;)COUNT=\d+/i.test(clean)) return clean
  const updated = clean.replace(/(^|;)COUNT=\d+/i, `$1COUNT=${remaining}`)
  return normalizeRRuleString(updated, isAllDay) || updated
}

export function isSimpleRRule(rrule: string | null | undefined): boolean {
  if (!rrule) return true
  return SIMPLE_RRULE_REGEX.test(stripRRulePrefix(rrule))
}

const DAY_KO: Record<string, string> = {
  MO: '월',
  TU: '화',
  WE: '수',
  TH: '목',
  FR: '금',
  SA: '토',
  SU: '일',
}

export function describeRRuleKo(rrule: string | null | undefined): string {
  if (!rrule) return '반복 안 함'
  const clean = stripRRulePrefix(rrule)
  const kv = new Map<string, string>()
  for (const part of clean.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) kv.set(part.slice(0, eq).toUpperCase(), part.slice(eq + 1).toUpperCase())
  }
  const freq = kv.get('FREQ') || ''
  const interval = Number(kv.get('INTERVAL') || '1')
  const prefix =
    freq === 'DAILY'
      ? interval > 1
        ? `${interval}일마다`
        : '매일'
      : freq === 'WEEKLY'
      ? interval > 1
        ? `${interval}주마다`
        : '매주'
      : freq === 'MONTHLY'
      ? interval > 1
        ? `${interval}개월마다`
        : '매월'
      : freq === 'YEARLY'
      ? interval > 1
        ? `${interval}년마다`
        : '매년'
      : clean

  const byDay = kv.get('BYDAY')
  const dayLabel = byDay
    ? ` (${byDay
        .split(',')
        .map((d) => DAY_KO[d.replace(/^[+-]?\d+/, '')] || d)
        .join('·')})`
    : ''
  const count = kv.get('COUNT') ? `, ${kv.get('COUNT')}회` : ''
  const until = kv.get('UNTIL') ? `, ~${kv.get('UNTIL')?.slice(0, 8)}` : ''
  return `${prefix}${dayLabel}${count}${until}`
}
