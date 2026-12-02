import ICAL from 'ical.js'
import { fromGoogleAllDayRange, shiftYmd, toGoogleAllDayRange, toZonedYmd, zonedYmdToUtcIso } from '@/lib/google/eventTime'
import {
  normalizeLocation,
  normalizeReminders,
  type ProjectedComponent,
  type ProjectedSeries,
} from '@/lib/sync/projection'
import { normalizeRRuleString, stripRRulePrefix } from '@/lib/sync/rrule'
import {
  canonicalizeCalDavHref,
  normalizeKstAllDayMidnight,
  occKeyToUtcIso,
  toOccKey,
  type CanonicalComponent,
  type CanonicalSeries,
  type LocalSeries,
  type OccKey,
} from '@/lib/sync/types'

const pad2 = (n: number) => String(n).padStart(2, '0')

const SEOUL_VTIMEZONE_ICS = [
  'BEGIN:VTIMEZONE',
  'TZID:Asia/Seoul',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0900',
  'TZOFFSETTO:+0900',
  'TZNAME:KST',
  'DTSTART:19700101T000000',
  'END:STANDARD',
  'END:VTIMEZONE',
].join('\r\n')

const TZ_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>()

function getTzFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = TZ_FORMATTER_CACHE.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    TZ_FORMATTER_CACHE.set(timeZone, fmt)
  }
  return fmt
}

function zonedDateTimeToUtcIso(
  parts: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  timeZone: string
): string {
  const wallMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, 0)
  const offsetAt = (ms: number) => {
    const map: Record<string, string> = {}
    for (const p of getTzFormatter(timeZone).formatToParts(new Date(ms))) {
      map[p.type] = p.value
    }
    const hour = map.hour === '24' ? 0 : Number(map.hour)
    return Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), hour, Number(map.minute), Number(map.second)) - ms
  }
  try {
    let instant = wallMs - offsetAt(wallMs)
    instant = wallMs - offsetAt(instant)
    return new Date(instant).toISOString()
  } catch {
    // 알려지지 않은 비표준 TZID는 KST(+09:00) 폴백
    return new Date(wallMs - 9 * 60 * 60 * 1000).toISOString()
  }
}

function resolveIcalTimeToUtcIso(
  prop: ICAL.Property | null,
  val: ICAL.Time | null | undefined
): { iso: string; isAllDay: boolean; ymd: string } | null {
  if (!val) return null
  const ymd = `${val.year}-${pad2(val.month)}-${pad2(val.day)}`
  if (val.isDate) {
    return {
      iso: zonedYmdToUtcIso(ymd, 'start', 'Asia/Seoul'),
      isAllDay: true,
      ymd,
    }
  }

  const paramTzid = (prop?.getParameter('tzid') as string | undefined)?.trim()
  const zoneTzid = (val.zone?.tzid || '').trim()
  const rawStr = val.toString()

  if (rawStr.endsWith('Z') || zoneTzid.toUpperCase() === 'UTC' || zoneTzid.toUpperCase() === 'GMT') {
    const ms = Date.UTC(val.year, val.month - 1, val.day, val.hour, val.minute, val.second, 0)
    return { iso: new Date(ms).toISOString(), isAllDay: false, ymd }
  }

  const effectiveTz = paramTzid || (zoneTzid && zoneTzid !== 'floating' ? zoneTzid : 'Asia/Seoul')
  return {
    iso: zonedDateTimeToUtcIso(
      {
        year: val.year,
        month: val.month,
        day: val.day,
        hour: val.hour,
        minute: val.minute,
        second: val.second,
      },
      effectiveTz
    ),
    isAllDay: false,
    ymd,
  }
}

function parseVeventTimes(vevent: ICAL.Component): {
  startTime: string
  endTime: string
  isAllDay: boolean
} | null {
  const startProp = vevent.getFirstProperty('dtstart')
  const startVal = startProp?.getFirstValue() as ICAL.Time | undefined
  const parsedStart = resolveIcalTimeToUtcIso(startProp, startVal)
  if (!parsedStart) return null

  const endProp = vevent.getFirstProperty('dtend')
  const endVal = endProp?.getFirstValue() as ICAL.Time | undefined
  const parsedEnd = resolveIcalTimeToUtcIso(endProp, endVal)

  if (parsedStart.isAllDay) {
    let endDateExclusive = parsedEnd?.ymd
    if (!endDateExclusive) {
      const durProp = vevent.getFirstPropertyValue('duration') as ICAL.Duration | undefined
      if (durProp && typeof durProp.toSeconds === 'function') {
        const durDays =
          durProp.days || durProp.weeks
            ? Math.max(1, (durProp.weeks || 0) * 7 + (durProp.days || 0))
            : Math.max(1, Math.round(Math.max(0, durProp.toSeconds()) / 86_400))
        endDateExclusive = shiftYmd(parsedStart.ymd, durDays)
      } else {
        endDateExclusive = shiftYmd(parsedStart.ymd, 1)
      }
    }
    const range = fromGoogleAllDayRange(parsedStart.ymd, endDateExclusive, 'Asia/Seoul')
    return {
      startTime: range.start,
      endTime: range.end,
      isAllDay: true,
    }
  }

  if (parsedEnd) {
    const sMs = Date.parse(parsedStart.iso)
    const eMs = Date.parse(parsedEnd.iso)
    return {
      startTime: parsedStart.iso,
      endTime: (eMs < sMs ? parsedStart.iso : parsedEnd.iso),
      isAllDay: false,
    }
  }

  // DURATION 폴백 또는 +1시간
  const durProp = vevent.getFirstPropertyValue('duration') as ICAL.Duration | undefined
  if (durProp && typeof durProp.toSeconds === 'function') {
    const endMs = Date.parse(parsedStart.iso) + Math.max(0, durProp.toSeconds() * 1000)
    return { startTime: parsedStart.iso, endTime: new Date(endMs).toISOString(), isAllDay: false }
  }

  return {
    startTime: parsedStart.iso,
    endTime: new Date(Date.parse(parsedStart.iso) + 60 * 60 * 1000).toISOString(),
    isAllDay: false,
  }
}

/**
 * Calentask가 1급 알림으로 파싱/교체할 수 있는 DISPLAY + 상대 시작 기준(secs <= 0) VALARM인지 판별한다.
 * AUDIO / EMAIL / RELATED=END / VALUE=DATE-TIME / 양수 DURATION은 null을 반환해 원형 보존 대상이 된다 (C5).
 */
function parseManagedDisplayAlarm(
  alarm: ICAL.Component
): { method: 'popup'; minutes: number } | null {
  const action = String(alarm.getFirstPropertyValue('action') || 'DISPLAY').trim().toUpperCase()
  if (action !== 'DISPLAY') return null

  const triggerProp = alarm.getFirstProperty('trigger')
  if (!triggerProp) return null

  const related = String(triggerProp.getParameter('related') || 'START').trim().toUpperCase()
  if (related === 'END') return null

  const valueType = String(triggerProp.getParameter('value') || '').trim().toUpperCase()
  if (valueType === 'DATE-TIME') return null

  const triggerVal = triggerProp.getFirstValue() as
    | (ICAL.Duration & { year?: number })
    | undefined
  if (!triggerVal || typeof triggerVal.toSeconds !== 'function' || typeof triggerVal.year === 'number') {
    return null
  }

  const secs = triggerVal.toSeconds()
  if (!Number.isFinite(secs) || secs > 0) return null

  const minutes = Math.round(Math.abs(secs) / 60)
  if (minutes > 40320) return null

  return { method: 'popup', minutes }
}

function parseVeventAlarms(vevent: ICAL.Component): Array<{ method?: string; minutes: number }> {
  const alarms = vevent.getAllSubcomponents('valarm')
  const result: Array<{ method?: string; minutes: number }> = []
  for (const alarm of alarms) {
    const parsed = parseManagedDisplayAlarm(alarm)
    if (parsed) {
      result.push(parsed)
    }
  }
  return result
}

function parseVeventComponent(vevent: ICAL.Component): CanonicalComponent | null {
  const times = parseVeventTimes(vevent)
  if (!times) return null

  const title = String(vevent.getFirstPropertyValue('summary') || '')
  const description = String(vevent.getFirstPropertyValue('description') || '')
  const locationRaw = vevent.getFirstPropertyValue('location')
  const location = locationRaw ? String(locationRaw).trim() || null : null
  const rruleRaw = vevent.getFirstPropertyValue('rrule')
  const rrule = rruleRaw ? normalizeRRuleString(String(rruleRaw), times.isAllDay) : null
  const reminders = parseVeventAlarms(vevent)

  return {
    title,
    description,
    location,
    startTime: times.startTime,
    endTime: times.endTime,
    isAllDay: times.isAllDay,
    rrule,
    reminders,
  }
}

/**
 * `.ics` 본문을 `CanonicalSeries` 번들로 파싱한다.
 * - 마스터 + `RECURRENCE-ID` override + `EXDATE` + `RDATE` 보존
 * - `RECURRENCE-ID;RANGE=THISANDFUTURE` 감지 시 `unsupportedRangeFuture: true` 플래그 표시
 */
export function parseIcsBundle(
  rawIcs: string,
  meta: {
    remoteEventId: string
    remoteCalendarKey: string
    etag?: string | null
    readOnly: boolean
  }
): CanonicalSeries | null {
  const jcal = ICAL.parse(rawIcs)
  const vcalendar = new ICAL.Component(jcal)
  const vevents = vcalendar.getAllSubcomponents('vevent')
  if (vevents.length === 0) return null

  const masterVevent =
    vevents.find((v) => !v.hasProperty('recurrence-id')) || vevents[0]
  const masterComp = parseVeventComponent(masterVevent)
  if (!masterComp) return null

  const uid = String(masterVevent.getFirstPropertyValue('uid') || '')
  const tagProp = masterVevent.getFirstPropertyValue('x-calentask-id')
  const calentaskTagId = tagProp ? String(tagProp).trim() || null : null

  let latestUpdatedIso: string | null = null
  for (const v of vevents) {
    const lmProp = v.getFirstProperty('last-modified') || v.getFirstProperty('dtstamp')
    const lmVal = lmProp?.getFirstValue() as ICAL.Time | undefined
    const parsedLm = resolveIcalTimeToUtcIso(lmProp, lmVal)
    if (parsedLm && (!latestUpdatedIso || parsedLm.iso > latestUpdatedIso)) {
      latestUpdatedIso = parsedLm.iso
    }
  }

  const exdatesSet = new Set<OccKey>()
  for (const exProp of masterVevent.getAllProperties('exdate')) {
    const values = exProp.getValues() as ICAL.Time[]
    for (const val of values) {
      const resolved = resolveIcalTimeToUtcIso(exProp, val)
      if (resolved) {
        exdatesSet.add(toOccKey(resolved.iso, masterComp.isAllDay))
      }
    }
  }

  const preservedRecurrence: string[] = []
  for (const rdateProp of masterVevent.getAllProperties('rdate')) {
    preservedRecurrence.push(rdateProp.toICALString())
  }

  const overrides: Record<OccKey, CanonicalComponent | 'cancelled'> = {}
  let unsupportedRangeFuture = false

  for (const v of vevents) {
    if (v === masterVevent) continue
    const recProp = v.getFirstProperty('recurrence-id')
    if (!recProp) continue

    const rangeParam = String(recProp.getParameter('range') || '').toUpperCase()
    if (rangeParam === 'THISANDFUTURE') {
      unsupportedRangeFuture = true
    }

    const recVal = recProp.getFirstValue() as ICAL.Time | undefined
    const resolvedRec = resolveIcalTimeToUtcIso(recProp, recVal)
    if (!resolvedRec) continue

    const occKey = toOccKey(resolvedRec.iso, masterComp.isAllDay)
    const status = String(v.getFirstPropertyValue('status') || '').toUpperCase()
    if (status === 'CANCELLED') {
      exdatesSet.add(occKey)
      delete overrides[occKey]
      continue
    }

    const ovComp = parseVeventComponent(v)
    if (ovComp && !exdatesSet.has(occKey)) {
      overrides[occKey] = ovComp
    }
  }

  return {
    uid: uid || meta.remoteEventId,
    remoteEventId: canonicalizeCalDavHref(meta.remoteEventId),
    remoteCalendarKey: canonicalizeCalDavHref(meta.remoteCalendarKey),
    etag: meta.etag ?? null,
    remoteUpdatedAt: latestUpdatedIso,
    readOnly: meta.readOnly,
    calentaskTagId,
    master: masterComp,
    overrides,
    exdates: [...exdatesSet].sort(),
    preservedRecurrence,
    rawPayload: rawIcs,
    unsupportedRangeFuture,
  }
}

function setIcalTimeProperty(
  vevent: ICAL.Component,
  propName: string,
  utcIso: string,
  isAllDay: boolean,
  allDayYmd?: string
): void {
  vevent.removeAllProperties(propName)
  const prop = new ICAL.Property(propName, vevent)
  if (isAllDay) {
    const ymd = allDayYmd || toZonedYmd(utcIso, 'Asia/Seoul')
    prop.setValue(ICAL.Time.fromDateString(ymd))
  } else {
    const [ymd, hms] = utcIsoToKstParts(utcIso)
    prop.setParameter('tzid', 'Asia/Seoul')
    prop.setValue(
      ICAL.Time.fromData({
        year: Number(ymd.slice(0, 4)),
        month: Number(ymd.slice(5, 7)),
        day: Number(ymd.slice(8, 10)),
        hour: hms.hour,
        minute: hms.minute,
        second: hms.second,
        isDate: false,
      })
    )
  }
  vevent.addProperty(prop)
}

function utcIsoToKstParts(utcIso: string): [string, { hour: number; minute: number; second: number }] {
  const ms = Date.parse(utcIso)
  const kst = new Date((Number.isFinite(ms) ? ms : Date.now()) + 9 * 60 * 60 * 1000)
  const ymd = `${kst.getUTCFullYear()}-${pad2(kst.getUTCMonth() + 1)}-${pad2(kst.getUTCDate())}`
  return [
    ymd,
    {
      hour: kst.getUTCHours(),
      minute: kst.getUTCMinutes(),
      second: kst.getUTCSeconds(),
    },
  ]
}

function applyComponentToVevent(
  vevent: ICAL.Component,
  comp: CanonicalComponent,
  opts: {
    uid: string
    activityId: string
    isPrivate: boolean
    includeReminders?: boolean
    includeLocation?: boolean
    baseLocation?: string | null
    recurrenceOcc?: { occKey: OccKey; masterIsAllDay: boolean }
    preservedRecurrence?: string[]
    exdates?: string[]
  }
): void {
  vevent.updatePropertyWithValue('uid', opts.uid)
  vevent.updatePropertyWithValue('summary', opts.isPrivate ? '바쁨' : comp.title || '')

  const nextDesc = opts.isPrivate ? '' : comp.description || ''
  if (nextDesc) {
    vevent.updatePropertyWithValue('description', nextDesc)
  } else {
    vevent.removeAllProperties('description')
  }

  // Phase 3: 비공개 시 LOCATION/GEO 항상 제거, 그 외 includeLocation=true일 때 3-way 규칙으로 갱신/보존
  if (opts.isPrivate) {
    vevent.removeAllProperties('location')
    vevent.removeAllProperties('geo')
  } else if (opts.includeLocation) {
    const prevLoc = normalizeLocation(String(vevent.getFirstPropertyValue('location') || ''))
    const nextLoc = normalizeLocation(comp.location)
    const baseLoc = normalizeLocation(opts.baseLocation)
    if (nextLoc) {
      if (nextLoc !== prevLoc) {
        vevent.updatePropertyWithValue('location', nextLoc)
        vevent.removeAllProperties('geo')
      }
    } else if (baseLoc) {
      vevent.removeAllProperties('location')
      vevent.removeAllProperties('geo')
    }
  }

  // CLASS 처리 (F3: 비공개 -> PUBLIC 전환 시에만 명시해 기존 CONFIDENTIAL 등 불필요 덮어쓰기 방지)
  const existingClass = String(vevent.getFirstPropertyValue('class') || '').trim().toUpperCase()
  if (opts.isPrivate) {
    vevent.updatePropertyWithValue('class', 'PRIVATE')
  } else if (existingClass === 'PRIVATE') {
    vevent.updatePropertyWithValue('class', 'PUBLIC')
  }

  vevent.updatePropertyWithValue('x-calentask-id', opts.activityId)

  if (comp.isAllDay) {
    const range = toGoogleAllDayRange(comp.startTime, comp.endTime, 'Asia/Seoul')
    setIcalTimeProperty(vevent, 'dtstart', comp.startTime, true, range.start)
    setIcalTimeProperty(vevent, 'dtend', comp.endTime, true, range.end)
  } else {
    setIcalTimeProperty(vevent, 'dtstart', comp.startTime, false)
    setIcalTimeProperty(vevent, 'dtend', comp.endTime, false)
  }

  // VALARM 부분 교체 (C5): 읽을 수 있는 DISPLAY & 시작 기준(secs<=0)만 교체, 나머지(AUDIO/EMAIL/END/DATE-TIME) 보존
  if (opts.includeReminders) {
    for (const alarm of vevent.getAllSubcomponents('valarm')) {
      if (parseManagedDisplayAlarm(alarm) !== null) {
        vevent.removeSubcomponent(alarm)
      }
    }
    const normalizedAlarms = normalizeReminders(comp.reminders, {
      includeReminders: true,
      provider: 'naver_caldav',
      reminderMethodPolicy: 'caldav_display',
    })
    for (const rem of normalizedAlarms) {
      const alarm = new ICAL.Component('valarm')
      alarm.updatePropertyWithValue('action', 'DISPLAY')
      alarm.updatePropertyWithValue(
        'description',
        opts.isPrivate ? '바쁨' : comp.title || '일정 알림'
      )
      const triggerProp = new ICAL.Property('trigger', alarm)
      triggerProp.setValue(
        ICAL.Duration.fromString(rem.minutes === 0 ? 'PT0S' : `-PT${rem.minutes}M`)
      )
      alarm.addProperty(triggerProp)
      vevent.addSubcomponent(alarm)
    }
  }

  // 비공개 시 보존된 비표준 VALARM(AUDIO/EMAIL 등)의 DESCRIPTION/SUMMARY도 마스킹
  if (opts.isPrivate) {
    for (const alarm of vevent.getAllSubcomponents('valarm')) {
      if (alarm.hasProperty('description')) {
        alarm.updatePropertyWithValue('description', '바쁨')
      }
      if (alarm.hasProperty('summary')) {
        alarm.updatePropertyWithValue('summary', '바쁨')
      }
    }
  }

  // SEQUENCE++, DTSTAMP, LAST-MODIFIED
  const currentSeq = Number(vevent.getFirstPropertyValue('sequence') ?? -1)
  vevent.updatePropertyWithValue('sequence', Number.isFinite(currentSeq) && currentSeq >= 0 ? currentSeq + 1 : 0)

  const now = ICAL.Time.fromJSDate(new Date(), true)
  vevent.updatePropertyWithValue('dtstamp', now)
  vevent.updatePropertyWithValue('last-modified', now)

  if (opts.recurrenceOcc) {
    // override VEVENT는 RRULE/EXDATE를 갖지 않으며 RECURRENCE-ID 형식은 마스터와 동일해야 함
    vevent.removeAllProperties('rrule')
    vevent.removeAllProperties('exdate')
    const occUtc = occKeyToUtcIso(opts.recurrenceOcc.occKey, opts.recurrenceOcc.masterIsAllDay)
    setIcalTimeProperty(
      vevent,
      'recurrence-id',
      occUtc,
      opts.recurrenceOcc.masterIsAllDay,
      opts.recurrenceOcc.masterIsAllDay ? opts.recurrenceOcc.occKey.slice(0, 10) : undefined
    )
    return
  }

  // 마스터 VEVENT: RRULE + EXDATE + RDATE 보존
  vevent.removeAllProperties('rrule')
  if (comp.rrule) {
    const normalized = normalizeRRuleString(comp.rrule, comp.isAllDay)
    if (normalized) {
      const rruleProp = new ICAL.Property('rrule', vevent)
      rruleProp.setValue(ICAL.Recur.fromString(stripRRulePrefix(normalized)))
      vevent.addProperty(rruleProp)
    }
  }

  vevent.removeAllProperties('exdate')
  for (const exKey of (opts.exdates || []).sort()) {
    const exUtc = occKeyToUtcIso(exKey, comp.isAllDay)
    const prop = new ICAL.Property('exdate', vevent)
    if (comp.isAllDay) {
      prop.setValue(ICAL.Time.fromDateString(exKey.slice(0, 10)))
    } else {
      const [ymd, hms] = utcIsoToKstParts(exUtc)
      prop.setParameter('tzid', 'Asia/Seoul')
      prop.setValue(
        ICAL.Time.fromData({
          year: Number(ymd.slice(0, 4)),
          month: Number(ymd.slice(5, 7)),
          day: Number(ymd.slice(8, 10)),
          hour: hms.hour,
          minute: hms.minute,
          second: hms.second,
          isDate: false,
        })
      )
    }
    vevent.addProperty(prop)
  }

  if (opts.preservedRecurrence && opts.preservedRecurrence.length > 0) {
    vevent.removeAllProperties('rdate')
    for (const rawLine of opts.preservedRecurrence) {
      try {
        const parsedLine = ICAL.parse(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${rawLine}\r\nEND:VEVENT\r\nEND:VCALENDAR`)
        const dummy = new ICAL.Component(parsedLine).getFirstSubcomponent('vevent')
        const rdateProp = dummy?.getFirstProperty('rdate')
        if (rdateProp) vevent.addProperty(rdateProp)
      } catch {
        // 보존 줄 파싱 불가 시 무시
      }
    }
  }
}

/**
 * 마지막 pull(또는 최초 PUT)의 `existingRaw` `.ics`를 AST 패치하거나,
 * 신규 생성 시 `VCALENDAR` + `VTIMEZONE Asia/Seoul` + `VEVENT` 번들을 생성한다.
 * - `existingRaw`가 있는데 파싱이 실패하면 원본 보존을 위해 에러를 던진다(덮어쓰기 금지).
 */
export function patchOrBuildIcsBundle(input: {
  series: LocalSeries
  uid: string
  existingRaw?: string | null
  isPrivate: boolean
  includeReminders?: boolean
  includeLocation?: boolean
  baseSnapshot?: ProjectedSeries | null
  preservedRecurrence?: string[]
}): string {
  const {
    series,
    uid,
    existingRaw,
    isPrivate,
    includeReminders = false,
    includeLocation = false,
    baseSnapshot = null,
    preservedRecurrence,
  } = input
  const masterIsAllDay = Boolean(series.master.isAllDay)

  // 번들 불변식: 같은 회차에 EXDATE와 override가 공존할 수 없음(EXDATE 우선)
  const exdateSet = new Set<OccKey>(
    (series.exdates || []).map((ex) =>
      toOccKey(ex.occKey || normalizeKstAllDayMidnight(ex.originalStartTime), masterIsAllDay)
    )
  )
  const cleanExdates = [...exdateSet].sort()
  const activeOverrides = (series.overrides || [])
    .map((ov) => ({
      ...ov,
      occKey: toOccKey(ov.occKey || ov.originalStartTime, masterIsAllDay),
    }))
    .filter((ov) => !exdateSet.has(ov.occKey))

  let vcal: ICAL.Component
  if (existingRaw && existingRaw.trim()) {
    try {
      vcal = new ICAL.Component(ICAL.parse(existingRaw))
    } catch (err) {
      throw new Error(`기존 ICS 원본 파싱 실패(원본 보호): ${err instanceof Error ? err.message : String(err)}`)
    }
  } else {
    const freshCal = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Calentask//KO\r\n${SEOUL_VTIMEZONE_ICS}\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nEND:VEVENT\r\nEND:VCALENDAR`
    vcal = new ICAL.Component(ICAL.parse(freshCal))
  }

  // 마스터 또는 예외 override 중 하나라도 시간 일정이면 VTIMEZONE Asia/Seoul 보장 (BUG-14)
  const needsSeoulTz = !masterIsAllDay || activeOverrides.some((ov) => !ov.component.isAllDay)
  const hasSeoulTz = vcal
    .getAllSubcomponents('vtimezone')
    .some((tz) => String(tz.getFirstPropertyValue('tzid') || '') === 'Asia/Seoul')
  if (!hasSeoulTz && needsSeoulTz) {
    const tzComp = new ICAL.Component(ICAL.parse(`BEGIN:VCALENDAR\r\n${SEOUL_VTIMEZONE_ICS}\r\nEND:VCALENDAR`)).getFirstSubcomponent('vtimezone')
    if (tzComp) vcal.addSubcomponent(tzComp)
  }

  const allVevents = vcal.getAllSubcomponents('vevent')
  let masterVevent = allVevents.find((v) => !v.hasProperty('recurrence-id'))
  if (!masterVevent) {
    masterVevent = new ICAL.Component('vevent')
    vcal.addSubcomponent(masterVevent)
  }

  applyComponentToVevent(masterVevent, series.master, {
    uid,
    activityId: series.activityId,
    isPrivate,
    includeReminders,
    includeLocation,
    baseLocation: baseSnapshot?.master?.location ?? null,
    exdates: cleanExdates,
    preservedRecurrence,
  })

  // 기존 override VEVENT 맵핑 (외부 속성 보존 위해 매칭되는 VEVENT 재사용)
  const existingOvByKey = new Map<OccKey, ICAL.Component>()
  for (const v of allVevents) {
    if (v === masterVevent) continue
    const recProp = v.getFirstProperty('recurrence-id')
    if (!recProp) continue
    const recVal = recProp.getFirstValue() as ICAL.Time | undefined
    const resolved = resolveIcalTimeToUtcIso(recProp, recVal)
    if (resolved) {
      existingOvByKey.set(toOccKey(resolved.iso, masterIsAllDay), v)
    }
    vcal.removeSubcomponent(v)
  }

  for (const ov of activeOverrides) {
    const ovVevent = existingOvByKey.get(ov.occKey) || new ICAL.Component('vevent')
    const baseOv = baseSnapshot?.overrides?.[ov.occKey]
    const ovBaseLocation =
      baseOv && baseOv !== 'cancelled' ? (baseOv as ProjectedComponent).location ?? null : null
    applyComponentToVevent(ovVevent, { ...ov.component, rrule: null }, {
      uid,
      activityId: series.activityId,
      isPrivate,
      includeReminders,
      includeLocation,
      baseLocation: ovBaseLocation,
      recurrenceOcc: { occKey: ov.occKey, masterIsAllDay },
    })
    vcal.addSubcomponent(ovVevent)
  }

  return vcal.toString()
}

/** ICS 본문에서 첫 UID 값을 꺼낸다(접힌 줄 펼침, 매개변수 허용). 한 리소스의 VEVENT는 UID를 공유한다. */
export function extractIcsUid(ics: string): string | null {
  return extractIcsProperty(ics, 'UID')
}

/** ICS 본문에서 Calentask가 심은 활동 ID(`X-CALENTASK-ID`)를 꺼낸다. */
export function extractIcsCalentaskTag(ics: string): string | null {
  return extractIcsProperty(ics, 'X-CALENTASK-ID')
}

function extractIcsProperty(ics: string, name: string): string | null {
  const unfolded = ics.replace(/\r?\n[ \t]/g, '')
  const escaped = name.replace(/[-]/g, '\\-')
  const m = unfolded.match(new RegExp(`^${escaped}(?:;[^:\\r\\n]*)?:(.*)$`, 'im'))
  const value = m?.[1]?.trim()
  return value ? value : null
}
