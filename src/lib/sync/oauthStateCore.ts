import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { readSecretMasterKey, getActiveKeyVersion } from './secretsCore'

const DEFAULT_PROD_ORIGIN = 'https://calentask-orcin.vercel.app'
const DEV_ALLOWED_ORIGINS = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])

export interface OAuthStateCookiePayload {
  nonce: string
  userId: string
  provider: 'google'
  exp: number
}

export function getOAuthStateCookieName(isProd = process.env.NODE_ENV === 'production'): string {
  return isProd ? '__Host-cal_oauth' : 'cal_oauth'
}

/**
 * Host / x-forwarded-host 헤더를 절대 신뢰하지 않고
 * 서버 환경변수(SITE_URL ?? NEXT_PUBLIC_SITE_URL) 허용 목록에서만 origin을 산출한다.
 */
export function resolveAllowedOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.SITE_URL || env.NEXT_PUBLIC_SITE_URL || '').trim()
  const isProd = env.NODE_ENV === 'production'

  const allowed = new Set<string>()
  if (configured) {
    try {
      const u = new URL(configured)
      if (u.protocol === 'https:' || (!isProd && u.protocol === 'http:')) {
        allowed.add(u.origin)
      }
    } catch {
      // ignore invalid URL
    }
  }
  allowed.add(DEFAULT_PROD_ORIGIN)
  if (!isProd) {
    for (const dev of DEV_ALLOWED_ORIGINS) allowed.add(dev)
  }

  if (configured) {
    try {
      const target = new URL(configured).origin
      if (allowed.has(target)) return target
    } catch {
      // fall through
    }
  }

  return isProd ? DEFAULT_PROD_ORIGIN : 'http://localhost:3000'
}

function getOAuthHmacKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  try {
    const version = getActiveKeyVersion(env)
    const master = readSecretMasterKey(version, env)
    return Buffer.from(
      hkdfSync('sha256', master, Buffer.from('calentask-oauth-salt', 'utf8'), Buffer.from('oauth-state-hmac-v1', 'utf8'), 32)
    )
  } catch (err) {
    // P0 과도기(CALENDAR_SECRET_KEY_V1 등록 전)에만 SERVICE_ROLE_KEY HKDF 폴백 허용
    const fallback = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (fallback && !env.CALENTASK_STRICT_OAUTH_KEY) {
      return Buffer.from(
        hkdfSync(
          'sha256',
          Buffer.from(fallback, 'utf8'),
          Buffer.from('calentask-p0-oauth-fallback', 'utf8'),
          Buffer.from('oauth-state-hmac-v1', 'utf8'),
          32
        )
      )
    }
    throw err
  }
}

export function signOAuthStateToken(
  payload: Omit<OAuthStateCookiePayload, 'exp'> & { ttlMs?: number },
  opts?: { env?: NodeJS.ProcessEnv; nowMs?: number }
): { state: string; cookieValue: string; exp: number } {
  const env = opts?.env ?? process.env
  const nowMs = opts?.nowMs ?? Date.now()
  const exp = nowMs + (payload.ttlMs ?? 10 * 60 * 1000)

  const body: OAuthStateCookiePayload = {
    nonce: payload.nonce,
    userId: payload.userId,
    provider: payload.provider,
    exp,
  }
  const encodedBody = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url')
  const key = getOAuthHmacKey(env)
  const sig = createHmac('sha256', key).update(encodedBody).digest('base64url')

  return {
    state: payload.nonce,
    cookieValue: `${encodedBody}.${sig}`,
    exp,
  }
}

export function createSignedOAuthState(
  userId: string,
  provider: 'google' = 'google',
  opts?: { env?: NodeJS.ProcessEnv; nowMs?: number }
): { state: string; cookieValue: string } {
  const nonce = randomBytes(32).toString('base64url')
  const { state, cookieValue } = signOAuthStateToken({ nonce, userId, provider }, opts)
  return { state, cookieValue }
}

export function verifySignedOAuthState(
  cookieValue: string | undefined | null,
  stateParam: string | undefined | null,
  currentUserId: string | undefined | null,
  opts?: { env?: NodeJS.ProcessEnv; nowMs?: number }
): { ok: true; payload: OAuthStateCookiePayload } | { ok: false; reason: string } {
  if (!cookieValue || !stateParam || !currentUserId) {
    return { ok: false, reason: 'missing_state_or_session' }
  }

  const dotIdx = cookieValue.indexOf('.')
  if (dotIdx <= 0) {
    return { ok: false, reason: 'invalid_cookie_format' }
  }

  const encodedBody = cookieValue.slice(0, dotIdx)
  const providedSig = cookieValue.slice(dotIdx + 1)
  if (!encodedBody || !providedSig) {
    return { ok: false, reason: 'invalid_cookie_format' }
  }

  const env = opts?.env ?? process.env
  const key = getOAuthHmacKey(env)
  const expectedSig = createHmac('sha256', key).update(encodedBody).digest('base64url')

  const providedBuf = Buffer.from(providedSig, 'utf8')
  const expectedBuf = Buffer.from(expectedSig, 'utf8')
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, reason: 'invalid_signature' }
  }

  let parsed: OAuthStateCookiePayload
  try {
    parsed = JSON.parse(Buffer.from(encodedBody, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, reason: 'invalid_payload' }
  }

  const nowMs = opts?.nowMs ?? Date.now()
  if (!parsed.exp || parsed.exp < nowMs) {
    return { ok: false, reason: 'state_expired' }
  }

  const stateA = Buffer.from(parsed.nonce || '', 'utf8')
  const stateB = Buffer.from(stateParam, 'utf8')
  if (stateA.length === 0 || stateA.length !== stateB.length || !timingSafeEqual(stateA, stateB)) {
    return { ok: false, reason: 'state_mismatch' }
  }

  if (parsed.userId !== currentUserId) {
    return { ok: false, reason: 'user_mismatch' }
  }

  return { ok: true, payload: parsed }
}
