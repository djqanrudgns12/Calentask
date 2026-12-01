import { NextResponse } from 'next/server'
import { getSpecialDaysForYearWithMeta } from '@/lib/specialDays.server'
import { parseHolidayYearParam } from '@/lib/kasiSpecialDaysParser'

export async function GET(request: Request) {
  const yearParam = new URL(request.url).searchParams.get('year')
  const parsed = parseHolidayYearParam(yearParam)

  if (!parsed.ok) {
    return NextResponse.json(
      {
        error: '유효한 연도 범위가 아닙니다.',
        minYear: parsed.minYear,
        maxYear: parsed.maxYear,
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  const { data, isFallback, failedEndpoints } = await getSpecialDaysForYearWithMeta(parsed.year)
  // 공휴일(빨간 날) 조회가 실패했을 때만 503으로 돌려 짧게 다시 받게 한다(useSpecialDays 24h 캐시 고착 방지).
  // 국경일·기념일·절기 등 장식용 조회만 실패하면 공휴일은 정확하므로 200 + 1시간 캐시로 준다.
  // (예전에는 존재하지 않는 getNationalDayInfo 호출이 늘 실패해 모든 응답이 503·no-store였다 — specialDays.server.ts에서 제거.)
  const holidayEndpointFailed = failedEndpoints.includes('getHoliDeInfo')
  if (isFallback && holidayEndpointFailed) {
    return NextResponse.json(data, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
  if (isFallback) {
    return NextResponse.json(data, {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600' },
    })
  }

  return NextResponse.json(data, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400',
    },
  })
}
