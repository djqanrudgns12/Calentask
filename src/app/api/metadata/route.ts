import { NextResponse } from 'next/server';

import { lookup } from 'node:dns/promises';
import { isBlockedHostname, isPrivateAddress } from '@/lib/ssrfGuard';

const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 512 * 1024; // 메타 태그는 문서 앞부분에 있다. 큰 응답으로 서버 메모리를 쓰지 않게 자른다.
const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9,ko;q=0.8',
};

class BlockedUrlError extends Error {}

// SSRF 방지: 프로토콜·호스트 이름·DNS가 돌려준 실제 주소를 모두 검사한다(리다이렉트마다 다시 검사).
async function assertPublicUrl(target: URL) {
  if (!['http:', 'https:'].includes(target.protocol) || isBlockedHostname(target.hostname)) throw new BlockedUrlError();
  const addresses = await lookup(target.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (addresses.length === 0 || addresses.some(entry => isPrivateAddress(entry.address))) throw new BlockedUrlError();
}

async function fetchPublicHtml(start: URL): Promise<{ html: string; finalUrl: URL }> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current);
    const response = await fetch(current, {
      headers: FETCH_HEADERS,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error(`Redirect without location: ${response.status}`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`Failed to fetch URL: ${response.status}`);
    return { html: await readLimitedText(response), finalUrl: current };
  }
  throw new Error('Too many redirects');
}

async function readLimitedText(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const merged = new Uint8Array(Math.min(total, MAX_HTML_BYTES));
  let offset = 0;
  for (const chunk of chunks) {
    const slice = chunk.subarray(0, merged.length - offset);
    merged.set(slice, offset);
    offset += slice.length;
    if (offset >= merged.length) break;
  }
  return new TextDecoder().decode(merged);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get('url');

  if (!url) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol) || isBlockedHostname(parsedUrl.hostname)) {
    return NextResponse.json({ error: 'URL not allowed' }, { status: 400 });
  }

  try {
    let fetched: { html: string; finalUrl: URL };
    try {
      fetched = await fetchPublicHtml(parsedUrl);
    } catch (error) {
      if (error instanceof BlockedUrlError) return NextResponse.json({ error: 'URL not allowed' }, { status: 400 });
      throw error;
    }
    const { html, finalUrl } = fetched;


    const getMetaTag = (name: string) => {
      // Handles both <meta property="og:title" content="..."> and <meta content="..." property="og:title">
      const match = html.match(new RegExp(`<meta(?:\\s+[^>]*?)?(?:name|property)=["']${name}["'](?:\\s+[^>]*?)?content=["']([^"']*)["']`, 'i')) || 
                    html.match(new RegExp(`<meta(?:\\s+[^>]*?)?content=["']([^"']*)["'](?:\\s+[^>]*?)?(?:name|property)=["']${name}["']`, 'i'));
      
      // Clean up HTML entities in attributes
      let value = match ? match[1] : null;
      if (value) {
        value = value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      }
      return value;
    };

    let title = getMetaTag('og:title') || getMetaTag('twitter:title');
    if (!title) {
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      title = titleMatch ? titleMatch[1] : '';
    }

    const description = getMetaTag('og:description') || getMetaTag('twitter:description') || getMetaTag('description') || '';
    let image = getMetaTag('og:image') || getMetaTag('twitter:image') || '';

    // 상대 주소는 최종 문서 주소 기준으로 절대화하고, http(s)가 아닌 이미지(javascript: 등)는 버린다.
    if (image) {
      try {
        const imageUrl = new URL(image, finalUrl);
        image = ['http:', 'https:'].includes(imageUrl.protocol) ? imageUrl.toString() : '';
      } catch {
        image = '';
      }
    }

    return NextResponse.json({
      title: title || '',
      description: description || '',
      image: image || ''
    });
  } catch (error) {
    console.error('Metadata fetch error:', error);
    return NextResponse.json({ error: 'Failed to fetch metadata' }, { status: 500 });
  }
}
