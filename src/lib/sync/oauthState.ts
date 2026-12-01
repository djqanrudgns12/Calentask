import 'server-only'
import { NextResponse } from 'next/server'
import {
  createSignedOAuthState,
  getOAuthStateCookieName,
  resolveAllowedOrigin,
  verifySignedOAuthState,
} from './oauthStateCore'

export {
  createSignedOAuthState,
  getOAuthStateCookieName,
  resolveAllowedOrigin,
  signOAuthStateToken,
  verifySignedOAuthState,
  type OAuthStateCookiePayload,
} from './oauthStateCore'

export function setOAuthStateCookie(response: NextResponse, cookieValue: string): void {
  const isProd = process.env.NODE_ENV === 'production'
  const cookieName = getOAuthStateCookieName(isProd)
  response.cookies.set(cookieName, cookieValue, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  })
}

export function clearOAuthStateCookie(response: NextResponse): void {
  const isProd = process.env.NODE_ENV === 'production'
  const cookieName = getOAuthStateCookieName(isProd)
  response.cookies.set(cookieName, '', {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
}

export function buildSafeRedirect(pathAndQuery: string): string {
  const origin = resolveAllowedOrigin()
  const safePath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`
  return `${origin}${safePath}`
}
