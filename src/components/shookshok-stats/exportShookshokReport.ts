import {
  formatArchLabel,
  formatChannelLabel,
  formatSettingKeyLabel,
  formatShookshokDetailLabel,
  formatSurfaceLabel,
  SHOOKSHOK_TOOL_NAMES,
} from '@/lib/shookshok-stats/catalog';
import type { ShookshokStatsData } from '@/lib/shookshok-stats/model';

export function exportShookshokCsv(data: ShookshokStatsData) {
  const rows: (string | number)[][] = [
    ['날짜(한국 시간)', '일일 활성 설치(DAU)', '활동 분', '사용 세션', '앱 실행', '앱 오류', '기록 상태'],
    ...data.daily.map(d => [
      d.date,
      d.dau ?? '',
      d.minutes ?? '',
      d.sessions ?? '',
      d.appStarted,
      d.errors,
      d.events ? '이벤트 관측' : '기록 없음',
    ]),
  ];
  const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `Shookshok-통계-${data.through}-${data.days}일-${data.environment}.csv`);
}

export function exportShookshokJson(data: ShookshokStatsData) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, `Shookshok-스냅샷-${data.through}-${data.days}일-${data.environment}.json`);
}

export async function exportShookshokXlsx(data: ShookshokStatsData) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['항목', '값'],
    ['조회 기간', `${data.from.slice(0, 10)} ~ ${data.through} (${data.days}일, KST)`],
    ['환경', data.environment],
    ['필터(버전/채널/OS/Arch)', `${data.version} / ${data.channel} / ${data.os} / ${data.arch}`],
    ['오늘 DAU', data.summary.todayDau],
    ['일평균 DAU', data.summary.avgDau],
    ['최고 DAU', data.summary.peakDau],
    ['활성 설치·일 (연인원)', data.summary.activeInstallDays],
    ['활동 분', data.summary.minutes],
    ['사용 세션', data.summary.sessions],
    ['앱 실행 (app_started)', data.summary.appStarted],
    ['자동 실행 (autostart)', data.summary.appAutostart],
    ['실활동 일일 마커 (app_active)', data.summary.appActiveDays],
    ['앱 오류 (app_error)', data.summary.errors],
    ['전체 이벤트 수', data.summary.events],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), '요약');

  const dailyRows = [
    ['날짜(KST)', 'DAU', '활동 분', '세션', '앱 실행', '오류', '전체 이벤트'],
    ...data.daily.map(d => [d.date, d.dau ?? 0, d.minutes ?? 0, d.sessions ?? 0, d.appStarted, d.errors, d.events]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dailyRows), '일별추이');

  const hourlyRows = [
    ['KST 시간대', '활성 설치·일', '활동 분', '세션'],
    ...data.hourly.map(h => [`${String(h.hour).padStart(2, '0')}시`, h.installDays, h.minutes, h.sessions]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hourlyRows), '시간대별');

  const toolRows = [
    ['도구 ID', '도구명', '활동 분', '설치·일'],
    ...data.tools.map(t => [t.key, SHOOKSHOK_TOOL_NAMES[t.key] ?? t.key, t.minutes, t.installDays]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(toolRows), '12대도구');

  const detailRows = [
    ['영역', '한글 라벨', '원시 키', '횟수', '설치·일'],
    ...data.toolDetails.map(d => [
      d.category,
      formatShookshokDetailLabel(d.category, d.metric).label,
      d.metric,
      d.count,
      d.installDays,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailRows), '세부워크플로');

  const releaseRows = [
    ['구분', '채널/버전', 'OS', 'Arch', '활동 분', '설치·일'],
    ...data.versions.map(v => ['버전', v.key, '-', '-', v.minutes, v.installDays]),
    ...data.channels.map(c => ['채널', formatChannelLabel(c.channel), c.os, formatArchLabel(c.arch), c.minutes, c.installDays]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(releaseRows), '버전및채널');

  const uxRows = [
    ['분류', '항목', '횟수', '설치·일'],
    ...data.uiSurfaces.map(u => ['UI열람', formatSurfaceLabel(u.surface, u.key), u.count, u.installDays]),
    ...data.settingsActions.map(s => ['설정변경', formatSettingKeyLabel(s.action, s.settingKey).label, s.count, s.installDays]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(uxRows), 'UX및설정');

  const covRows = [
    ['이벤트', '카테고리', '라벨', '수신 여부', '횟수', '설치·일', '최근 수신(UTC)'],
    ...data.eventCoverage.map(e => [
      e.event,
      e.category,
      e.label,
      e.observed ? '수신' : '미수신',
      e.count,
      e.installDays,
      e.lastSeenAt ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(covRows), '36종커버리지');

  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `Shookshok-리포트-${data.through}-${data.days}일-${data.environment}.xlsx`,
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
