import { queryOptions, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { SpecialDay, SpecialDaysMap } from '@/types/calendarMonth'

const SPECIAL_DAYS_STALE_TIME = 1000 * 60 * 60 * 24 // 24 hours (data rarely changes)
const SPECIAL_DAYS_PARTIAL_STALE_TIME = 1000 * 60 // 1분: 부분 실패(503) 시 캐시 고착 방지
const partialSpecialDaysYears = new Set<number>()

export function isSpecialDaysMap(value: unknown): value is SpecialDaysMap {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  return Object.values(value as Record<string, unknown>).every(
    items =>
      Array.isArray(items) &&
      items.every(
        item =>
          item !== null &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          typeof (item as { name?: unknown }).name === 'string',
      ),
  )
}

export function specialDaysQueryOptions(year: number) {
  return queryOptions({
    queryKey: ['special-days', year] as const,
    queryFn: async (): Promise<SpecialDaysMap> => {
      const res = await fetch(`/api/holidays?year=${year}`)
      if (res.ok) {
        const data: unknown = await res.json()
        if (!isSpecialDaysMap(data)) {
          throw new Error('Invalid special days response')
        }
        partialSpecialDaysYears.delete(year)
        return data
      }

      if (res.status === 503) {
        let data: unknown
        try {
          data = await res.json()
        } catch {
          throw new Error('Failed to fetch special days')
        }
        if (!isSpecialDaysMap(data)) {
          throw new Error('Failed to fetch special days')
        }
        partialSpecialDaysYears.add(year)
        return data
      }

      throw new Error('Failed to fetch special days')
    },
    staleTime: () =>
      partialSpecialDaysYears.has(year)
        ? SPECIAL_DAYS_PARTIAL_STALE_TIME
        : SPECIAL_DAYS_STALE_TIME,
    refetchOnWindowFocus: false,
  })
}

export function useSpecialDays(year: number) {
  return useQuery(specialDaysQueryOptions(year))
}

function mergeSpecialDaysMaps(maps: Array<SpecialDaysMap | undefined>): SpecialDaysMap {
  const merged: SpecialDaysMap = {}
  for (const map of maps) {
    if (!map) continue
    for (const [dateKey, items] of Object.entries(map)) {
      if (!items || items.length === 0) continue
      const existing = merged[dateKey]
      if (!existing) {
        merged[dateKey] = items
        continue
      }
      const next: SpecialDay[] = [...existing]
      for (const item of items) {
        if (!next.some(d => d.name === item.name)) {
          next.push(item)
        }
      }
      merged[dateKey] = next
    }
  }
  return merged
}

function combineSpecialDaysResults(
  results: Array<UseQueryResult<SpecialDaysMap, Error>>,
) {
  return {
    data: mergeSpecialDaysMaps(results.map(r => r.data)),
    isLoading: results.some(r => r.isLoading),
    isError: results.some(r => r.isError),
  }
}

/**
 * 연도 경계(12월~1월, 2학기 등)에 걸쳐 여러 해의 공휴일·특일을 함께 조회해 병합한다.
 * - 기존 useSpecialDays(year)와 동일한 ['special-days', year] 캐시를 공유한다.
 */
export function useSpecialDaysForYears(years: number[]) {
  const normalizedYears = Array.from(
    new Set(years.filter(y => Number.isInteger(y))),
  ).sort((a, b) => a - b)

  return useQueries({
    queries: normalizedYears.map(year => specialDaysQueryOptions(year)),
    combine: combineSpecialDaysResults,
  })
}
