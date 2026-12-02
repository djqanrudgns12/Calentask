# Calentask UI/UX v4.2 마스터 교정 PRD — B안 쾌적한 광학 가독성 · 비례 아코디언 사이드바 · 전 16개 탭 타이포 통일

> **문서 버전**: `v4.2 Final` (Sequoia Pro v2.3 — B-Plan Comfortable Optical Readability)  
> **작성일**: `2026-12-02` (`origin/main: e025d84` 기준)  
> **기준 문서**: [`design.md`](../design.md) (`v2.3`) · [`PRD_UI_UX_RENEWAL_MASTER.md`](./PRD_UI_UX_RENEWAL_MASTER.md) (`v3.0`)  
> **핵심 원칙**: 기존 Sequoia Pro의 고요하고 정갈한 macOS 비율(순백/쿨미스트 평면 헤어라인, 60-30-10 색채 절제)을 보존하면서, `Freesentation` 서체의 좁은 장평을 보완하는 **B안(`15px` 본문·사이드바 / `13.5px` 보조 메타 / `12.5px` 배지)** 시맨틱 토큰(`--ct-fs-*` → `text-ct-*`)을 전 16개 탭에 전면 연동하고, **과도한 줄바꿈 절대 금지(Anti-Wrap Lock)** 및 **위화감 없는 사이드바·툴바 비례 확장**을 완성한다.

---

## 1. 교정 원칙 (B안 쾌적한 광학 가독성 · 시맨틱 토큰 단일화)

1. **하드코딩 픽셀 제거 및 역할 기반 토큰 통합**: 기존 `11~12.5px`에 과밀하게 흩어져 있던 하드코딩 Tailwind 텍스트 크기를 11단계 시맨틱 토큰(`--ct-fs-*` / Tailwind `text-ct-*`)으로 통합해 설정의 `화면 글자 크기(컴팩트 0.92× · 표준 1.00× · 여유 있게 1.07×)`가 앱 전역에 실제로 반영되도록 한다.
2. **가독성 실측 기반 B안(Comfortable Optical) 위계**: `Freesentation` 산세리프의 체감 크기를 고려해 본문·사이드바 내비 기준을 `15px`, 컨트롤을 `14px`, 보조 메타를 `13.5px`, 배지 하한을 `12.5px`로 상향해 **패널 제목(`16px`) > 본문·내비(`15px`) > 컨트롤(`14px`) > 보조 메타(`13.5px`) > 배지(`12.5px`)** 계층이 한눈에 구분되게 한다.
   - *예외 보존*: 노트 에디터(`DocumentBoard` · `JournalBoard`)의 문서 본문 서체(`Eulyoo1945`/`RIDIBatang`)와 사용자 지정 본문 크기 로직, 좁은 7열 모바일 달력 셀, `<kbd>` 단축키 키캡(`11px`)은 기존 사용성을 유지한다.
3. **과도한 줄바꿈 절대 차단 (`Anti-Wrap Lock`)**: 폰트와 사이드바·툴바 치수를 키우더라도 `whitespace-nowrap shrink-0`, `min-w-0 truncate`, 2줄 이상 꺾임 금지, 고정폭 열 정렬을 전 탭에서 유지한다.

---

## 2. `Tidy 통계` · `슉쇽 통계` `rudgnswh12` 전용 권한 확인 및 보강 3건

1. **기존 잠금 확인**: [`src/lib/posthog-stats/auth.ts`](../src/lib/posthog-stats/auth.ts)의 `STATS_OWNER_USERNAME = 'rudgnswh12'` 3중 fail-closed 검증(`TIDY_STATS_ALLOWED_USER_IDS` UUID + `@calentask.com` 이메일 일치 + `users.username` DB 확인)을 `Tidy 통계`와 `슉쇽 통계` 페이지/API/UI가 모두 공유한다.
2. **v4.1·v4.2 유지 사항 3건**:
   - `CalendarHeader.tsx`: `tidy_stats`뿐 아니라 `shookshok_stats`에서도 상단 캘린더 `<RefreshButton />` 숨김.
   - `tests/shookshok-stats-auth.test.ts`: `shookshok-stats` 페이지·API·`navigation.ts` `adminOnly: true`·차단 계약을 자동 회귀 테스트로 유지.
   - 사이드바 본인(`rudgnswh12`) 화면의 `Tidy 통계`·`슉쇽 통계` 우측에 조용한 `13px` 모노크롬 자물쇠 아이콘 1개 표시(무거운 텍스트 배지 금지).

---

## 3. 정밀 타이포 토큰 · 셸 치수 (`design.md` v2.3 · `src/styles/tokens.css` · `src/app/globals.css`)

| 토큰 / 영역 | 기존 (`v4.1`) | **v4.2 확정 규격 (B안)** | Tailwind 유틸리티 & 비고 |
|---|---|---|---|
| `--ct-sidebar-width` | `232px` | **`256px`** | 슬림 레일 `90px` 비례 확장 |
| `--ct-toolbar-height` | `48px` | **`52px`** | `17px` 툴바 타이틀·`36px` 컨트롤과 균형 |
| `--ct-panel-header-height` | `42px` | **`46px`** | `16px` 패널 제목 호흡 여백 보강 |
| `--ct-text-muted` | `#687080` / `#9097a6` | **Light `#687080` / Dark `#9097a6` 유지** | 고대비 유지, 사이드바 그룹명은 `--ct-text-secondary` |
| `--ct-fs-micro` | `11.5px` | **`clamp(12px, calc(12.5px * scale), 14px)`** | `text-ct-micro` · 배지·칩·달력 `+N` (`<kbd>`만 `11px`) |
| `--ct-fs-meta` | `12.5px` | **`calc(13.5px * scale)`** | `text-ct-meta` · 보조 설명, 날짜·시간, 카드 라벨/부제 |
| `--ct-fs-control-sm` | *(없음)* | **`calc(13.5px * scale)`** | `text-ct-control-sm` · `sm` 버튼/셀렉트, 테이블 `th` |
| `--ct-fs-control` | `13px` | **`calc(14px * scale)`** | `text-ct-control` · 기본 버튼, 탭, 세그먼트, 셀렉트 |
| `--ct-fs-nav-group` | `12px` | **`calc(13.5px * scale)`** | `text-ct-nav-group` · 사이드바 4대 그룹 헤더 |
| `--ct-fs-nav` | `13.5px` | **`calc(15px * scale)`** | `text-ct-nav` · 사이드바 내비 16행 |
| `--ct-fs-body` | `14px` | **`calc(15px * scale)`** | `text-ct-body` · 리스트 제목, 본문, 입력창 |
| `--ct-fs-panel` | `14px` | **`calc(16px * scale)`** | `text-ct-panel` · `PanelHeader`, 카드·섹션 헤더 |
| `--ct-fs-toolbar` | `15.5px` | **`calc(17px * scale)`** | `text-ct-toolbar` · 상단 툴바·브랜드·모달 제목 |
| `--ct-fs-page` | `24~26px` | **`clamp(25px, 2vw, 28px)`** | `text-ct-page` · 홈 인사말 등 페이지 H1 |
| `--ct-fs-kpi` | `24~28px` | **`clamp(26px, 2.2vw, 30px)`** | `text-ct-kpi` · MetricCard · 통계/인사이트 KPI 수치 |
| `--ct-font-scale` | `0.95` / `1` / `1.06` | **`0.92` (컴팩트) · `1` (표준) · `1.07` (여유 있게)** | `설정 > 화면 · 서체`에서 선택 저장 |

---

## 4. `256px` 비례 아코디언 사이드바 & `lucide-react` 24×24 칼정렬

- **수직·수평 비례 동기화**: 글자 크기를 `15px`(그룹명 `13.5px`)로 상향하면서 사이드바 폭을 `256px`(슬림 `90px`), 내비 행 높이를 `38px`(모바일 `40px`), 그룹 헤더를 `34px`, 아이콘 슬롯을 `20×20px`(`17px` Lucide)로 비례 확장해 답답함과 말줄임을 방지한다.
- **아코디언 동작 (`useGlobalUIStore.ts`)**: `expandedNavGroups`를 `localStorage` 영속화하되 기본은 활성 `viewMode` 소속 그룹(`today`)만 펼침. `⌘K`·링크 등으로 타 그룹 이동 시 `ensureNavGroupExpanded` 자동 펼침.
- **절제된 Finder 스타일**: 그룹 사이 `1px` 극세 구분선, 접힌 그룹 우측에는 카운트 없이 활성/연동 경고가 있을 때만 미세 상태 점 표시. 활성 행은 `--ct-bg-active-row` 배경 + 좌측 `3px` `--ct-accent` 수직 인디케이터(`h-[18px]`) + 코발트 아이콘으로 마감.
- **하단 푸터 정렬**: `UpcomingAnniversaryWidget compact`(`13.5px` 제목 · `12.5px` D-Day), `환경설정`·초기화·로그아웃 버튼을 `h-9`(`36px`)로 일렬 정렬, 하단 사용자명·버전을 `13.5px`로 맞춘다.

---

## 5. 전 16개 인덱스 탭 일괄 통일 및 6단계 실행

1. **Step 1 (문서 고도화)**: `PRD_UI_UX_V4_READABILITY_AND_SIDEBAR.md` v4.2 & `design.md` v2.3 규격 확정.
2. **Step 2 (기반 토큰)**: `tokens.css`, `globals.css` (`@theme inline` `text-ct-*` + `.monthly-calendar-v2`), `useGlobalUIStore.ts` 배율 프리셋 재보정.
3. **Step 3 (앱 셸 & 사이드바)**: `CalendarClient.tsx`, `CalendarHeader.tsx`, `DatePickerPopover.tsx`, `UpcomingAnniversaryWidget.tsx`, `MobileSidebar.tsx`, `BottomNavigation.tsx`.
4. **Step 4 (공통 UI & 시스템)**: `src/components/ui/*` & `src/components/system/*` 전량 `text-ct-*` 토큰화.
5. **Step 5 (전 16개 탭 & 모달/설정)**: `home/*`, `calendar/*` + `calendarFontSize.ts`, `archive/*`(에디터 문서 본문 제외), `school-meals/*`, `school-schedule/*`, `NiceImportView.tsx`, `insights/*`, `anniversary/*`, `data-center/*`, `GoogleSyncTab`/`SyncHistoryTab`, `tidy-stats/*`·`shookshok-stats/*` CSS 모듈 및 차트 눈금, `profile/*`, `shared/*`, `pwa/*`, 인증 페이지 일괄 통일.
6. **Step 6 (검증 & 커밋)**: `verify-design-tokens` · `tsc` · 대상 `eslint` · 단위 테스트 · `npm run build` · 데스크톱(`1440×900`)/모바일(`390×844`) DOM 검증 및 임시 아티팩트/서버 정리 후 Git 커밋(`push` 제외).
