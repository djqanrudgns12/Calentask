import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import {
  getOAuthStateCookieName,
  resolveAllowedOrigin,
  createSignedOAuthState,
  verifySignedOAuthState,
} from '@/lib/sync/oauthStateCore'

const TEST_MASTER_KEY = randomBytes(32).toString('base64')

test('OAuth state 쿠키명이 production(__Host-)과 local에서 올바르게 분기된다', () => {
  assert.equal(getOAuthStateCookieName(true), '__Host-cal_oauth')
  assert.equal(getOAuthStateCookieName(false), 'cal_oauth')
})

test('서명 OAuth state 쿠키 생성·검증 및 변조·불일치·만료 거부를 검증한다', () => {
  const env = {
    CALENDAR_SECRET_KEY_V1: TEST_MASTER_KEY,
    NODE_ENV: 'production',
  } as unknown as NodeJS.ProcessEnv

  const now = 1_700_000_000_000
  const { state, cookieValue } = createSignedOAuthState('user-abc', 'google', { env, nowMs: now })

  // 1) 정상 통과
  const okRes = verifySignedOAuthState(cookieValue, state, 'user-abc', { env, nowMs: now + 60_000 })
  assert.equal(okRes.ok, true)

  // 2) state 파라미터 불일치 거부
  const mismatch = verifySignedOAuthState(cookieValue, 'wrong-state', 'user-abc', { env, nowMs: now + 60_000 })
  assert.deepEqual(mismatch, { ok: false, reason: 'state_mismatch' })

  // 3) 사용자 ID 불일치 거부
  const wrongUser = verifySignedOAuthState(cookieValue, state, 'user-other', { env, nowMs: now + 60_000 })
  assert.deepEqual(wrongUser, { ok: false, reason: 'user_mismatch' })

  // 4) 만료(10분 초과) 거부
  const expired = verifySignedOAuthState(cookieValue, state, 'user-abc', { env, nowMs: now + 11 * 60_000 })
  assert.deepEqual(expired, { ok: false, reason: 'state_expired' })

  // 5) 서명 변조 거부
  const [body, sig] = cookieValue.split('.')
  const tamperedCookie = `${body}.${sig.slice(0, -2)}AA`
  const tampered = verifySignedOAuthState(tamperedCookie, state, 'user-abc', { env, nowMs: now + 1000 })
  assert.equal(tampered.ok, false)
})

test('resolveAllowedOrigin은 허용된 환경변수 origin만 신뢰하고 임의 http/비정상 URL을 거부한다', () => {
  assert.equal(
    resolveAllowedOrigin({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://calentask.app/path',
    } as unknown as NodeJS.ProcessEnv),
    'https://calentask.app'
  )

  // production에서는 http URL 거부 → 기본 안전 origin 반환
  assert.equal(
    resolveAllowedOrigin({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'http://evil-host.example.com',
    } as unknown as NodeJS.ProcessEnv),
    'https://calentask-orcin.vercel.app'
  )

  // development에서는 localhost 허용
  assert.equal(
    resolveAllowedOrigin({
      NODE_ENV: 'development',
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    } as unknown as NodeJS.ProcessEnv),
    'http://localhost:3000'
  )
})
