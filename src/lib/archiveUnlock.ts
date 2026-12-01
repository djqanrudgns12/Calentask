/** PIN 확인 제한 시간. 넘으면 요청을 실제로 끊고 숫자판을 다시 입력할 수 있게 한다. */
export const ARCHIVE_UNLOCK_TIMEOUT_MS = 8_000

export class ArchiveUnlockError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'ArchiveUnlockError'
  }
}

/**
 * 서버에 PIN 해시를 보내 일치 여부를 받는다(POST /api/archive/unlock).
 * 일치하지 않으면 false, 네트워크·권한·서버 오류는 ArchiveUnlockError를 던진다.
 */
export async function verifyArchivePin(hashedPin: string): Promise<boolean> {
  let response: Response
  try {
    response = await fetch('/api/archive/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashedPin }),
      cache: 'no-store',
      signal: AbortSignal.timeout(ARCHIVE_UNLOCK_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')
    throw new ArchiveUnlockError(timedOut ? '확인이 늦어지고 있습니다. 연결을 확인한 뒤 다시 입력해 주세요.' : '확인 중 연결이 끊겼습니다. 다시 입력해 주세요.')
  }

  // 세션이 끝나면 프록시가 /login으로 돌려보낸다(fetch는 로그인 화면 HTML을 200으로 받는다).
  if (response.status === 401 || response.redirected) throw new ArchiveUnlockError('로그인이 만료되었습니다. 다시 로그인해 주세요.', 401)
  if (!response.ok) throw new ArchiveUnlockError('확인하지 못했습니다. 잠시 후 다시 입력해 주세요.', response.status)

  const body = await response.json().catch(() => null) as { success?: unknown } | null
  if (!body || typeof body.success !== 'boolean') throw new ArchiveUnlockError('확인하지 못했습니다. 잠시 후 다시 입력해 주세요.', response.status)
  return body.success
}
