export const POSTHOG_SHOOKSHOK_PROJECT_ID = '780610';

export const POSTHOG_SHOOKSHOK_DASHBOARDS = [
  {
    id: '2442582',
    title: '일일 운영 현황 (KST)',
    description: 'DAU · 교시/시간대 활동 · 실행→활동 전환 · 12대 도구 순위',
  },
  {
    id: '2442585',
    title: '핵심 도구 & 워크플로 심층',
    description: '캡처 퍼널 · 판서 도형보정 · 칠판 · 확대 · 핀 · 타이머 · 녹화',
  },
  {
    id: '2442588',
    title: '온보딩 · 설정 · UX 인사이트',
    description: '온보딩 단계 · 최다 변경 설정 키 · 화면 열람 · 단축키',
  },
  {
    id: '2442589',
    title: '배포 · 업데이트 · 안정성',
    description: '버전 업그레이드 전이 · 채널×OS×Arch · 업데이트 퍼널 · 오류',
  },
] as const;

export const posthogDashboardUrl = (dashboardId: string) =>
  `https://us.posthog.com/project/${POSTHOG_SHOOKSHOK_PROJECT_ID}/dashboard/${dashboardId}`;

export type ShookshokToolId =
  | 'capture_region'
  | 'capture_quick'
  | 'capture_annotate'
  | 'capture_toast'
  | 'record'
  | 'draw'
  | 'board'
  | 'live_zoom'
  | 'pin'
  | 'topmost'
  | 'timer'
  | 'system_ui';

export type ShookshokEventCategory =
  | 'lifecycle'
  | 'capture'
  | 'draw'
  | 'board'
  | 'live_zoom'
  | 'pin'
  | 'topmost'
  | 'timer'
  | 'record'
  | 'system_ui'
  | 'quality';

export type ShookshokToolMeta = {
  id: ShookshokToolId;
  name: string;
  shortName: string;
  description: string;
  detailCategory: string;
};

export const SHOOKSHOK_TOOL_CATALOG: readonly ShookshokToolMeta[] = [
  { id: 'capture_region', name: '스마트 캡처', shortName: '캡처', description: '범위·지연 캡처, 돋보기 색상 추출, 모자이크/자석', detailCategory: 'capture' },
  { id: 'capture_quick', name: '빠른·창 캡처', shortName: '빠른캡처', description: '전체화면·직전범위·활성창·창고르기 원샷 캡처', detailCategory: 'capture' },
  { id: 'capture_annotate', name: '캡처 주석', shortName: '캡처주석', description: '캡처 오버레이 내 즉석 펜·도형·텍스트 주석', detailCategory: 'capture' },
  { id: 'capture_toast', name: '결과 카드', shortName: '결과카드', description: '캡처 완료 후 우측 하단 프리뷰 카드 후속 액션', detailCategory: 'capture_toast' },
  { id: 'draw', name: '화면 판서', shortName: '판서', description: '화면 위 자유 필기·도형 자동보정·보관·내보내기', detailCategory: 'draw' },
  { id: 'board', name: '칠판', shortName: '칠판', description: '모눈·줄노트·백지 등 다중 페이지 교실 칠판', detailCategory: 'board' },
  { id: 'live_zoom', name: '실시간 확대', shortName: '실시간확대', description: '화면 확대·화면 잠금·미니맵·확대 중 판서 전환', detailCategory: 'live_zoom' },
  { id: 'pin', name: '화면 고정 (핀)', shortName: '핀', description: '이미지·텍스트를 항상 위 플로팅 창으로 고정', detailCategory: 'pin' },
  { id: 'topmost', name: '창 항상 위', shortName: '항상위', description: '원하는 외부 프로그램 창을 최상단에 고정', detailCategory: 'topmost' },
  { id: 'timer', name: '교실 타이머', shortName: '타이머', description: '수업용 카운트다운·스톱워치 독립 플로팅 창', detailCategory: 'timer' },
  { id: 'record', name: '화면 녹화', shortName: '녹화', description: '범위·창·화면 MP4/GIF 녹화 및 복구', detailCategory: 'record' },
  { id: 'system_ui', name: '설정·도움말·업데이트', shortName: '시스템', description: '온보딩·설정·단축키·도움말·인앱 자동 업데이트', detailCategory: 'update' },
] as const;

export const SHOOKSHOK_TOOL_NAMES: Record<string, string> = Object.fromEntries(
  SHOOKSHOK_TOOL_CATALOG.map(t => [t.id, t.name]),
);

export const SHOOKSHOK_TOOL_BY_ID: ReadonlyMap<string, ShookshokToolMeta> = new Map(
  SHOOKSHOK_TOOL_CATALOG.map(t => [t.id, t]),
);

export type ShookshokEventSpec = {
  name: string;
  category: ShookshokEventCategory;
  toolId: ShookshokToolId | null;
  label: string;
  description: string;
  activity: boolean;
};

/** screen-ink `schema.rs` 및 Cloudflare Worker 화이트리스트와 1:1 일치하는 36종 이벤트 마스터 사전 */
export const SHOOKSHOK_EVENTS: readonly ShookshokEventSpec[] = [
  // lifecycle
  { name: 'app_version_seen', category: 'lifecycle', toolId: null, label: '앱 버전 최초 인식', description: '설치본이 새 버전을 처음 실행할 때 1회 발행', activity: false },
  { name: 'app_started', category: 'lifecycle', toolId: null, label: '앱 프로세스 시작', description: '자동실행(autostart) 여부 포함 실행 기록', activity: false },
  { name: 'session_started', category: 'lifecycle', toolId: null, label: '사용 세션 시작', description: '첫 실활동 또는 30분 무활동 후 재개 시 발행', activity: false },
  { name: 'app_active', category: 'lifecycle', toolId: null, label: '일일 첫 실활동', description: 'KST 일자별 첫 실활동 시 1일 1회 발행', activity: false },
  { name: 'active_minute', category: 'lifecycle', toolId: null, label: '활성 분 (DAU 기준)', description: '실활동이 관측된 UTC 분 버킷당 1회 발행', activity: false },
  { name: 'tool_active_minute', category: 'lifecycle', toolId: null, label: '도구별 활성 분', description: '12대 도구별(tool_id) 활동 분 버킷당 1회 발행', activity: false },
  { name: 'app_error', category: 'quality', toolId: null, label: '앱 복구 오류', description: '영역(area)과 코드(code)만 익명 기록', activity: false },

  // capture (8종)
  { name: 'capture_started', category: 'capture', toolId: 'capture_region', label: '캡처 시작', description: '범위·지연 캡처 오버레이 진입', activity: true },
  { name: 'capture_completed', category: 'capture', toolId: 'capture_region', label: '스마트 캡처 완료', description: '출력·포맷·주석·모자이크·1x배율·자석해제', activity: true },
  { name: 'capture_cancelled', category: 'capture', toolId: 'capture_region', label: '캡처 취소', description: '취소 전 경과 시간 버킷 및 주석 여부', activity: true },
  { name: 'capture_restored', category: 'capture', toolId: 'capture_region', label: '취소 캡처 되살리기', description: '취소된 주석 캡처 프레임 복원', activity: true },
  { name: 'capture_color_picked', category: 'capture', toolId: 'capture_region', label: '색상 스포이드', description: 'HEX/RGB 포맷 전환 및 픽셀 색상 복사', activity: true },
  { name: 'capture_quick_completed', category: 'capture', toolId: 'capture_quick', label: '빠른·창 캡처 완료', description: '화면/직전범위/활성창/창고르기, 폴백·차단', activity: true },
  { name: 'capture_annot_used', category: 'capture', toolId: 'capture_annotate', label: '캡처 주석 사용', description: '사용 도구 조합, 실행취소, 스타일, 스포이드', activity: true },
  { name: 'capture_toast_action', category: 'capture', toolId: 'capture_toast', label: '결과 카드 액션', description: '최근 저장/복사/다른 이름 저장/HEX 복사', activity: true },

  // record (4종)
  { name: 'record_started', category: 'record', toolId: 'record', label: '화면 녹화 시작', description: '대상·FPS·화질·해상도·마이크·커서 설정', activity: true },
  { name: 'record_finished', category: 'record', toolId: 'record', label: '화면 녹화 완료', description: '녹화 길이 버킷 및 종료 사유', activity: true },
  { name: 'record_discarded', category: 'record', toolId: 'record', label: '화면 녹화 버리기', description: '녹화 중 취소·폐기', activity: true },
  { name: 'record_recovered', category: 'record', toolId: 'record', label: '녹화 파일 복구', description: '비정상 종료 후 임시 녹화 복구', activity: true },

  // draw (3종)
  { name: 'draw_session_finished', category: 'draw', toolId: 'draw', label: '판서 세션 종료', description: '진입경로·획 버킷·도형보정·보관 여부', activity: true },
  { name: 'draw_exported', category: 'draw', toolId: 'draw', label: '판서 내보내기', description: '클립보드 복사 또는 이미지 저장', activity: true },
  { name: 'draw_restored', category: 'draw', toolId: 'draw', label: '판서 세션 복원', description: '이전 판서 복원 (단축키·세션 내)', activity: true },

  // board (1종)
  { name: 'board_session_finished', category: 'board', toolId: 'board', label: '칠판 세션 종료', description: '템플릿·전환·페이지 수·기본고정·화면복귀', activity: true },

  // live_zoom (1종)
  { name: 'live_zoom_finished', category: 'live_zoom', toolId: 'live_zoom', label: '실시간 확대 종료', description: '체류시간·최대배율·판서전환·잠금·커서·미니맵', activity: true },

  // pin (2종)
  { name: 'pin_created', category: 'pin', toolId: 'pin', label: '핀 생성', description: '생성 소스·종류(이미지/텍스트)·테마·프레임', activity: true },
  { name: 'pin_action', category: 'pin', toolId: 'pin', label: '핀 후속 조작', description: '복사·저장·확대·투명도·전체숨김/보임·닫기', activity: true },

  // topmost (1종)
  { name: 'topmost_action', category: 'topmost', toolId: 'topmost', label: '창 항상 위 조작', description: '고정·해제·전체 해제 및 호출 경로', activity: true },

  // timer (2종)
  { name: 'timer_window_action', category: 'timer', toolId: 'timer', label: '타이머 창 조작', description: '창 열기·새 창·모두 닫기·캡처 제외 토글', activity: true },
  { name: 'timer_run_action', category: 'timer', toolId: 'timer', label: '타이머 실행 조작', description: '모드·페이스·레이아웃·항상위·사운드', activity: true },

  // system_ui (7종)
  { name: 'hotkeys_paused_toggled', category: 'system_ui', toolId: 'system_ui', label: '단축키 일시정지 토글', description: '전역 단축키 켜기/끄기', activity: true },
  { name: 'shortcut_changed', category: 'system_ui', toolId: 'system_ui', label: '단축키 변경·검증', description: '사용자 지정·초기화·충돌·기능키 검증', activity: true },
  { name: 'shortcut_pdf_exported', category: 'system_ui', toolId: 'system_ui', label: '단축키 PDF 내보내기', description: '단축키 안내 PDF 저장', activity: true },
  { name: 'settings_action', category: 'system_ui', toolId: 'system_ui', label: '설정 변경·관리', description: '설정 변경·초기화·기록 지우기·진단 내보내기', activity: true },
  { name: 'onboarding_step', category: 'system_ui', toolId: 'system_ui', label: '온보딩 단계 진행', description: '첫 실행 가이드 및 온보딩 마법사', activity: true },
  { name: 'ui_surface_opened', category: 'system_ui', toolId: 'system_ui', label: 'UI 화면 열람', description: '설정 탭·도움말 가이드·치트시트', activity: true },
  { name: 'update_action', category: 'system_ui', toolId: 'system_ui', label: '앱 업데이트 흐름', description: '팝업·설치 시작·성공·실패·미루기·릴리스 노트', activity: true },
] as const;

export const EVENT_CATEGORY_LABELS: Record<ShookshokEventCategory, string> = {
  lifecycle: '생명주기 · 활성 기준',
  capture: '캡처 · 주석 · 결과 카드',
  draw: '화면 판서',
  board: '교실 칠판',
  live_zoom: '실시간 확대',
  pin: '화면 고정 (핀)',
  topmost: '창 항상 위',
  timer: '교실 타이머',
  record: '화면 녹화',
  system_ui: '온보딩 · 설정 · 업데이트',
  quality: '오류 · 수집 품질',
};

export const DETAIL_CATEGORY_LABELS: Record<string, string> = {
  capture: '스마트 · 빠른 · 주석 캡처',
  capture_toast: '결과 카드 후속 액션',
  draw: '화면 판서 세션',
  board: '칠판 템플릿',
  live_zoom: '실시간 확대',
  pin: '화면 고정 (핀)',
  topmost: '창 항상 위',
  timer: '교실 타이머 (창 · 실행)',
  record: '화면 녹화',
  update: '인앱 업데이트 흐름',
};

export const CHANNEL_LABELS: Record<string, string> = {
  'win-store': 'Microsoft Store',
  'win-nsis': 'Windows 설치형 (.exe)',
  'win-portable': 'Windows 포터블 (.zip)',
  'mac-app': 'macOS 앱',
  'win-exe': 'Windows 설치형 (레거시 태그)',
  unknown: '미확인',
};

export const ARCH_LABELS: Record<string, string> = {
  x86_64: 'x64 (Intel/AMD)',
  aarch64: 'ARM64 (Apple Silicon / ARM)',
  x64: 'x64 (레거시 태그)',
  unknown: '미확인',
};

const OUTPUT_LABELS: Record<string, string> = {
  copy: '클립보드 복사',
  save: '파일 저장',
  both: '복사+저장',
  pin: '핀 고정',
  draw: '판서로 전달',
};

const QUICK_MODE_LABELS: Record<string, string> = {
  screen: '전체 화면',
  last_range: '직전 범위',
  active: '활성 창',
  pick: '창 선택',
  smart: '스마트 선택',
};

const SOURCE_LABELS: Record<string, string> = {
  hotkey: '단축키',
  zoom: '확대에서 전환',
  toast: '결과 카드',
  tray: '트레이 메뉴',
  settings: '설정',
  capture: '캡처',
  clipboard: '클립보드',
  pin: '핀 창',
  draw: '판서',
};

const BOARD_TEMPLATE_LABELS: Record<string, string> = {
  white: '백지 (라이트)',
  'white-dot': '도트 백지',
  'white-grid': '모눈 백지',
  black: '칠판 (다크)',
  'black-dot': '도트 칠판',
  'black-grid': '모눈 칠판',
  green: '초록 칠판',
  line: '줄노트',
};

const PIN_THEME_LABELS: Record<string, string> = {
  'frosted-tahoe': '프로스티드 타호',
  'mist-slate': '미스트 슬레이트',
  default: '기본 테마',
  paper: '페이퍼',
  ink: '잉크 다크',
};

const PIN_ACTION_LABELS: Record<string, string> = {
  close: '핀 닫기',
  close_all: '모든 핀 닫기',
  copy: '클립보드 복사',
  save: '이미지로 저장',
  zoom: '크기 확대/축소',
  opacity: '투명도 조절',
  hide_all: '모든 핀 숨기기',
  show_all: '모든 핀 다시 보이기',
};

const TIMER_ACTION_LABELS: Record<string, string> = {
  open: '타이머 창 열기',
  new: '새 타이머 창 추가',
  close_all: '모든 타이머 닫기',
  capture_exclude_on: '캡처 제외 켜기',
  capture_exclude_off: '캡처 제외 끄기',
  start: '시작',
  started: '시작',
  resume: '재개',
  pause: '일시정지',
  reset: '초기화',
  lap: '랩 기록',
  completed: '완료 울림',
};

export const UPDATE_ACTION_LABELS: Record<string, string> = {
  popup_shown: '업데이트 알림 표시',
  popup_deferred: '알림 보류',
  popup_resumed: '보류 후 알림 재개',
  prefetch_ready: '백그라운드 미리 받기 완료',
  install_started: '설치 시작',
  install_launched: '설치 실행 (install_launched)',
  install_succeeded: '설치 실행 (install_launched)',
  install_verified: '재시작 검증 성공',
  install_failed: '설치 실패',
  snoozed: '나중에 알림',
  release_notes: '릴리스 노트 열람',
  store_update_available: 'Store 업데이트 감지',
  store_install_started: 'Store 설치 시작',
  store_install_succeeded: 'Store 설치 성공',
  store_install_failed: 'Store 설치 실패',
  store_opened: 'Store 페이지 열기',
};

export const UPDATE_DEFER_REASON_LABELS: Record<string, string> = {
  fullscreen: '전체화면 실행 중',
  presentation: '발표·수업 중',
  locked: '화면 잠금 상태',
  onboarding: '초기 설정 진행 중',
  shortcut: '단축키 입력·편집 중',
  busy: '도구 사용·녹화 중',
  unknown: '기타 사유',
};

export const UPDATE_WAITED_BUCKET_LABELS: Record<string, string> = {
  lt1m: '1분 미만',
  '1_10m': '1~10분',
  '10_60m': '10~60분',
  '1_6h': '1~6시간',
  '6hp': '6시간 이상',
  unknown: '미확인',
};

export const RETURN_GAP_LABELS: Record<string, string> = {
  fresh: '신규 (fresh)',
  consecutive: '연속 (1일)',
  weekly: '주간 복귀 (2~7일)',
  monthly: '월간 복귀 (8~30일)',
  dormant: '휴면 복귀 (31~90일)',
  long_dormant: '장기 휴면 복귀 (91일+)',
  upgrade: '판 업그레이드 시작',
  reset: '수집 재시작',
};

export function formatUpdateActionLabel(action: string): string {
  return UPDATE_ACTION_LABELS[action] ?? action;
}

export function formatDeferReasonLabel(reason: string): string {
  return UPDATE_DEFER_REASON_LABELS[reason] ?? reason;
}

export function formatWaitedBucketLabel(bucket: string): string {
  return UPDATE_WAITED_BUCKET_LABELS[bucket] ?? bucket;
}

const ANNOT_TOOL_LABELS: Record<string, string> = {
  pen: '펜',
  marker: '형광펜',
  arrow: '화살표',
  line: '직선',
  rect: '사각형',
  ellipse: '원',
  text: '텍스트',
  mosaic: '모자이크',
  eraser: '지우개',
};

export const SETTING_KEY_LABELS: Record<string, string> = {
  'board.defaultTemplate': '칠판 기본 템플릿',
  'board.recentTemplates': '최근 사용 칠판 템플릿',
  'board.lastLightTemplate': '마지막 라이트 칠판',
  'board.lastDarkTemplate': '마지막 다크 칠판',
  'zoom.cursorStyle': '실시간 확대 커서 스타일',
  'zoom.minimap': '확대 미니맵 표시',
  'record.maxResolution': '녹화 최대 해상도',
  'record.quality': '녹화 화질',
  'record.fps': '녹화 프레임(FPS)',
  'general.theme': '앱 테마',
  'general.language': '언어 설정',
  'general.autostart': '로그인 시 자동 실행',
  'telemetry.enabled': '익명 사용 통계',
  'capture.magnet': '창/모서리 자석 스냅',
  'capture.format': '캡처 기본 포맷',
  'draw.keep': '판서 종료 시 내용 보관',
  'output.folder': '저장 폴더 변경',
};

export const SURFACE_LABELS: Record<string, string> = {
  settings_tab: '설정 탭',
  help_guide: '도움말 가이드',
  cheatsheet: '단축키 치트시트',
  settings_search: '설정 검색',
};

export const SETTINGS_TAB_LABELS: Record<string, string> = {
  general: '일반',
  capture: '캡처',
  draw: '판서·칠판',
  zoom: '실시간 확대',
  recording: '화면 녹화',
  pin: '핀·창고정',
  timer: '교실 타이머',
  shortcuts: '단축키',
  storage: '저장 공간',
  help: '도움말',
  info: '정보',
};

export const ONBOARDING_STEP_LABELS: Record<string, string> = {
  welcome: '1. 시작 안내',
  capture: '2. 캡처 체험',
  tools: '3. 핵심 도구 소개',
  teach: '4. 수업 판서·칠판',
  shortcuts: '5. 단축키 확인',
  ready: '6. 준비 완료',
  practice_capture: '실습 캡처 완료',
  completed: '온보딩 최종 완료',
};

export function formatShookshokDetailLabel(
  category: string,
  metric: string,
): { label: string; raw: string; isUnknown: boolean } {
  const parts = metric.split(':');
  if (category === 'capture') {
    if (parts[0] === 'quick') {
      const mode = QUICK_MODE_LABELS[parts[1]] ?? parts[1];
      const extras = parts.slice(2).map(p => (p === 'blocked' ? '보호창 차단' : `폴백:${p}`));
      return { label: `빠른 캡처 · ${mode}${extras.length ? ` (${extras.join(', ')})` : ''}`, raw: metric, isUnknown: !(parts[1] in QUICK_MODE_LABELS) };
    }
    if (parts[0] === 'annot') {
      const list = (parts[1] || 'none')
        .split(',')
        .filter(Boolean)
        .map(t => ANNOT_TOOL_LABELS[t] ?? t);
      return { label: `캡처 주석 · ${list.join(' + ')}`, raw: metric, isUnknown: false };
    }
    if (parts[0] === 'color') {
      const action = parts[1] === 'copy_pixel' ? '픽셀 색상 복사' : parts[1] === 'toggle_format' ? '포맷 전환' : parts[1];
      return { label: `색상 스포이드 · ${action} (${(parts[2] ?? 'hex').toUpperCase()})`, raw: metric, isUnknown: false };
    }
    if (parts[0] === 'restored') {
      return { label: '취소된 캡처 되살리기', raw: metric, isUnknown: false };
    }
    const kind = parts[0] === 'delay' ? '지연 캡처' : parts[0] === 'region' ? '범위 캡처' : parts[0];
    const out = OUTPUT_LABELS[parts[1]] ?? parts[1];
    const fmt = (parts[2] ?? 'png').toUpperCase();
    const flags = parts.slice(3).map(f => (f === 'annot' ? '주석' : f === 'mosaic' ? '모자이크' : f));
    return {
      label: `${kind} · ${out} (${fmt})${flags.length ? ` · ${flags.join('+')}` : ''}`,
      raw: metric,
      isUnknown: !(parts[1] in OUTPUT_LABELS),
    };
  }

  if (category === 'capture_toast') {
    const map: Record<string, string> = {
      save_last: '결과 카드 → 파일 저장',
      copy_last: '결과 카드 → 클립보드 복사',
      save_as: '결과 카드 → 다른 이름으로 저장',
      copy_hex: '결과 카드 → HEX 색상 복사',
    };
    const action = parts[0];
    const extra = parts[1] === 'override' ? ' (일회성 옵션 변경)' : '';
    return { label: `${map[action] ?? `결과 카드 · ${action}`}${extra}`, raw: metric, isUnknown: !(action in map) };
  }

  if (category === 'draw') {
    if (parts[0] === 'export') return { label: `판서 내보내기 · ${OUTPUT_LABELS[parts[1]] ?? parts[1]}`, raw: metric, isUnknown: false };
    if (parts[0] === 'restore') return { label: `판서 세션 복원 (${parts[1] === 'hotkey' ? '단축키' : '세션 내'})`, raw: metric, isUnknown: false };
    const src = SOURCE_LABELS[parts[0]] ?? parts[0];
    const strokePart = parts.find(p => p.startsWith('strokes='))?.replace('strokes=', '') ?? '0';
    const tags = parts
      .slice(1)
      .filter(p => !p.startsWith('strokes='))
      .map(p => (p === 'auto_shape' ? '도형 자동보정' : p === 'suggest_ok' ? '보정 제안 수락' : p === 'kept' ? '보관됨' : p));
    return {
      label: `${src} 판서 · ${strokePart}획${tags.length ? ` (${tags.join(', ')})` : ''}`,
      raw: metric,
      isUnknown: !(parts[0] in SOURCE_LABELS),
    };
  }

  if (category === 'board') {
    const tplKey = parts[0] === 'tpl' ? parts[1] : parts[0];
    const tplName = BOARD_TEMPLATE_LABELS[tplKey] ?? tplKey;
    const extra = parts.includes('switched') ? ' · 템플릿 전환' : '';
    return { label: `칠판 · ${tplName}${extra}`, raw: metric, isUnknown: !(tplKey in BOARD_TEMPLATE_LABELS) };
  }

  if (category === 'live_zoom') {
    const scaleRaw = parts[0] === 'scale' ? parts[1] : parts[0];
    const scale = scaleRaw.replace('_', '~');
    const flags = parts.slice(2).map(p => (p === 'to_draw' ? '판서 전환' : p === 'locked' ? '화면 잠금' : p));
    return { label: `최대 ${scale}${flags.length ? ` · ${flags.join(' · ')}` : ''}`, raw: metric, isUnknown: false };
  }

  if (category === 'pin') {
    if (parts[0] === 'act') {
      const act = parts[1];
      return { label: PIN_ACTION_LABELS[act] ?? `핀 조작 · ${act}`, raw: metric, isUnknown: !(act in PIN_ACTION_LABELS) };
    }
    const kind = parts[0] === 'text' ? '텍스트 핀' : parts[0] === 'image' ? '이미지 핀' : `${parts[0]} 핀`;
    const theme = PIN_THEME_LABELS[parts[1]] ?? parts[1];
    return { label: `${kind} · ${theme}`, raw: metric, isUnknown: !(parts[1] in PIN_THEME_LABELS) };
  }

  if (category === 'topmost') {
    const actMap: Record<string, string> = { pin: '창 항상 위 고정', unpin: '고정 해제', unpin_all: '전체 고정 해제' };
    const act = actMap[parts[0]] ?? parts[0];
    const src = SOURCE_LABELS[parts[1]] ?? parts[1];
    return { label: `${act} (${src})`, raw: metric, isUnknown: !(parts[0] in actMap) };
  }

  if (category === 'timer') {
    if (parts[0] === 'win') {
      const act = parts[1];
      return { label: TIMER_ACTION_LABELS[act] ?? `타이머 창 · ${act}`, raw: metric, isUnknown: !(act in TIMER_ACTION_LABELS) };
    }
    const mode = parts[0] === 'stopwatch' ? '스톱워치' : '카운트다운';
    const face = parts[1];
    const act = TIMER_ACTION_LABELS[parts[2]] ?? parts[2];
    return { label: `${mode} (${face}) · ${act}`, raw: metric, isUnknown: false };
  }

  if (category === 'record') {
    if (parts[0] === 'started') return { label: `녹화 시작 · ${parts[1]} (${parts[2]})`, raw: metric, isUnknown: false };
    if (parts[0] === 'discarded') return { label: '녹화 도중 버리기', raw: metric, isUnknown: false };
    if (parts[0] === 'recovered') return { label: `임시 녹화 복구 (${parts[1]})`, raw: metric, isUnknown: false };
    return { label: `녹화 완료 · ${parts[0]} (${parts[1]})`, raw: metric, isUnknown: false };
  }

  if (category === 'update') {
    const act = UPDATE_ACTION_LABELS[parts[0]] ?? parts[0];
    const ch = CHANNEL_LABELS[parts[1]] ?? parts[1];
    const err = parts[2] ? ` · 오류:${parts[2]}` : '';
    return { label: `${act} · ${ch}${err}`, raw: metric, isUnknown: !(parts[0] in UPDATE_ACTION_LABELS) };
  }

  return { label: metric, raw: metric, isUnknown: true };
}

export function formatSettingKeyLabel(action: string, key: string): { label: string; isUnknown: boolean } {
  if (action === 'reset_all') return { label: '모든 설정 초기화', isUnknown: false };
  if (action === 'clear_recent') return { label: '최근 캡처 기록 지우기', isUnknown: false };
  if (action === 'diag_zip') return { label: '진단 정보 ZIP 내보내기', isUnknown: false };
  if (key in SETTING_KEY_LABELS) return { label: SETTING_KEY_LABELS[key], isUnknown: false };
  return { label: key || action, isUnknown: true };
}

export function formatSurfaceLabel(surface: string, key: string): string {
  const sLabel = SURFACE_LABELS[surface] ?? surface;
  if (!key || key === 'default') return sLabel;
  if (surface === 'settings_tab') return `${sLabel} · ${SETTINGS_TAB_LABELS[key] ?? key}`;
  if (surface === 'help_guide') return `${sLabel} · ${SHOOKSHOK_TOOL_NAMES[key] ?? SETTINGS_TAB_LABELS[key] ?? key}`;
  if (surface === 'cheatsheet') return `${sLabel} · ${key}`;
  return `${sLabel} · ${key}`;
}

export function formatOnboardingStepLabel(step: string): string {
  return ONBOARDING_STEP_LABELS[step] ?? step;
}

export function formatChannelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? channel;
}

export function formatArchLabel(arch: string): string {
  return ARCH_LABELS[arch] ?? arch;
}

/**
 * 공식 안내 사이트(shookshok.link) 방문 이벤트. screen-ink `site/assets/site-stats.js`가 보내고
 * 텔레메트리 프록시의 사이트 전용 경로(`Origin: https://shookshok.link`, `text/plain`)만 받는다.
 * 앱 지표 쿼리에서는 반드시 제외하고 `site` 섹션에서만 집계한다.
 */
export const SHOOKSHOK_SITE_EVENTS = ['site_pageview', 'site_download_click'] as const;
export const SHOOKSHOK_SITE_URL = 'https://shookshok.link';

const SITE_PAGE_LABELS: Record<string, string> = {
  '/': '홈',
  '/en/': '영문 홈',
  '/guides/': '사용 안내',
  '/guides/classroom/': '사용 안내 · 수업용 판서',
  '/guides/mac/': '사용 안내 · Mac 설치',
  '/guides/presentation/': '사용 안내 · 발표·화상회의',
  '/guides/screen-annotation/': '사용 안내 · 화면 판서',
  '/guides/screen-capture/': '사용 안내 · 화면 캡처',
  '/guides/screen-recording/': '사용 안내 · 화면 녹화',
  '/guides/screen-zoom/': '사용 안내 · 화면 확대',
  '/guides/shortcuts/': '사용 안내 · 단축키',
  '/privacy/': '개인정보 처리방침',
  '/support/': '지원·문의',
  '/code-signing/': '코드 서명 정책',
  '/404': '없는 주소(404)',
};

const SITE_REFERRER_LABELS: Record<string, string> = {
  direct: '직접 방문·북마크',
  internal: '사이트 안 이동',
  'www.google.com': 'Google 검색',
  'google.com': 'Google 검색',
  'search.naver.com': '네이버 검색',
  'm.search.naver.com': '네이버 검색(모바일)',
  'search.daum.net': '다음 검색',
  'm.search.daum.net': '다음 검색(모바일)',
  'www.bing.com': 'Bing 검색',
  'duckduckgo.com': 'DuckDuckGo',
  'github.com': 'GitHub',
  'apps.microsoft.com': 'Microsoft Store',
  'blog.naver.com': '네이버 블로그',
  'm.blog.naver.com': '네이버 블로그(모바일)',
  'cafe.naver.com': '네이버 카페',
  'band.us': '밴드',
  'www.youtube.com': 'YouTube',
  't.co': 'X(트위터)',
  'www.facebook.com': 'Facebook',
  'l.facebook.com': 'Facebook',
  'www.instagram.com': 'Instagram',
  'l.instagram.com': 'Instagram',
  'chatgpt.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'www.perplexity.ai': 'Perplexity',
};

const SITE_DEVICE_LABELS: Record<string, string> = {
  desktop: '데스크톱',
  mobile: '모바일',
  tablet: '태블릿',
  unknown: '미확인',
};

const SITE_DOWNLOAD_TARGET_LABELS: Record<string, string> = {
  'win-store': 'Microsoft Store',
  'win-nsis': 'Windows 설치 파일 (.exe)',
  'win-portable': 'Windows 휴대용 (.zip)',
  'mac-app': 'macOS (.dmg)',
  releases: 'GitHub 릴리스 목록',
  unknown: '미확인',
};

const SITE_PLACEMENT_LABELS: Record<string, string> = {
  hero: '첫 화면',
  nav: '상단 메뉴',
  download: '맨 아래 내려받기',
  faq: '자주 묻는 질문',
  privacy: '개인정보 안내 영역',
  guides: '사용 안내 영역',
  footer: '바닥글',
  body: '본문',
  other: '기타',
};

export function formatSitePath(path: string): string {
  return SITE_PAGE_LABELS[path] ?? path;
}

export function formatSiteReferrer(host: string): string {
  return SITE_REFERRER_LABELS[host] ?? host;
}

export function formatSiteDevice(device: string): string {
  return SITE_DEVICE_LABELS[device] ?? device;
}

export function formatSiteDownloadTarget(target: string): string {
  return SITE_DOWNLOAD_TARGET_LABELS[target] ?? target;
}

export function formatSitePlacement(placement: string): string {
  return SITE_PLACEMENT_LABELS[placement] ?? placement;
}
