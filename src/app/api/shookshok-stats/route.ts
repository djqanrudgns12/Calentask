import { after } from 'next/server';
import { StatsError } from '@/lib/posthog-stats/transport';
import { parseShookshokInput, type ShookshokStatsInput } from '@/lib/shookshok-stats/model';
import { getShookshokStats, requireShookshokStatsUser } from '@/lib/shookshok-stats/server';

export const runtime = 'nodejs';
export const maxDuration = 60;
const baseHeaders = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie' };

export async function POST(request: Request) {
  const timing: string[] = [];
  let last = performance.now();
  const mark = (name: string) => {
    const at = performance.now();
    timing.push(`${name};dur=${(at - last).toFixed(0)}`);
    last = at;
  };
  try {
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      throw new StatsError('ORIGIN', '현재 Calentask 화면에서 다시 시도해 주세요.', 403);
    }
    const [body] = await Promise.all([request.json().catch(() => undefined), requireShookshokStatsUser()]);
    mark('auth');
    let input: ShookshokStatsInput;
    try {
      input = parseShookshokInput(body);
    } catch {
      return Response.json(
        { code: 'BAD_INPUT', error: '조회 조건을 확인해 주세요.' },
        { status: 400, headers: { ...baseHeaders, 'Server-Timing': timing.join(', ') } },
      );
    }
    const data = await getShookshokStats(input, task => after(task));
    mark(`stats;desc="${data.revalidating ? 'stale-while-revalidate' : data.cached ? 'cache' : 'posthog'}"`);
    return Response.json(data, { headers: { ...baseHeaders, 'Server-Timing': timing.join(', ') } });
  } catch (error) {
    mark('failed');
    const known = error instanceof StatsError;
    return Response.json(
      {
        code: known ? error.code : 'UNAVAILABLE',
        error: known ? error.message : '통계 조회가 지연되거나 연결이 끊겼습니다. 잠시 후 다시 시도해 주세요.',
      },
      {
        status: known ? error.status : 503,
        headers: {
          ...baseHeaders,
          'Server-Timing': timing.join(', '),
          ...(known && error.retryAfterMs ? { 'Retry-After': String(Math.ceil(error.retryAfterMs / 1000)) } : {}),
        },
      },
    );
  }
}
