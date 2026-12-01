import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isSameOriginRequest } from '@/lib/http/sameOrigin'

/**
 * 아카이브 2차 비밀번호(PIN) 확인.
 * 서버 액션은 클라이언트에서 한 번에 하나씩 처리되어(07-mutating-data.md) 다른 조회가 밀리면
 * PIN 확인도 함께 멈췄다. Route Handler로 분리해 대기열 없이 바로 처리하고, 호출부가 제한 시간 뒤 실제로 끊을 수 있게 한다.
 * 응답 계약: { success: boolean }. success=false는 PIN 불일치(또는 PIN 미설정)이며, 그 밖의 실패는 4xx/5xx로 돌려준다.
 */
const NO_STORE = { 'Cache-Control': 'private, no-store' }
const HASH_PATTERN = /^[0-9a-f]{64}$/

function isSameHash(stored: string, input: string): boolean {
  const a = Buffer.from(stored, 'utf8')
  const b = Buffer.from(input, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: '허용되지 않은 요청입니다.' }, { status: 403, headers: NO_STORE })
  }

  let hashedPin: unknown
  try {
    hashedPin = (await request.json())?.hashedPin
  } catch {
    return NextResponse.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400, headers: NO_STORE })
  }
  if (typeof hashedPin !== 'string' || !HASH_PATTERN.test(hashedPin)) {
    return NextResponse.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400, headers: NO_STORE })
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: '다시 로그인해 주세요.' }, { status: 401, headers: NO_STORE })
  }

  const { data, error } = await supabase
    .from('user_security_pin')
    .select('hashed_pin, enabled')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    console.error('[archive/unlock] PIN 조회 실패:', error.message)
    return NextResponse.json({ error: '확인하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, { status: 503, headers: NO_STORE })
  }

  const success = !!data?.enabled && typeof data.hashed_pin === 'string' && isSameHash(data.hashed_pin, hashedPin)
  return NextResponse.json({ success }, { headers: NO_STORE })
}
