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

  const { data, isFallback } = await getSpecialDaysForYearWithMeta(parsed.year)
  if (isFallback) {
    // 폴백 상태(일부 KASI 엔드포인트 실패/키 부재)에서는 200을 주지 않아 useSpecialDays(24h staleTime) 캐시 고착을 막는다.
    return NextResponse.json(data, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  return NextResponse.json(data, {
    status: 200,
    headers: {
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=86400',
    },
  })
}
