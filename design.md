# Calentask UI/UX 공통 디자인 규약 (`design.md` · v2.3 Sequoia Pro)

> **상태**: **확정 표준 (`Sequoia Pro`)** — 시안 A 고도화안 및 최종 시안 19장(`00`~`16`, `01-dark`/`03-dark`) 기준  
> **상위 마스터 플랜**: [PRD_UI_UX_RENEWAL_MASTER.md](./docs/PRD_UI_UX_RENEWAL_MASTER.md) (`v3.0`)  
> **앱 아이콘 기준**: `06번 Paper Flip Sheet` (`v0.6.0` · [appVersion.ts](./src/lib/appVersion.ts) 단일 원본)  
> **절대 원칙**: Anti-AI-Slop · Zero-Hardcoding · Anti-Wrap Lock · 라이트/다크 100% 대칭 · 시선 집중

---

## 1. 핵심 디자인 철학 ("Sequoia Pro")
1. **고요한 크롬 (Quiet Chrome)**: `224px` 쿨 미스트 사이드바(`#F4F5F7`)에는 **1.55px 스트로크 모노크롬 SF-Symbols형 글리프**만 배치해 원색 아이콘 나열로 인한 시선 분산을 제거한다.
2. **단일 레이어 & 헤어라인 호흡**: 순백(`#FFFFFF`) 메인 캔버스 위에 이중·삼중 카드 중첩을 금지하고, 목록 행은 `1px` 헤어라인 디바이더로 구분한다.
3. **60-30-10 색채 절제**: 주 CTA 버튼은 **그래파이트 잉크(`#18191C` / 다크 `#F2F3F5`)**, Apple Cobalt(`#0071E3` / 다크 `#409CFF`)는 오늘 날짜·활성 선택·단일 핵심 강조에만 사용한다.
4. **불필요 텍스트 소거**: 장식용 영문 부제(`COMMAND CENTER` 등), 중복 타이틀, 장황한 안내 문장을 제거하고 `키워드 + 수치` 형태로 압축한다.
5. **하드코딩 절대 금지 (Zero-Hardcoding)**: 기능 컴포넌트(`.tsx`)에 원색 Tailwind 클래스(`bg-white`, `text-slate-*`, `bg-blue-*`), 인라인 hex/rgba/gradient, 임의 색상 토큰 우회를 직접 작성하지 않는다.
6. **과도한 줄바꿈 절대 금지 (Anti-Wrap Lock)**: 한국어 어절 쪼개짐(`keep-all`), 버튼·배지·세그먼트·내비·수치의 2줄 꺾임을 구조적으로 차단해 스캔 밀도와 정렬을 유지한다.

---

## 2. Anti-AI-Slop & Zero-Hardcoding 금지 12조
1. `bg-gradient-to-*`, `bg-clip-text text-transparent` 금지
2. 유채색 글로우 그림자(`shadow-indigo-500/20`, `shadow-[0_0_...]`) 금지
3. 장식용 `blur-xl/2xl/3xl` 원형 블롭 금지
4. 콘텐츠 카드/헤더 `backdrop-blur-xl/2xl/3xl` 남발 금지 (모달 백드롭·`⌘K` 오버레이만 `backdrop-blur-sm` 절제 사용)
5. `animate-ping` 가짜 상태 점 및 영문 과장 부제 금지
6. 탭별 무지개 헤더(`CalendarHeader` 컬러 변신) 금지
7. 하드코딩 라이트/다크 팔레트(`bg-white`, `bg-slate-50`, `text-slate-800`, `bg-gray-900`) 금지 → `--ct-*` 시맨틱 토큰만 사용 (단, 사용자 선택용 색상 스와치 정의 `src/config/palette.ts`와 문서 편집기 용지 색 1곳만 화이트리스트)
8. UI 내 시스템 이모지(`🎉`, `✨`, `📋`, `🔒`) 아이콘 대용 금지
9. 호버 전용(`opacity-0 group-hover:opacity-100`) 파괴적 액션 금지 → 상시 버튼 또는 `···` 드롭다운 메뉴
10. 브라우저 네이티브 `alert()` / `confirm()` / `prompt()` 금지 → `@base-ui/react/alert-dialog`, `Dialog`, `sonner`
11. 이중·삼중 테두리 박스 중첩 금지
12. 무효 Tailwind 잔재(`border-transparent/*`, `bg-muted0`, `bg-dot-pattern`) 및 동적 클래스 문자열 조립(`replace()` 등) 금지

---

## 3. 정제된 정보 구조 (4대 그룹 · 16개 탭 · `src/config/navigation.ts`)
| 그룹 | 사이드바 인덱스 (표기명) | `viewMode` 키 | 기존 명칭 |
|---|---|---|---|
| **오늘** | `홈` / `캘린더` / `할 일` / `노트` | `home` / `monthly\|weekly\|list\|semester` / `archive_agenda` / `archive_notes` | 홈 / 나의 캘린더 / 아젠다 / 아카이브 노트 |
| **학교** | `급식` / `학사일정` / `학사 시트` / `복무 가져오기` | `school_meals` / `school_schedule` / `academic_data` / `nice_import` | 학교 급식 정보 / 학사일정 / 학사일정 데이터 관리 / 나이스 복무 불러오기 |
| **기록 · 분석** | `인사이트` / `루틴 템플릿` / `기념일` / `카테고리` | `insights` / `template_center` / `anniversary` / `tags` | 인사이트 대시보드 / 템플릿 센터 / 기념일 설정 / 카테고리 허브 |
| **연동 · 운영** | `외부 연동` / `Tidy 통계` / `슉쇽 통계` / `휴지통` | `integrations` / `tidy_stats` / `shookshok_stats` / `trash` | 구글 연동 / Tidy task 통계 / 슉쇽 통계 / 휴지통 |
| *(고정 푸터)* | `기말고사 · D-12` 핀 + `설정` | D-Day 핀 + `SettingsModal` (`프로필 · 보안` / `캘린더 표시` / `화면 · 서체`) | Upcoming D-Day 카드 + 환경설정 |

- **라우팅 호환 계약**: `useCalendarStore.ts`의 `normalizeViewMode`(`google_sync` → `integrations`, `link_lounge` → `home`) 및 `CalendarClient.tsx`의 `IntegrationQuerySync`(`/?panel=integrations`, OAuth 콜백 `result=google_linked` 등)는 **100% 보존**한다.

---

## 4. Sequoia Pro 3계층 시맨틱 CSS 토큰 (`src/styles/tokens.css` → `src/app/globals.css`)

```css
:root {
  /* Surface Hierarchy */
  --ct-bg-canvas: #ffffff;
  --ct-bg-sidebar: #f4f5f7;
  --ct-bg-well: #f8f9fb;
  --ct-bg-elevated: #ffffff;
  --ct-bg-subtle: #eef0f4;
  --ct-bg-hover: rgba(15, 23, 42, 0.045);
  --ct-bg-active-row: rgba(15, 23, 42, 0.065);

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
  --ct-specular-top: none;
}

.dark {
  --ct-bg-canvas: #141517;
  --ct-bg-sidebar: #1b1c20;
  --ct-bg-well: #1f2126;
  --ct-bg-elevated: #25272d;
  --ct-bg-subtle: #2a2d34;
  --ct-bg-hover: rgba(255, 255, 255, 0.055);
  --ct-bg-active-row: rgba(255, 255, 255, 0.085);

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

  --ct-cat-cobalt: #5b92ee;
  --ct-cat-eucalyptus: #3eb48d;
  --ct-cat-ochre: #df9242;
  --ct-cat-berry: #e06776;
  --ct-cat-violet: #8d85d6;

  --ct-success: #34c77b;
  --ct-warning: #e5a93c;
  --ct-danger: #f06464;

  --ct-shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.24);
  --ct-shadow-popover: 0 12px 32px -6px rgba(0, 0, 0, 0.48), 0 0 0 1px var(--ct-border-hairline);
  --ct-shadow-modal: 0 26px 64px -14px rgba(0, 0, 0, 0.65), 0 0 0 1px var(--ct-border-strong);
  --ct-specular-top: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}
```
- 동적 카테고리·기념일·학교 색상은 `src/lib/colorTokens.ts`의 단일 헬퍼 `getCategoryTintVars(hex)`가 `color-mix(in srgb, var(--item-color) 11%, var(--ct-bg-canvas))`만 생성하도록 통제하며, shadcn(`--background`, `--foreground`, `--border`), 달력(`--cal-*`), 통계(`--ts-*`), 로딩 스크린(`--loader-*`) 변수를 모두 `--ct-*`에 브리지한다.

---

## 5. 4-Zone 다중 서체 & 7단계 정밀 타입 스케일 (`~/Desktop/Architecture/fonts`)

`src/app/fonts/`로 로컬 `.woff2` 자산을 복사하고 `src/lib/fonts.ts`의 `next/font/local`로 `<html>`에 변수를 일괄 주입한다. **기존 `src/lib/documentFonts.ts`의 외부 CDN 동적 `<link>` 주입은 전면 폐지**한다.

| Zone | CSS 변수 | 서체명 | 실물 파일 (`~/Desktop/Architecture/fonts/`) | 적용 영역 및 제약 |
|---|---|---|---|---|
| **Zone 1 (Display)** | `--font-display` | **Paperlogy** | `Paperlogy-5Medium.woff2`<br>`Paperlogy-6SemiBold.woff2`<br>`Paperlogy-7Bold.woff2` | 앱 브랜드(`Calentask`), 홈 인사말, 48px 툴바 타이틀, KPI 대형 수치, 기념일 D-Day, 학교 카드명 |
| **Zone 2 (UI / Data)** | `--font-sans` | **Freesentation** | `Freesentation-4Regular.woff2`<br>`Freesentation-5Medium.woff2`<br>`Freesentation-6SemiBold.woff2`<br>`Freesentation-7Bold.woff2` | 전역 UI 기본: 사이드바, 버튼, 세그먼트, 입력 폼, 달력 그리드, 테이블, 차트, 통계(`≥12px`) |
| **Zone 3 (Editorial)** | `--font-editorial` | **Eulyoo1945** + **RIDIBatang** | `Eulyoo1945-Regular.woff2`<br>`Eulyoo1945-SemiBold.woff2`<br>`RIDIBatang.woff2` | 아카이브 `DocumentBoard` · `JournalBoard` 읽기·저술 캔버스 전용 (**앱 크롬 UI 적용 금지**) |
| **Zone 4 (Mono / Numeric)** | `--font-mono` | **SF Mono 스택** | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | 단축키 키캡(`⌘K`, `⌘\`), 시각·기간(`09:30 ~ 10:20`), 날짜 코드(`2026-12-03`), 버전/오류 코드 |

### 정밀 타입 스케일 매트릭스 (`v2.3 · B-Plan Comfortable Optical`)
| 단계 / 토큰 | Tailwind 클래스 | `font-size` (`1.0×`) | `line-height` | `font-weight` | `tnum` | 적용 대상 |
|---|---|---|---|---|---|---|
| **KPI (`--ct-fs-kpi`)** | `text-ct-kpi` | `clamp(26px, 2.2vw, 30px)` | `1.12` | `700` | 필수 | 홈 지표 수치, 인사이트·통계 KPI, D-Day |
| **Page (`--ct-fs-page`)** | `text-ct-page` | `clamp(25px, 2vw, 28px)` | `1.22` | `700` | 선택 | 홈 인사말, 대시보드 H1 |
| **Toolbar (`--ct-fs-toolbar`)** | `text-ct-toolbar` | `calc(17px * scale)` | `1.25` | `700` | — | 상단 52px 툴바 제목, 브랜드, 모달·시트 제목 |
| **Panel (`--ct-fs-panel`)** | `text-ct-panel` | `calc(16px * scale)` | `1.3` | `600~700` | — | `PanelHeader`, 카드·섹션 제목, 학교명 |
| **Nav (`--ct-fs-nav`)** | `text-ct-nav` | `calc(15px * scale)` | `1.3` | `500~600` | — | 데스크톱·모바일 사이드바 16개 내비 행 |
| **Body (`--ct-fs-body`)** | `text-ct-body` | `calc(15px * scale)` | `1.45` | `500~600` | — | 리스트 항목 제목, 본문, 입력 폼 (`Input`/`Textarea`) |
| **Control (`--ct-fs-control`)** | `text-ct-control` | `calc(14px * scale)` | `1.25` | `500~600` | — | `Button`, `TabsTrigger`, `Select`, 메뉴, 검색 칩 |
| **Nav Group / Control Sm** | `text-ct-nav-group` / `text-ct-control-sm` | `calc(13.5px * scale)` | `1.25` | `500~600` | — | 사이드바 그룹명, 컴팩트 버튼/셀렉트, 테이블 `<th>` |
| **Meta (`--ct-fs-meta`)** | `text-ct-meta` | `calc(13.5px * scale)` | `1.4` | `400~500` | 권장 | 보조 설명, 날짜·시각, 카드 라벨/부제, 푸터 |
| **Micro (`--ct-fs-micro`)** | `text-ct-micro` | `clamp(12px, calc(12.5px * scale), 14px)` | `1.2` | `600` | 필수 | `Badge`, 카테고리 칩, 알레르기 배지, `+N` *(단, `<kbd>`는 `11px`)* |

---

## 6. 과도한 줄바꿈 절대 방지 규약 (Anti-Wrap & Overflow Contract — 10조)

1. **한국어 어절 보호 (`word-break: keep-all`)**: 전역 `html`에 `word-break: keep-all; overflow-wrap: break-word;`를 적용해 한글 단어가 글자 단위로 찢어지는 현상을 원천 금지한다. 긴 URL·해시·확장자 포함 파일명만 `break-all` 예외 허용.
2. **단일 행 잠금 (`whitespace-nowrap shrink-0`)**: 아래 요소는 어떤 뷰포트에서도 **절대 2줄로 꺾이지 않는다**:
   - 사이드바 그룹 헤더(`오늘`, `학교`, `기록 · 분석`, `연동 · 운영`), 16개 내비 항목, `D-12` 핀
   - 통합 툴바(`48px`) 제목, 세그먼트 컨트롤 항목(`월 | 주 | 목록 | 학기`, `리스트 | 칸반 | 매트릭스`), 날짜 스테퍼
   - 모든 버튼(`+ 새 일정`, `배정`, `복구`, `저장`, `삭제`), 상태 배지(`정상`, `대기`, `기한 경과`), 키캡(`⌘K`, `⌘\`), 날짜/시각 열(`09:30 ~ 10:20`, `742 kcal`), 테이블 `<th>` 헤더
3. **`min-w-0` + `truncate` + 풀텍스트 툴팁**: Flex/Grid 내부의 가변 제목(일정·할 일·노트·학교명·파일명·달력 셀 이벤트 칩)은 반드시 부모에 `min-w-0`, 텍스트에 `truncate`를 부여하고, 잘릴 수 있는 항목은 `Tooltip` 또는 `title`로 원문을 제공한다.
4. **다중 행 상한 (`line-clamp`)**: 카드 부제·메모 미리보기·연동 로그는 최대 `line-clamp-2`까지만 허용한다. 일반 리스트 행 제목은 `truncate` 1줄을 기본으로 하며, `홈 > 할 일` 긴 과제명만 예외적으로 `line-clamp-2`를 허용한다(3줄 이상 방치 금지, 문서 에디터·인스펙터 본문 제외).
5. **수축 우선순위 계층**: 공간이 줄어들 때 `[아이콘 · 체크박스 · 상태배지 · 시각/D-Day · 버튼 = shrink-0]`는 절대 크기를 양보하지 않으며, 오직 `[가변 제목 = flex-1 min-w-0 truncate]`만 수축한다.
6. **KPI 대형 수치 꺾임 방어**: 4열 KPI 카드의 숫자+단위(`68.5h`, `412시간`, `5,894`)는 `text-[clamp(22px,2vw,28px)] whitespace-nowrap tabular-nums`로 묶어 숫자와 단위가 분리되는 것을 금지한다.
7. **좁은 컬럼 자동 전환 / Drawer 폴백**:
   - `홈` 3열 Bento: `<1180px` 2열, `<768px` 1열 스택.
   - `Master-Detail`(`할 일`, `기념일`, `복무 가져오기`, `카테고리`, `휴지통`): `<1024px`에서 우측 인스펙터(`340~360px`)를 `@base-ui/react` `Sheet`로 전환해 좁은 컬럼 내 텍스트 줄바꿈을 방지한다.
8. **상단 툴바 과밀 방지**: `48px` 통합 툴바는 `<1024px`에서 보조 필터(카테고리·채널 등)를 `Popover`/`Select` 트리거 1개로 접고, 뷰 제목 + 핵심 세그먼트만 단일 행 유지한다.
9. **조판 균형**: 짧은 H1·빈 상태 제목은 `text-wrap: balance`, 2줄 이상 안내 문장은 `text-wrap: pretty`를 적용해 마지막 줄 1단어 고립(orphan)을 방지한다.
10. **표기·구분자 일관성**: 중점(`·`)과 범위(`~`)는 앞뒤 공백 1칸(`일정 3 · 할 일 4`, `09:30 ~ 10:20`), 단위는 규격 표기(`742 kcal`, `68.5h`, `45분 / 1차시`)를 통일한다.

| 대상 | ❌ 금지 패턴 (줄바꿈/깨짐 유발) | ✅ 필수 패턴 (Anti-Wrap Lock) |
|---|---|---|
| 리스트 1행 | `flex items-center justify-between` (래퍼 `min-w-0` 누락) | `flex items-center justify-between gap-2.5` + 좌측 `flex items-center gap-2 min-w-0 flex-1` + 제목 `truncate` + 우측 `shrink-0 whitespace-nowrap` |
| 버튼·배지·세그먼트 | 고정 너비 없는 `<span>` + 기본 `white-space: normal` | `inline-flex items-center shrink-0 whitespace-nowrap` |
| KPI 대형 카드 | `text-3xl font-bold` (`1440px`→`1080px` 축소 시 단위 2줄 분리) | `text-[clamp(22px,2vw,28px)] font-bold whitespace-nowrap tabular-nums` |

---

## 7. 시선 경쟁 제거 · 4px 그리드 · 패널 규격 · 정밀 정렬 규약

### 7-1. 시선 경쟁 제거 4원칙
1. **Primary CTA 단일화**: 한 뷰포트 안의 고대비 그래파이트 버튼(`--ct-cta-bg`)은 **최대 1개**만 배치한다(툴바 또는 브리핑 우측 `+ 새 일정`/`+ 새 템플릿` 등, 보조 버튼은 `--ct-bg-canvas` + hairline 아웃라인 `.btn-ghost`).
2. **Cobalt 3% 예산**: `--ct-accent`(`#0071E3`)는 오늘 날짜 원형, 활성 탭/진행 중 라벨, D-Day 핀 수치 등 화면 면적의 **3% 이하**에만 사용한다.
3. **행당 최대 3슬롯**: 리스트 1행에는 `[제목]` + `[카테고리/상태 1]` + `[시각/D-Day 1]`까지만 배치하고 배지 3개 이상 병렬 나열을 금지한다.
4. **무점프 호버**: 호버 시 `border-width` 변경이나 크기 확대를 금지하고 `background` 또는 `box-shadow(1px ring)`만 변경한다.

### 7-2. 4px 공간 그리드 & 앱 셸·패널 치수 (`v2.3`)
- **데스크톱 사이드바**: `256px` 아코디언(접기 `⌘\` 시 `0px`, 노트 집중 모드 시 `90px` 슬림 레일 선택 가능), 패딩 `12px`, 그룹 간 `1px` 구분선, 내비 행 높이 `38px`(모바일 `40px`), `20×20` 고정폭 아이콘 슬롯(`17px` Lucide) + `gap: 10px` + `15px` 라벨, 활성 행은 좌측 `3px` Cobalt 바 + `--ct-bg-active-row`.
- **통합 상단 툴바**: 높이 `52px`, 좌측 뷰 타이틀(`17px`, `700`), 중앙 세그먼트(`h-9` `36px` / 내부 아이템 `h-[30px]`), 우측 `⌘K` 검색 칩(`w-[204px] h-9`) + 새로고침(`36×36px`) + 아바타.
- **패널 & 컨트롤 치수**: 패널 헤더 **`46px`**(`px-4`), 빠른 입력 바 `48px`, 입력 필드 `36px`, 패널 간격 `16px`, 카드 내부 패딩 `14~16px`.
- **3대 아키타입**:
  1. **Full-Bleed (`캘린더`, `학사일정`, `노트`)**: 가용 면적 100%, `노트`는 `48px + 36px = 84px` 2단 슬림 바.
  2. **Bento & Analytics (`홈`, `인사이트`, `루틴 템플릿`, `Tidy 통계`, `슉쇽 통계`, `카테고리`)**: `max-w-[1360px]`(시각 밀도 기준 `1160~1360px`), `px-6 py-5`, `gap-4 (16px)`.
  3. **Master-Detail Utility (`급식`, `학사 시트`, `할 일`, `기념일`, `외부 연동`, `복무 가져오기`, `휴지통`)**: `max-w-[1160px]`, 우측 인스펙터(`340~360px`) 배치로 하단 공백 제거.

### 7-3. 정밀 정렬 & 광학 보정 5규칙
1. **열 정렬**: 텍스트 열은 좌측 정렬, 날짜·시각·금액/kcal·D-Day·카운트 열은 고정폭(`w-10`~`w-20`) `text-right tabular-nums` 우측 정렬.
2. **체크박스 광학 보정**: `15×15px` 원형/둥근 체크박스는 첫 줄 `13px/1.35` 텍스트의 시각 중앙에 맞추기 위해 `mt-[2px] shrink-0` 적용.
3. **동심원 곡률 공식 (`R_out = R_in + padding`)**: `12px` 반경 패널 안의 `6px` 패딩 컨트롤/입력창은 `6px`, `10px` 카드 안의 버튼/서브박스는 `6px` 곡률로 기하학적 일체감을 맞춘다.
4. **컬러 스트립 두께 통일**: 좌측 컬러 스트립 `3px`(`급식`, `루틴 템플릿`) / `2.5px`(`달력 이벤트 칩`, `인스펙터 카드`), 상단 스트립 `2.5px`(`기념일` 카드).
5. **대시보드·테이블 기준선**: 한 그리드 행에 나란히 놓인 패널들의 헤더(`40px`) 수평선을 정확히 일치시킨다.

---

## 8. macOS Sequoia 심미성 마이크로 디테일 & 인터랙션 규약
1. **다크모드 상단 스페큘러 에지**: `.dark` 모달·팝오버·드롭다운에는 `--ct-specular-top`(`inset 0 1px 0 rgba(255,255,255,0.06)`)을 적용해 알루미늄/유리 상단 면광택감을 구현한다.
2. **모션 커브 & 접근성**: `--ct-ease: cubic-bezier(0.2, 0.8, 0.2, 1)` 고정, `hover 120ms`, `tab/segment 160ms`, `modal/popover 180ms`. `prefers-reduced-motion: reduce` 시 모든 전환·애니메이션 즉시 비활성화.
3. **포커스 링 & 프레스 피드백**: 키보드 `:focus-visible`에만 `2px solid var(--ct-accent)` + `outline-offset: 2px` 노출(마우스 클릭 시 링 숨김). 버튼 클릭 시 `active:scale-[0.98]` 미세 프레스 적용.
4. **6px 오버레이 스크롤바**: 트랙은 투명(`transparent`), 썸은 `6px` 폭·`--ct-border-strong`로 호버 시에만 은은하게 표시.
5. **단축키 키캡 툴팁**: 주요 툴바 버튼·새로고침·사이드바 토글의 `Tooltip`에는 모노스페이스 키캡(`⌘K`, `⌘\`, `N`, `T`)을 우측 병기한다.
6. **CLS 0 스켈레톤 & 빈 상태**: 로딩 스켈레톤은 실제 패널/행 높이와 동일하게 유지하고(`animate-pulse`는 `--ct-bg-subtle` 단색 한정), 빈 상태는 `<SpotIllustration />`(`58~80px`) + `text-wrap: balance` 제목 + 1줄 안내 + 단일 CTA로 구성한다.

---

## 9. 앱 아이콘 부착 계약 · 3-Tier 에셋 · `@base-ui/react` 헤드리스 UI

### 9-1. 메인 앱 아이콘 단일 원본 & 부착 계약 (`0b7da52c` 연동 · 커밋 `09abdf1`)
- **단일 원본**: **`06번 Paper Flip Sheet` (`v0.6.0`)** — [src/lib/appVersion.ts](./src/lib/appVersion.ts)의 `APP_ICON_URL`, `APP_ICON_LARGE_URL`, `APP_LOGO_WEBP_URL`, `APP_VERSION_LABEL` 및 `public/icon-*.png`, `public/assets/icons/macos/app-logo.webp`, `src/app/icon.png`·`apple-icon.png`·`favicon.ico`.
- **렌더링 규칙**:
  - 이미 투명 배경 macOS 스퀴클이므로 **`object-contain` 필수, `rounded-xl` 재클리핑 금지**.
  - **라이트 배경(`#FFFFFF`·`#F4F5F7`)**: 에셋 내장 `rgba(15,23,42,0.12)` 헤어라인 테두리 위에 UI `drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)]` (로딩 `64px`은 `0 8px 18px rgba(15,23,42,0.14)`).
  - **다크 배경(`#141517`·`#1B1C20`)**: 상단 바(`#1B1D22`)와 다크 사이드바(`#1B1C20`)의 근접 명도를 구분하기 위해 에셋 내장 상단 스페큘러 림(`#FFFFFF` 34%→6%) + 다크 모드 `dark:drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]` 적용.
  - **`next/image` 필수 속성**: `APP_ICON_URL`·`APP_LOGO_WEBP_URL`에 `?v=${APP_VERSION}` 쿼리 문자열이 포함되므로 `<Image unoptimized ... />` 지정 필수 (`localPatterns` 오류 방지).
- **확정 부착 위치 7곳**:
  1. 데스크톱 사이드바 브랜드 헤더(`CalendarClient.tsx`): `20~22px` + `Calentask`
  2. 모바일 사이드바 헤더(`MobileSidebar.tsx`): `24~28px` + `Calentask` & 하단 `{APP_VERSION_LABEL}`
  3. 설정 모달(`SettingsModal.tsx`): 상단 `{APP_VERSION_LABEL}` 배지 + 좌측 탭 하단 브랜드 푸터(`26×26px`)
  4. 로딩/스플래시(`CalentaskLoadingScreen.tsx`): `64×64px` (`APP_ICON_URL`) + `{APP_VERSION_LABEL}`
  5. 인증 3페이지(`/login`, `/signup`, `/recovery`): `36×36px` + 하단 `Calentask {APP_VERSION_LABEL}`
  6. 외부 연동(`GoogleSyncTab.tsx`) & 프로필 아바타 폴백(`ProfileTab.tsx`): `APP_ICON_URL`
  7. PWA 설치 가이드 모달(`src/components/pwa/*`): 설치 프리뷰 아이콘 참조
- **부착 금지 구역 (Quiet Chrome)**: 통합 `48px` 툴바 좌측, 사이드바 16개 내비 행, 일반 콘텐츠 패널·카드 헤더.

### 9-2. 3-Tier 에셋 & 헤드리스 UI 아키텍처
- **Tier 1 (`<MacIcon />`)**: Sequoia Pro 저채도 세라믹·아노다이징 스퀴클 `public/assets/icons/macos/*.webp` — 연동 프로바이더 카드, 노트 6종 보드 스위처, 설정 대표 탭 등 포컬 포인트 전용 *(기존 `app-logo.webp` 덮어쓰기 금지)*.
- **Tier 2 (`<SpotIllustration />`)**: 빈 상태·드롭존용 3D 스팟 오브젝트 `public/assets/spots/*.webp` (`spot-empty-calendar`, `spot-import-tray`).
- **Tier 3 (`<UiIcon />`)**: `1.55px` 스트로크 모노크롬 벡터 약 48종 표준 매핑 (`src/components/system/icons.ts`).
- **헤드리스 UI (`@base-ui/react ^1.4.1`)**: 17종 프리미티브(`select`, `dropdown-menu`, `switch`, `alert-dialog`, `accordion`, `toggle-group`, `separator`, `badge` 신설) + `ui/command.tsx` 단일 `⌘K` 팔레트 + `src/components/system/*` 공용 레이아웃 프리미티브 12종 (`ui/` 내 `MobileSidebar`·`BottomNavigation` 등은 `shell/`·`shared/`로 분리).

---

## 10. Phase 2 구현 검증 게이트 (5대 게이트)
모든 구현 Phase 종료 시 아래 5종 게이트를 모두 통과한다:
1. `node scripts/verify-design-tokens.mjs` (AI Slop · 하드코딩 색상 · 네이티브 팝업 **0건** + 금지 줄바꿈 패턴 점검)
2. `npx tsc --noEmit` 및 **변경·신규 파일 대상 타깃 `npx eslint <변경 파일>` 0 errors** *(기존 미수정 파일 레거시 lint 부채는 별도 추적)*
3. `npx tsx --test tests/calendar-month.test.ts tests/tidy-stats.test.ts tests/shookshok-stats.test.ts` (`Tidy/슉쇽 통계` 계약 포함 100% 통과)
4. `npm run build` 성공
5. `aside-qa`로 `1440px` / `390px` × `Light` / `Dark` 전 16개 탭 시각 검수 + **Playwright DOM Anti-Wrap 자동 검증**(단일 행 잠금 요소 줄바꿈 0건 & `scrollWidth <= clientWidth`)
