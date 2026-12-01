/**
 * DOCX 변환(html-to-docx) 전에 서버가 외부로 요청을 보낼 수 있는 자원을 걸러 낸다.
 * html-to-docx는 <img src>를 서버에서 내려받으므로 그대로 두면 내부망 주소를 읽어 문서에 담는 SSRF가 된다.
 * 허용: data:image/* URI, 이 프로젝트 Supabase Storage 공개 객체(https://<ref>.supabase.co/storage/v1/object/public/...).
 *
 * <img>는 따옴표를 인식해 속성을 직접 나누고, 허용 속성만으로 태그를 다시 만든다.
 * (정규식 하나로 src를 찾으면 alt="… src=…" 같은 값 안의 글자에 속아 실제 src를 놓친다.)
 */

/** 내용까지 통째로 지우는 태그(닫히지 않으면 끝까지 지운다). */
const BLOCKED_CONTAINER = /<\s*(script|style|template)\b[\s\S]*?(?:<\s*\/\s*\1\s*>|$)/gi
/** 여는 태그·닫는 태그만 지우는 태그. 속성 안의 '>'에 속지 않게 따옴표를 건너뛴다. */
const BLOCKED_TAG = /<\s*\/?\s*(?:iframe|frame|frameset|object|embed|applet|video|audio|source|track|picture|link|base|meta|svg|image|math)\b(?:[^>"']|"[^"]*"|'[^']*')*>?/gi
/** 닫는 '>'가 없으면(따옴표가 안 닫힌 경우 등) 두 번째 묶음이 비어 태그를 통째로 버린다. */
const IMG_TAG = /<img\b((?:[^>"']|"[^"]*"|'[^']*')*)(>)?/gi
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const DIMENSION = /^\d{1,5}(?:\.\d{1,3})?(?:px|%)?$/i

export function isAllowedDocxImageSource(src: string, allowedOrigin: string | null): boolean {
  const value = src.trim()
  if (/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]*$/i.test(value)) return true
  if (!allowedOrigin) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === allowedOrigin && url.pathname.startsWith('/storage/v1/object/public/')
  } catch {
    return false
  }
}

/** 속성 값의 문자 참조를 푼다. 모르는 이름 참조가 있으면 null(파서마다 해석이 달라 검사한 값과 실제 값이 어긋날 수 있다). */
function decodeAttributeValue(value: string): string | null {
  let unknown = false
  const decoded = value.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);?/g, (match, body: string) => {
    if (body.startsWith('#')) {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) {
        unknown = true
        return ''
      }
      return String.fromCodePoint(code)
    }
    const named = NAMED_ENTITIES[body.toLowerCase()]
    if (named === undefined) {
      unknown = true
      return match
    }
    return named
  })
  return unknown ? null : decoded
}

/** 원래 값의 뜻을 바꾸지 않고 큰따옴표 속성 값으로 옮긴다(이미 있는 문자 참조는 그대로 둔다). */
function requoteAttributeValue(raw: string): string {
  return raw.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function rebuildImageTag(rawAttributes: string, allowedOrigin: string | null): string {
  const seen = new Map<string, string>()
  let srcCount = 0
  for (const match of rawAttributes.matchAll(ATTRIBUTE)) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (name === 'src') srcCount += 1
    if (!seen.has(name)) seen.set(name, value) // HTML은 같은 이름이 반복되면 처음 것을 쓴다.
  }
  // src가 둘 이상이면 파서마다 고르는 값이 달라질 수 있어 이미지를 버린다.
  if (srcCount !== 1) return ''

  const src = decodeAttributeValue(seen.get('src') ?? '')
  if (src === null || !isAllowedDocxImageSource(src, allowedOrigin)) return ''

  const parts = [`src="${escapeHtmlText(src.trim())}"`]
  const alt = seen.get('alt')
  if (alt !== undefined) parts.push(`alt="${requoteAttributeValue(alt)}"`)
  for (const name of ['width', 'height']) {
    const value = seen.get(name)
    if (value !== undefined && DIMENSION.test(value.trim())) parts.push(`${name}="${value.trim()}"`)
  }
  const style = seen.get('style')
  if (style !== undefined) {
    const decodedStyle = decodeAttributeValue(style)
    // url()·image-set()·@import·CSS 이스케이프(\75rl 등)로 외부 자원을 부를 수 있는 스타일은 버린다.
    if (decodedStyle !== null && !/[\\(@]/.test(decodedStyle)) parts.push(`style="${requoteAttributeValue(style)}"`)
  }
  return `<img ${parts.join(' ')}>`
}

export function sanitizeHtmlForDocx(html: string, allowedOrigin: string | null): string {
  return html
    .replace(BLOCKED_CONTAINER, '')
    .replace(BLOCKED_TAG, '')
    .replace(IMG_TAG, (_tag, attributes: string, closed: string | undefined) =>
      closed ? rebuildImageTag(attributes, allowedOrigin) : '')
}

export function escapeHtmlText(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)
}

/** 내려받는 파일 이름에 쓸 수 없는 문자를 걷어 낸다(빈 값이면 'document'). */
export function toSafeFileName(value: string): string {
  const cleaned = value.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '').trim().slice(0, 120)
  return cleaned || 'document'
}
