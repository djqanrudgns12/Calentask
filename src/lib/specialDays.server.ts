import 'server-only'

import { unstable_cache } from 'next/cache'
import {
  parseKasiSpecialDaysResponse,
  type ParsedKasiEntry,
} from '@/lib/kasiSpecialDaysParser'
import type { SpecialDaysMap, SpecialDayType } from '@/types/calendarMonth'

const BASE_URL = 'https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService'
const KASI_NUM_OF_ROWS = 100
const KASI_FETCH_TIMEOUT_MS = 3_000
const KASI_REVALIDATE_SECONDS = 60 * 60 * 24 // 1일: 임시공휴일 지정 시 조기 반영
const KASI_NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1_000
const KASI_NEGATIVE_CACHE_MAX_SIZE = 200

// 콜드 캐시 장애 중 매 요청 3초 대기를 피하기 위한 짧은 음수 캐시 (직전 성공 stale 값이 있으면 unstable_cache가 반환함)
const endpointFailureUntil = new Map<string, number>()

function pruneFailureCache(now: number) {
  if (endpointFailureUntil.size < KASI_NEGATIVE_CACHE_MAX_SIZE) return
  for (const [key, expiresAt] of endpointFailureUntil.entries()) {
    if (expiresAt <= now) {
      endpointFailureUntil.delete(key)
    }
  }
  while (endpointFailureUntil.size >= KASI_NEGATIVE_CACHE_MAX_SIZE) {
    const oldestKey = endpointFailureUntil.keys().next().value
    if (!oldestKey) break
    endpointFailureUntil.delete(oldestKey)
  }
}

const getCachedKasiEndpoint = unstable_cache(
  async (endpoint: string, year: number): Promise<ParsedKasiEntry[]> => {
    const apiKey = process.env.KASI_API_KEY
    if (!apiKey) {
      throw new Error('KASI_API_KEY_MISSING')
    }

    // ServiceKey는 이미 인코딩된 공공데이터포털 키일 수 있으므로 encodeURIComponent를 중복 적용하지 않는다.
    const url = `${BASE_URL}/${endpoint}?solYear=${year}&ServiceKey=${apiKey}&_type=json&numOfRows=${KASI_NUM_OF_ROWS}`
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(KASI_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new Error(`KASI_HTTP_${response.status}`)
    }

    const rawText = await response.text()
    const parsed = parseKasiSpecialDaysResponse(rawText, KASI_NUM_OF_ROWS)
    if (parsed.truncated) {
      console.warn(
        `[specialDays] KASI ${endpoint}(${year}) 결과 잘림: totalCount=${parsed.totalCount} > ${KASI_NUM_OF_ROWS}`,
      )
    }
    return parsed.items
  },
  ['kasi-special-days-v2'],
  { revalidate: KASI_REVALIDATE_SECONDS },
)

async function fetchKasiEndpointSafe(
  endpoint: string,
  year: number,
): Promise<{ endpoint: string; items: ParsedKasiEntry[]; failed: boolean }> {
  if (!process.env.KASI_API_KEY) {
    return { endpoint, items: [], failed: true }
  }

  const now = Date.now()
  const cacheKey = `${endpoint}:${year}`
  const blockedUntil = endpointFailureUntil.get(cacheKey)
  if (blockedUntil !== undefined && blockedUntil > now) {
    return { endpoint, items: [], failed: true }
  }

  try {
    const items = await getCachedKasiEndpoint(endpoint, year)
    endpointFailureUntil.delete(cacheKey)
    return { endpoint, items, failed: false }
  } catch (error) {
    console.error(`KASI ${endpoint}(${year}) 조회 실패`, error)
    pruneFailureCache(now)
    endpointFailureUntil.set(cacheKey, now + KASI_NEGATIVE_CACHE_TTL_MS)
    return { endpoint, items: [], failed: true }
  }
}

export type SpecialDaysYearResult = {
  data: SpecialDaysMap
  isFallback: boolean
  failedEndpoints: string[]
}

export async function getSpecialDaysForYearWithMeta(
  year: number,
): Promise<SpecialDaysYearResult> {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    return { data: {}, isFallback: false, failedEndpoints: [] }
  }

  const endpoints = [
    // getHoliDeInfo(국경일 정보조회)가 국경일·공휴일을 함께 돌려준다(삼일절·제헌절·광복절·개천절·한글날 포함).
    // 예전에 쓰던 getNationalDayInfo는 KASI에 없는 오퍼레이션이라(게이트웨이 응답 NO_OPENAPI_SERVICE_ERROR)
    // 항상 실패해 /api/holidays를 503·no-store로 만들었다. 2026-12-02 확인 후 제거.
    ['getHoliDeInfo', 'holiday'],
    ['getAnniversaryInfo', 'anniversary'],
    ['get24DivisionsInfo', 'traditional'],
    ['getSundryDayInfo', 'traditional'],
  ] as const satisfies ReadonlyArray<readonly [string, SpecialDayType]>

  const results = await Promise.all(
    endpoints.map(([endpoint]) => fetchKasiEndpointSafe(endpoint, year)),
  )
  const specialDays: SpecialDaysMap = {}

  const addDay = (dateKey: string, name: string, isHoliday: boolean, type: SpecialDayType) => {
    const days = specialDays[dateKey] ?? []
    if (!days.some(day => day.name === name)) days.push({ name, isHoliday, type })
    specialDays[dateKey] = days
  }

  const failedEndpoints: string[] = []
  results.forEach((result, index) => {
    if (result.failed) {
      failedEndpoints.push(result.endpoint)
    }
    const [, type] = endpoints[index]
    result.items.forEach(item => addDay(item.dateKey, item.name, item.isHoliday, type))
  })

  addDay(`${year}-05-01`, '근로자의 날', true, 'holiday')
  return {
    data: specialDays,
    isFallback: failedEndpoints.length > 0,
    failedEndpoints,
  }
}

export async function getSpecialDaysForYear(year: number): Promise<SpecialDaysMap> {
  const { data } = await getSpecialDaysForYearWithMeta(year)
  return data
}
