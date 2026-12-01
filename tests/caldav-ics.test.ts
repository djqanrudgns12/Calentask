import assert from 'node:assert/strict'
import test from 'node:test'
import { parseIcsBundle, patchOrBuildIcsBundle } from '@/lib/caldav/icsCore'
import { canonicalizeCalDavHref, type LocalSeries } from '@/lib/sync/types'

test('canonicalizeCalDavHref는 절대 URL, 퍼센트 인코딩, 중복 슬래시, 쿼리를 일관 정규화한다', () => {
  assert.equal(
    canonicalizeCalDavHref('https://caldav.calendar.naver.com/caldav/user%40id//calendar/ev1.ics?foo=bar'),
    '/caldav/user@id/calendar/ev1.ics'
  )
  assert.equal(
    canonicalizeCalDavHref('/caldav/myuser/calendar/'),
    '/caldav/myuser/calendar/'
  )
})

test('patchOrBuildIcsBundle은 ATTENDEE·LOCATION·VALARM·X-*·VTIMEZONE을 보존하고 SEQUENCE를 증가시킨다', () => {
  const existingIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Naver//CalDAV//KO',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:naver-preserve-uid-1',
    'SEQUENCE:2',
    'DTSTART;TZID=Asia/Seoul:20260910T100000',
    'DTEND;TZID=Asia/Seoul:20260910T110000',
    'SUMMARY:원래 제목',
    'DESCRIPTION:원래 메모',
    'LOCATION:강남역 회의실 A',
    'ORGANIZER;CN=김철수:mailto:kim@example.com',
    'ATTENDEE;CN=이영희;PARTSTAT=ACCEPTED:mailto:lee@example.com',
    'X-CUSTOM-PROP:keep-me-123',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:알림',
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  const series: LocalSeries = {
    activityId: 'act-preserve-1',
    userId: 'user-1',
    categoryIds: [],
    contentUpdatedAt: '2026-09-10T00:00:00Z',
    master: {
      title: '수정된 한글 제목',
      description: '수정된 메모',
      startTime: '2026-09-10T01:00:00.000Z',
      endTime: '2026-09-10T02:00:00.000Z',
      isAllDay: false,
      rrule: null,
      reminders: [{ method: 'popup', minutes: 15 }],
    },
    overrides: [],
    exdates: [],
  }

  const patched = patchOrBuildIcsBundle({
    series,
    uid: 'naver-preserve-uid-1',
    existingRaw: existingIcs,
    isPrivate: false,
  })

  assert.match(patched, /SEQUENCE:3/)
  assert.match(patched, /X-CALENTASK-ID:act-preserve-1/)
  assert.match(patched, /LOCATION:강남역 회의실 A/)
  assert.match(patched, /ORGANIZER;CN=김철수:mailto:kim@example\.com/)
  assert.match(patched, /ATTENDEE;CN=이영희/)
  assert.match(patched, /X-CUSTOM-PROP:keep-me-123/)
  assert.match(patched, /BEGIN:VALARM/)
  assert.match(patched, /BEGIN:VTIMEZONE/)

  const reparsed = parseIcsBundle(patched, {
    remoteEventId: '/caldav/u/c/act-preserve-1.ics',
    remoteCalendarKey: '/caldav/u/c/',
    readOnly: false,
  })
  assert.ok(reparsed)
  assert.equal(reparsed.master.title, '수정된 한글 제목')
  assert.equal(reparsed.calentaskTagId, 'act-preserve-1')
})

test('최초 생성 PUT 이후 반환된 rawPayload로 2차 패치 시 SEQUENCE가 0 → 1로 증가하고 EXDATE가 override를 이긴다', () => {
  const actId = 'act-first-put-1'
  const baseSeries: LocalSeries = {
    activityId: actId,
    userId: 'u-1',
    categoryIds: [],
    contentUpdatedAt: '2026-09-01T00:00:00Z',
    master: {
      title: '주간 반복',
      description: '',
      startTime: '2026-09-07T01:00:00.000Z',
      endTime: '2026-09-07T02:00:00.000Z',
      isAllDay: false,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      reminders: [],
    },
    overrides: [],
    exdates: [],
  }

  const firstRaw = patchOrBuildIcsBundle({
    series: baseSeries,
    uid: `calentask-${actId}`,
    existingRaw: null,
    isPrivate: false,
  })
  assert.match(firstRaw, /SEQUENCE:0/)
  assert.match(firstRaw, /VTIMEZONE/)

  // 동일 회차(2026-09-14)에 override와 EXDATE가 함께 전달되어도 번들 불변식에 따라 EXDATE만 남기고 override 제외
  const secondSeries: LocalSeries = {
    ...baseSeries,
    master: { ...baseSeries.master, title: '주간 반복(갱신)' },
    overrides: [
      {
        activityId: 'ov-conflict',
        originalStartTime: '2026-09-14T01:00:00.000Z',
        occKey: '2026-09-14T01:00:00Z',
        component: {
          title: '삭제와 겹친 수정',
          description: '',
          startTime: '2026-09-14T02:00:00.000Z',
          endTime: '2026-09-14T03:00:00.000Z',
          isAllDay: false,
          rrule: null,
          reminders: [],
        },
      },
      {
        activityId: 'ov-valid',
        originalStartTime: '2026-09-21T01:00:00.000Z',
        occKey: '2026-09-21T01:00:00Z',
        component: {
          title: '유효한 회차 수정',
          description: '',
          startTime: '2026-09-21T04:00:00.000Z',
          endTime: '2026-09-21T05:00:00.000Z',
          isAllDay: false,
          rrule: null,
          reminders: [],
        },
      },
    ],
    exdates: [{ originalStartTime: '2026-09-14T01:00:00.000Z', occKey: '2026-09-14T01:00:00Z' }],
  }

  const secondRaw = patchOrBuildIcsBundle({
    series: secondSeries,
    uid: `calentask-${actId}`,
    existingRaw: firstRaw,
    isPrivate: false,
  })

  assert.match(secondRaw, /SEQUENCE:1/)
  assert.equal(secondRaw.includes('삭제와 겹친 수정'), false)
  assert.equal(secondRaw.includes('유효한 회차 수정'), true)

  const reparsed = parseIcsBundle(secondRaw, {
    remoteEventId: `/caldav/u/cal/${actId}.ics`,
    remoteCalendarKey: '/caldav/u/cal/',
    readOnly: false,
  })
  assert.ok(reparsed)
  assert.deepEqual(reparsed.exdates, ['2026-09-14T01:00:00Z'])
  assert.ok(reparsed.overrides['2026-09-21T01:00:00Z'])
  assert.equal(reparsed.overrides['2026-09-14T01:00:00Z'], undefined)
})
