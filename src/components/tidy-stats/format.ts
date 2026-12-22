import type { TrendRange } from '@/lib/tidy-stats/model';

export const n = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
/** 비율(%). 분모가 0이면 계산하지 않고 null을 돌려준다. */
export const pct = (part: number, whole: number) => whole > 0 ? Math.round(part / whole * 1000) / 10 : null;
export const pctText = (part: number, whole: number) => { const v = pct(part, whole); return v === null ? '—' : `${v}%`; };
export const time = (value: string | null | undefined) => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '관측 기록 없음';
/** 한국 날짜(YYYY-MM-DD)나 ISO 시각을 '12월 22일'로. */
export const day = (value: string) => new Date(value.length === 10 ? `${value}T00:00:00+09:00` : value).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00+09:00`).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', weekday: 'short' });
export const shortDay = (value: string) => { const [, m, d] = String(value).split('-'); return `${Number(m)}/${Number(d)}`; };
export const rangeLabel = (p: TrendRange) => p.start === p.end ? `${day(p.start)} (${weekdayOf(p.start)})` : `${day(p.start)} ~ ${day(p.end)}`;
export const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];

// ── 홈페이지 분류 이름(화면과 내보내기가 함께 쓴다) ──
export const PAGE_NAMES: Record<string, string> = {
  '/': '홈', '/features/': '기능 소개', '/guides/': '사용 안내', '/guides/memo-dday/': '안내 · 메모와 D-Day',
  '/guides/classroom-toolkit/': '안내 · 교실 도구', '/guides/install-update/': '안내 · 설치와 업데이트',
  '/guides/troubleshooting/': '안내 · 문제 해결', '/guides/class-timer/': '안내 · 수업 타이머', '/guides/random-picker/': '안내 · 발표자 뽑기',
  '/guides/seating-chart/': '안내 · 자리 배치', '/guides/class-vote/': '안내 · 학급 투표', '/privacy/': '개인정보 처리방침', '/404': '없는 주소(404)', other: '기타 주소',
};
export const REFERRER_NAMES: Record<string, string> = { direct: '직접 방문·북마크·앱', internal: '홈페이지 안에서 이동', other: '기타' };
export const DEVICE_NAMES: Record<string, string> = { desktop: '컴퓨터', mobile: '휴대폰', tablet: '태블릿', unknown: '알 수 없음' };
export const TARGET_NAMES: Record<string, string> = { 'win-exe': 'Windows 설치 파일(.exe)', releases: 'GitHub 릴리스 목록', 'win-store': 'Microsoft Store', unknown: '분류 없음' };
export const PLACEMENT_NAMES: Record<string, string> = {
  nav: '상단 메뉴', film: '소개 영상', hero: '첫 화면', install: '설치 장', finale: '마지막 안내', guide: '설치 안내 페이지',
  body: '본문', footer: '바닥글', other: '기타',
};
export const named = (names: Record<string, string>) => (key: string) => names[key] ?? key;
