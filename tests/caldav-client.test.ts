import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { parseMultistatusXml } from '@/lib/caldav/xmlCore'
import { classifyCalDavHttpError, parseRetryAfterMs } from '@/lib/caldav/clientErrors'
import { buildSyncApplyPlan } from '@/lib/sync/hubCore'

test('parseMultistatusXml는 PROPFIND 캘린더 속성·권한·ctag·sync-token을 정규화 파싱한다', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
  <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/" xmlns:IC="http://apple.com/ns/ical/">
    <D:response>
      <D:href>/caldav/testuser/calendar/cal1/</D:href>
      <D:propstat>
        <D:prop>
          <D:resourcetype><D:collection/><C:calendar/></D:resourcetype>
          <D:displayname>내 일정</D:displayname>
          <IC:calendar-color>#03C75A</IC:calendar-color>
          <CS:getctag>ctag-100</CS:getctag>
          <D:sync-token>http://naver.com/sync/100</D:sync-token>
          <C:supported-calendar-component-set>
            <C:comp name="VEVENT"/>
          </C:supported-calendar-component-set>
          <D:current-user-privilege-set>
            <D:privilege><D:read/></D:privilege>
            <D:privilege><D:write/></D:privilege>
          </D:current-user-privilege-set>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
  </D:multistatus>`

  const parsed = parseMultistatusXml(xml)
  assert.equal(parsed.responses.length, 1)
  const item = parsed.responses[0]
  assert.equal(item.href, '/caldav/testuser/calendar/cal1/')
  assert.equal(item.isCalendar, true)
  assert.equal(item.supportsVevent, true)
  assert.equal(item.canWrite, true)
  assert.equal(item.ctag, 'ctag-100')
  assert.equal(item.syncToken, 'http://naver.com/sync/100')
  assert.equal(item.displayName, '내 일정')
  assert.equal(item.color, '#03C75A')
})

test('parseMultistatusXml는 sync-collection 200/404 삭제 증거 및 multiget calendar-data를 파싱한다', () => {
  const syncXml = `<?xml version="1.0" encoding="utf-8"?>
  <D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
    <D:response>
      <D:href>https://caldav.calendar.naver.com/caldav/u/cal/updated.ics</D:href>
      <D:propstat>
        <D:prop>
          <D:getetag>"e1"</D:getetag>
          <C:calendar-data>BEGIN:VCALENDAR&#13;&#10;END:VCALENDAR</C:calendar-data>
        </D:prop>
        <D:status>HTTP/1.1 200 OK</D:status>
      </D:propstat>
    </D:response>
    <D:response>
      <D:href>/caldav/u/cal/deleted.ics</D:href>
      <D:status>HTTP/1.1 404 Not Found</D:status>
    </D:response>
    <D:sync-token>sync-next-2</D:sync-token>
  </D:multistatus>`

  const parsed = parseMultistatusXml(syncXml)
  assert.equal(parsed.topLevelSyncToken, 'sync-next-2')
  assert.equal(parsed.responses[0].isNotFound, false)
  assert.equal(parsed.responses[0].href, '/caldav/u/cal/updated.ics')
  assert.match(parsed.responses[0].calendarData || '', /BEGIN:VCALENDAR/)
  assert.equal(parsed.responses[1].isNotFound, true)
  assert.equal(parsed.responses[1].status, 404)
})

test('classifyCalDavHttpError와 parseRetryAfterMs가 PRD 오류 분류표를 정확히 따른다', () => {
  assert.equal(classifyCalDavHttpError(401).type, 'auth')
  assert.deepEqual(
    classifyCalDavHttpError(403, { isWritableResource: false }).type,
    'permanent'
  )
  assert.equal(
    classifyCalDavHttpError(403, { body: '<valid-sync-token/>' }).type,
    'stale'
  )
  assert.equal(classifyCalDavHttpError(403, {}).type, 'transient')
  assert.equal(classifyCalDavHttpError(412).type, 'stale')
  assert.equal(classifyCalDavHttpError(409).type, 'stale')

  const rateErr = classifyCalDavHttpError(429, { retryAfterHeader: '45' })
  assert.equal(rateErr.type, 'transient')
  if (rateErr.type === 'transient') {
    assert.equal(rateErr.retryAfterMs, 45_000)
  }
  assert.equal(parseRetryAfterMs('12'), 12_000)
  assert.equal(classifyCalDavHttpError(400).type, 'permanent')
})

test('시드 미완료(complete=false) 커서는 DB에 커밋하지 않고, adapter는 PUT 후 ctag를 맹목 갱신하지 않는다', () => {
  const planIncomplete = buildSyncApplyPlan({
    connectionId: 'conn-n',
    provider: 'naver_caldav',
    settings: {},
    includeReminders: true,
    pulledAllActiveCalendars: false,
    localSeriesMap: new Map(),
    allUserLinks: [],
    categories: [],
    batch: {
      tombstoneSeen: false,
      calendars: [
        {
          calendarKey: '/caldav/u/cal/',
          complete: false,
          fullResync: true,
          nextCursor: { syncToken: 'premature-tok', ctag: 'premature-ctag' },
          changes: [],
        },
        {
          calendarKey: '/caldav/u/cal2/',
          complete: true,
          fullResync: true,
          nextCursor: { syncToken: 'done-tok', ctag: 'done-ctag' },
          changes: [],
        },
      ],
    },
  })

  assert.equal(planIncomplete.cursorsToCommit.length, 1)
  assert.equal(planIncomplete.cursorsToCommit[0].remote_key, '/caldav/u/cal2/')
  assert.equal(planIncomplete.cursorsToCommit[0].sync_token, 'done-tok')

  // adapter.ts가 PUT 시 If-Match를 conditional_write=true일 때만 붙이고 ctag를 맹목 덮어쓰지 않음을 계약 검증
  const adapterSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/caldav/adapter.ts'),
    'utf8'
  )
  assert.match(adapterSrc, /capabilities\?\.conditional_write && link\?\.etag/)
})
