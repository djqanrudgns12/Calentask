import assert from 'node:assert/strict'
import test from 'node:test'
import {
  normalizeTitle,
  normalizeDescription,
  projectComponent,
  projectLocalSeries,
  projectRemoteSeries,
  hashProjection,
} from '@/lib/sync/projection'
import type { CanonicalSeries, LocalSeries } from '@/lib/sync/types'

test('제목 NFC 공백 정규화와 설명 CRLF/끝 공백 정규화를 수행한다', () => {
  const nfd = '한글 일정'.normalize('NFD')
  assert.equal(normalizeTitle(`  ${nfd}  `), '한글 일정')
  assert.equal(normalizeDescription('첫째 줄\r\n둘째 줄\r셋째 줄   \n\n'), '첫째 줄\n둘째 줄\n셋째 줄')
})

test('단순·복합 RRULE 순서가 달라도 동일 투영으로 정규화한다', () => {
  const a = projectComponent(
    {
      title: '팀 회의',
      description: '안건\r\n1. 일정 공유',
      startTime: '2026-09-01T01:00:00.000Z',
      endTime: '2026-09-01T02:00:00.000Z',
      isAllDay: false,
      rrule: 'RRULE:BYDAY=WE,MO;INTERVAL=1;FREQ=WEEKLY',
      reminders: [
        { method: 'popup', minutes: 30 },
        { method: 'email', minutes: 10 },
      ],
    },
    { includeReminders: true, isPrivate: false }
  )

  const b = projectComponent(
    {
      title: '  팀 회의 ',
      description: '안건\n1. 일정 공유  ',
      startTime: '2026-09-01T01:00:00.500Z',
      endTime: '2026-09-01T02:00:00.900Z',
      isAllDay: false,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE',
      reminders: [
        { method: 'EMAIL', minutes: 10 },
        { method: 'popup', minutes: 30 },
      ],
    },
    { includeReminders: true, isPrivate: false }
  )

  assert.equal(hashProjection(a), hashProjection(b))
})

test('종일 일정은 KST 기준 시작일과 배타적 종료일로 투영한다', () => {
  // 2026-08-02 00:00:00 KST (= 2026-08-01T15:00:00Z) ~ 2026-08-03 23:59:59 KST (= 2026-08-03T14:59:59Z)
  const projected = projectComponent(
    {
      title: '여름 휴가',
      description: '',
      startTime: '2026-08-01T15:00:00.000Z',
      endTime: '2026-08-03T14:59:59.000Z',
      isAllDay: true,
      rrule: null,
      reminders: [],
    },
    { includeReminders: false, isPrivate: false }
  )

  assert.equal(projected.timing.isAllDay, true)
  assert.equal(projected.timing.startDate, '2026-08-02')
  assert.equal(projected.timing.endDateExclusive, '2026-08-04')
})

test('비공개(isPrivate=true) 마스킹 시 제목은 바쁨, 설명은 빈 문자열로 투영하며 원본은 변형하지 않는다', () => {
  const input = {
    title: '중요 병원 진료',
    description: '비공개 메모',
    startTime: '2026-09-10T05:00:00.000Z',
    endTime: '2026-09-10T06:00:00.000Z',
    isAllDay: false,
    rrule: null,
    reminders: [],
  }
  const masked = projectComponent(input, { includeReminders: true, isPrivate: true })
  assert.equal(masked.title, '바쁨')
  assert.equal(masked.description, '')
  assert.equal(input.title, '중요 병원 진료')
  assert.equal(input.description, '비공개 메모')
})

test('동일한 시리즈는 로컬·Google·CalDAV 원격 투영이 완전히 동일한 해시를 생성한다', () => {
  const local: LocalSeries = {
    activityId: 'act-1',
    userId: 'user-1',
    categoryIds: ['cat-1'],
    contentUpdatedAt: '2026-09-01T00:00:00.000Z',
    master: {
      title: '주간 리뷰',
      description: '내용\r\n체크리스트',
      startTime: '2026-09-07T01:00:00.000Z',
      endTime: '2026-09-07T02:00:00.000Z',
      isAllDay: false,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      reminders: [{ method: 'popup', minutes: 10 }],
    },
    overrides: [
      {
        activityId: 'ov-1',
        originalStartTime: '2026-09-14T01:00:00.000Z',
        occKey: '2026-09-14T01:00:00Z',
        component: {
          title: '추석 전 리뷰',
          description: '시간 조정',
          startTime: '2026-09-14T03:00:00.000Z',
          endTime: '2026-09-14T04:00:00.000Z',
          isAllDay: false,
          rrule: null,
          reminders: [],
        },
      },
    ],
    exdates: [{ originalStartTime: '2026-09-21T01:00:00.000Z', occKey: '2026-09-21T01:00:00Z' }],
  }

  const googleRemote: CanonicalSeries = {
    uid: 'uid-1',
    remoteEventId: 'g-1',
    remoteCalendarKey: 'primary',
    readOnly: false,
    master: {
      title: '주간 리뷰',
      description: '내용\n체크리스트',
      startTime: '2026-09-07T01:00:00.000Z',
      endTime: '2026-09-07T02:00:00.000Z',
      isAllDay: false,
      rrule: 'RRULE:BYDAY=MO;FREQ=WEEKLY',
      reminders: [{ method: 'popup', minutes: 10 }],
    },
    overrides: {
      '2026-09-14T01:00:00.000Z': {
        title: '추석 전 리뷰',
        description: '시간 조정',
        startTime: '2026-09-14T03:00:00.000Z',
        endTime: '2026-09-14T04:00:00.000Z',
        isAllDay: false,
        rrule: null,
        reminders: [],
      },
      // 동일 회차에 cancelled가 남아 있어도 exdates 우선으로 정렬·정규화됨
      '2026-09-21T01:00:00Z': 'cancelled',
    },
    exdates: [],
    preservedRecurrence: [],
  }

  const caldavRemote: CanonicalSeries = {
    ...googleRemote,
    remoteEventId: '/caldav/user/calendar/uid-1.ics',
    remoteCalendarKey: '/caldav/user/calendar/',
    exdates: ['2026-09-21T01:00:00Z'],
    overrides: {
      '2026-09-14T01:00:00Z': googleRemote.overrides['2026-09-14T01:00:00.000Z'],
    },
  }

  const pLocal = projectLocalSeries(local, { includeReminders: true, isPrivate: false })
  const pGoogle = projectRemoteSeries(googleRemote, { includeReminders: true, isPrivate: false })
  const pCaldav = projectRemoteSeries(caldavRemote, { includeReminders: true, isPrivate: false })

  assert.equal(hashProjection(pLocal), hashProjection(pGoogle))
  assert.equal(hashProjection(pGoogle), hashProjection(pCaldav))
})
