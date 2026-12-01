import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { isSameOriginRequest } from '../src/lib/http/sameOrigin'
import { ArchiveUnlockError, verifyArchivePin } from '../src/lib/archiveUnlock'

const HASH = 'a'.repeat(64)

afterEach(() => { mock.restoreAll() })

test('같은 출처 검사: Origin 일치만 허용하고, 없으면 Fetch Metadata로 판단한다', () => {
  const make = (headers: Record<string, string>) => new Request('https://app.test/api/archive/unlock', { method: 'POST', headers })
  assert.equal(isSameOriginRequest(make({ host: 'app.test', origin: 'https://app.test' })), true)
  assert.equal(isSameOriginRequest(make({ host: 'app.test', 'x-forwarded-host': 'app.test, proxy', origin: 'https://app.test' })), true)
  assert.equal(isSameOriginRequest(make({ host: 'app.test', origin: 'https://evil.test' })), false)
  assert.equal(isSameOriginRequest(make({ host: 'app.test', origin: 'null' })), false)
  assert.equal(isSameOriginRequest(make({ host: 'app.test', 'sec-fetch-site': 'same-origin' })), true)
  assert.equal(isSameOriginRequest(make({ host: 'app.test', 'sec-fetch-site': 'cross-site' })), false)
  assert.equal(isSameOriginRequest(make({ host: 'app.test' })), false)
})

test('PIN 확인: 일치·불일치는 불리언으로, 그 밖의 실패는 다시 입력할 수 있는 오류로 돌려준다', async () => {
  const fetchMock = mock.method(globalThis, 'fetch', async () => Response.json({ success: true }))
  assert.equal(await verifyArchivePin(HASH), true)
  const [, init] = fetchMock.mock.calls[0].arguments as [string, RequestInit]
  assert.equal(init.method, 'POST')
  assert.ok(init.signal, '제한 시간 신호가 있어야 한다')

  fetchMock.mock.mockImplementation(async () => Response.json({ success: false }))
  assert.equal(await verifyArchivePin(HASH), false)

  fetchMock.mock.mockImplementation(async () => new Response('{}', { status: 401 }))
  await assert.rejects(verifyArchivePin(HASH), (error: unknown) => error instanceof ArchiveUnlockError && error.status === 401)

  // 세션 만료로 프록시가 /login으로 돌려보내면(redirected) 로그인 만료로 본다.
  fetchMock.mock.mockImplementation(async () => ({ status: 200, ok: true, redirected: true, json: async () => ({}) }) as unknown as Response)
  await assert.rejects(verifyArchivePin(HASH), (error: unknown) => error instanceof ArchiveUnlockError && error.status === 401)

  fetchMock.mock.mockImplementation(async () => new Response('{}', { status: 503 }))
  await assert.rejects(verifyArchivePin(HASH), ArchiveUnlockError)

  fetchMock.mock.mockImplementation(async () => new Response('not json', { status: 200 }))
  await assert.rejects(verifyArchivePin(HASH), ArchiveUnlockError)

  fetchMock.mock.mockImplementation(async () => { throw new DOMException('timeout', 'TimeoutError') })
  await assert.rejects(verifyArchivePin(HASH), (error: unknown) => error instanceof ArchiveUnlockError && /늦어지고/.test(error.message))

  fetchMock.mock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(verifyArchivePin(HASH), (error: unknown) => error instanceof ArchiveUnlockError && /끊겼/.test(error.message))
})
