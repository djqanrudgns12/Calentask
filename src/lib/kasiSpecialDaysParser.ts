export type KasiItem = {
  dateKind?: string
  dateName?: string
  isHoliday?: string
  locdate?: number | string
  seq?: number
}

export type ParsedKasiEntry = {
  dateKey: string
  name: string
  isHoliday: boolean
}

export type KasiParseResult = {
  items: ParsedKasiEntry[]
  totalCount: number
  truncated: boolean
}

type KasiRawResponse = {
  response?: {
    header?: {
      resultCode?: string | number
      resultMsg?: string
    }
    body?: {
      items?: { item?: KasiItem | KasiItem[] } | '' | null
      totalCount?: number | string
      numOfRows?: number | string
    }
  }
}

function formatLocdate(locdate: number | string | undefined): string | null {
  const digits = String(locdate ?? '').trim()
  if (!/^\d{8}$/.test(digits)) return null
  const month = Number(digits.slice(4, 6))
  const day = Number(digits.slice(6, 8))
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}

/**
 * 공공데이터포털 KASI 특일정보 응답을 엄격하게 검증·파싱한다.
 * - HTTP 200 + XML(<OpenAPI_ServiceResponse>) 및 오류 resultCode는 예외를 던져 캐시 오염을 차단한다.
 * - resultCode '03'(NODATA) 또는 totalCount === 0의 빈 items는 정상 빈 배열로 처리한다.
 */
export function parseKasiSpecialDaysResponse(
  rawText: string,
  numOfRows = 100,
): KasiParseResult {
  let payload: KasiRawResponse
  try {
    payload = JSON.parse(rawText) as KasiRawResponse
  } catch {
    throw new Error('KASI_INVALID_JSON')
  }

  const header = payload?.response?.header
  if (!header || header.resultCode === undefined || header.resultCode === null) {
    throw new Error('KASI_MISSING_HEADER')
  }

  const resultCode = String(header.resultCode).trim()
  if (resultCode === '03') {
    return { items: [], totalCount: 0, truncated: false }
  }
  if (resultCode !== '00') {
    throw new Error(`KASI_ERROR_${resultCode}`)
  }

  const body = payload.response?.body
  if (!body) {
    throw new Error('KASI_MISSING_BODY')
  }

  const totalCount =
    body.totalCount === undefined || body.totalCount === null || body.totalCount === ''
      ? 0
      : Number(body.totalCount)
  if (!Number.isFinite(totalCount) || totalCount < 0) {
    throw new Error('KASI_INVALID_TOTAL_COUNT')
  }

  const itemsContainer = body.items
  if (!itemsContainer || typeof itemsContainer === 'string' || !itemsContainer.item) {
    if (totalCount === 0) {
      return { items: [], totalCount: 0, truncated: false }
    }
    throw new Error('KASI_EMPTY_ITEMS_WITH_NONZERO_TOTAL')
  }

  const rawList = Array.isArray(itemsContainer.item)
    ? itemsContainer.item
    : [itemsContainer.item]

  if (rawList.length === 0 && totalCount > 0) {
    throw new Error('KASI_EMPTY_ITEM_ARRAY')
  }

  const items: ParsedKasiEntry[] = []
  for (const item of rawList) {
    const dateKey = formatLocdate(item?.locdate)
    const name = typeof item?.dateName === 'string' ? item.dateName.trim() : ''
    if (!dateKey || !name) {
      throw new Error('KASI_MALFORMED_ITEM')
    }
    items.push({
      dateKey,
      name,
      isHoliday: item.isHoliday === 'Y',
    })
  }

  return {
    items,
    totalCount,
    truncated: totalCount > numOfRows,
  }
}

export function getAllowedSpecialDayYearRange(now = new Date()) {
  const currentYear = now.getFullYear()
  return {
    currentYear,
    minYear: currentYear - 5,
    maxYear: currentYear + 2,
  }
}

export type ParsedHolidayYear =
  | { ok: true; year: number; minYear: number; maxYear: number }
  | { ok: false; error: 'INVALID_YEAR' | 'OUT_OF_RANGE'; minYear: number; maxYear: number }

/**
 * `/api/holidays`의 year 쿼리 파라미터를 검증한다.
 * - 누락/공백 시 올해를 반환한다(Number(null)=0 버그 방지).
 * - 허용 범위(올해 -5 ~ +2) 밖 요청을 거부해 KASI 일일 한도 고갈을 방지한다.
 */
export function parseHolidayYearParam(
  yearParam: string | null,
  now = new Date(),
): ParsedHolidayYear {
  const { currentYear, minYear, maxYear } = getAllowedSpecialDayYearRange(now)
  if (yearParam === null || yearParam.trim() === '') {
    return { ok: true, year: currentYear, minYear, maxYear }
  }
  const trimmed = yearParam.trim()
  if (!/^\d{4}$/.test(trimmed)) {
    return { ok: false, error: 'INVALID_YEAR', minYear, maxYear }
  }
  const year = Number(trimmed)
  if (year < minYear || year > maxYear) {
    return { ok: false, error: 'OUT_OF_RANGE', minYear, maxYear }
  }
  return { ok: true, year, minYear, maxYear }
}
