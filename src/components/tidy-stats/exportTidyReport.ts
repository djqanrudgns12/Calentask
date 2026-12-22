import { ACTIONS, OPTIONAL_SECTIONS, SECTION_NAMES, SITE_START_KST, TOOL_NAMES, UPDATE_FAILURES, kstDateOf, periodLabel, supportsSince, type StatsData } from '@/lib/tidy-stats/model';
import { DEVICE_NAMES, PAGE_NAMES, PLACEMENT_NAMES, REFERRER_NAMES, TARGET_NAMES, WEEKDAYS, named, pctText, time } from './format';

type Cell = string | number;
type Sheet = { name: string; rows: Cell[][] };
/** 실패는 '조회 실패', 미관측은 빈 칸으로 적는다. 어느 쪽도 0으로 채우지 않는다. */
const FAILED = '조회 실패';
const cell = (value: number | null | undefined): Cell => value ?? '';

function dailyRows(data: StatsData): Cell[][] {
  const site = new Map(data.site?.daily.map(d => [d.date, d]) ?? []);
  const siteCells = (date: string): Cell[] => {
    if (!data.site) return Array<Cell>(6).fill(FAILED);
    const d = site.get(date);
    return [cell(d?.pageviews), cell(d?.visits), cell(d?.exeClicks), cell(d?.storeClicks), cell(d?.otherClicks), cell(d?.downloadClicks)];
  };
  return [
    ['날짜(한국 시간)', '활성 설치 수', '처음 관측된 설치 수', '활동이 관측된 분', '사용 세션', '앱 오류 횟수', '기록 상태',
      '홈페이지 조회', '홈페이지 방문', '설치 파일(.exe) 누름', 'Microsoft Store 누름', '릴리스 목록·기타 누름', '내려받기 단추 누름 합계'],
    ...data.daily.map(d => [d.date, cell(d.active), cell(d.firstSeen), cell(d.minutes), cell(d.sessions), cell(d.errors),
      d.events ? '이벤트 관측' : '기록 없음·수집 여부 확인 필요', ...siteCells(d.date)]),
  ];
}

/** Excel 시트 구성. 화면과 같은 스냅샷에서만 만들고 새로 조회하지 않는다. */
export function buildSheets(data: StatsData): Sheet[] {
  const { summary: s, site, audience: a, release: r } = data;
  const failed = (section: keyof StatsData['problems']): Cell[][] => [[FAILED, data.problems[section] ?? '']];
  return [
    { name: '요약', rows: [
      ['항목', '값', '설명'],
      ['조회 기간', `${kstDateOf(data.from)} ~ ${data.through}`, `${periodLabel(data.days)} · ${data.dayCount}일 · 한국 시간`],
      ['앱 버전', data.version === 'all' ? '모든 버전' : data.version, '홈페이지·이용자·업데이트 시트에는 적용되지 않음'],
      ['집계 기준 시각', time(data.calculatedAt), '운영 배포본 · 내부/테스트 계정 제외'],
      ['활성 설치', s.active, '기간 안에 실제 입력이 있었던 고유 설치. 사람 수와 다름'],
      ['이전 기간 활성 설치', cell(s.previousActive), s.previousActive === null ? '비교할 이전 기간 기록이 없거나 온전하지 않음' : '바로 앞 같은 길이 기간의 같은 경과 시점까지'],
      ['새로 관측된 설치', s.firstSeen, '통계에서 처음 관측된 설치'],
      ['활동이 관측된 분', s.minutes, '연속 사용 시간이 아님'], ['사용 세션', s.sessions, ''], ['오류 영향 설치', s.errors, ''],
      ...OPTIONAL_SECTIONS.map(id => [`${SECTION_NAMES[id]} 조회`, data.problems[id] ? FAILED : '정상', data.problems[id] ?? '']),
    ] },
    { name: '일별', rows: dailyRows(data) },
    { name: '요일·시간대', rows: data.hourly ? [['요일', '시각', '활동 분 합계', '세션 합계', '활성 설치(고유)'],
      ...data.hourly.filter(c => c.minutes !== null).map(c => [WEEKDAYS[c.weekday - 1], c.hour, cell(c.minutes), cell(c.sessions), cell(c.installs)])] : failed('hourly') },
    { name: '도구', rows: [['도구', '구분 값', '활동 분', '사용 설치'], ...data.tools.map(t => [TOOL_NAMES[t.key] ?? '미분류', t.key, t.minutes, t.installs])] },
    { name: '기능', rows: [['묶음', '기능', '이벤트', '값', '단위', '사용 설치'], ...ACTIONS.map(([event, label, unit, since, items, group]) => {
      const row = data.actions.find(x => x.event === event);
      const zero = s.events > 0 && supportsSince(data, since) ? 0 : '미관측';
      return [group, label, event, row ? (items ? row.items : row.count) : zero, unit, row ? row.installs : zero];
    })] },
    { name: '이용자', rows: a ? [['항목', '값', '설명'],
      ['오늘 활성 설치', a.today, '집계 중'], ['어제 활성 설치', a.yesterday, ''], ['최근 7일', a.week, `이전 7일 ${a.previousWeek}`], ['최근 28일', a.month, `이전 28일 ${a.previousMonth}`],
      ['최근 7일에 처음 관측', a.newInWeek, ''], ['지금까지 관측된 설치', a.total, ''], ['최근 28일 설치·일', a.installDays28, '설치마다 쓴 날 수의 합'],
      ...a.retention.flatMap(p => [[`${p.day}일째 그날 사용`, pctText(p.onDay, p.cohort), `${p.onDay} / ${p.cohort}`], [`${p.day}일째 이후에도 사용`, pctText(p.since, p.cohort), `${p.since} / ${p.cohort}`]]),
      ...a.recency.map(x => [`마지막 사용 ${x.from}일 전부터`, x.installs, '']),
      ...a.l7.map(x => [`최근 7일 중 ${x.days}일 사용`, x.installs, '']), ...a.l28.map(x => [`최근 28일 중 ${x.days}일 사용`, x.installs, '']),
    ] : failed('audience') },
    { name: '버전', rows: [['구분', '버전', '설치', '활동 분'], ...data.versions.map(v => ['기간 안 사용', v.key, v.installs, v.minutes]),
      ...(r ? r.current.map(v => ['최근 28일 마지막 버전', v.version, v.installs, '']) : [['최근 28일 마지막 버전', FAILED, '', '']])] },
    { name: '업데이트', rows: r ? [['항목', '설치', '횟수'], ['업데이트 시작', r.updateStarted, ''], ['그 뒤 새 버전 관측', r.updateSeen, ''], ['실패를 겪음', r.updateFailed, ''],
      ...r.failures.map(f => [`실패: ${UPDATE_FAILURES[f.code] ?? f.code}`, f.installs, f.count])] : failed('release') },
    { name: '홈페이지', rows: site ? [['분류', '항목', '횟수', '방문'], ['합계', '페이지 조회', site.pageviews, site.visits], ['합계', '내려받기 단추 누름', site.downloadClicks, site.downloadVisits],
      ...site.pages.map(x => ['페이지', named(PAGE_NAMES)(x.key), x.count, x.visits]), ...site.referrers.map(x => ['유입 경로', named(REFERRER_NAMES)(x.key), x.count, x.visits]),
      ...site.campaigns.map(x => ['캠페인', [x.source, x.medium || '-', x.campaign || '-'].join(' · '), x.count, x.visits]), ...site.devices.map(x => ['기기', named(DEVICE_NAMES)(x.key), x.count, x.visits]),
      ...site.downloadTargets.map(x => ['내려받기 대상', named(TARGET_NAMES)(x.key), x.count, x.visits]), ...site.downloadPlacements.map(x => ['단추 위치', named(PLACEMENT_NAMES)(x.key), x.count, x.visits]),
      ...site.downloadReleases.map(x => ['누를 때 연결된 버전', x.key, x.count, x.visits]),
      ['안내', `홈페이지 기록은 ${SITE_START_KST}부터 있습니다`, '', '']] : failed('site') },
    { name: 'GitHub 내려받기', rows: data.releases ? [['버전', '게시일', '설치 파일 누적 내려받기'], ...data.releases.releases.map(x => [x.tag, x.publishedAt ? kstDateOf(x.publishedAt) : '', x.downloads])] : [[FAILED, data.releasesError ?? '']] },
    { name: '오류', rows: [['오류 코드', '영향 설치', '발생 횟수'], ...data.errors.map(e => [e.code, e.installs, e.count])] },
    { name: '이벤트 수신', rows: r ? [['이벤트', '기간 횟수', '기간 설치', '전체 횟수', '마지막 수신'], ...r.coverage.map(e => [e.event, e.count, e.installs, e.total, time(e.lastSeen)])] : failed('release') },
  ];
}

const fileName = (data: StatsData, extension: string) => `Tidy-Task-통계-${data.through}-${periodLabel(data.days)}${data.version === 'all' ? '' : `-v${data.version}`}.${extension}`;
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
export function toCsv(data: StatsData) {
  return '\uFEFF' + dailyRows(data).map(row => row.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
}
export const exportCsv = (data: StatsData) => download(new Blob([toCsv(data)], { type: 'text/csv;charset=utf-8' }), fileName(data, 'csv'));
export const exportJson = (data: StatsData) => download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }), fileName(data, 'json'));
/** Excel 만드는 코드는 누를 때만 받는다. */
export async function exportXlsx(data: StatsData) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  for (const { name, rows } of buildSheets(data)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName(data, 'xlsx'));
}
