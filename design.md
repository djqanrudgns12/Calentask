# Calentask UI/UX 리뉴얼 공통 디자인 규약 (`design.md`)

> **작성일**: 2026-12-01  
> **목적**: Calentask의 AI Slop(과도한 그라디언트·글래스모피즘·네온 글로우·하드코딩 색상·파편화된 폰트/토큰)을 제거하고, macOS Sonoma/Sequoia 네이티브 감성과 일관된 정보 위계를 갖춘 통합 디자인 시스템 및 Phase 2 구현 계약을 수립한다.

---

## 1. 리뉴얼 비전 및 Anti-AI-Slop 금지 규약

### 1-1. 현행 코드베이스 정량 감사 실측 (`src/` 297개 `.ts/.tsx/.css` 파일)
| 감사 항목 | 실측 발생 수 | 해당 파일 수 | 핵심 문제점 |
|---|---:|---:|---|
| 하드코딩 Tailwind 팔레트 색상 | **2,745회** | 116파일 | `bg-white/*`, `text-slate-*`, `bg-slate-900` 등이 다크모드를 파괴하고 탭별 색상 충돌 유발 |
| 그라디언트 (`bg-gradient-*` + CSS) | **131회** | 42파일 | `CalendarHeader.tsx`(36회), `WidgetGuideModal`(14회), `GoogleSyncTab`(7회), `HomeDashboard` 등 무분별한 장식 |
| `backdrop-blur` / `backdropFilter` | **125회+** | 64파일 | 카드·헤더·모달에 다중 블러가 중첩되어 시인성 저하 및 프레임 드롭 유발 (`PinPadOverlay` 3중 블러 등) |
| 장식용 `blur-xl/2xl/3xl` 글로우 오브 | **61회** | 34파일 | 배경에 의미 없는 원형 빛 번짐 배치가 다수 존재 |
| `shadow-*` 유틸리티 혼재 | **757회** | 122파일 | 컬러 글로우(`shadow-indigo-500/20`)와 과도한 elevation 남발 |
| `lucide-react` 아이콘 난립 | **804회 import** | 115파일 | 고유 **218종** 아이콘이 통일된 스트로크·시각 무게 없이 혼용 |
| 기타 결함 | 다수 | — | `border-transparent/50`, `bg-muted0`, `bg-dot-pattern`, 펄싱 `animate-ping` 상태 점, 영문 과장 슬로건(`COMMAND CENTER`), hover-only 파괴적 버튼 |

### 1-2. Anti-AI-Slop 절대 금지 10조
Phase 2 이후 모든 신규·수정 UI 코드에서는 아래 10가지 패턴을 **원칙적으로 금지**한다.

1. **그라디언트 텍스트·버튼·장식 배너 금지**: `bg-gradient-to-* bg-clip-text text-transparent` 제목, 다색 그라디언트 CTA 버튼, 카드 상단 컬러 그라디언트 워시 금지.
2. **글로우 섀도우 금지**: `shadow-indigo-500/20`, `shadow-[0_0_...]` 등 유채색 발광 그림자 금지. 입체감은 `1px` 헤어라인 보더와 중립적인 저불투명도 표면 그림자(`--ct-shadow-*`)로만 표현한다.
3. **장식용 블러 오브(`blur-2xl`/`blur-3xl`) 전면 제거**: 배경의 원형·타원형 빛 번짐 장식 요소 금지.
4. **과도한 웹 글래스모피즘 금지**: 일반 콘텐츠 카드와 패널 헤더에 `backdrop-blur-xl/2xl/3xl` 금지. 반투명 효과는 macOS 통합 사이드바·모달 백드롭·플로팅 커맨드 팔레트 등 셸 계층에만 절제해 적용한다.
5. **가짜 펄싱 상태 점 및 영문 과장 부제 금지**: `animate-ping` 점 + `TODAY'S COMMAND CENTER`, `INSIGHT DASHBOARD ONLINE`, `SYNC COMMAND CENTER` 같은 장식용 영문 모노스페이스 부제 전면 삭제.
6. **탭별 무지개 헤더 금지**: `CalendarHeader`가 `viewMode`에 따라 보라·주황·분홍·청록·노랑으로 변신하는 구조를 폐지하고, 단일 통합 52px macOS 툴바와 일관된 컨텍스트 슬롯을 사용한다.
7. **하드코딩 라이트/다크 팔레트 금지**: `bg-white`, `bg-slate-50`, `text-slate-800`, `bg-gray-900` 등 테마 비대응 Tailwind 색상 직접 사용 금지. 모든 색상은 `--ct-*` 시맨틱 토큰으로만 참조한다(단, 사용자 지정 카테고리/일정/학교 급식 고유 색상은 동적 틴트 토큰 계산 규칙으로 처리).
8. **이모지 UI 아이콘 대용 금지**: 버튼·탭·경고·빈 상태·로그에 `🎉`, `✨`, `📋`, `🌲`, `⚡`, `🔒` 등 시스템 이모지를 쓰지 않는다(사용자 노트 본문의 이모지 피커 입력 및 저널 기분/날씨 데이터 표현은 예외).
9. **호버 전용 파괴적 액션 금지**: 모바일 터치에서 접근 불가능한 `opacity-0 group-hover:opacity-100` 수정/삭제 버튼 금지. 상시 노출 미니멀 액션 또는 `@base-ui/react/menu` 기반 `···` 컨텍스트 메뉴로 제공한다.
10. **네이티브 브라우저 다이얼로그 금지**: `window.alert()`, `window.confirm()`, `window.prompt()` 대신 `@base-ui/react` 기반 `AlertDialog` / `Dialog` / `sonner` 토스트만 사용한다.

### 1-3. 자동 De-Slop 검증 게이트
구현 완료 시 아래 명령으로 위반 건수(외부 차트/캔버스/리포트 예외 제외)를 점검한다:
```bash
grep -rnE "bg-gradient-to|bg-clip-text|animate-ping|blur-2xl|blur-3xl|border-transparent/|bg-muted0|bg-dot-pattern" src/components src/app
```

---

## 2. 5대 디자인 방향성 매트릭스 (시안 A~E)

Pinterest의 macOS 네이티브·에디토리얼·프리시전·듀얼레일·다크 포커스 레퍼런스 심층 조사를 바탕으로 5가지 완성도 높은 방향성을 정의한다. 사용자가 선택한 방향(단일 또는 탭군별 조합)을 Phase 2에서 `--ct-*` 기본 프리셋으로 활성화한다.

| 시안 | 컨셉명 | 참조 계보 | 라이트 캔버스 / 사이드바 / 표면 | 헤어라인 / 액센트 | 다크 짝꿍 표면 / 액센트 | 타이포 & 아이콘 성격 |
|---|---|---|---|---|---|---|
| **A** | **Sequoia Native Chrome** | Apple macOS Sequoia Finder · Calendar · Things 3 | `#F7F8FA` / `#F1F3F6` / `#FFFFFF` | `rgba(15,23,42,0.08)` / `#007AFF` (Apple Blue) | `#16181D` / `#1D2026` / `#23262E` / `#409CFF` | `Freesentation` 단일 + 연속 22.5% 스퀴클 소프트 아노다이징 아이콘 |
| **B** | **Warm Ceramic Editorial** | Craft · Atlas Desk · SWA Braun Paper | `#F7F5F0` / `#EFECE5` / `#FFFDF9` | `#E4DFD5` / `#C85A32` (Terracotta) | `#1B1917` / `#221F1C` / `#292522` / `#E07A52` | `Paperlogy` 제목 + `Freesentation` 본문 + 매트 세라믹 타일 스퀴클 아이콘 |
| **C** | **Linear Precision Rail** | Linear · Taskify PM · Minimal Analytics | `#FAFAFB` / `#F3F4F6` / `#FFFFFF` | `#E5E7EB` / `#3B5BDB` (Steel Indigo) | `#111317` / `#16181E` / `#1C1F26` / `#6B8AFF` | `Freesentation` 타이트 트래킹(`-0.02em`) + 1px 분할 페인 + 모노크롬 틴트 스퀴클 |
| **D** | **Anodized Aluminum Studio** | Dual-Rail Dark Dock + Brushed Silver Pro Studio | `#F6F7F9` / Dock `#1E1F22` + Rail `#ECEEF2` / `#FFFFFF` | `#DDE1E7` / `#2563EB` (Cobalt) | `#131417` / Dock `#0D0E10` + Rail `#1A1C20` / `#60A5FA` | `Paperlogy` 헤더 + `Freesentation` 본문 + 브러시드 알루미늄 3D 스퀴클 |
| **E** | **Obsidian Graphite Focus** | RePlan · Dark macOS Pro Focus (Zero Glow) | 다크 우선 (`#141517` / `#1C1D21` / `#222429`) · 라이트 폴백 `#F4F5F7` | `rgba(255,255,255,0.09)` / `#5E9EFF` (Ice Blue) + `#E5A93C` (Warm Amber) | 기본이 다크 매트 그래파이트(블랙 글로우 0%) | `Freesentation` 다크 광학 보정 + 딥 옵시디언 매트 펄 심볼 스퀴클 |

### 시안별 CSS 토큰 프리셋 예시
```css
/* 시안 A — Sequoia Native Chrome (Light / Dark) */
[data-ct-theme="sequoia"] {
  --ct-bg-canvas: #f7f8fa;
  --ct-bg-sidebar: #f1f3f6;
  --ct-bg-surface: #ffffff;
  --ct-bg-elevated: #ffffff;
  --ct-bg-subtle: #ebedf2;
  --ct-border-hairline: rgba(15, 23, 42, 0.08);
  --ct-border-strong: rgba(15, 23, 42, 0.16);
  --ct-text-primary: #111318;
  --ct-text-secondary: #4a5160;
  --ct-text-muted: #788091;
  --ct-accent: #007aff;
  --ct-accent-soft: rgba(0, 122, 255, 0.1);
}
.dark[data-ct-theme="sequoia"], .dark [data-ct-theme="sequoia"] {
  --ct-bg-canvas: #16181d;
  --ct-bg-sidebar: #1d2026;
  --ct-bg-surface: #23262e;
  --ct-bg-elevated: #2a2e38;
  --ct-bg-subtle: #2d313b;
  --ct-border-hairline: rgba(255, 255, 255, 0.08);
  --ct-border-strong: rgba(255, 255, 255, 0.16);
  --ct-text-primary: #f2f4f8;
  --ct-text-secondary: #b4bccb;
  --ct-text-muted: #7f8899;
  --ct-accent: #409cff;
  --ct-accent-soft: rgba(64, 156, 255, 0.16);
}
```
*(B·C·D·E 역시 동일한 `--ct-*` 변수 계약으로 정의하여 테마 및 방향성 전환 시 컴포넌트 코드를 전혀 수정하지 않는다.)*

---

## 3. 타이포그래피 규약 (`~/Desktop/Architecture/fonts` 자산 매핑)

### 3-1. 현행 폰트 문제점
1. `src/app/layout.tsx`가 서적 본문용 명조체(`src/app/fonts/RIDIBatang.otf`)를 `--font-sans`에 바인딩하여 사이드바·버튼·수치·캘린더까지 전부 명조체로 출력된다.
2. `src/app/globals.css`의 `--font-mono: var(--font-geist-mono)`가 실제 폰트 로더 없이 선언되어 미정의 폴백이 발생한다.
3. 앱 전역(`RIDIBatang`), 월간 달력(`ui-sans-serif`), 통계(`Pretendard` CDN 동적 주입), 문서 보드(`DocumentBoardFonts.css` + 4개 CDN)가 제각각 렌더링된다.

### 3-2. `~/Desktop/Architecture/fonts` 실측 보유 자산 선정
`/Users/bodyking/Desktop/Architecture/fonts/` 실사 결과 보유 중인 `.woff2` 파일 중 macOS 감성 UI에 가장 적합한 조합을 프로젝트 `src/app/fonts/`로 편입해 `next/font/local`로 서빙한다(외부 CDN 차단/지연 없음):

| 역할 토큰 | 선정 서체 | 소스 파일 (`~/Desktop/Architecture/fonts/`) | 용도 및 적용 범위 |
|---|---|---|---|
| `--font-sans` (전역 기본) | **Freesentation** | `Freesentation-4Regular.woff2` (400)<br>`Freesentation-5Medium.woff2` (500)<br>`Freesentation-6SemiBold.woff2` (600)<br>`Freesentation-7Bold.woff2` (700) | 모든 UI 컨트롤, 본문, 사이드바, 툴바, 카드, 표, 캘린더, 통계 대시보드 기본 서체 |
| `--font-display` (디스플레이/헤딩 선택) | **Paperlogy** *(시안 B/D 기본, A/C/E 옵션)* | `Paperlogy-5Medium.woff2` (500)<br>`Paperlogy-6SemiBold.woff2` (600)<br>`Paperlogy-7Bold.woff2` (700) | 홈 인사말 브리핑, 섹션 H1, KPI 대형 숫자(시안 B/D의 모던 지오메트릭 포인트) |
| `--font-serif-reading` (읽기·노트 전용) | **Eulyoo1945** / **RIDIBatang** | `Eulyoo1945-Regular.woff2` (400)<br>`Eulyoo1945-SemiBold.woff2` (600)<br>`RIDIBatang.woff2` (400) | 아카이브 `DocumentBoard` / `JournalBoard` 내부 서체 선택 옵션 전용 (앱 크롬·UI에는 사용 금지) |
| `--font-mono` (시간/코드/단축키) | **시스템 SF Mono / Menlo 스택** *(또는 Geist Mono 로컬)* | `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` | `⌘K` 단축키 뱃지, 타임스탬프, D-Day 코드, PostHog 오류 코드, 코드 블록 |

### 3-3. 타입 스케일 및 수치 정렬 규격 (7단계)
현재 전 코드베이스에 산재한 `9px`~`44px` 임의 크기를 아래 **7단계 정규 스케일**로 통일한다.
> **예외 계약**: `TidyStatsDashboard` / `ShookshokStatsDashboard`는 `docs/Tidy-Task-통계.md` 계약에 따라 **최소 폰트 `12px`**를 강제한다(`11px` Eyebrow 미사용, `12px` 적용). 또한 `MonthlyView`의 사용자 설정 5단계 달력 폰트(`calendarFontSize`: `x-small`~`x-large`)는 기능 보존을 위해 셀 내부 텍스트에만 유지한다.

| 역할 | 토큰 / 클래스 | 크기 | 굵기 | 행간 (`line-height`) | 자간 (`letter-spacing`) | 비고 |
|---|---|---|---|---|---|---|
| **Display KPI** | `--ct-type-kpi` | `28px` (`32px` md+) | 700 (`--font-display` or `--font-sans`) | `1.15` | `-0.03em` | `font-variant-numeric: tabular-nums` 필수 |
| **Page Title (H1)** | `--ct-type-h1` | `20px` (`22px` md+) | 700 | `1.25` | `-0.025em` | 홈 인사말/페이지 대표 제목 |
| **Section / Panel Title** | `--ct-type-h2` | `15px` (`16px` md+) | 600 | `1.35` | `-0.015em` | 카드·모달·드로어 헤더 타이틀 |
| **Card Item Title** | `--ct-type-h3` | `14px` | 600 | `1.4` | `-0.01em` | 일정명, 할 일 제목, 노트 제목 |
| **Body / Control** | `--ct-type-body` | `13px` (`14px` 본문) | 400 / 500 | `1.5` | `-0.005em` | 기본 입력, 버튼, 사이드바 항목(`13px`) |
| **Caption / Meta** | `--ct-type-meta` | `12px` | 500 | `1.35` | `0em` | 시간, 날짜, 서브텍스트, 통계 보조 최소 크기 |
| **Micro Eyebrow / Badge** | `--ct-type-micro` | `11px` | 600 | `1.2` | `+0.04em` | 사이드바 섹션 라벨, 키캡 `⌘K` (통계 탭 제외, `9px~10px` 금지) |

---

## 4. 공통 시맨틱 토큰 아키텍처

기존 5개 혼재 체계(`globals.css` OKLCH, `.dark` Slate/Indigo, `--color-slate-navy` 레거시, `--cal-*`, `--ts-*`)를 **단일 `--ct-*` 시맨틱 레이어**로 통합하고, `shadcn`/`@base-ui/react` 기본 변수(`--background`, `--card`, `--border`, `--primary` 등)와 `--cal-*` 월간 달력 변수, `--ts-*` 통계 변수를 모두 `--ct-*`에 매핑한다.

```css
:root {
  /* Surface Hierarchy */
  --ct-bg-canvas: ...;       /* 0층: 앱 전체 바탕 */
  --ct-bg-sidebar: ...;      /* 1층: 좌측 내비게이션 레일 */
  --ct-bg-surface: ...;      /* 2층: 카드/패널/메인 시트 */
  --ct-bg-elevated: ...;     /* 3층: 팝오버/드롭다운/다이얼로그 */
  --ct-bg-subtle: ...;       /* 인풋/비활성 배지/세그먼트 트랙 */
  --ct-bg-hover: ...;        /* 호버 피드백 */

  /* Borders */
  --ct-border-hairline: ...; /* 1px 기본 구조선 */
  --ct-border-strong: ...;   /* 포커스/활성 경계선 */

  /* Typography */
  --ct-text-primary: ...;
  --ct-text-secondary: ...;
  --ct-text-muted: ...;

  /* Semantic & Accent */
  --ct-accent: ...;
  --ct-accent-foreground: #ffffff;
  --ct-accent-soft: ...;
  --ct-success: #16a34a;
  --ct-warning: #d97706;
  --ct-danger: #dc2626;
  --ct-info: #0284c7;

  /* Radii (4단계 엄수) */
  --ct-radius-control: 6px;  /* 버튼, 인풋, 사이드바 행, 태그 */
  --ct-radius-card: 10px;    /* 내부 서브카드, 리스트 아이템 */
  --ct-radius-panel: 12px;   /* 메인 벤토 패널, 다이얼로그 */
  --ct-radius-pill: 9999px;  /* 세그먼트 칩, 아바타 */

  /* Elevation (중립 그림자만 허용, 유채색 글로우 금지) */
  --ct-shadow-surface: 0 1px 2px rgba(0, 0, 0, 0.04);
  --ct-shadow-popover: 0 8px 24px -4px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05);
  --ct-shadow-modal: 0 20px 48px -12px rgba(0, 0, 0, 0.16), 0 0 0 1px var(--ct-border-hairline);

  /* shadcn / @base-ui 브리지 */
  --background: var(--ct-bg-canvas);
  --foreground: var(--ct-text-primary);
  --card: var(--ct-bg-surface);
  --card-foreground: var(--ct-text-primary);
  --popover: var(--ct-bg-elevated);
  --popover-foreground: var(--ct-text-primary);
  --primary: var(--ct-accent);
  --primary-foreground: var(--ct-accent-foreground);
  --secondary: var(--ct-bg-subtle);
  --secondary-foreground: var(--ct-text-primary);
  --muted: var(--ct-bg-subtle);
  --muted-foreground: var(--ct-text-muted);
  --accent: var(--ct-bg-hover);
  --accent-foreground: var(--ct-text-primary);
  --border: var(--ct-border-hairline);
  --input: var(--ct-border-strong);
  --ring: var(--ct-accent);
  --sidebar: var(--ct-bg-sidebar);
  --sidebar-foreground: var(--ct-text-primary);
  --sidebar-border: var(--ct-border-hairline);
}
```

### 동적 카테고리/일정 색상 규칙
카테고리·기념일·학교 카드가 사용자가 고른 `hexColor`를 가질 때는 하드코딩 `bg-indigo-50` 대신 CSS `color-mix()`를 사용해 라이트/다크 모두에서 가독성을 보장한다:
- 배경 틴트: `color-mix(in srgb, var(--item-color) 11%, var(--ct-bg-surface))`
- 보더: `color-mix(in srgb, var(--item-color) 26%, var(--ct-border-hairline))`
- 좌측 3px 인디케이터 스트립: `var(--item-color)`

---

## 5. 앱 셸 · 패널 규격 · 정렬 시스템

### 5-1. 데스크톱 & 모바일 앱 셸 규격
| 구성 요소 | 규격 (데스크톱 `md+`) | 규격 (모바일 `< 768px`) | 개선 핵심 |
|---|---|---|---|
| **사이드바** | **단일 레일**: `w-[240px]` 고정 (접힘 토글 옵션 `60px` 아이콘 레일)<br>**시안 D 듀얼레일**: Primary Icon Dock `52px` + Secondary Rail `208px` | `MobileSidebar` (`Sheet` `w-[280px] max-w-[85vw]`) | 기존 `p-6` 과잉 여백·이중 여백(`mx-4 mt-6`) 제거, 상단 `⌘K` 검색 트리거 추가, 최상단 브랜드+접기, 하단 유틸리티(`환경설정`·`데이터 초기화`·`로그아웃`) 고정 footer |
| **사이드바 행** | 1단계 `h-8 (32px)` `px-2.5` `rounded-[6px]` `text-[13px]`<br>2단계 `h-7 (28px)` `px-2.5` `pl-7` `text-[13px]` | 터치 접근을 위해 `h-10 (40px)` 유지 | 좌측 `3px` 세로 막대 대신 깔끔한 표면 하이라이트(`--ct-bg-elevated` + 1px hairline or `--ct-accent-soft`), 마스터 16×16/18×18 스퀴클 아이콘 배치 |
| **사이드바 D-Day 위젯** | `px-3 py-2.5` 컴팩트 단일 카드(`rounded-[10px]`, `1px` hairline, 우측 `D-N` 칩) | 동일 규격 (사이드바 상단) | 3중 글래스/그라디언트/`bg-white` 다크모드 파손 제거 |
| **상단 통합 툴바** | **`h-[52px]` 단일 고정 높이**, 플로팅 `rounded-[2rem]` 제거 → 캔버스 상단 `border-b border-border` 통합 툴바 | `h-12 (48px)` + 좌측 `MobileSidebar` 버튼 + 중앙 타이틀 + 우측 새로고침/검색 | 기존 탭마다 변하는 거대 알약 헤더(`CalendarHeader` 652L)를 **3슬롯 표준 툴바**(`좌: 뷰 타이틀 + 서브뷰 세그먼트 / 중: 날짜·기간 컨트롤 / 우: 검색 ⌘K·동기화·새로고침·프로필`)로 단순화 |
| **모바일 하단 내비** | 숨김 | `h-16` + `env(safe-area-inset-bottom)` | `bg-card/95 border-t`, 상단 10px 네온 글로우 바 대신 깨끗한 `2px` `--ct-accent` 인디케이터 |

### 5-2. 3대 뷰 아키타입별 패널 폭·패딩·간격·곡률 규격표
모든 16개 탭은 아래 **3개 아키타입 중 정확히 하나**를 상속해 화면 크기·여백·정렬의 이질감을 없앤다.

| 아키타입 | 적용 탭 (총 16개) | 최대 폭 / 높이 | 컨테이너 패딩 | 그리드 간격 | 패널/카드 곡률 |
|---|---|---|---|---|---|
| **Type 1: Full-Bleed Workspace** | `03 나의 캘린더`, `04 학사일정`, `09 아카이브 노트` | `w-full h-full` (가용 공간 100%) | `p-3 md:p-4` (노트는 내부 `0px` 풀블리드) | `gap-3 (12px)` | 외곽 `12px` (`rounded-xl`), 셀/블록 `6px` |
| **Type 2: Bento & Analytics Grid** | `01 홈 대시보드`, `10 인사이트`, `11 템플릿 센터`, `12 Tidy 통계`, `13 슉쇽 통계`, `15 카테고리 허브` | `max-w-[1360px] mx-auto` *(통계 2종은 기존 `1440px` 허용)* | `px-4 py-4 md:px-6 md:py-5` | `gap-4 (16px)` | 패널 `12px` (`rounded-xl`), 서브카드 `8px`, 컨트롤 `6px` |
| **Type 3: Focused Utility & Split** | `02 학교 급식`, `05 학사 데이터 관리`, `06 아젠다`, `07 기념일 설정`, `08 연동 센터`, `14 나이스 복무`, `16 휴지통` | `max-w-[1080px] mx-auto` *(2컬럼 Split은 `max-w-[1200px]`)* | `px-4 py-4 md:px-6 md:py-5` | `gap-4 (16px)` | 패널 `12px`, 내부 행 `8px`, 칩 `6px` |

### 5-3. 시선 분산 방지 및 정렬 규칙
1. **이중 헤더 금지**: 상단 52px 통합 툴바가 이미 탭 제목을 표시하므로, 탭 본문 최상단에 또다시 대형 중복 제목(`학교 급식 대시보드`, `학사일정` 등)을 반복 렌더링하지 않는다(홈 인사말 브리핑만 예외).
2. **카드 헤더 44px 베이스라인 통일**: 모든 `SectionCard` 헤더는 `min-h-[44px] px-4 py-2.5 border-b border-border`로 높이와 패딩을 통일하고, 좌측(`18px` 아이콘 + `14px/600` 제목 + 인라인 건수), 우측(최대 2개 컨트롤 `h-7` 버튼/링크)으로 고정한다.
3. **한 화면 1개 주시선 앵커(Focal Point)**:
   - 홈: 인사말 브리핑 + 타임라인/할 일 2-3단 벤토.
   - 캘린더: 그리드 자체가 100% 주연, 필터·뷰 전환은 상단 52px 툴바에 흡수.
   - 인사이트/통계: 상단 4열 KPI(`grid-cols-2 lg:grid-cols-4`) → 주 차트(`1.75fr : 1fr`) → 보조 차트(`1fr : 1fr`) 계층 강제.
4. **숫자 정렬**: 표·통계·금액·시간·D-Day의 모든 숫자는 `tabular-nums` + 우측 정렬(`text-right`) 적용.
5. **터치 타깃 & 가독성**: 모든 클릭 가능 요소는 최소 높이 `28px` (모바일 터치 영역 `min-h-[40px]` / `min-w-[40px]`), 수정/삭제 액션을 호버로 숨기지 않는다.

---

## 6. 맥OS 스퀴클 커스텀 아이콘 에셋 파이프라인

### 6-1. Tier 1 — `<MacIcon />` (28종 커스텀 macOS 스퀴클 에셋)
기존 사이드바·카드 헤더·퀵액션·노트 보드에 쓰이던 `bg-gradient-to-br from-*-100 to-*-100` 박스 안 Lucide 아이콘과 `public/icon-192x192.png`를 **연속 곡률(22.5%) macOS 스퀴클 커스텀 PNG/WebP 에셋**으로 교체한다.

- **저장 경로**: `public/assets/icons/macos/<name>.webp` (원본 `256x256` RGBA, 표시 크기 `sm=18px`, `md=22px`, `lg=32px`, `xl=44px`)
- **컴포넌트 계약 (`src/components/system/MacIcon.tsx`)**:
  - `name` 타입 유니온으로 정적 매핑, `size` 프리셋(`18 | 22 | 32 | 44`), `alt=""` (장식용일 때 스크린리더 중복 방지).
- **전체 28종 에셋 인벤토리**:
  1. **앱 브랜드 (1종)**: `app-logo` (사이드바·로그인·PWA 아이콘 갱신)
  2. **16개 탭 네비게이션 & 헤더용 (16종)**:
     - `nav-home` (홈 대시보드)
     - `nav-meals` (학교 급식 정보)
     - `nav-calendar` (나의 캘린더)
     - `nav-school-schedule` (학사일정)
     - `nav-academic-data` (학사일정 데이터 관리)
     - `nav-agenda` (아젠다)
     - `nav-anniversary` (기념일 설정)
     - `nav-integrations` (캘린더 연동 센터)
     - `nav-notes` (아카이브 노트)
     - `nav-insights` (인사이트 대시보드)
     - `nav-templates` (템플릿 센터)
     - `nav-tidy-stats` (Tidy task 통계)
     - `nav-shookshok-stats` (슉쇽 통계)
     - `nav-nice-import` (나이스 복무 불러오기)
     - `nav-tags` (카테고리 허브)
     - `nav-trash` (휴지통)
  3. **공용 액션 & 설정 (6종)**: `action-new-event`, `action-new-task`, `action-new-note`, `settings-profile`, `settings-calendar`, `settings-display`
  4. **노트 보드 5종 (5종)**: `board-doc`, `board-canvas`, `board-gallery`, `board-sheet`, `board-media` (`journal`/`graph`/`calendar`은 기존과 결합 또는 확장)

### 6-2. Tier 2 — `<UiIcon />` (컨트롤용 SF Symbols 스타일 모노크롬 심볼)
버튼 내부 아이콘(`14px`/`16px`, `strokeWidth={1.65}`), 닫기, 화살표, 정렬, 검색 등은 래스터 이미지 대신 경량 벡터 심볼을 사용하되, 현재 218종으로 난립한 `lucide-react`를 **핵심 50종 내외 표준 심볼 매핑(`src/components/system/icons.ts`)**으로 통합해 선 굵기(`1.65px`)와 광학 정렬(`shrink-0`)을 통일한다.

---

## 7. 헤드리스 UI 및 컴포넌트 아키텍처 (`@base-ui/react` + `shadcn` + `cmdk`)

이미 `package.json`에 `@base-ui/react ^1.4.1`, `cmdk ^1.1.1`, `shadcn ^4.7.0`이 설치되어 있으므로 **신규 무거운 UI 라이브러리를 추가 설치하지 않고** 기존 `@base-ui/react` 기반을 완성한다.

### 7-1. `src/components/ui/*` 확장 목록 (모두 `@base-ui/react` 단일 기반)
| 현재 존재 (`9개`) | 신규 추가 / 통합 대상 (`8개`) | 대체 대상 (레거시 제거) |
|---|---|---|
| `button.tsx`, `checkbox.tsx`, `dialog.tsx`, `input.tsx`, `input-group.tsx`, `label.tsx`, `popover.tsx`, `sheet.tsx`, `tabs.tsx`, `textarea.tsx`, `tooltip.tsx`, `calendar.tsx`, **`command.tsx`(미사용→활성화)** | 1. `select.tsx` (`@base-ui/react/select`)<br>2. `dropdown-menu.tsx` (`@base-ui/react/menu`)<br>3. `switch.tsx` (`@base-ui/react/switch`)<br>4. `alert-dialog.tsx` (`@base-ui/react/alert-dialog`)<br>5. `accordion.tsx` (`@base-ui/react/accordion`)<br>6. `toggle-group.tsx` (`@base-ui/react/toggle-group`)<br>7. `separator.tsx` (`@base-ui/react/separator`)<br>8. `badge.tsx` (표준 시맨틱 배지) | - 모든 raw `<select>` (`PendingClassification`, `AcademicSourceCard`, `AcademicEventTable`, `AddEventDialog`, `CalendarSettingsTab`)<br>- 수동 커스텀 토글 스위치 (`CalendarSettingsTab`, `TemplateFormDialog`, `AddEventDialog`)<br>- `window.confirm/alert/prompt` (`SmartAgenda`, `ArchiveAgendaView`, `AcademicDataClient`, `DocumentBoard`, `CanvasBoard`, `AdvancedSyncSettingsModal`, `ProfileTab`)<br>- `createPortal` 수동 시트 (`SubjectDetailSheet`, `TemplateAnalyticsSheet`, `TemplateActivityLinker`) |

### 7-2. 4중 검색/커맨드 팔레트 단일 통합 (`⌘K`)
현재 `ui/CommandPalette.tsx`, `archive/CommandPalette.tsx`, `archive/ArchiveCommandPalette.tsx`(더미), `calendar/SpotlightSearch.tsx`로 4갈래 파편화된 검색 UI를 **`src/components/ui/command.tsx` 기반 단일 `<GlobalCommandPalette />`**로 통합한다:
- 섹션 1: 빠른 이동 (16개 탭 + 최근 노트 5개)
- 섹션 2: 통합 검색 (300ms 디바운스 — 일정 · 아젠다 할 일 · 아카이브 노트)
- 섹션 3: 빠른 실행 (`새 일정`, `새 할 일`, `새 노트`, `테마 전환`, `단축키 보기`)
- 키보드 화살표 탐색, `⌘K` / `/` 단축키, `ESC` 닫기 완전 지원.

### 7-3. 공용 레이아웃 프리미티브 (`src/components/system/*`)
1. `PageContainer`: 아키타입(`full-bleed` / `bento` / `utility`)에 따라 폭·패딩을 일관 제어.
2. `SectionCard`: `rounded-[12px]`, `1px` 헤어라인, 통일 `44px` 헤더(`MacIcon` + 제목 + 메타 + 우측 액션) + 본문.
3. `MetricTile`: KPI 카드 표준화(`12px` 라벨, `28~32px` `tabular-nums` 수치, 전기 대비 델타 칩, 선택 도움말 토글).
4. `SegmentedControl`: `@base-ui/react/tabs` or `toggle-group` 기반 `h-8` macOS 세그먼트 컨트롤.
5. `EmptyState`: `MacIcon` + 제목 + 1줄 안내 + 단일 액션 버튼(이모지 금지).
6. `ConfirmDialog`: `@base-ui/react/alert-dialog` 기반 삭제/초기화 확인 모달.

> **정리 대상**: 현재 `src/components/ui/` 폴더에 혼재된 앱 비즈니스 컴포넌트(`BottomNavigation`, `MobileSidebar`, `CommandPalette`, `ShortcutsModal`, `DateTimePickerPopover`, `TimeSelect`)는 Phase 2에서 `src/components/shell/` 및 `src/components/shared/`로 분리해 `ui/`를 순수 프리미티브 전용 폴더로 유지한다.

---

## 8. 전 17개 화면(00~16)별 리뉴얼 명세 및 보존/버그수정 체크리스트

### 00. 공용 앱 셸 · 환경설정 · 인증 · 로딩
- **포함 범위**: `CalendarClient` 사이드바, `CalendarHeader`, `MobileSidebar`, `BottomNavigation`, `UpcomingAnniversaryWidget`, `ProfileDropdown`, `SettingsModal`(`ProfileTab`/`CalendarSettingsTab`/`DisplayTab`), `ClearAllDataDialog`, `ShortcutsModal`, `CalentaskLoadingScreen`, `/login`, `/signup`, `/recovery`.
- **보존 기능**: 스와이프 뷰 전환(예외 영역 보호), Realtime WebSocket 동기화 구독, 인접 월 프리패치, `SyncStatusPill` 상주, PIN 잠금(`SettingsModal` 내 `PinPadOverlay`), 기기 세션 관리, PWA 설치 가이드, D-Day 당일 콘페티.
- **리뉴얼 & 버그 수정**:
  - **[P0]** `CalendarHeader` 652줄 무지개 헤더 → 52px macOS 통합 툴바로 재설계.
  - `SettingsModal` 이중 X 닫기 버튼 제거(`showCloseButton={false}`), `DisplayTab`에 **시스템 / 라이트 / 다크** 3-way 세그먼트 추가.
  - `ProfileTab`의 `btn.innerHTML` DOM 변조 제거(React state로 처리) 및 회원탈퇴 모달 `Dialog` 전환.
  - `/login`, `/signup`, `/recovery`에 `ui/input`, `ui/label`, `ui/checkbox`, `ui/tabs`, `AuthSubmitButton` 통일 적용 및 `--ct-accent` 연동.
  - `CalentaskLoadingScreen` 라디얼 그라디언트 제거 → `--ct-bg-canvas` 위 절제된 macOS 인디케이터.

### 01. 홈 대시보드 (`viewMode: 'home'`)
- **보존 기능**: 시간대별 인사말·동적 요약 문구, 빠른 실행(`새 일정`/`새 할 일`/`새 노트`), 조건부 `PendingClassification`(카테고리 선택+배정), `ScheduleTimeline`(6개 기간 드롭다운 + `localStorage` 영속 + 종일 칩 + 실시간 진행 중 표시 + 수정/삭제), `SmartAgenda`(우선순위 정렬 + 5개/더보기 + 체크완료 + 수정/삭제 + 인라인 빠른 추가), `RecentNotes`(최근 3건 + HTML strip + 탭 이동).
- **리뉴얼 & 버그 수정**:
  - 인사말 그라디언트 텍스트·`QuickActions` 3색 네온 버튼 제거 → 단정한 인사 헤더 우측에 컴팩트 macOS 툴바 버튼(`+ 새 일정`, `+ 할 일`, `+ 노트`) 통합.
  - `PendingClassification` 다크모드 파손(`bg-white/80`) 및 raw `<svg>` 제거, `@base-ui/react/select` 교체.
  - `ScheduleTimeline`·`SmartAgenda` 호버 전용 수정/삭제 버튼을 상시 `···` 메뉴로 전환, `SmartAgenda` 미사용 `editForm`·`confirm()` 제거.

### 02. 학교 급식 정보 (`viewMode: 'school_meals'`)
- **보존 기능**: 레거시 단일 학교 자동 마이그레이션, 최대 4개 학교 2×2 카드, `@dnd-kit` 카드 순서 재정렬 및 저장, 날짜 이전/다음/오늘/`Popover` 달력/모바일 좌우 스와이프(`.no-swipe` 보호 추가), 학교 홈페이지 링크, 6색 테마 변경/교체/삭제, 조식·중식·석식 + 칼로리·알레르기 1~19번 아코디언, `SchoolSearchCard` NEIS 검색.
- **리뉴얼 & 버그 수정**:
  - 내부 중복 `급식 대시보드` H1 제거(상단 52px 툴바에 날짜 스테퍼·오늘 버튼 통합), `SchoolSearchCard` `blur-3xl` 블롭 및 `mt-8 md:mt-16` 여백 결함 제거.
  - `SortableItem`에 명시적 드래그 핸들(`GripVertical`) 분리, 카드 우상단 설정 버튼을 상시 노출.
  - 6색 카드 전면 파스텔 배경 → `color-mix()` 좌측 컬러 스트립 + 미세 틴트로 다크모드·가독성 동시 확보.

### 03. 나의 캘린더 (`viewMode: 'monthly' | 'weekly' | 'list' | 'semester'`)
- **보존 기능**: 4종 뷰 전환, FullCalendar 월간(`MonthlyView` V2: 5단계 폰트·시작요일·토요일 파랑·공휴일/국경일/기념일/절기·다중일 바·멀티카테고리 스트라이프·D&D+반복범위), 24h 주간(`WeeklyViewWithDnd` 클러스터 분할+현재시각선+D&D), 목록(`ListView` 3건+더보기), 학기(`SemesterView` 6개월), `GlobalCategoryFilter`+`CategoryPresetMenu`, `DaySummarySheet`, `EventDetailPopover`(4소스 분기·외부연동 배지/재전송/분리), `AddEventDialog`(반복/알림/템플릿/멀티카테고리/첨부/아젠다 동시등록), FAB `+`.
- **리뉴얼 & 버그 수정**:
  - `WeeklyView`·`ListView`·`SemesterView`를 `MonthlyView`의 통합 `--cal-*` / `--ct-*` 에디토리얼 톤과 일치화(네온 `#E11D48` glow·`#312E81` 하드코딩 제거).
  - `AddEventDialog` 인라인 라이트 그라디언트(`#f8f9fc`) 및 `backdropFilter` 제거 → 다크모드 완전 복구.
  - `GlobalCategoryFilter` 중복 dead code 제거, `MonthlyView` `🔒` 이모지 → `UiIcon(Lock)` 통일, `CalendarHeader` 더미 알림 벨 버튼 제거 또는 알림 패널 연결.

### 04. 학사일정 (`viewMode: 'school_schedule'`)
- **보존 기능**: 월별 학사일정 조회(앞뒤 1~2개월 프리로드), `useCalendarStore` 공휴일·폰트·시작요일·토요일 파랑 연동, `AcademicEventDetailPopover`(대상/비고/메모 파싱), `데이터 관리` 바로가기, 빈 상태 CTA.
- **리뉴얼 & 버그 수정**:
  - `AcademicMonthlyView`를 `MonthlyView` V2와 동일한 정교한 `--ct-*`/`--cal-*` 그리드 토큰으로 통일(3색 충돌 제거).
  - **[기능 버그]** `+ N` 버튼 `onClick` 구현(날짜별 학사일정 요약 시트 오픈), `(구현 중)` 미완성 `주`/`학기` 탭은 실제 주간/학기 뷰로 구현하거나 완료 시까지 세그먼트 정리, 팝오버 `Coming Soon` disabled 버튼 제거(또는 실제 `내 캘린더에 복사` 연동).

### 05. 학사일정 데이터 관리 (`viewMode: 'academic_data'`)
- **보존 기능**: 3서브탭(`링크 소스` | `데이터 센터` | `제외 규칙`), 구글 시트 URL+학년도+별칭 분석(`SheetImportDialog` 규칙파서/Gemini 배지+중복/제외/예정 미리보기), `AcademicSourceCard`(별칭 인라인 수정·원본링크·카테고리 매핑·재동기화 diff·연결해제), `AcademicEventTable`(300ms 검색·소스필터·일괄삭제·인라인 편집), `ExclusionRulesPanel`(키워드 칩 CRUD).
- **리뉴얼 & 버그 수정**:
  - 누락된 `CalendarHeader` 전용 헤더 상태 보강, `teal`/`sky`/`rose` 3색 혼용 → 단일 `--ct-accent` + 시맨틱 상태 배지 정리, `confirm()` → `ConfirmDialog`.

### 06. 아젠다 (`viewMode: 'archive_agenda'`)
- **보존 기능**: NLP 빠른 추가(`parseNLPDate` + `+ 상세` 아코디언), 3종 뷰(`리스트` | `칸반` | `매트릭스`), 리스트 3탭(`할 일`/`완료`/`휴지통` + 일괄 복구/영구삭제), `@dnd-kit` 칸반, 4사분면 매트릭스, 인라인 서브태스크, `AgendaTaskContextMenu`+`캘린더에 등록`, `EditAgendaTaskDialog`.
- **리뉴얼 & 버그 수정**:
  - **[CSS 버그]** `ArchiveAgendaView.tsx:546` 동적 `replace()` 클래스 → 명시적 매핑 테이블로 수정, 라인 672 raw `<svg>` → `UiIcon(Pencil)` 교체.
  - 한/영 혼재 라벨(`Inbox/Done/Bin`, `To Do/In Progress/Done`, `Focus/Next/Later/Done`)을 일관된 한국어/규약 용어로 통일하고 매트릭스·칸반 다크모드 틴트 보정.

### 07. 기념일 설정 (`viewMode: 'anniversary'`)
- **보존 기능**: 그리드/타임라인 전환, 5종 프리셋+`CUSTOM` 2단계(D-Day/카운트 5종 + 반복 5종)+음력 변환+주말 앞당기기+100일/주년 표시+사이드바 위젯 토글(`DynamicAnniversaryForm`), 사이드바 `UpcomingAnniversaryWidget`, `AnniversarySummaryModal`, D-Day 당일 `AnniversaryConfetti`.
- **리뉴얼 & 버그 수정**:
  - 다크 그라데이션 5종 카드 및 3중 블롭(`DynamicAnniversaryForm`, `AnniversarySummaryModal`), `UpcomingAnniversaryWidget` `bg-white` 다크모드 파괴 제거.
  - **[UX/기능 버그]** 삭제 시 `ConfirmDialog` 추가(즉시 삭제 방지), 모바일 편집/삭제 버튼 상시 노출, `AnniversaryTimeline` raw enum(`COUPLE` 등) 및 `'매년 반복'` 오표기 수정, `AnniversarySummaryModal` `{ locale: ko }` 추가.

### 08. 외부 캘린더 연동 센터 (`viewMode: 'integrations'`, Google + Naver CalDAV v2)
- **보존 기능**: Google OAuth 연결/해제/토큰 검증, 간편/기본/고급 3경로 초기 설정, 즉시 동기화, `AdvancedSyncSettingsModal` 4탭(`핵심 동작`/`그룹 및 라우팅` `@dnd-kit`+프라이버시+캘린더 컬러/이름 수정/`동기화 이력` `SyncHistoryTab` 2열 트리+실시간 구독+상세 드로어+일괄 재전송·분리·원격삭제/`위험 구역` 초기화·중복정리), `WidgetGuideModal`(iOS/Android/Desktop 가이드), `SyncProgressModal`+`SyncStatusPill`.
- **리뉴얼 & 버그 수정**:
  - **[P0 치명적 버그]** `useCalendarStore` (`integrations`)와 `CalendarClient`/`CalendarHeader`/`MobileSidebar` (`google_sync`) 간 라우팅 키 불일치를 `'integrations'`로 전면 통일하고 `/?panel=integrations` OAuth 복귀 쿼리 파라미터 처리 추가.
  - **v2 하이브리드 통합**: 메인 연동 탭에 **Google 캘린더 + Naver 캘린더(CalDAV)** 프로바이더 통합 카드 배치(`src/app/api/calendar/connections/naver` 연결 상태 포함).
  - 4개 파일(`GoogleSyncTab`, `AdvancedSyncSettingsModal`, `SyncHistoryTab`, `SyncProgressModal`)의 다크모드 파괴·이중 글래스·`blur-3xl`·인라인 `<style>` shimmer·한/영 상태배지 불일치·동일 `layoutId` 충돌 전면 해소.

### 09. 아카이브 노트 (`viewMode: 'archive_notes'`)
- **보존 기능**: `Reorder` 드래그 탭바+이름수정+삭제, 시냅스 전체화면 그래프 오버레이(`GraphBoard`), 4자리 PIN 잠금(`PinPadOverlay`), 8종 보드(`DocumentBoard` Tiptap 리본 3탭·16종 폰트·페이지/넓은 뷰·집중모드·줌·DOCX·`/` 메뉴, `CanvasBoard` ReactFlow, `MasonryBoard` 갤러리+라이트박스, `SpreadsheetBoard` FortuneSheet `.xlsx` 입출력, `MediaBoard` YouTube+타임스탬프 메모, `JournalBoard` 기분/날씨, `CalendarBoard`).
- **리뉴얼 & 버그 수정**:
  - `ArchiveNotesView` 시냅스 버튼 다크 그라디언트, `PinPadOverlay` 3중 블러, `CalendarBoard` global `<style>` 라이트 강제, `JournalBoard` white 그라디언트, `GraphBoard` 무효 `border-transparent/*` 및 앱 테마 분리 수정.
  - `archive/CommandPalette` 무동작 빠른 액션 복구 및 `ArchiveCommandPalette` 더미 제거(전역 `⌘K`로 단일화), `DocumentBoard` 집중모드 수동 드롭다운을 `Popover`로 통합. *(단, `SpreadsheetBoard` 시트 셀 캔버스 영역은 문서 가독성 특성상 명도 격리 옵션 유지 가능)*

### 10. 인사이트 대시보드 (`viewMode: 'insights'`, `/insights`)
- **보존 기능**: `SharedPeriodDropdown`(6프리셋+직접선택), `DashboardFilterBar`(타입+카테고리 다중필터), 3탭(`개요`: 4 KPI·`SmartInsightComment`·`DDayWidget`/`AnnualGoalWidget`·`WeeklySummaryCard`·`ActivityBreakdownGrid`·5축 레이더·140일 잔디·펀치카드·`QuickAddCarousel` / `시간 분석`: 100% 바·도넛·상세카드 / `실행력`: 4 KPI·주별생성/완료·수명분포·상태도넛·서브태스크바·지연목록), `SubjectDetailSheet` 딥다이브.
- **리뉴얼 & 버그 수정**:
  - **[버그]** `WeeklySummaryCard:26` `{data.value}` → `{data.hours}` 수정, `DDayWidget` 동적 `shadow-${...}` 제거, `/insights/page.tsx` `max-w-md`·영문 하드코딩·더미 `<Bell>` 수정.
  - Recharts 그리드/축/툴팁에 `--ct-border-hairline`/`--ct-text-muted`/`--ct-bg-elevated` CSS 변수 적용, `SubjectDetailSheet`를 `@base-ui` `Sheet`로 전환, 14단계 폰트 크기를 7단계 스케일로 정규화.

### 11. 템플릿 센터 (`viewMode: 'template_center'`)
- **보존 기능**: 기간 드롭다운, 100% 랭킹 스트립+Top3, 스파크라인 카드 그리드(편집/삭제/비교증감/차시배지/상세통계), `TemplateAnalyticsSheet`(누적/월별/주간4주평균/90일성장/요일레이더/미니캘린더/연결일정), `TemplateActivityLinker`(검색/날짜/연결상태 필터/일괄연결), `TemplateManagementSheet`, `TemplateFormDialog`(차시 설정/20색/카테고리), `QuickAddCarousel`.
- **리뉴얼 & 버그 수정**:
  - **[기능 누락 버그]** `TemplateCenterTab:391`에서 `TemplateAnalyticsSheet`에 `customUnitEnabled`·`customUnitMinutes` 전달 누락 수정.
  - `QuickAddCarousel` 인라인 `color: '#374151'` 다크모드 파손 및 커스텀 토스트 제거(`sonner` 통일), `TemplateAnalyticsSheet`·`TemplateActivityLinker` 수동 `createPortal` → `Dialog`/`Sheet` 전환.

### 12. Tidy Task 통계 (`viewMode: 'tidy_stats'`, `/tidy-stats`)
- **계약 준수 (`AGENTS.md` & `docs/Tidy-Task-통계.md`)**: `rudgnswh12`+허용 ID 이중 검증, KST/production/내부계정제외, `null` 미관측→`—`, 연속 체류 시간 오표기 금지, **최소 폰트 12px 이상**, 컨테이너 쿼리·`prefers-reduced-motion` 유지.
- **리뉴얼 포인트**: 기존 품질이 매우 우수하므로 CSS Module의 독립 `--ts-*` 색상을 `--ct-*` 시맨틱 토큰으로 연결해 앱 전체와 톤을 맞추고, 런타임 CDN `Pretendard` 주입을 로컬 `Freesentation` 기반으로 통합하며, 헤더 스퀴클 아이콘을 적용한다.

### 13. 슉쇽 통계 (`viewMode: 'shookshok_stats'`, `/shookshok-stats`)
- **계약 준수 (`docs/Shookshok-통계.md`)**: 5중 필터(기간/버전/채널/OS/환경), DAU/연인원(`sum(daily.dau)`), 12대 도구군, 8개 세부 지표 카드, `채널×OS` 표, `null`→`—`, 12px 최소 폰트 유지.
- **리뉴얼 포인트**: `TidyStatsDashboard`와 중복되는 공통 UI(`StatsShell`, `StatsPanel`, `StatsKpiGrid`, `StatsDailyChart`)를 공용 컴포넌트로 추출하고, 4개 필터 셀렉트 박스의 모바일(`≤520px`) 2×2 래핑을 보완하며 `--ct-*` 토큰에 통합한다.

### 14. 나이스 복무 불러오기 (`viewMode: 'nice_import'`)
- **보존 기능**: `.csv`/`.xlsx`/`.xls` 드래그앤드롭 파싱 및 중복제거 업로드, 날짜별 출장·근무상황 이력, 추가 일정 아코디언 미리보기, 3지선다 삭제 다이얼로그(이력만/일정까지/취소).
- **리뉴얼 & 버그 수정**: 드롭존·배지 다크모드 토큰 전환, 인라인 커스텀 알림 → `sonner` 토스트 통일, 호버 전용 삭제 버튼 상시 노출, `📋` 이모지 제거.

### 15. 카테고리 허브 (`viewMode: 'tags'`)
- **보존 기능**: 상단 3요약 지표, 인라인 생성(이름+팔레트), 점유율 프로그레스 바 카드 그리드, 수정/삭제, 우측 마스터-디테일 `CategoryDetailPanel`(연결된 일정/할 일 타임라인).
- **리뉴얼 & 버그 수정**: `SmartInsightWidget` 3번째 더미 카드(`categories[1]`)를 실제 의미 있는 지표(예: `미분류/이번 달 활성 카테고리` 등)로 교체, 그라디언트/블러 오브/다크모드 깨짐(`text-indigo-950`, `bg-slate-50/50`) 전면 제거, 장식용 `<CheckCircle2>` 제거, `h-[calc(100%-100px)]` 고정 계산 → flex 레이아웃 전환.

### 16. 휴지통 (`viewMode: 'trash'`)
- **보존 기능**: 진입 시 30일 초과 자동 정리, 만료 경고 배너, 휴지통 비우기, 유형 필터 칩(`전체`/`캘린더`/`아젠다`/`아카이브`/`기념일`), 복구/영구삭제.
- **리뉴얼 & 버그 수정**: `TYPE_CONFIG` 다크모드 틴트 보정, 데스크톱 `opacity-0` 숨김 액션 버튼을 상시 명시 버튼(`복구` / `영구 삭제`)으로 노출.

---

## 9. Phase 2 구현 로드맵 및 검증 게이트

사용자가 본 제안의 5종 시안(A~E) 중 전체 또는 탭별 조합을 선택하면 아래 5단계 웨이브로 코드를 구현한다:

1. **Wave 1 (기반 시스템)**: `~/Desktop/Architecture/fonts`에서 `Freesentation`/`Paperlogy`/`Eulyoo1945` `.woff2` 복사 → `layout.tsx` & `globals.css` `--ct-*` 토큰 구축 → `@base-ui/react` 8종 프리미티브 확장 + `src/components/system/*` 작성 → 선택 시안의 28종 macOS 스퀴클 아이콘 에셋(`public/assets/icons/macos/*.webp`) 추출·적용.
2. **Wave 2 (앱 셸 & 공통 플로우)**: `CalendarClient` 사이드바·52px 통합 툴바·`MobileSidebar`·`BottomNavigation`·`UpcomingAnniversaryWidget`·단일 `⌘K` 커맨드 팔레트·`SettingsModal`·`ProfileTab`·`/login`/`/signup`/`/recovery`·`CalentaskLoadingScreen`.
3. **Wave 3 (핵심 일정/할 일 워크스페이스)**: `01 홈` · `03 나의 캘린더`(월/주/목록/학기+모달 일체) · `04 학사일정` · `06 아젠다` · `07 기념일` + 해당 버그 일괄 수정.
4. **Wave 4 (지식·연동·분석)**: `08 연동 센터`(P0 `integrations` 통일 + Google/Naver v2 통합) · `09 아카이브 노트`(8종 보드 + PIN 패드) · `10 인사이트` · `11 템플릿 센터`.
5. **Wave 5 (유틸리티·통계 & 최종 검증)**: `02 학교 급식` · `05 학사 데이터` · `12 Tidy 통계` · `13 슉쇽 통계` · `14 나이스 복무` · `15 카테고리 허브` · `16 휴지통`.
6. **최종 검증 게이트**:
   - `npx tsc --noEmit`
   - `npm run lint`
   - `npx tsx --test tests/calendar-month.test.ts tests/tidy-stats.test.ts tests/shookshok-stats.test.ts`
   - `npm run build`
   - De-Slop `grep` 0건 점검 + `aside-qa`로 라이트/다크·데스크톱(1440px)/모바일(390px) 전 탭 시각 QA.
