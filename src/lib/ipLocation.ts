const cache = new Map<string, string>()
const MAX_CACHE_SIZE = 200
// 세션 기록의 IP는 요청 헤더에서 온 값이라 그대로 주소에 넣으면 경로가 바뀔 수 있다. IPv4·IPv6 형식만 받는다.
const IP_PATTERN = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[0-9a-fA-F:]{2,39})$/

export async function getLocationFromIP(ip: string | null): Promise<string> {
  if (!ip) return 'IP 정보 없음'
  const normalizedIp = ip.trim()
  if (!IP_PATTERN.test(normalizedIp)) return '위치 정보 없음'
  if (cache.has(normalizedIp)) return cache.get(normalizedIp)!

  try {
    const res = await fetch(`https://ipapi.co/${encodeURIComponent(normalizedIp)}/json/`, {
      signal: AbortSignal.timeout(3000)
    })
    
    if (!res.ok) throw new Error('API error')
    
    const data = await res.json()
    const location = [data.country_name, data.city]
      .filter(Boolean)
      .join(', ') || '알 수 없는 위치'

    if (cache.size >= MAX_CACHE_SIZE) cache.delete(cache.keys().next().value as string)
    cache.set(normalizedIp, location)
    return location
  } catch {
    return '위치 정보 없음'
  }
}
