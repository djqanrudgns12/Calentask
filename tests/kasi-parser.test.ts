import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseHolidayYearParam,
  parseKasiSpecialDaysResponse,
} from '@/lib/kasiSpecialDaysParser'
import {
  isSpecialDaysMap,
  specialDaysQueryOptions,
} from '@/hooks/useSpecialDays'

test('정상 KASI 배열·단건 응답을 정확히 파싱하고 잘림 여부를 감지한다', () => {
  const arrayJson = JSON.stringify({
    response: {
      header: { resultCode: '00', resultMsg: 'NORMAL SERVICE.' },
      body: {
        totalCount: 2,
        numOfRows: 100,
        items: {
          item: [
            { dateName: '신정', isHoliday: 'Y', locdate: 20260101 },
            { dateName: '입춘', isHoliday: 'N', locdate: '20260204' },
          ],
        },
      },
    },
  })
  const parsedArray = parseKasiSpecialDaysResponse(arrayJson, 100)
  assert.equal(parsedArray.truncated, false)
  assert.deepEqual(parsedArray.items, [
    { dateKey: '2026-01-01', name: '신정', isHoliday: true },
    { dateKey: '2026-02-04', name: '입춘', isHoliday: false },
  ])

  const singleJson = JSON.stringify({
    response: {
      header: { resultCode: '00' },
      body: {
        totalCount: 150,
        numOfRows: 100,
        items: {
          item: { dateName: '삼일절', isHoliday: 'Y', locdate: 20260301 },
        },
      },
    },
  })
  const parsedSingle = parseKasiSpecialDaysResponse(singleJson, 100)
  assert.equal(parsedSingle.truncated, true)
  assert.deepEqual(parsedSingle.items, [
    { dateKey: '2026-03-01', name: '삼일절', isHoliday: true },
  ])
})

test('HTTP 200 XML 오류 응답과 비정상 resultCode·불일치 빈 items는 예외를 던져 캐시 오염을 막는다', () => {
  const xmlError =
    '<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'
  assert.throws(() => parseKasiSpecialDaysResponse(xmlError), /KASI_INVALID_JSON/)

  const quotaErrorJson = JSON.stringify({
    response: {
      header: { resultCode: '22', resultMsg: 'LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR' },
      body: { items: '' },
    },
  })
  assert.throws(() => parseKasiSpecialDaysResponse(quotaErrorJson), /KASI_ERROR_22/)

  const missingHeaderJson = JSON.stringify({ response: { body: { items: '' } } })
  assert.throws(() => parseKasiSpecialDaysResponse(missingHeaderJson), /KASI_MISSING_HEADER/)

  const mismatchEmptyJson = JSON.stringify({
    response: {
      header: { resultCode: '00' },
      body: { totalCount: 3, items: '' },
    },
  })
  assert.throws(() => parseKasiSpecialDaysResponse(mismatchEmptyJson), /KASI_EMPTY_ITEMS_WITH_NONZERO_TOTAL/)

  const badLocdateJson = JSON.stringify({
    response: {
      header: { resultCode: '00' },
      body: {
        totalCount: 1,
        items: { item: { dateName: '오류', isHoliday: 'Y', locdate: 20269999 } },
      },
    },
  })
  assert.throws(() => parseKasiSpecialDaysResponse(badLocdateJson), /KASI_MALFORMED_ITEM/)
})

test('NODATA(03) 및 totalCount=0 빈 items는 정상 빈 배열로 처리한다', () => {
  const nodata = JSON.stringify({
    response: {
      header: { resultCode: '03', resultMsg: 'NODATA ERROR' },
      body: { items: '', totalCount: 0 },
    },
  })
  assert.deepEqual(parseKasiSpecialDaysResponse(nodata), {
    items: [],
    totalCount: 0,
    truncated: false,
  })

  const emptyNormal = JSON.stringify({
    response: {
      header: { resultCode: '00' },
      body: { items: '', totalCount: 0 },
    },
  })
  assert.deepEqual(parseKasiSpecialDaysResponse(emptyNormal), {
    items: [],
    totalCount: 0,
    truncated: false,
  })
})

test('parseHolidayYearParam은 누락 시 올해를 반환하고 범위 밖·비정수 입력을 차단한다', () => {
  const now = new Date(2026, 11, 2) // 2026
  assert.deepEqual(parseHolidayYearParam(null, now), {
    ok: true,
    year: 2026,
    minYear: 2021,
    maxYear: 2028,
  })
  assert.deepEqual(parseHolidayYearParam('   ', now), {
    ok: true,
    year: 2026,
    minYear: 2021,
    maxYear: 2028,
  })
  assert.deepEqual(parseHolidayYearParam('2021', now), {
    ok: true,
    year: 2021,
    minYear: 2021,
    maxYear: 2028,
  })
  assert.deepEqual(parseHolidayYearParam('2028', now), {
    ok: true,
    year: 2028,
    minYear: 2021,
    maxYear: 2028,
  })

  assert.equal(parseHolidayYearParam('2020', now).ok, false)
  assert.equal(parseHolidayYearParam('2029', now).ok, false)
  assert.equal(parseHolidayYearParam('2026.5', now).ok, false)
  assert.equal(parseHolidayYearParam('abc', now).ok, false)
})

test('isSpecialDaysMap은 유효한 특일 맵만 허용하고 오류 객체·배열·원시값을 거부한다', () => {
  assert.equal(
    isSpecialDaysMap({
      '2026-05-01': [{ name: '근로자의 날', isHoliday: true, type: 'holiday' }],
    }),
    true,
  )
  assert.equal(isSpecialDaysMap({}), true)
  assert.equal(isSpecialDaysMap(null), false)
  assert.equal(isSpecialDaysMap([]), false)
  assert.equal(isSpecialDaysMap({ error: '실패' }), false)
  assert.equal(isSpecialDaysMap({ '2026-05-01': [{ title: '이름 누락' }] }), false)
})

test('specialDaysQueryOptions는 503 부분 공휴일을 60초 staleTime으로 수용하고 200 복구 시 24시간으로 복원한다', async () => {
  const originalFetch = globalThis.fetch
  const partialPayload = {
    '2026-05-01': [{ name: '근로자의 날', isHoliday: true, type: 'holiday' as const }],
  }
  let currentStatus = 503
  let currentBody = JSON.stringify(partialPayload)

  globalThis.fetch = (async () =>
    new Response(currentBody, {
      status: currentStatus,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch

  try {
    const opts = specialDaysQueryOptions(2099)
    const runQuery = async () => {
      if (typeof opts.queryFn !== 'function') {
        throw new Error('queryFn missing')
      }
      return await opts.queryFn({} as never)
    }
    const readStaleTime = () =>
      typeof opts.staleTime === 'function' ? opts.staleTime({} as never) : opts.staleTime

    const partialResult = await runQuery()
    assert.deepEqual(partialResult, partialPayload)
    assert.equal(readStaleTime(), 60_000)

    // 동일한 payload로 200 복구되어도 연도 상태가 24시간 캐시로 돌아와야 한다.
    currentStatus = 200
    const recoveredResult = await runQuery()
    assert.deepEqual(recoveredResult, partialPayload)
    assert.equal(readStaleTime(), 86_400_000)

    // 503 + HTML/에러 JSON 및 400은 예외를 던져야 한다.
    currentStatus = 503
    currentBody = '<html>Service Unavailable</html>'
    await assert.rejects(runQuery, /Failed to fetch special days/)

    currentBody = JSON.stringify({ error: 'temporary' })
    await assert.rejects(runQuery, /Failed to fetch special days/)

    currentStatus = 400
    currentBody = JSON.stringify({ error: '유효한 연도 범위가 아닙니다.' })
    await assert.rejects(runQuery, /Failed to fetch special days/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
