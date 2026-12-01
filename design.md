# Calentask UI/UX 공통 디자인 규약 (`design.md` · v2.0 Sequoia Pro)

> **상태**: **확정 표준 (`Sequoia Pro`)** — 시안 A 고도화안 채택 (기존 B~E 탐색안 폐기)  
> **상위 마스터 플랜**: [PRD_UI_UX_RENEWAL_MASTER.md](./docs/PRD_UI_UX_RENEWAL_MASTER.md)  
> **절대 원칙**: Anti-AI-Slop · Zero-Hardcoding · 라이트/다크 100% 대칭 · 시선 집중

---

## 1. 핵심 디자인 철학 ("Sequoia Pro")
1. **고요한 크롬 (Quiet Chrome)**: `224px` 쿨 미스트 사이드바(`#F4F5F7`)에는 **1.5px 스트로크 모노크롬 SF-Symbols형 글리프**만 배치해 원색 아이콘 나열로 인한 시선 분산을 제거한다.
2. **단일 레이어 & 헤어라인 호흡**: 순백(`#FFFFFF`) 메인 캔버스 위에 이중·삼중 카드 중첩을 금지하고, 목록 행은 `1px` 헤어라인 디바이더로 구분한다.
3. **60-30-10 색채 절제**: 주 CTA 버튼은 **그래파이트 잉크(`#18191C` / 다크 `#F2F3F5`)**, Apple Cobalt(`#0071E3` / 다크 `#409CFF`)는 오늘 날짜·활성 선택·단일 핵심 강조에만 사용한다.
4. **불필요 텍스트 소거**: 장식용 영문 부제(`COMMAND CENTER` 등), 중복 타이틀, 장황한 안내 문장을 제거하고 `키워드 + 수치` 형태로 압축한다.
5. **하드코딩 절대 금지 (Zero-Hardcoding)**: 기능 컴포넌트(`.tsx`)에 원색 Tailwind 클래스(`bg-white`, `text-slate-*`, `bg-blue-*`), 인라인 hex/rgba/gradient, 임의 px 값을 직접 작성하지 않는다.

---

## 2. Anti-AI-Slop & Zero-Hardcoding 금지 12조
1. `bg-gradient-to-*`, `bg-clip-text text-transparent` 금지
2. 유채색 글로우 그림자(`shadow-indigo-500/20`, `shadow-[0_0_...]`) 금지
3. 장식용 `blur-xl/2xl/3xl` 원형 블롭 금지
4. 콘텐츠 카드/헤더 `backdrop-blur-xl/2xl/3xl` 남발 금지 (모달 백드롭·⌘K 오버레이만 `backdrop-blur-sm` 절제 사용)
5. `animate-ping` 가짜 상태 점 및 영문 과장 부제 금지
6. 탭별 무지개 헤더(`CalendarHeader` 컬러 변신) 금지
7. 하드코딩 라이트/다크 팔레트(`bg-white`, `bg-slate-50`, `text-slate-800`, `bg-gray-900`) 금지 → `--ct-*` 변수만 사용
8. UI 내 시스템 이모지(`🎉`, `✨`, `📋`, `🔒`) 아이콘 대용 금지
9. 호버 전용(`opacity-0 group-hover:opacity-100`) 파괴적 액션 금지 → 상시 버튼 또는 `···` 드롭다운 메뉴
10. 브라우저 네이티브 `alert()` / `confirm()` / `prompt()` 금지 → `@base-ui/react/alert-dialog`, `Dialog`, `sonner`
11. 이중·삼중 테두리 박스 중첩 금지
12. 무효 Tailwind 잔재(`border-transparent/*`, `bg-muted0`, `bg-dot-pattern`) 및 동적 클래스 문자열 조립(`replace()`) 금지

---

## 3. 정제된 정보 구조 (4대 그룹 · 16개 탭 · `src/config/navigation.ts`)
| 그룹 | 사이드바 인덱스 (표기명) | `viewMode` 키 | 기존 명칭 |
|---|---|---|---|
| **오늘** | `홈` / `캘린더` / `할 일` / `노트` | `home` / `monthly|weekly|list|semester` / `archive_agenda` / `archive_notes` | 홈 / 나의 캘린더 / 아젠다 / 아카이브 노트 |
| **학교** | `급식` / `학사일정` / `학사 시트` / `복무 가져오기` | `school_meals` / `school_schedule` / `academic_data` / `nice_import` | 학교 급식 정보 / 학사일정 / 학사일정 데이터 관리 / 나이스 복무 불러오기 |
| **기록 · 분석** | `인사이트` / `루틴 템플릿` / `기념일` / `카테고리` | `insights` / `template_center` / `anniversary` / `tags` | 인사이트 대시보드 / 템플릿 센터 / 기념일 설정 / 카테고리 허브 |
| **연동 · 운영** | `외부 연동` / `Tidy 통계` / `슉쇽 통계` / `휴지통` | `integrations` / `tidy_stats` / `shookshok_stats` / `trash` | 구글 연동(P0 수정) / Tidy task 통계 / 슉쇽 통계 / 휴지통 |
| *(고정 푸터)* | `설정` + D-Day 슬림 핀(`기말고사 · D-12`) | `SettingsModal` (`프로필·보안` / `캘린더 표시` / `화면·서체`) | 환경설정 + Upcoming D-Day 카드 |

---

## 4. Sequoia Pro 3계층 시맨틱 CSS 토큰 (`src/styles/tokens.css`)

```css
:root {
  /* Surface Hierarchy */
  --ct-bg-canvas: #ffffff;
  --ct-bg-sidebar: #f4f5f7;
  --ct-bg-well: #f8f9fb;
  --ct-bg-elevated: #ffffff;
  --ct-bg-subtle: #eef0f4;
  --ct-bg-hover: rgba(15, 23, 42, 0.045);

  /* Hairlines */
  --ct-border-hairline: rgba(15, 23, 42, 0.075);
  --ct-border-strong: rgba(15, 23, 42, 0.15);

  /* Typography */
  --ct-text-primary: #111318;
  --ct-text-secondary: #4e5462;
  --ct-text-muted: #7e8594;

  /* Actions & Accent (60-30-10 Restraint) */
  --ct-cta-bg: #18191c;
  --ct-cta-fg: #ffffff;
  --ct-accent: #0071e3;
  --ct-accent-fg: #ffffff;
  --ct-accent-soft: rgba(0, 113, 227, 0.09);
  --ct-accent-border: rgba(0, 113, 227, 0.24);

  /* Architectural Low-Saturation Category Palette */
  --ct-cat-cobalt: #3b74d4;
  --ct-cat-eucalyptus: #2e8b6e;
  --ct-cat-ochre: #c97a2b;
  --ct-cat-berry: #c94a5a;
  --ct-cat-violet: #6b63b5;

  /* Semantic Status */
  --ct-success: #1f845a;
  --ct-warning: #b86e14;
  --ct-danger: #c9372c;

  /* Radii & Shadows */
  --ct-radius-control: 6px;
  --ct-radius-card: 10px;
  --ct-radius-panel: 12px;
  --ct-radius-pill: 9999px;
  --ct-shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
  --ct-shadow-popover: 0 10px 28px -6px rgba(15, 23, 42, 0.12), 0 0 0 1px var(--ct-border-hairline);
  --ct-shadow-modal: 0 24px 56px -14px rgba(15, 23, 42, 0.18), 0 0 0 1px var(--ct-border-strong);
}

.dark {
  --ct-bg-canvas: #141517;
  --ct-bg-sidebar: #1b1c20;
  --ct-bg-well: #1f2126;
  --ct-bg-elevated: #25272d;
  --ct-bg-subtle: #2a2d34;
  --ct-bg-hover: rgba(255, 255, 255, 0.06);

  --ct-border-hairline: rgba(255, 255, 255, 0.08);
  --ct-border-strong: rgba(255, 255, 255, 0.16);

  --ct-text-primary: #f2f3f5;
  --ct-text-secondary: #b4b9c4;
  --ct-text-muted: #7e8594;

  --ct-cta-bg: #f2f3f5;
  --ct-cta-fg: #141517;
  --ct-accent: #409cff;
  --ct-accent-soft: rgba(64, 156, 255, 0.15);
  --ct-accent-border: rgba(64, 156, 255, 0.32);

  --ct-success: #34c77b;
  --ct-warning: #e5a93c;
  --ct-danger: #f06464;

  --ct-shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.24);
  --ct-shadow-popover: 0 12px 32px -6px rgba(0, 0, 0, 0.48), 0 0 0 1px var(--ct-border-hairline);
  --ct-shadow-modal: 0 26px 64px -14px rgba(0, 0, 0, 0.65), 0 0 0 1px var(--ct-border-strong);
}
```
- 동적 색상은 `color-mix(in srgb, var(--item-color) 10%, var(--ct-bg-canvas))` 공용 유틸(`getCategoryTintVars`)로만 처리하고, shadcn/달력(`--cal-*`)/통계(`--ts-*`) 변수를 모두 `--ct-*`에 브리지한다.

---

## 5. 4-Zone 다중 서체 규약 (`~/Desktop/Architecture/fonts` 실물 매핑)
| Zone | CSS 변수 | 서체 및 웨이트 | 용도 |
|---|---|---|---|
| **Zone 1 (Display)** | `--font-display` | **Paperlogy** (`500`·`600`·`700`) | 홈 인사말(`22px`), KPI 대형 숫자(`28~32px`), D-Day 영웅 수치 |
| **Zone 2 (UI / Data)** | `--font-sans` | **Freesentation** (`400`·`500`·`600`·`700`) | 전역 UI, 사이드바(`13px`), 툴바(`14px`), 본문(`13.5px`), 표, 달력, 통계(`≥12px`) |
| **Zone 3 (Editorial)** | `--font-editorial` | **Eulyoo1945** (`400`·`600`) + **RIDIBatang** | 아카이브 노트 문서/저널 읽기 캔버스 전용 |
| **Zone 4 (Numeric/Code)** | `--font-mono` | **SF Mono 스택** + `tabular-nums` | 키캡(`⌘K`), 시간 범위, 버전·오류 코드 |

- **7단계 타입 스케일**: `28~32px` (Display KPI) · `20~22px` (Page H1) · `15px` (Section H2) · `13.5~14px` (Item/Body) · `12.5~13px` (Control/Sidebar) · `12px` (Meta/통계 하한) · `11px` (Eyebrow/Keycap, 통계 화면 제외).

---

## 6. 앱 셸 · 패널 규격 · 정렬 시스템
- **사이드바**: `224px` (`px-2 py-2.5`), 행 높이 `30px` (모바일 `40px`), D-Day 위젯은 푸터 위 1줄 핀 스트립.
- **통합 툴바**: `48px` 고정, 좌측 뷰 타이틀(`14.5px`), 중앙 세그먼트/날짜 컨트롤(`h-7`), 우측 `⌘K` 검색 칩(`164px`) + 모노크롬 새로고침 + `24px` 아바타.
- **3대 아키타입**:
  1. **Full-Bleed (`캘린더`, `학사일정`, `노트`)**: 가용 면적 100%, `노트`는 2단 슬림 바(`84px`).
  2. **Bento & Analytics (`홈`, `인사이트`, `루틴 템플릿`, `Tidy 통계`, `슉쇽 통계`, `카테고리`)**: `max-w-[1360px]`, `px-6 py-5`, `gap-4`, 헤더 `40px` 베이스라인 통일.
  3. **Master-Detail Utility (`급식`, `학사 시트`, `할 일`, `기념일`, `외부 연동`, `복무 가져오기`, `휴지통`)**: `max-w-[1160px]`, 우측 인스펙터(`340~360px`) 배치로 하단 빈 공백 제거.

---

## 7. 커스텀 맥OS 에셋 & `@base-ui/react` 헤드리스 UI
- **Tier 1 (`<MacIcon />`)**: Sequoia Pro 저채도 세라믹·아노다이징 스퀴클 `public/assets/icons/macos/*.webp` (앱 로고·포컬 카드·연동 프로바이더·보드 스위처·설정에 절제 배치).
- **Tier 2 (`<SpotIllustration />`)**: 빈 상태·드롭존용 초미니멀 3D 스팟 오브젝트(`spot-empty-calendar`, `spot-import-tray`).
- **Tier 3 (`<UiIcon />`)**: `1.5px` 스트로크 모노크롬 벡터 약 48종 표준 매핑 (사이드바·인라인 버튼).
- **헤드리스 UI**: `@base-ui/react ^1.4.1` 17종 프리미티브(`select`, `dropdown-menu`, `switch`, `alert-dialog`, `accordion`, `toggle-group`, `separator`, `badge` 추가) + `ui/command.tsx` 단일 `⌘K` 팔레트 + `src/components/system/*` 공용 레이아웃 프리미티브.

---

## 8. Phase 2 검증 게이트
모든 Wave 종료 시 아래 5종 게이트를 모두 통과한다:
1. `node scripts/verify-design-tokens.mjs` (AI Slop · 하드코딩 색상 · 네이티브 팝업 **0건**)
2. `npx tsc --noEmit` 및 `npm run lint`
3. `npx tsx --test tests/calendar-month.test.ts tests/tidy-stats.test.ts tests/shookshok-stats.test.ts`
4. `npm run build`
5. `aside-qa`로 `1440px` / `390px` × `Light` / `Dark` 전 16개 탭 시각 검수
