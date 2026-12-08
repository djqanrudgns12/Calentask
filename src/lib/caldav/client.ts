import 'server-only'
import pLimit from 'p-limit'
import { canonicalizeCalDavHref } from '@/lib/sync/types'

export const NAVER_CALDAV_ORIGIN = 'https://caldav.calendar.naver.com'
const REQUEST_TIMEOUT_MS = 10_000

export interface CalDavCredentials {
  username: string
  password: string
}

export interface CalDavHttpResponse {
  status: number
  etag: string | null
  location?: string | null
  retryAfter: string | null
  body: string
}

export class CalDavClient {
  private readonly authHeader: string
  private readonly limiter = pLimit(3)

  constructor(creds: CalDavCredentials) {
    const shortId = creds.username.trim().replace(/@naver\.com$/i, '')
    const token = Buffer.from(`${shortId}:${creds.password}`, 'utf8').toString('base64')
    this.authHeader = `Basic ${token}`
  }

  static resolveUrl(hrefOrPath: string): string {
    if (/^https?:\/\//i.test(hrefOrPath)) {
      const parsed = new URL(hrefOrPath)
      if (parsed.origin !== NAVER_CALDAV_ORIGIN) {
        throw new Error(`허용되지 않은 CalDAV origin입니다: ${parsed.origin}`)
      }
      return parsed.toString()
    }
    const path = canonicalizeCalDavHref(hrefOrPath)
    return new URL(path || '/', NAVER_CALDAV_ORIGIN).toString()
  }

  async request(
    method: 'PROPFIND' | 'REPORT' | 'GET' | 'PUT' | 'DELETE' | 'OPTIONS' | 'MOVE',
    hrefOrPath: string,
    opts?: {
      headers?: Record<string, string>
      body?: string
      timeoutMs?: number
    }
  ): Promise<CalDavHttpResponse> {
    const url = CalDavClient.resolveUrl(hrefOrPath)
    const timeoutMs = opts?.timeoutMs ?? REQUEST_TIMEOUT_MS

    return this.limiter(async () => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: this.authHeader,
            'User-Agent': 'Calentask/2.0 (CalDAV)',
            ...opts?.headers,
          },
          body: opts?.body,
          signal: controller.signal,
          cache: 'no-store',
          redirect: 'error',
        })
        const text = await res.text()
        return {
          status: res.status,
          etag: res.headers.get('etag'),
          location: res.headers.get('location'),
          retryAfter: res.headers.get('retry-after'),
          body: text,
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error('CalDAV 요청 시간이 초과되었습니다 (10초).')
        }
        throw err
      } finally {
        clearTimeout(timer)
      }
    })
  }
}
