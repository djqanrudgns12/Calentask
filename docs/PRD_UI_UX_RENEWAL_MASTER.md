# Calentask UI/UX 전면 리뉴얼 마스터 플랜 PRD ("Sequoia Pro")

> **문서 등급**: Master Plan PRD (Implementation-Ready)  
> **기준 규약**: [design.md](../design.md) (`v2.0 · Sequoia Pro`)  
> **확정 베이스라인**: 시안 A (`Sequoia Native Chrome`) → 고도화 아키텍처 **`Sequoia Pro`**  
> **작성일**: 2026-12-02

---

## 1. Executive Summary & 리뉴얼 비전

### 1-1. 배경 및 해결하려는 문제
현행 Calentask(`src/` 297개 파일 기준)는 기능 밀도는 매우 높으나, 전수 감사 결과 **강한 AI Slop 패턴과 시각적 노이즈**가 사용자 경험과 다크모드·모바일 사용성을 저해하고 있다.

| 현행 감사 실측 항목 | 실측 수량 | 영향 및 문제점 |
|---|---:|---|
| 하드코딩 Tailwind 팔레트 색상 | **2,745회 (116파일)** | `bg-white/*`, `text-slate-*`, `bg-slate-900` 등이 다크모드 파손 및 탭별 시각 충돌 유발 |
| 그라디언트 (`bg-gradient-*` + CSS) | **131회 (42파일)** | `CalendarHeader.tsx`(36회), `HomeDashboard` 무지개 인사말, 3색 CTA 버튼 등 과잉 장식 |
| `backdrop-blur` / 장식 `blur-2xl·3xl` 오브 | **125회+ / 61회** | 카드·모달 중첩 블러(`PinPadOverlay` 3중 블러 등) 및 무의미한 발광 원형 오브 |
| `shadow-*` & `lucide-react` 아이콘 난립 | **757회 / 218종** | 유채색 글로우 그림자, 통일감 없는 스트로크 무게, 이모지 아이콘 대용 혼재 |
| 폰트·디자인 토큰 체계 파편화 | **4종 폰트 · 5종 토큰** | 전역 `RIDIBatang.otf` 명조 바인딩, 미정의 `--font-geist-mono`, 5개 충돌 컬러 체계 |
| 기능·접근성 결함 | **P0 1건 + 주요 9건** | `google_sync`/`integrations` 빈 화면 버그, 호버 전용 삭제 버튼, 네이티브 `confirm/alert` 등 |

### 1-2. 목표 상태 ("Sequoia Pro")
Apple macOS Sequoia 네이티브 앱(Finder · Calendar · Things 3 · Craft · Linear)의 정수를 결합한 **차분하고 건축적인 생산성 워크스페이스**로 전환한다.

1. **Zero AI Slop · Zero Hardcoding**: 모든 색·여백·곡률·그림자·서체를 3계층 시맨틱 토큰으로 일원화하고, 기능 컴포넌트 내 하드코딩 팔레트/인라인 스타일을 **0건**으로 근절한다.
2. **시선 집중 (Visual Quietness)**: 사이드바 원색 아이콘 16개 나열과 3중 박스 중첩을 제거하고, **모노크롬 Finder형 사이드바 + 순백(`#FFFFFF`) 단일 캔버스 + 헤어라인 디바이더** 위계로 시선 분산을 없앤다.
3. **정제된 한국어 정보 구조 (IA)**: 4대 직관 그룹(`오늘` · `학교` · `기록 · 분석` · `연동 · 운영`)과 군더더기를 덜어낸 16개 핵심 인덱스명을 도입한다.
4. **4-Zone 다중 서체 계층**: `~/Desktop/Architecture/fonts/` 실물 자산을 기반으로 디스플레이(`Paperlogy`)·UI(`Freesentation`)·읽기/문서(`Eulyoo1945`/`RIDIBatang`)·수치/단축키(`tabular-nums` + `SF Mono`)를 역할별로 통일한다.
5. **완전한 기능 보존 및 계약 준수**: 16개 탭의 기존 CRUD, D&D, 실시간 구독, PIN 잠금, Google+Naver CalDAV v2, PostHog 통계 계약(`docs/Tidy-Task-통계.md`, `docs/Shookshok-통계.md`)을 **100% 보존**한다.

---

## 2. v1 시안 A 정밀 비평 및 Pinterest 심층 벤치마크

1차 시안 A(`Sequoia Native Chrome`)는 현행 대비 깔끔해졌으나, macOS 하이엔드 레퍼런스(Apple Sequoia HIG, Things 3, Amie, Craft, Linear)와 정밀 대조했을 때 여전히 남아 있던 **6가지 촌스러움·과잉 요소**를 식별해 Sequoia Pro에서 전면 제거한다.

| # | v1 시안 A의 잔여 문제점 | Pinterest 하이엔드 벤치마크 교훈 | Sequoia Pro 최종 해결책 |
|---|---|---|---|
| 1 | **사이드바 16개 원색 스퀴클 아이콘 나열**: 세로로 16개 캔디 컬러 박스가 줄지어 시선을 분산시킴 | Apple Finder · Things 3 사이드바는 고요한 **1.5px 모노크롬 글리프**로 통일 | 사이드바는 정밀 모노크롬 SF-Symbols형 벡터(`15px`)만 사용, 입체 스퀴클 에셋은 앱 로고·포컬 카드·빈 상태에만 절제 배치 |
| 2 | **3중 박스 중첩 답답함**: 회색 캔버스 > 흰 카드 > 테두리 서브카드 > 테두리 셀렉트 | Amie · Things 3는 순백 캔버스 위 **헤어라인 리스트**와 미세한 배경 톤 차이(`1px`)만 사용 | 메인 캔버스를 순백(`#FFFFFF`)으로 열어주고, 리스트 항목은 카드 테두리 대신 `1px` 헤어라인 디바이더로 구분 |
| 3 | **원색 파랑(`#007AFF`) CTA 남발**: 모든 화면의 +추가·배정·등록 버튼이 원색 파랑이라 시각적 피로 유발 | Linear · Craft는 **그래파이트 잉크(`#18191C`)** 기본 CTA + 단일 강조점에만 블루 사용 | 60-30-10 절제: 주 CTA는 그래파이트 잉크, Apple Cobalt(`#0071E3`)는 오늘 날짜·활성 탭·핵심 포컬 액션에만 한정 |
| 4 | **장황한 인덱스·설명 텍스트**: `학사일정 데이터 관리`, `나이스 복무 불러오기`, `오늘은 N개의...`, `최근 수정한 문서 3건`, `NEIS 동기화 완료` 등 | macOS 네이티브 툴바는 불필요한 부제를 없애고 2~4자 핵심 명사로 압축 | 16개 인덱스명을 2~6자로 정제하고, 카드 부제/푸터 군더더기 문구를 2단어 스캔 지표(`일정 3 · 할 일 4`)로 압축 |
| 5 | **상단 크롬 과잉 & 노트 3단 바**: `52px` 헤더 좌측 중복 아이콘 + 노트 보드 `3단(128px)` 상단 바 | Sequoia 통합 툴바는 `48px` 내 문서 탭·제목·검색·컨트롤을 직결 | `48px` 통합 툴바(좌측 중복 아이콘 제거) + 아카이브 노트 **2단 슬림 바(`84px`)**로 캔버스 면적 확대 |
| 6 | **화면별 공백 불균형**: `할 일`, `카테고리`, `휴지통` 하단에 텅 빈 흰 카드 공백 잔존 | Things 3 · Apple Notes는 콘텐츠에 맞춘 마스터-디테일 분할 또는 인스펙터 배치 | 모든 유틸리티 화면을 **좌측 목록 + 우측 상세/빠른 편집 인스펙터** 구조 또는 균형 잡힌 밀도로 재배치 |

---

## 3. 정제된 정보 구조 (IA) 및 불필요 텍스트 소거 명세

### 3-1. 4대 직관 그룹 · 16개 탭 누락 없는 매핑표 (`src/config/navigation.ts` 단일 원본)

| 그룹 | 정제 인덱스명 | 기존 명칭 | `viewMode` 키 | 영문/접미사 소거 근거 |
|---|---|---|---|---|
| **오늘** | **홈** | 홈 / 홈 대시보드 | `home` | 부제 `TODAY'S COMMAND CENTER` 완전 폐기 |
| **오늘** | **캘린더** | 나의 캘린더 | `monthly` / `weekly` / `list` / `semester` | `나의` 군더더기 제거, 월·주·목록·학기는 상단 세그먼트 통합 |
| **오늘** | **할 일** | 아젠다 / `Agenda Center` | `archive_agenda` | 모호한 외래어·`MANAGE YOUR TASKS` 폐기 → 직관적 `할 일` |
| **오늘** | **노트** | 아카이브 노트 / `Archive Notes` | `archive_notes` | `YOUR KNOWLEDGE CANVAS` 폐기 → 8종 보드 허브 통합 |
| **학교** | **급식** | 학교 급식 정보 / 급식 대시보드 | `school_meals` | `정보`·`대시보드`·`SCHOOL MEAL CENTER` 제거 |
| **학교** | **학사일정** | 학사일정 대시보드 | `school_schedule` | 중복 H1·`SCHOOL SCHEDULE CENTER` 제거 |
| **학교** | **학사 시트** | 학사일정 데이터 관리 | `academic_data` | 구글 시트 기반 학사 데이터 소스/규칙 관리를 명확히 표현 |
| **학교** | **복무 가져오기** | 나이스 복무 불러오기 | `nice_import` | 장황한 수식어 축약, 툴바 부제 소거 |
| **기록 · 분석** | **인사이트** | 인사이트 대시보드 | `insights` | `대시보드`·`INSIGHT DASHBOARD ONLINE` 제거 |
| **기록 · 분석** | **루틴 템플릿** | 템플릿 센터 | `template_center` | `ACTIVITY TEMPLATE HUB` 제거, 시간 블록/차시 템플릿 목적 명시 |
| **기록 · 분석** | **기념일** | 기념일 설정 | `anniversary` | `설정` 접미사 제거, 사이드바 하단/상단 D-Day 핀과 직결 |
| **기록 · 분석** | **카테고리** | 카테고리 허브 | `tags` | `허브` 제거, 분류·일정 점유율 관리 |
| **연동 · 운영** | **외부 연동** | 구글 계정/캘린더 연동 | `integrations` | Google + Naver CalDAV v2 통합 반영 (P0 키 통일) |
| **연동 · 운영** | **Tidy 통계** | Tidy task 통계 | `tidy_stats` | 관리자(`rudgnswh12`+허용ID) 전용 노출 유지 |
| **연동 · 운영** | **슉쇽 통계** | 슉쇽 통계 | `shookshok_stats` | 관리자 전용 노출 유지 |
| **연동 · 운영** | **휴지통** | 휴지통 | `trash` | 30일 자동 만료·유형 필터 유지 |
| *(고정 푸터)* | **설정** | 환경설정 | `SettingsModal` | `프로필 · 캘린더 · 화면 표시` 3탭 모달 |

### 3-2. 불필요 UI/UX 카피 소거 · 압축 규칙
1. **장식 문구 삭제 목록**: `"TODAY'S COMMAND CENTER"`, `"INSIGHT DASHBOARD ONLINE"`, `"SCHOOL MEAL CENTER"`, `"SCHOOL SCHEDULE CENTER"`, `"SYNC COMMAND CENTER"`, `"YOUR KNOWLEDGE CANVAS"`, `"MANAGE YOUR TASKS"`, `"나만의 특별한 날들을 아름답게 기록하세요"`, `"업로드된 결재 내역을 캘린더에 동기화합니다"`, `"NEIS 동기화 완료"`, `"자동 정리 활성화됨"`, `"대단해요! 🎉"`.
2. **스캔 지표 치환 규칙**: 문장형 설명 대신 **`키워드 + 숫자`**로 치환한다.
   - 예: `"오늘은 3개의 일정과 4개의 할 일이 기다리고 있어요."` → **`일정 3 · 할 일 4`**
   - 예: `"최근 수정한 노트"` → **헤더 우측 `전체 보기 →`만 남기고 부제 소거**
   - 예: `"기본 포함 · 사용자 정의 8개"` → **`사용자 정의 8`**
   - 예: `"선택된 날짜"` (우측 인스펙터) → 날짜 `12월 1일 (화)`만 표시, 중복 라벨 소거
3. **한/영 라벨 통일**: `Inbox / Done / Bin` → **`할 일 / 완료 / 휴지통`**, `To Do / In Progress / Done` → **`예정 / 진행 중 / 완료`**, `Focus / Next / Later / Done` → **`즉시 집중 / 다음 / 나중에 / 완료`**, 동기화 상태 `SYNCED/PENDING/ERROR/CONFLICT/DETACHED` → **`정상 / 대기 / 오류 / 충돌 / 분리`**.

---

## 4. Zero-Hardcoding 3계층 토큰 & 다중 서체 아키텍처

### 4-1. 3계층 디자인 토큰 구조 (`src/styles/tokens.css` → `src/app/globals.css`)
컴포넌트 파일(`.tsx`) 내 Tailwind 원색 클래스(`bg-white`, `text-slate-800`, `bg-indigo-50`, `bg-blue-600`) 및 인라인 hex/rgba/gradient 사용을 **전면 금지**한다.

1. **Tier 1 — Primitive Tokens** (`--ct-p-*`): Sequoia Pro 중립 스케일(`neutral-0`~`neutral-950`), Cobalt(`50`~`700`), 저채도 건축적 카테고리 원색 6종(`cobalt`, `eucalyptus`, `ochre`, `berry`, `slate-violet`, `graphite`).
2. **Tier 2 — Semantic Tokens** (`--ct-*`): `:root` (Light)와 `.dark` (Dark) 양쪽에 1:1 대칭 정의:
   - 표면: `--ct-bg-canvas` (`#FFFFFF` / `#141517`), `--ct-bg-sidebar` (`#F4F5F7` / `#1B1C20`), `--ct-bg-well` (`#F8F9FB` / `#1F2126`), `--ct-bg-elevated` (`#FFFFFF` / `#25272D`), `--ct-bg-hover` (`rgba(15,23,42,0.045)` / `rgba(255,255,255,0.06)`)
   - 경계선: `--ct-border-hairline` (`rgba(15,23,42,0.07)` / `rgba(255,255,255,0.08)`), `--ct-border-strong` (`rgba(15,23,42,0.14)` / `rgba(255,255,255,0.16)`)
   - 텍스트: `--ct-text-primary` (`#111318` / `#F2F3F5`), `--ct-text-secondary` (`#4E5462` / `#B4B9C4`), `--ct-text-muted` (`#7E8594` / `#7E8594`)
   - 액션·강조: `--ct-cta-bg` (`#18191C` / `#F2F3F5`), `--ct-cta-fg` (`#FFFFFF` / `#141517`), `--ct-accent` (`#0071E3` / `#409CFF`), `--ct-accent-soft` (`rgba(0,113,227,0.09)` / `rgba(64,156,255,0.16)`)
   - 상태: `--ct-success` (`#1F845A`), `--ct-warning` (`#B86E14`), `--ct-danger` (`#C9372C`)
   - 곡률 4종: `--ct-radius-control` (`6px`), `--ct-radius-card` (`10px`), `--ct-radius-panel` (`12px`), `--ct-radius-pill` (`9999px`)
   - 그림자 3종: `--ct-shadow-xs`, `--ct-shadow-popover`, `--ct-shadow-modal` (유채색 글로우 0건)
3. **Tier 3 — Component & Dynamic Tint Tokens**:
   - 동적 카테고리·기념일·학교 색상은 `src/lib/colorTokens.ts`의 단일 헬퍼 `getCategoryTintVars(hex)`가 CSS `color-mix(in srgb, ...)` 표현식만 생성하도록 제한한다.
   - Recharts·FullCalendar·Tidy/슉쇽 통계 CSS(`--ts-*`)·달력 V2 CSS(`--cal-*`) 모두 `--ct-*` 변수만 참조하도록 연결한다.

### 4-2. 자동 Zero-Hardcoding 검증 스크립트 (`scripts/verify-design-tokens.mjs`)
Phase 2 모든 Wave 종료 및 CI 단계에서 아래 검사를 강제 통과(`exit 0`)시킨다:
- **금지 정규식 1 (AI Slop)**: `bg-gradient-to|bg-clip-text|animate-ping|blur-2xl|blur-3xl|border-transparent/|bg-muted0|bg-dot-pattern` → **0건**
- **금지 정규식 2 (하드코딩 팔레트)**: `src/components`·`src/app` 내 `(bg|text|border|ring)-(white|black|slate|gray|zinc|indigo|violet|purple|pink|blue|emerald|teal|orange|amber|rose|red)-[0-9]` → **0건** (단, 사용자 선택용 색상 스와치 상수 정의 파일 `src/config/palette.ts`와 문서 편집기 용지 색 1개 파일만 화이트리스트)
- **금지 정규식 3 (네이티브 모달/이모지)**: `window\.(alert|confirm|prompt)\(` → **0건**

### 4-3. 4-Zone 다중 서체 계층 (`~/Desktop/Architecture/fonts` 로컬 서빙)
`src/app/fonts/`로 `.woff2` 파일들을 복사하고 `src/lib/fonts.ts`에서 `next/font/local`로 일괄 로드해 `<html>`에 CSS 변수를 주입한다(외부 CDN 폰트 동적 주입 폐지).

| Zone | CSS 변수 | 서체명 | 보유 파일 (`~/Desktop/Architecture/fonts/`) | 적용 영역 및 타이포 규칙 |
|---|---|---|---|---|
| **Zone 1 (Display)** | `--font-display` | **Paperlogy** | `Paperlogy-5Medium.woff2`<br>`Paperlogy-6SemiBold.woff2`<br>`Paperlogy-7Bold.woff2` | 홈 인사말(`22px`), 페이지 대표 제목, KPI 대형 수치(`28~32px`), D-Day 영웅 숫자 (`tabular-nums`, `-0.025em`) |
| **Zone 2 (UI / Data)** | `--font-sans` | **Freesentation** | `Freesentation-4Regular.woff2`<br>`Freesentation-5Medium.woff2`<br>`Freesentation-6SemiBold.woff2`<br>`Freesentation-7Bold.woff2` | 전역 기본 서체: 사이드바(`13px`), 상단 툴바(`14px`), 버튼·입력(`12.5~13.5px`), 달력 셀, 테이블, 차트, 통계(`≥12px` 엄수) |
| **Zone 3 (Editorial Reading)** | `--font-editorial` | **Eulyoo1945** + **RIDIBatang** | `Eulyoo1945-Regular.woff2`<br>`Eulyoo1945-SemiBold.woff2`<br>`RIDIBatang.woff2` | 아카이브 `DocumentBoard`·`JournalBoard` 본문 읽기·저술 캔버스 기본 및 서체 선택기 (앱 크롬 UI 적용 금지) |
| **Zone 4 (Monospace / Numeric)** | `--font-mono` | **SF Mono 스택** | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | `⌘K` 키캡, 시간/날짜 범위(`09:30 ~ 10:20`), RRULE/PostHog 오류 코드, 코드 블록 |

---

## 5. 패널 규격 · 여백 · 정렬 마스터 스펙

### 5-1. 앱 셸 골격 수치 (Desktop `≥768px` / Mobile `<768px`)
- **데스크톱 사이드바**: 폭 **`224px`** 고정(접기 `⌘\` 시 `0px` 숨김 전환), 배경 `--ct-bg-sidebar`, 우측 `1px solid var(--ct-border-hairline)`, 패딩 `10px 8px`.
  - 그룹 라벨: `11px`, `600`, `--ct-text-muted`, 그룹 간격 `14px`.
  - 내비 행: 높이 **`30px`**, 좌우 패딩 `8px`, 아이콘 `15px` + 텍스트 `13px` (`gap: 8px`), 곡률 `6px`.
  - D-Day 핀 스트립: 푸터 바로 위 `px-2.5 py-2` 컴팩트 1줄 스트립 (`기말고사` · 우측 `D-12`).
- **통합 상단 툴바**: 높이 **`48px`** 고정, 순백 `--ct-bg-canvas` + 하단 `1px` 헤어라인.
  - 좌측: 뷰 타이틀 (`14.5px`, `600`, 중복 스퀴클 아이콘 제거) + 모바일 사이드바 버튼.
  - 중앙: 해당 뷰 전용 세그먼트 컨트롤(`h-[28px]`) 또는 날짜 스테퍼.
  - 우측: 컴팩트 `⌘K` 검색 트리거(`w-[164px] h-[28px]`) + 모노크롬 새로고침(`28×28px`) + 아바타(`24×24px`).
- **모바일 셸**: `BottomNavigation` (`h-16` + safe-area, 상단 `2px` `--ct-accent` 인디케이터, 네온 glow 제거) + `MobileSidebar` (`280px`, 행 높이 `40px` 터치 보장).

### 5-2. 3대 아키타입 레이아웃 & 정렬 규칙
| 아키타입 | 대상 화면 | 폭 · 패딩 | 그리드 · 헤더 기준 |
|---|---|---|---|
| **A. Full-Bleed** | `캘린더`, `학사일정`, `노트` | `w-full h-full`, `p-3` (노트는 `p-0`) | `노트` 상단 바 2단 `84px` (`38px` 문서탭 + `46px` 통합 포맷바)로 최소화 |
| **B. Bento & Analytics** | `홈`, `인사이트`, `루틴 템플릿`, `Tidy 통계`, `슉쇽 통계`, `카테고리` | `max-w-[1360px] mx-auto px-6 py-5`, `gap-4 (16px)` | KPI 4열(`grid-cols-2 lg:grid-cols-4`), 메인 `1.65fr : 1fr`, 패널 헤더 **`40px`** 통일 |
| **C. Master-Detail Utility** | `급식`, `학사 시트`, `할 일`, `기념일`, `외부 연동`, `복무 가져오기`, `휴지통` | `max-w-[1160px] mx-auto px-6 py-5`, `gap-4 (16px)` | 우측/하단 인스펙터(`340px~380px`) 배치로 하단 빈 공간 제거, 44px 터치 타깃 |

---

## 6. 맥OS 커스텀 에셋 & 아이콘 3-Tier 파이프라인

1. **Tier 1 — 브랜드 & 포컬 스퀴클 에셋 (`<MacIcon />`, `public/assets/icons/macos/*.webp`)**:
   - **시안 A 고도화 에셋 16종**(저채도 세라믹·아노다이징 스퀴클, 22.5% 연속 곡률, `256×256` RGBA WebP) + Calentask 메인 앱 로고(`app-logo.webp`, PWA `192/512` 동시 갱신).
   - **사용처 제한(시선 집중 원칙)**: 앱 로고, `외부 연동` 프로바이더 카드, `노트` 6종 보드 스위처, `환경설정` 대표 탭 아이콘, 온보딩/로그인 화면에만 배치한다. (사이드바·일반 리스트에서는 사용하지 않음)
2. **Tier 2 — 스폿 일러스트 에셋 (`<SpotIllustration />`, `public/assets/spots/*.webp`)**:
   - 빈 상태(일정 없음/휴지통 비어 있음) 및 드롭존(`복무 가져오기`, `학사 시트`)에 **이모지 대신** 초미니멀 3D 세라믹/알루미늄 스팟 오브젝트(`80×80px`~`96×96px`)를 배치한다.
3. **Tier 3 — `<UiIcon />` 모노크롬 SF-Symbols형 벡터 심볼 (`src/components/system/icons.ts`)**:
   - 사이드바 16개 행, 툴바 버튼, 인라인 리스트 컨트롤에 `strokeWidth={1.5}` 통일된 **약 48종 표준 심볼 매핑**만 사용(기존 218종 임포트 난립 정리).

---

## 7. `@base-ui/react` 헤드리스 UI & 컴포넌트 아키텍처

1. **이미 설치된 `@base-ui/react ^1.4.1` 100% 활용**:
   - 기존 9종(`button`, `checkbox`, `dialog`, `input`, `popover`, `sheet`, `tabs`, `tooltip` 등) + 신규 8종(`select`, `dropdown-menu`, `switch`, `alert-dialog`, `accordion`, `toggle-group`, `separator`, `badge`)을 `src/components/ui/`에 구축.
   - `ui/` 폴더에 섞여 있던 비즈니스 컴포넌트(`MobileSidebar`, `BottomNavigation`, `DateTimePickerPopover`, `TimeSelect`, `ShortcutsModal`)는 `src/components/shell/` 및 `src/components/shared/`로 분리.
2. **단일 `⌘K` 커맨드 팔레트 (`src/components/ui/command.tsx` 활성화)**:
   - 기존 4갈래 파편화(`ui/CommandPalette`, `archive/CommandPalette`, `ArchiveCommandPalette`, `SpotlightSearch`)를 폐기하고 **단일 `<GlobalCommandPalette />`**로 통합(빠른 탭 이동 · 일정/할 일/노트 통합 검색 · 빠른 실행).
3. **공용 레이아웃 프리미티브 (`src/components/system/`)**:
   - `PageShell`, `ToolbarSlot`, `SurfaceSection`, `HairlineListRow`, `MetricCard`, `EmptyState`, `ConfirmAlertDialog`, `MacIcon`, `UiIcon`.

---

## 8. 전 17개 화면(`00`~`16`) 상세 명세 · 보존 계약 · 버그 수정

| # | 화면명 | 레이아웃 아키타입 & 리뉴얼 핵심 | 보존 필수 기능 & 수정 버그 |
|---|---|---|---|
| **00** | **앱 셸 · 설정 · 인증 · 로딩** | `224px` Finder형 사이드바 + `48px` 통합 툴바 + 슬림 `D-12` 핀 + macOS 설정 모달(`프로필·보안` / `캘린더 표시` / `화면·서체`) + `⌘K` 통합 팔레트 + `/login·/signup·/recovery` | Realtime 구독, 스와이프 전환, PIN 잠금, 세션 관리, PWA 설치, 콘페티 보존. **수정**: `SettingsModal` 이중 닫기 X 제거, `DisplayTab` 시스템 모드 복구, `ProfileTab` `innerHTML` DOM 변조 제거, `CalentaskLoadingScreen` 라디얼 그라디언트 제거 |
| **01** | **홈 (`home`)** | 상단 인사(`Paperlogy`) + 스캔 지표(`일정 3 · 할 일 4`) + 절제된 우측 액션(`#18191C` `+ 새 일정`, 아웃라인 `+ 할 일`, `+ 노트`) + 단일 레이어 3열(`분류 대기` · `오늘 일정` · `할 일`) + 하단 3열 헤어라인 `최근 노트` | 6기간 드롭다운(`localStorage`), 종일 칩, 진행 중 일정, 기한 정렬 할 일+인라인 추가, 최근 노트 3건 보존. **수정**: `PendingClassification` 다크모드·raw SVG 수정, 호버 전용 수정/삭제 `···` 메뉴화, `SmartAgenda` `confirm()` 제거 |
| **02** | **급식 (`school_meals`)** | 상단 `48px` 툴바에 날짜 스테퍼 통합, 2×2 학교 카드(좌측 `3px` 저채도 학교 컬러 스트립 + 순백 표면 + `⋮⋮` 드래그 핸들 + 상시 `⚙`) + 빈 슬롯 추가 카드 | 최대 4개 학교, `@dnd-kit` 정렬·저장, NEIS 검색, 조·중·석식, 칼로리/알레르기 1~19번 아코디언, `.no-swipe` 보호 보존. **수정**: 중복 H1 제거, `SchoolSearchCard` `blur-3xl`·`mt-16` 제거 |
| **03** | **캘린더 (`monthly/weekly/list/semester`)** | 순백 풀블리드 월간 달력 + `48px` 툴바 통합 필터/기간/세그먼트 + 우측 `300px` 날짜 인스펙터(`12월 1일 (화)` 일정 & 연동 상태) + 주/목록/학기 동일 토큰 통합 | 4종 뷰, 5단계 캘린더 폰트, 공휴일(텍스트/태그)·국경일·기념일·24절기, 멀티카테고리 스트라이프, D&D+반복범위, 필터 프리셋, `EventDetailPopover`, `AddEventDialog` 보존. **수정**: `AddEventDialog` 인라인 `#f8f9fc` 다크모드 파괴 복구, `WeeklyView` 네온 glow 제거, `🔒` 이모지 제거 |
| **04** | **학사일정 (`school_schedule`)** | `캘린더`와 100% 동일한 에디토리얼 그리드 토큰 + 상단 `월/주/학기`·`시트 관리 →` + 정갈한 상세 팝오버 | 앞뒤 달 프리로드, 공휴일/폰트/시작요일 설정 연동, 대상/비고 파싱 보존. **수정**: `AcademicMonthlyView` **`+N` 클릭 시트 오픈 구현**, `주/학기` 스텁 정리, 팝오버 `Coming Soon` 비활성 버튼 실제 `내 캘린더에 추가` 연결 |
| **05** | **학사 시트 (`academic_data`)** | 상단 세그먼트(`시트 소스` \| `일정 데이터` \| `제외 규칙`) + 깔끔한 1줄 시트 URL 등록 바 + 2열 소스 카드 + 하단 마스터-디테일 테이블 & 제외 키워드 | 규칙/Gemini 파서 미리보기(`SheetImportDialog`), 별칭 인라인 수정·카테고리 매핑·재동기화 diff, 300ms 검색/일괄삭제, 제외 칩 CRUD 보존. **수정**: 툴바 슬롯 보강, 3색 충돌 정리, `confirm()` 제거 |
| **06** | **할 일 (`archive_agenda`)** | 상단 NLP 빠른 입력 바 + 좌측 할 일 리스트(헤어라인 행 + 인라인 서브태스크 진행률) & **우측 `340px` 선택 항목 상세/메모 인스펙터**로 하단 공백 제거 (`칸반`/`매트릭스` 전환 동일 유지) | `parseNLPDate`, 3뷰(`리스트`/`칸반`/`매트릭스`), 3상태 탭, `@dnd-kit` 칸반, 4분면 매트릭스, 캘린더 등록 보존. **수정**: `ArchiveAgendaView:546` 동적 `replace()` 버그·raw `<svg>` 수정, 한/영 라벨 한국어 통일 |
| **07** | **기념일 (`anniversary`)** | 그리드·타임라인 전환 + 좌측 정제 카드(상단 `2px` 컬러 스트립 + `Paperlogy` D-Day 수치) + 우측 `340px` 기념일 편집 인스펙터 | 5프리셋+`CUSTOM` 2단계, 음력 변환, 주말 앞당기기, 100일/주년, 사이드바 핀 연동, D-Day 콘페티 보존. **수정**: 5종 다크 그라디언트·3중 블롭 제거, **삭제 `ConfirmDialog` 추가**, 타임라인 raw enum/`'매년 반복'` 버그·`locale: ko` 누락 수정 |
| **08** | **외부 연동 (`integrations`)** | 상단 Google + Naver CalDAV v2 프로바이더 연결 카드(스퀴클 에셋) + 하단 2열 동기화 트리(`58%`) & 라이브 타임라인(`42%`) | OAuth 연결/해제, 3경로 초기 설정, 즉시 동기화, 4탭 고급 설정(`@dnd-kit` 라우팅·프라이버시·원격삭제·중복정리), `SyncProgressModal`/`SyncStatusPill`, 위젯 가이드 보존. **수정**: **[P0] `google_sync` vs `integrations` 불일치 해결 + `/?panel=integrations` 처리**, 4파일 다크모드 복구, 한문/영문 상태배지 통일 |
| **09** | **노트 (`archive_notes`)** | **2단 슬림 상단 바(`84px`)**: 상단 툴바에 문서 탭/보드 스위처 통합 + 2단 미니멀 포맷 리본(`홈/삽입/보기`) + `Eulyoo1945` 명조체 A4 페이퍼 캔버스 | `Reorder` 탭바, 8종 보드(문서/화이트보드/갤러리/시트/미디어/저널/시냅스 그래프/캘린더 보드), 4자리 PIN 잠금, DOCX 내보내기, `/` 메뉴 보존. **수정**: 3중 블러 제거, `CalendarBoard`·`JournalBoard` 다크모드 복구, 단일 `⌘K` 통합 |
| **10** | **인사이트 (`insights`)** | 상단 세그먼트(`개요`\|`시간 분석`\|`실행력`) + 기간/필터 + `Paperlogy` 4 KPI + 주간 바/카테고리 도넛/5축 레이더 + 140일 잔디 히트맵 & 연간 목표 인사이트 | 3탭 차트 일체, `SubjectDetailSheet` 딥다이브, `QuickAddCarousel` 보존. **수정**: `WeeklySummaryCard` `data.value` → `data.hours` 오타 수정, `/insights` 폭·영문 더미 수정, Recharts 다크모드 토큰화 |
| **11** | **루틴 템플릿 (`template_center`)** | 상단 100% 점유율 스트립 + 2열 스파크라인 템플릿 카드(`45분/1차시`) + 하단 빠른 등록 바 | 스파크라인, `TemplateAnalyticsSheet` 4종 차트+미니달력, `TemplateActivityLinker`, `TemplateFormDialog` 보존. **수정**: `TemplateCenterTab:391` 차시 prop 누락 수정, `QuickAddCarousel` `#374151` 다크모드 수정 |
| **12** | **Tidy 통계 (`tidy_stats`)** | `--ct-*` 토큰 + `Freesentation` 로컬 서체 통합, `12px+` 가독성 엄수, KST·운영환경 단절선(`미관측 —`) 유지 | `rudgnswh12` 이중 인증, 5분 자동갱신, 15초 쿨다운 수동갱신, CSV, 4 KPI, 일별 추이, 도구 순위 5.6.3+, 버전 비중, 수집 점검 100% 보존 |
| **13** | **슉쇽 통계 (`shookshok_stats`)** | `Tidy 통계`와 공용 통계 패널 추출 및 `--ct-*` 통합, 5중 필터 모바일 2×2 반응형 정리 | 일평균 DAU/연인원 구분, 5중 필터, 12대 도구군, 8개 세부 지표, `채널×OS` 표 100% 보존 |
| **14** | **복무 가져오기 (`nice_import`)** | 상단 `spot-import-tray` 스팟 일러스트 기반 드래그앤드롭 존 + 좌측 업로드 이력 리스트 & 우측 `360px` 반영 일정 미리보기 | `.xlsx`/`.xls`/`.csv` 파싱·중복 제외, 3지선다 삭제 다이얼로그 보존. **수정**: 하드코딩 31회 제거, `sonner` 토스트 통일, 상시 삭제 버튼 |
| **15** | **카테고리 (`tags`)** | 상단 실제 3요약 지표 + 인라인 추가 + 좌측 2열 카테고리 점유율 그리드 + 우측 `360px` 연결 타임라인 인스펙터 | 카테고리 생성/수정/삭제, 점유율 바, 타임라인 보존. **수정**: 3번 더미 카드 실제 지표(`이번 달 활성 카테고리`) 교체, 블러 오브/`slate` 하드코딩 제거 |
| **16** | **휴지통 (`trash`)** | 상단 만료 배너(1줄 미니멀) + 좌측 삭제 항목 헤어라인 리스트(유형 배지·만료 D-Day·상시 `복구`/`영구 삭제`) + 우측 `340px` 선택 항목 미리보기/복구 안내 인스펙터 | 진입 시 30일 자동 정리, 휴지통 비우기, 유형 필터 칩 보존. **수정**: 하드코딩 33회 제거, 숨김 버튼 상시화 |

---

## 9. 마스터 구현 로드맵 (Phase 2: Wave 0 ~ Wave 5)

| Wave | 범위 | 핵심 작업 내역 | 완료 게이트 (Exit Criteria) |
|---|---|---|---|
| **Wave 0** | 자산 & 기반 정비 | `~/Desktop/Architecture/fonts` → `src/app/fonts/` 복사, 28종 `<MacIcon />` + 2종 `<SpotIllustration />` WebP 변환·배치, `scripts/verify-design-tokens.mjs` 작성 | 폰트 로컬 서빙 확인, 에셋 용량 최적화(`≤25KB/icon`) |
| **Wave 1** | 토큰 · 서체 · 헤드리스 UI | `tokens.css`/`globals.css` 3계층 토큰 구축, `src/config/navigation.ts` 생성, `@base-ui/react` 8종 신규 프리미티브 + `src/components/system/*` 작성, `ui/` 폴더 정리 | `tsc --noEmit`, Storybook/샘플 페이지 라이트+다크 토큰 검증 |
| **Wave 2** | 앱 셸 · 검색 · 설정 · 인증 | `CalendarClient` `224px` 사이드바·`48px` 통합 툴바·슬림 D-Day 핀, `MobileSidebar`/`BottomNavigation`, 단일 `⌘K` 팔레트, `SettingsModal`/`ProfileTab`/`DisplayTab`, `/login·/signup·/recovery`, 로딩 스크린 | **[P0]** `integrations` 통일 및 OAuth 복귀 동작, `SettingsModal` 단일 X 확인 |
| **Wave 3** | 핵심 워크스페이스 (`01`·`03`·`04`·`06`·`07`) | `홈`, `캘린더`(월/주/목록/학기+모달), `학사일정`(`+N` 시트 구현), `할 일`(리스트/칸반/매트릭스), `기념일` 전면 리뉴얼 및 버그 수정 | `tests/calendar-month.test.ts` 통과, 다크모드 전 모달 확인 |
| **Wave 4** | 지식 · 연동 · 분석 (`08`·`09`·`10`·`11`) | `외부 연동`(Google+Naver v2 통합+4개 모달/이력), `노트`(2단 슬림바+8종 보드+PIN), `인사이트`(3탭+딥다이브), `루틴 템플릿` | 차시 prop/툴팁 버그 수정 확인, Tiptap `Eulyoo1945` 렌더링 확인 |
| **Wave 5** | 학교 · 통계 · 유틸리티 (`02`·`05`·`12`~`16`) & QA | `급식`, `학사 시트`, `Tidy/슉쇽 통계` 토큰 통합, `복무 가져오기`, `카테고리`, `휴지통` + 전체 De-Slop/Zero-Hardcoding 스크립트 & `aside-qa` | `verify-design-tokens.mjs` **0 errors**, `tests/tidy-stats.test.ts` & `tests/shookshok-stats.test.ts` 통과, `tsc`/`lint`/`next build` 통과, 1440px/390px × 라이트/다크 전 탭 시각 검수 통과 |

---

## 10. 검증 및 수용 기준 (Acceptance Criteria)
1. **Zero-Hardcoding 통과**: `scripts/verify-design-tokens.mjs` 실행 시 기능 코드 내 AI Slop 및 하드코딩 팔레트 색상 **0건**.
2. **라우팅·기능 무결성**: 모든 16개 탭 진입 정상(특히 `외부 연동` P0 버그 해소), 보고된 기능 결함 10건 전수 해결.
3. **타이포 & 다크모드 페리티**: `Paperlogy`·`Freesentation`·`Eulyoo1945` 100% 로드, `Tidy/슉쇽 통계` 12px 이상 및 계약 불변식 유지, 전 화면 라이트/다크 전환 시 대비 저하 없음.
4. **모바일 터치 & 반응형**: 390px 뷰포트에서 가로 스크롤 0건, 모든 수정·삭제 액션의 터치 접근 가능(호버 전용 UI 0건).
