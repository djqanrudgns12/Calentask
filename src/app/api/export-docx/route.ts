import { NextResponse } from 'next/server';
import htmlToDocx from 'html-to-docx';
import { createClient } from '@/lib/supabase/server';
import { isSameOriginRequest } from '@/lib/http/sameOrigin';
import { escapeHtmlText, sanitizeHtmlForDocx, toSafeFileName } from '@/lib/docxHtmlSanitizer';

/** Vercel 함수 요청 본문 상한(4.5MB) 안에서 받는다. 이미지는 대부분 Storage 주소라 본문이 작다. */
const MAX_HTML_LENGTH = 4 * 1024 * 1024;

function supabaseStorageOrigin(): string | null {
  try {
    return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: '허용되지 않은 요청입니다.' }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: '다시 로그인해 주세요.' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => null) as { html?: unknown; title?: unknown } | null;
    const html = typeof body?.html === 'string' ? body.html : '';
    const rawTitle = typeof body?.title === 'string' ? body.title : 'document';
    if (!html || html.length > MAX_HTML_LENGTH) {
      return NextResponse.json({ error: '문서 내용이 비었거나 너무 큽니다.' }, { status: 400 });
    }

    const fileName = toSafeFileName(rawTitle);
    const htmlString = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>${escapeHtmlText(fileName)}</title>
        </head>
        <body>
          ${sanitizeHtmlForDocx(html, supabaseStorageOrigin())}
        </body>
      </html>
    `;
    
    const buffer = await htmlToDocx(htmlString, null, {
      margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 }
    });
    
    // Buffer를 Uint8Array로 변환하여 NextResponse에 전달
    const uint8 = new Uint8Array(buffer);
    
    return new NextResponse(uint8, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}.docx`,
        'Content-Length': String(uint8.byteLength),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('Docx export error:', error);
    return NextResponse.json({ error: 'Failed to generate docx' }, { status: 500 });
  }
}
