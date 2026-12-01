'use server'

import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@/lib/supabase/server'

function isSameHash(stored: unknown, input: unknown): boolean {
  if (typeof stored !== 'string' || typeof input !== 'string') return false
  const a = Buffer.from(stored, 'utf8')
  const b = Buffer.from(input, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function getSecurityPinStatus() {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return { isSetup: false, question: null, error: 'Not authenticated' }
    }

    const { data, error } = await supabase
      .from('user_security_pin')
      .select('enabled, security_question')
      .eq('user_id', user.id)
      .single()

    if (error && error.code !== 'PGRST116') {
      console.error('Failed to get security pin status:', error)
      return { isSetup: false, question: null, error: error.message }
    }

    return {
      isSetup: !!data?.enabled,
      question: data?.security_question || null
    }
  } catch (err) {
    console.error('getSecurityPinStatus unexpected error:', err)
    return { isSetup: false, question: null, error: 'Unexpected error' }
  }
}

export async function setupSecurityPin(hashedPin: string, question: string, hashedAnswer: string) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return { success: false, error: 'Not authenticated' }
    }

    // 이미 켜진 PIN은 이 경로로 덮어쓰지 않는다(재설정은 보안 질문 확인으로 PIN을 끈 뒤에만 가능).
    const { data: existing, error: existingError } = await supabase
      .from('user_security_pin')
      .select('enabled')
      .eq('user_id', user.id)
      .maybeSingle()

    if (existingError) {
      console.error('Failed to read pin before setup:', existingError)
      return { success: false, error: existingError.message }
    }
    if (existing?.enabled) {
      return { success: false, error: '이미 2차 비밀번호가 설정되어 있습니다. 재설정은 보안 질문 확인 뒤에 할 수 있습니다.' }
    }

    const { error } = await supabase
      .from('user_security_pin')
      .upsert({
        user_id: user.id,
        hashed_pin: hashedPin,
        security_question: question,
        security_answer: hashedAnswer,
        enabled: true,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' })

    if (error) {
      console.error('Failed to setup pin:', error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (err) {
    console.error('setupSecurityPin unexpected error:', err)
    return { success: false, error: 'Unexpected server error' }
  }
}

export async function verifySecurityPin(hashedPin: string) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return { success: false, error: 'Not authenticated' }
    }

    const { data, error } = await supabase
      .from('user_security_pin')
      .select('hashed_pin, enabled')
      .eq('user_id', user.id)
      .maybeSingle()

    if (error) {
      console.error('Failed to read pin for verify:', error)
      return { success: false, error: error.message }
    }
    if (!data) {
      return { success: false }
    }

    return { success: !!data.enabled && isSameHash(data.hashed_pin, hashedPin) }
  } catch (err) {
    console.error('verifySecurityPin unexpected error:', err)
    return { success: false, error: 'Unexpected server error' }
  }
}

export async function verifySecurityAnswer(hashedAnswer: string) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return { success: false, error: 'Not authenticated' }
    }

    const { data, error } = await supabase
      .from('user_security_pin')
      .select('security_answer')
      .eq('user_id', user.id)
      .single()

    if (error || !data) {
      return { success: false }
    }

    const isValid = isSameHash(data.security_answer, hashedAnswer);
    
    if (isValid) {
      // Answer is correct, disable current PIN so they can set a new one
      await supabase
        .from('user_security_pin')
        .update({ enabled: false })
        .eq('user_id', user.id)
    }

    return { success: isValid }
  } catch (err) {
    console.error('verifySecurityAnswer unexpected error:', err)
    return { success: false, error: 'Unexpected server error' }
  }
}

const PIN_HASH_PATTERN = /^[0-9a-f]{64}$/

/**
 * 2차 비밀번호를 바꾼다. 현재 PIN을 서버에서 다시 확인한다(화면의 "현재 PIN 확인" 단계만 믿지 않는다).
 * 확인과 변경 사이에 PIN이 바뀌었으면 조건부 갱신이 0행이 되어 실패한다.
 */
export async function updateSecurityPin(currentHashedPin: string, newHashedPin: string) {
  try {
    if (!PIN_HASH_PATTERN.test(String(currentHashedPin)) || !PIN_HASH_PATTERN.test(String(newHashedPin))) {
      return { success: false, error: '현재 2차 비밀번호를 다시 확인해 주세요.' }
    }

    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return { success: false, error: 'Not authenticated' }
    }

    const { data: existing, error: readError } = await supabase
      .from('user_security_pin')
      .select('hashed_pin, enabled')
      .eq('user_id', user.id)
      .maybeSingle()

    if (readError) {
      console.error('Failed to read pin before update:', readError)
      return { success: false, error: readError.message }
    }
    if (!existing?.enabled) {
      return { success: false, error: '변경할 2차 비밀번호가 없습니다.' }
    }
    if (!isSameHash(existing.hashed_pin, currentHashedPin)) {
      return { success: false, error: '현재 2차 비밀번호가 올바르지 않습니다.' }
    }

    const { data: updated, error } = await supabase
      .from('user_security_pin')
      .update({
        hashed_pin: newHashedPin,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', user.id)
      .eq('enabled', true)
      .eq('hashed_pin', currentHashedPin)
      .select('user_id')

    if (error) {
      console.error('Failed to update pin:', error)
      return { success: false, error: error.message }
    }
    // 바뀐 행이 없으면(그사이 PIN이 바뀌거나 꺼짐) 성공으로 보고하지 않는다.
    if (!updated || updated.length === 0) {
      return { success: false, error: '현재 2차 비밀번호를 다시 확인해 주세요.' }
    }

    return { success: true }
  } catch (err) {
    console.error('updateSecurityPin unexpected error:', err)
    return { success: false, error: 'Unexpected server error' }
  }
}
