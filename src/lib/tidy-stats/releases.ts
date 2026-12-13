import type { ReleaseDownloads, ReleaseStats } from './model';

/**
 * GitHub 릴리스 설치 파일의 누적 내려받기 수.
 *
 * - GitHub `download_count`는 자산(파일)별 누적값이라 기간으로 나눌 수 없다. 화면에서도 "전체 누적"으로만 보여 준다.
 * - 앱 안 업데이트(Tauri updater)도 같은 `-setup.exe`를 내려받으므로, 새 설치뿐 아니라 업데이트 횟수가 섞여 있다.
 * - `latest.json`(업데이트 확인용 목록)·서명 파일은 설치 파일이 아니라서 세지 않는다.
 * - 조회 실패·한도 초과를 0으로 바꾸지 않는다. 마지막 정상값이 있으면 그 값을 받은 시각과 함께 돌려준다.
 */
export const RELEASES_REPO = 'djqanrudgns12/Tidy-Task-Local';
export const RELEASES_URL = `https://github.com/${RELEASES_REPO}/releases`;
const API = `https://api.github.com/repos/${RELEASES_REPO}/releases?per_page=100`;
const TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 8_000;
const MAX_PAGES = 5;
/** 지난 정상값을 보여 줄 수 있는 최대 경과 시간 */
const LAST_GOOD_MAX_MS = 24 * 3600_000;

export class ReleaseError extends Error {}

/** 설치 파일만 센다: Windows 설치본(.exe/.msi). latest.json·.sig 등은 제외한다. */
export const isInstallerAsset = (name: string) => /\.(exe|msi)$/i.test(name);

export function parseReleases(payload: unknown): ReleaseDownloads[] {
  if (!Array.isArray(payload)) throw new ReleaseError('GitHub 릴리스 응답 형식이 올바르지 않습니다.');
  const out: ReleaseDownloads[] = [];
  for (const raw of payload) {
    if (!raw || typeof raw !== 'object') throw new ReleaseError('GitHub 릴리스 응답 형식이 올바르지 않습니다.');
    const r = raw as Record<string, unknown>;
    if (r.draft === true) continue;
    if (typeof r.tag_name !== 'string' || !Array.isArray(r.assets)) throw new ReleaseError('GitHub 릴리스 응답 형식이 올바르지 않습니다.');
    let downloads = 0, assets = 0;
    for (const a of r.assets as Record<string, unknown>[]) {
      if (!a || typeof a.name !== 'string' || !isInstallerAsset(a.name)) continue;
      const count = a.download_count;
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw new ReleaseError('GitHub 내려받기 수 형식이 올바르지 않습니다.');
      downloads += count; assets += 1;
    }
    out.push({
      tag: r.tag_name,
      publishedAt: typeof r.published_at === 'string' ? r.published_at : null,
      prerelease: r.prerelease === true,
      downloads, assets,
    });
  }
  // 게시일 최신순. 게시일이 없으면 뒤로.
  return out.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || a.tag.localeCompare(b.tag));
}

type Page = { etag: string | null; body: unknown[] };

export function createReleaseSource({
  request = fetch,
  now = Date.now,
  token = () => process.env.TIDY_STATS_GITHUB_TOKEN?.trim() || '',
}: { request?: typeof fetch; now?: () => number; token?: () => string } = {}) {
  const pages = new Map<string, Page>();
  let last: { at: number; stats: ReleaseStats } | null = null;
  let running: Promise<ReleaseStats> | null = null;

  async function fetchPage(url: string): Promise<unknown[]> {
    const cached = pages.get(url);
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'calentask-tidy-stats',
    };
    const auth = token();
    if (auth) headers.Authorization = `Bearer ${auth}`;
    // 바뀌지 않았으면 304가 오고, 304는 GitHub 조회 한도를 쓰지 않는다.
    if (cached?.etag) headers['If-None-Match'] = cached.etag;
    let response: Response;
    try {
      response = await request(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: 'no-store' });
    } catch {
      throw new ReleaseError('GitHub에 연결하지 못했습니다.');
    }
    if (response.status === 304 && cached) return cached.body;
    if (response.status === 403 || response.status === 429) {
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
      const when = Number.isFinite(reset) && reset > 0
        ? ` ${new Date(reset).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' })} 이후 다시 확인합니다.`
        : '';
      throw new ReleaseError(`GitHub 조회 한도에 닿았습니다.${when}`);
    }
    if (!response.ok) throw new ReleaseError(`GitHub 릴리스를 불러오지 못했습니다(HTTP ${response.status}).`);
    const body = await response.json().catch(() => null);
    if (!Array.isArray(body)) throw new ReleaseError('GitHub 릴리스 응답 형식이 올바르지 않습니다.');
    pages.set(url, { etag: response.headers.get('etag'), body });
    return body;
  }

  async function load(): Promise<ReleaseStats> {
    const all: unknown[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const body = await fetchPage(`${API}&page=${page}`);
      all.push(...body);
      if (body.length < 100) break;
      if (page === MAX_PAGES) throw new ReleaseError('GitHub 릴리스가 조회 상한(500개)을 넘었습니다.');
    }
    const releases = parseReleases(all);
    return { fetchedAt: new Date(now()).toISOString(), total: releases.reduce((sum, r) => sum + r.downloads, 0), releases };
  }

  /** force: 10분 보관값을 무시하고 다시 확인한다(바뀌지 않았으면 304라 한도를 쓰지 않는다). */
  async function get(force = false): Promise<ReleaseStats> {
    if (!force && last && now() - last.at < TTL_MS) return last.stats;
    running ??= load().then(stats => { last = { at: now(), stats }; return stats; }).finally(() => { running = null; });
    return running;
  }

  /** 실패하면 하루 안의 마지막 정상값을 함께 돌려준다(값을 0으로 바꾸지 않는다). */
  async function getWithFallback(force = false): Promise<{ stats: ReleaseStats | null; error: string | null }> {
    try {
      return { stats: await get(force), error: null };
    } catch (error) {
      const message = error instanceof ReleaseError ? error.message : 'GitHub 내려받기 수를 불러오지 못했습니다.';
      if (last && now() - last.at <= LAST_GOOD_MAX_MS) return { stats: last.stats, error: `${message} 마지막으로 받은 값을 표시합니다.` };
      return { stats: null, error: message };
    }
  }

  return { get, getWithFallback };
}
