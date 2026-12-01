/* eslint-disable @typescript-eslint/no-explicit-any */
'use server'

import { createAdminClient } from '@/lib/supabase/server'
import { headers } from 'next/headers'

// 무차별 대입 완화: 인스턴스별 인메모리 스로틀 (15분 5회).
// 서버리스에서는 인스턴스마다 별도 카운터라 완전하지 않음 — 완전한 방어는 DB 기반 레이트리밋 필요.
const attemptMap = new Map<string, { count: number; resetAt: number }>()
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 5

async function isThrottled(action: string, identifier: string): Promise<boolean> {
  const headerList = await headers()
  const ip = headerList.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const key = `${action}:${ip}:${identifier}`
  const now = Date.now()

  // 만료 항목 정리 (무한 증가 방지)
  if (attemptMap.size > 1000) {
    for (const [k, v] of attemptMap) {
      if (now > v.resetAt) attemptMap.delete(k)
    }
  }

  const entry = attemptMap.get(key)
  if (!entry || now > entry.resetAt) {
    attemptMap.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return false
  }
  entry.count += 1
  return entry.count > MAX_ATTEMPTS
}

const THROTTLE_ERROR = { error: '시도 횟수가 너무 많습니다. 15분 후 다시 시도해주세요.', success: false as const }

// 유틸리티: 아이디 마스킹 (예: calen -> ca**n)
function maskUsername(username: string) {
  if (!username) return ''
  if (username.length <= 3) {
    return username.charAt(0) + '*'.repeat(username.length - 1)
  }
  const prefix = username.substring(0, 2)
  const suffix = username.substring(username.length - 1)
  return prefix + '*'.repeat(username.length - 3) + suffix
}

export async function findUsername(prevState: any, formData: FormData) {
  const fullName = formData.get('fullName') as string
  const recoveryEmail = formData.get('recoveryEmail') as string

  if (!fullName || !recoveryEmail) {
    return { error: '이름과 복구 이메일을 모두 입력해주세요.', success: false }
  }

  if (await isThrottled('find', recoveryEmail)) {
    return THROTTLE_ERROR
  }

  try {
    const supabaseAdmin = createAdminClient()

    const { data: users, error } = await supabaseAdmin
      .from('users')
      .select('username')
      .eq('full_name', fullName)
      .eq('recovery_email', recoveryEmail)

    if (error || !users || users.length === 0) {
      return { error: '입력하신 정보와 일치하는 계정을 찾을 수 없습니다.', success: false }
    }

    // 마스킹 처리된 아이디 반환 (여러 개일 수 있으나 첫 번째 계정 반환)
    const maskedId = maskUsername(users[0].username)
    return { success: true, username: maskedId }
  } catch {
    return { error: '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.', success: false }
  }
}

/**
 * 비밀번호 재설정은 보안 점검으로 중단한다.
 * 이전 구현은 아이디·이름·복구 이메일 문자열만 맞으면 이메일 소유를 확인하지 않고 관리자 권한으로 비밀번호를 바꿔,
 * 그 세 가지를 아는 사람이면 남의 계정을 가져갈 수 있었다(스로틀도 위조 가능한 x-forwarded-for 기준).
 * 이메일 인증(일회용 코드·링크) 흐름을 마련하기 전까지는 어떤 입력에도 비밀번호를 바꾸지 않는다.
 */
export async function resetUserPassword(prevState: any, formData: FormData) {
  void prevState
  void formData
  return {
    error: '보안 점검으로 비밀번호 재설정을 잠시 중단했습니다. 관리자에게 문의해 주세요.',
    success: false,
  }
}
