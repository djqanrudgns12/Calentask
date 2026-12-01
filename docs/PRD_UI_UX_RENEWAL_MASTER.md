# Calentask UI/UX 전면 리뉴얼 마스터 플랜 PRD ("Sequoia Pro" · v3.0)

> **문서 등급**: Implementation-Ready Master Plan PRD (`v3.0`)  
> **기준 공통 규약**: [design.md](../design.md) (`v2.1 · Sequoia Pro`)  
> **확정 시각 기준선**: 최종 시안 19장(`00`~`16` + `01-dark`/`03-dark`) · 커스텀 에셋 4종 · 메인 앱 아이콘 **`06번 Paper Flip Sheet` (`v0.6.0` · 커밋 `09abdf1`)**  
> **범위**: Phase 0 ~ Phase 6 단계별 실행 계획 · 전 17개 화면 픽셀/정렬/줄바꿈/심미성 상세 명세 · 결함 수정 대장(`DEF-01`~`DEF-14`)  
> **작성일**: 2026-12-02

---

## Part 1. Executive Summary · 리뉴얼 철학 · 확정 시안 기준선

### 1-1. 현행 전수 감사 실측과 목표 상태
현행 Calentask(`src/` 297개 파일)는 학교 업무·일정·아카이브·외부 연동·사내 통계까지 기능 밀도가 매우 높지만, 코드 전수 감사 결과 **강한 AI Slop 패턴·하드코딩 팔레트·텍스트 꺾임·유채색 블러**가 맥 감성과 다크/모바일 완성도를 저해하고 있다.

| 현행 감사 실측 항목 | 실측 수량 | 리뉴얼 후 목표 | 문제 해결 방향 |
|---|---:|---:|---|
| 하드코딩 Tailwind 팔레트 색상 | **2,745회 (116파일)** | **0건** *(화이트리스트 2종 제외)* | `--ct-*` 3계층 시맨틱 CSS 변수 + `getCategoryTintVars()` |
| 그라디언트 (`bg-gradient-*` + CSS) | **131회 (42파일)** | **0건** | 순백/쿨 미스트 평면 계층 + `1px` 헤어라인 경계 |
| `backdrop-blur` / 장식 `blur-2xl·3xl` 오브 | **125회+ / 61회** | **블롭 0건** *(모달/⌘K만 blur-sm)* | 불투명·고해상도 표면과 스페큘러 에지로 깊이감 표현 |
| 유채색 `shadow-*` & `lucide-react` 아이콘 난립 | **757회 / 218종** | **표준 48종 · 그림자 3단** | 중립 그림자 3종 + `1.55px` 모노크롬 `<UiIcon />` 매핑 |
| 폰트·디자인 토큰 체계 파편화 | **4종 서체 · 5종 토큰** | **4-Zone · 단일 `--ct-*`** | `Paperlogy` + `Freesentation` + `Eulyoo1945`/`RIDIBatang` + `SF Mono` |
| 미수정 UI·기능·접근성 결함 | **14건 (`DEF-01`~`14`)** | **0건** | 네이티브 `confirm/prompt` 제거, `+N`·`차시`·`data.value` 등 완치 |

### 1-2. v1 시안 A → Sequoia Pro(v2) 6대 고도화 포인트
1. **사이드바 모노크롬 정숙화**: 16개 원색 스퀴클 나열을 Finder형 `1.55px` 모노크롬 벡터로 정돈하고, 입체 스퀴클 에셋은 앱 아이콘(`06번`)·외부 연동·노트 보드·설정 등 포컬 포인트에만 절제 배치한다.
2. **단일 레이어 & 헤어라인 호흡**: 중첩된 3중 카드 박스를 해체하고, 순백(`#FFFFFF`) 캔버스 + `1px` 헤어라인 디바이더(`rgba(15,23,42,0.075)`) + 웰(`#F8F9FB`) 미세 명도 차만 사용한다.
3. **60-30-10 색채 & CTA 절제**: Primary CTA는 **딥 그래파이트(`#18191C` / 다크 `#F2F3F5`)** 단일 버튼으로 통일하고, Apple Cobalt(`#0071E3` / 다크 `#409CFF`)는 오늘·활성·D-Day 포인트(면적 3% 이하)에만 한정한다.
4. **군더더기 카피·영문 슬로건 소거**: `TODAY'S COMMAND CENTER`, `SCHOOL MEAL CENTER` 같은 영문 장식과 중복 부제를 전면 소거하고, `일정 3 · 할 일 4` 같은 **키워드 + 수치** 스캔 지표로 압축한다.
5. **통합 크롬 축소**: 상단 툴바를 `48px`로 압축(좌측 중복 아이콘 제거)하고, `노트` 상단 바를 3단(`128px`) → **2단 슬림(`48px + 36px = 84px`)**으로 줄여 본문 캔버스를 극대화한다.
6. **공백 불균형 해소**: `캘린더`·`할 일`·`기념일`·`복무 가져오기`·`카테고리`·`휴지통` 하단에 남던 빈 공백을 **우측 인스펙터(`292~360px`) 분할**(모바일/태블릿은 `Sheet` 폴백)로 균형 있게 채운다.

### 1-3. 확정 기준 시안 & 에셋 기준선
- **최종 UI 시안 (19장)**: 아티팩트 `final/screens/` 기준 `00-app-shell-settings.png`, `01-home.png`, `01-home-dark.png`, `02-school-meals.png`, `03-my-calendar.png`, `03-my-calendar-dark.png`, `04-school-schedule.png`, `05-academic-data.png`, `06-agenda.png`, `07-anniversary.png`, `08-integrations.png`, `09-archive-notes.png`, `10-insights.png`, `11-template-center.png`, `12-tidy-stats.png`, `13-shookshok-stats.png`, `14-nice-import.png`, `15-category-hub.png`, `16-trash.png`.
- **커스텀 macOS 에셋 (4종)**: `app-icon-sequoia-pro.jpg` *(UI 포컬 보조)*, `icon-pack-sequoia-pro.jpg` *(스퀴클 팩 원형)*, `spot-empty-calendar.jpg` *(빈 상태/CalDAV 포컬)*, `spot-import-tray.jpg` *(NEIS 복무 트레이)*.
- **메인 앱 아이콘 단일 원본**: 동시 세션 `0b7da52c-c37e-4050-8f30-7d5eb641dc85`에서 확정·배포한 **`06번 Paper Flip Sheet` (`v0.6.0` · 커밋 `09abdf1`)** + [src/lib/appVersion.ts](../src/lib/appVersion.ts).

---

## Part 2. 공통 UI/UX 마스터 규약 ([design.md](../design.md) v2.1 완전 연동)

### 2-1. Zero-Hardcoding 3계층 토큰 & 정적 검증 게이트
모든 UI 스타일은 아래 3계층 토큰만 참조한다.

| 계층 | 정의 파일 / 범위 | 역할 및 제약 |
|---|---|---|
| **Tier 1 · Primitive** | `src/styles/tokens.css` (`--ct-p-*`) | 중립 스케일(`neutral-0`~`950`), Cobalt(`#0071E3` / `#409CFF`), 건축적 저채도 원색 5종(`cobalt`, `eucalyptus`, `ochre`, `berry`, `violet`) |
| **Tier 2 · Semantic** | `:root` & `.dark` (`--ct-*`) | 표면(`canvas`, `sidebar`, `well`, `elevated`, `subtle`, `hover`, `active-row`), 경계(`hairline`, `strong`), 텍스트(`primary`, `secondary`, `muted`), CTA(`cta-bg`, `cta-fg`), 강조(`accent`, `accent-soft`, `accent-border`), 상태(`success`, `warning`, `danger`), 곡률(`6/10/12/9999px`), 그림자 3종, 다크 상단 광택(`--ct-specular-top`) |
| **Tier 3 · Bridge & Tint** | `src/app/globals.css`, `src/lib/colorTokens.ts` | shadcn(`--background`, `--card`, `--border`), 달력(`--cal-*`), 통계(`--ts-*`), 로딩(`CalentaskLoadingScreen.module.css` `--loader-*`), Recharts 속성을 `--ct-*`에 바인딩. 동적 카테고리는 `getCategoryTintVars(hex)`의 `color-mix(in srgb, ...)`만 사용 |

- **Light / Dark 100% 대칭 기준표**:
  - Canvas `#FFFFFF` ↔ `#141517` · Sidebar `#F4F5F7` ↔ `#1B1C20` · Well `#F8F9FB` ↔ `#1F2126` · Elevated `#FFFFFF` ↔ `#25272D` · Subtle `#EEF0F4` ↔ `#2A2D34`
  - Text Primary `#111318` ↔ `#F2F3F5` · Secondary `#4E5462` ↔ `#B4B9C4` · Muted `#7E8594` ↔ `#7E8594`
  - CTA `#18191C`/`#FFFFFF` ↔ `#F2F3F5`/`#141517` · Accent `#0071E3` ↔ `#409CFF`
  - Category 5종: Cobalt `#3B74D4`↔`#5B92EE` · Eucalyptus `#2E8B6E`↔`#3EB48D` · Ochre `#C97A2B`↔`#DF9242` · Berry `#C94A5A`↔`#E06776` · Violet `#6B63B5`↔`#8D85D6`
- **화이트리스트 파일 (단 2곳)**: ① 사용자 선택 스와치 상수 `src/config/palette.ts` ② 문서 편집기 용지 색 1개 파일(`src/components/archive/boards/DocumentBoard.tsx` 내 용지 프리셋 상수 분리 파일).
- **자동 검증 `scripts/verify-design-tokens.mjs` 검사 규칙 (위반 0건 시 `exit 0`)**:
  1. AI Slop 정규식: `/bg-gradient-to|bg-clip-text|animate-ping|blur-(xl|2xl|3xl)|border-transparent\/|bg-muted0|bg-dot-pattern/` → **0건**
  2. 하드코딩 팔레트 정규식: `/(bg|text|border|ring|from|via|to)-(white|black|slate|gray|zinc|indigo|violet|purple|pink|blue|emerald|teal|orange|amber|rose|red)-[0-9]/` *(화이트리스트 2곳 제외)* → **0건**
  3. 인라인 Hex/Shadow 정규식: `src/components` 내 `/#[0-9a-fA-F]{3,8}/` 및 유채색 `shadow-\[` → **0건** *(SVG/스와치 상수 제외)*
  4. 네이티브 모달/이모지 아이콘: `/window\.(alert|confirm|prompt)\(/` 및 버튼·헤더 내 금지 이모지(`🎉|✨|📋|🔒`) → **0건**
  5. 동적 클래스 조립 금지: `className` 내 `.replace(` 치환 패턴 → **0건**

### 2-2. 4-Zone 다중 서체 & 7단계 정밀 타입 스케일
`~/Desktop/Architecture/fonts/`의 실물 `.woff2` 파일을 `src/app/fonts/`로 복사하고 `src/lib/fonts.ts`에서 `next/font/local`로 로드한다. **기존 `src/lib/documentFonts.ts`의 외부 CDN 동적 스타일시트 주입은 제거**해 오프라인/초기 렌더 일관성과 번들 통일성을 확보한다.

| Zone | CSS 변수 | 로컬 서체 & 실물 파일 (`src/app/fonts/`) | 적용 영역 및 엄수 규칙 |
|---|---|---|---|
| **Zone 1 · Display** | `--font-display` | **Paperlogy** (`Paperlogy-5Medium.woff2`, `6SemiBold.woff2`, `7Bold.woff2`) | 앱 브랜드, 홈 브리핑 H1, 48px 툴바 타이틀, KPI 영웅 수치, 기념일 D-Day, 급식 학교명 |
| **Zone 2 · UI / Data** | `--font-sans` | **Freesentation** (`Freesentation-4Regular.woff2`, `5Medium.woff2`, `6SemiBold.woff2`, `7Bold.woff2`) | 앱 전역 기본 서체: 사이드바, 버튼, 세그먼트, 입력 폼, 달력 셀, 표, 차트, 통계(`≥12px`) |
| **Zone 3 · Editorial** | `--font-editorial` | **Eulyoo1945** (`Regular.woff2`, `SemiBold.woff2`) + **RIDIBatang** (`RIDIBatang.woff2`) | 아카이브 `DocumentBoard` · `JournalBoard` 읽기·저술 캔버스 전용 (**앱 크롬 UI 절대 금지**) |
| **Zone 4 · Mono / Numeric** | `--font-mono` | **SF Mono 스택** (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`) | 단축키 키캡(`⌘K`, `⌘\`), 시각·기간(`09:30 ~ 10:20`), 날짜 코드(`2026-12-03`), 오류/버전 코드 |

- **캘린더 5단계 글자 크기(`src/lib/calendarFontSize.ts`) 보존**: `x-small` ~ `x-large` 5단계 설정을 `Freesentation` 메트릭 + `tabular-nums` 날짜 숫자(`11.5~16px`)로 정교화하되, 모바일 최소 텍스트 가독성을 확보하고 하드코딩 색상을 제거한다.
- **7단계 타입 스케일 & 조판 규칙**:

| 레벨 | 용도 | 크기 / 행간 / 자간 | 웨이트 | `tnum` | 대표 적용 요소 |
|---|---|---|---|---|---|
| **T1 · Display KPI** | 영웅 수치 | `clamp(22px, 2vw, 30px)` / `1.1` / `-0.03em` | `700` | 필수 | `D-23`, `68.5h`, `1,284`, `842` |
| **T2 · Page H1** | 인사 · 노트 제목 | `22~25px` / `1.25` / `-0.025em` | `600~700` | 선택 | `좋은 저녁이에요, 조경훈님`, 문서 H1 |
| **T3 · Toolbar / Card H2** | 툴바 · 카드 제목 | `14.5~15px` / `1.3` / `-0.015em` | `600~700` | — | 48px 툴바 타이틀, 학교명, 템플릿명 |
| **T4 · Item / Body** | 리스트 · 본문 | `13.5~14px` / `1.45` / `-0.005em` | `500~600` | — | 일정명, 할 일명, 식단 메뉴, 노트 표 |
| **T5 · Control / Nav** | 내비 · 버튼 · 탭 | `12.5~13px` / `1.2` / `0` | `500~600` | — | 사이드바 16행, 패널 헤더 40px, CTA |
| **T6 · Meta / Stats Floor** | 메타 · 통계 절대 하한 | **`12px` (하한 잠금)** / `1.35` / `0` | `500~600` | 권장 | **Tidy/슉쇽 통계 전 요소 `≥12px`** |
| **T7 · Eyebrow / Keycap** | 그룹 · 키캡 · 칩 | `10.5~11.5px` / `1.2` / `+0.01em` | `600` | 필수 | 그룹 라벨, `⌘K`, 알레르기 배지 *(통계 제외)* |

### 2-3. 과도한 줄바꿈 절대 방지 규약 (Anti-Wrap & Overflow Contract — 10조)
세련된 macOS 데스크톱 앱과 일반 AI 웹앱을 가르는 핵심 차이는 **어떤 해상도·데이터 길이에서도 UI 크롬과 컨트롤이 2줄로 무너지지 않는 조판 규율**이다.

1. **한국어 어절 보호 (`keep-all`)**: `globals.css`의 `html`에 `word-break: keep-all; overflow-wrap: break-word;`를 적용해 한글 단어가 1글자씩 잘려 내려가는 현상을 전면 금지한다. 긴 URL·해시·파일명 컨테이너에만 `break-all` 예외를 둔다.
2. **단일 행 잠금 (`whitespace-nowrap shrink-0`)**: 사이드바 그룹명·16개 내비 행·D-Day 핀, 48px 툴바 제목·세그먼트(`월|주|목록|학기`)·날짜 스테퍼, 모든 버튼·배지·상태 칩(`D-12`, `중식`, `정상`, `기한 경과`), 키캡(`⌘K`), 시각/수치 열(`09:30 ~ 10:20`, `742 kcal`), 테이블 `<th>`는 **어떤 화면 폭에서도 2줄 금지**.
3. **`min-w-0` + `truncate` + 풀텍스트 툴팁**: Flex/Grid 내부 모든 가변 제목(일정·할 일·노트·학교명·파일명·달력 이벤트 칩)은 부모 `min-w-0` + 자식 `truncate`를 의무화하며, 말줄임(`…`) 가능 항목은 `<Tooltip>`(또는 `title`)으로 원문을 확인 가능하게 한다.
4. **다중 행 상한 (`line-clamp`)**: 카드 설명·최근 노트 요약·연동 타임라인은 최대 `line-clamp-2`까지만 허용한다. 일반 리스트 제목은 `truncate`(1줄), `홈 > 할 일` 긴 과제명만 예외적으로 `line-clamp-2`를 허용하며 3줄 이상 방치를 금지한다. *(노트 문서/인스펙터 본문 제외)*
5. **수축 우선순위 계층**: 행 폭이 줄어들 때 `[체크박스 · 아이콘 · 배지 · 날짜/수치 · 버튼 = shrink-0]`는 절대 고정하고 `[가변 제목 = flex-1 min-w-0 truncate]`만 수축한다.
6. **KPI 대형 수치 꺾임 방어**: 4열 KPI 카드의 숫자+단위(`68.5h`, `412시간`, `5,894`)는 `text-[clamp(22px,2vw,28px)] whitespace-nowrap tabular-nums`로 묶어 단위(`시간`, `건`, `h`)가 다음 줄로 떨어지는 것을 막는다.
7. **좁은 컬럼 자동 전환 / `Sheet` 폴백**: `홈` 3열은 `<1180px` 2열 · `<768px` 1열 스택으로 내리고, `Master-Detail`(`할 일`·`기념일`·`복무 가져오기`·`카테고리`·`휴지통`)은 `<1024px`에서 우측 인스펙터(`340~360px`)를 `@base-ui/react` `Sheet`로 전환해 좁은 영역 내 줄바꿈을 구조적으로 막는다.
8. **툴바 과밀 방지**: `48px` 상단 툴바는 `<1024px`에서 보조 필터(카테고리, OS/채널 등)를 단일 `Popover`/`Select` 트리거로 접어 단일 행 높이를 사수한다.
9. **조판 균형**: 짧은 H1·빈 상태 제목은 `text-wrap: balance`, 2줄 이상 안내문은 `text-wrap: pretty`로 마지막 줄 외톨이 단어를 방지한다.
10. **표기·구분자 통일**: 중점(`·`)과 범위(`~`)는 앞뒤 1칸 공백(`일정 3 · 할 일 4`, `09:30 ~ 10:20`)을 통일해 불필요한 줄바꿈 경계를 제거한다.

| 대상 요소 | ❌ 금지 작성 예 | ✅ 필수 작성 예 |
|---|---|---|
| 리스트 1행 | `flex justify-between` (`min-w-0`·`shrink-0` 없음) | `flex items-center justify-between gap-2.5` + 좌 `flex items-center gap-2 min-w-0 flex-1` + 제목 `truncate` + 우 `shrink-0 whitespace-nowrap` |
| 세그먼트 · 버튼 · 배지 | `<span className="px-2">학교 학사일정</span>` | `<span className="inline-flex items-center shrink-0 whitespace-nowrap px-2.5">학사일정</span>` |
| KPI 수치 카드 | `<div className="text-3xl font-bold">412시간</div>` | `<div className="font-display text-[clamp(22px,2vw,28px)] font-bold whitespace-nowrap tabular-nums">412시간</div>` |

### 2-4. 시선 경쟁 제거 & 불필요 UI/UX 카피 소거 · 치환 사전
1. **시선 경쟁 제거 4규칙**:
   - 뷰포트당 고대비 그래파이트 Primary CTA(`--ct-cta-bg`)는 **최대 1개**만 배치한다(나머지는 헤어라인 `.btn-ghost`).
   - Apple Cobalt(`--ct-accent`) 면적은 전체 픽셀의 **3% 이하**로 제한(오늘, 활성 선택, D-Day 핀).
   - 리스트 1행에는 **최대 3슬롯**(제목 + 카테고리/상태 1 + 시각/D-Day 1)만 두고 배지 3개 이상 병렬을 금지한다.
   - 호버 시 테두리 두께 변경이나 스케일 확대(`hover:scale-105`)를 금지해 주변 요소가 떨리지 않게 한다.
2. **영문 장식 배지 · 과잉 카피 소거 목록**:
   - 영문 장식 완전 삭제: `"TODAY'S COMMAND CENTER"`, `"INSIGHT DASHBOARD ONLINE"`, `"SCHOOL MEAL CENTER"`, `"SCHOOL SCHEDULE CENTER"`, `"SYNC COMMAND CENTER"`, `"YOUR KNOWLEDGE CANVAS"`, `"MANAGE YOUR TASKS"`.
   - 불필요 감성/중복 안내 삭제: `"나만의 특별한 날들을 아름답게 기록하세요"`, `"업로드된 결재 내역을 캘린더에 동기화합니다"`, `"NEIS 동기화 완료"`, `"자동 정리 활성화됨"`, `"대단해요! 🎉"`.
3. **문장 → `키워드 + 수치` 압축 치환표**:

| 현행 문장형 / 장황한 UI 텍스트 | Sequoia Pro 정제 표기 |
|---|---|
| `"오늘은 3개의 일정과 4개의 할 일이 기다리고 있어요."` | **`일정 3 · 할 일 4 · 미분류 2`** |
| `"최근 수정한 노트"` + 부제 + 상단 중복 배지 | 헤더 우측 **`전체 →`**만 유지, 부제 소거 |
| `"기본 포함 · 사용자 정의 8개"` | **`사용자 정의 8`** |
| `"선택된 날짜"` (인스펙터 고정 라벨) | **`12월 1일 (화)`** 직접 표기 |
| `Inbox / Done / Bin` · `To Do / In Progress / Done` | **`할 일 / 완료 / 휴지통`** · **`예정 / 진행 중 / 완료`** |
| `Focus / Next / Later / Done` | **`즉시 집중 / 다음 / 나중에 / 완료`** |
| `SYNCED / PENDING / ERROR / CONFLICT / DETACHED` | **`정상 / 대기 / 오류 / 충돌 / 분리`** |

### 2-5. 패널 배치 · 4px 그리드 · 정밀 정렬 & 반응형 브레이크포인트
- **기본 치수 계약**: 데스크톱 사이드바 `224px`(접힘 `0px` `⌘\`, 노트 집중 시 슬림 `84px`), 내비 행 `29~30px`(모바일 `40px`), 통합 툴바 `48px`, 패널 헤더 `40px`(`px-3.5`), 버튼/세그먼트 `28px`(세그먼트 항목 `24px`), 빠른 입력 바 `44px`, 입력창 `32~34px`, 패널 간격 `14~16px`, 카드 내부 패딩 `12~16px`.
- **정렬 & 광학 보정**:
  - 텍스트 열은 좌측 정렬, 숫자·시각·D-Day·kcal·카운트 열은 고정폭 우측 정렬(`text-right tabular-nums`).
  - `15×15px` 원형 체크박스는 첫 줄 `13px/1.35` 텍스트 중심에 맞춰 `mt-[2px] shrink-0`.
  - 동심원 곡률 공식(`R_out = R_in + padding`): `12px` 패널 내 `6px` 패딩 컨트롤은 `6px`, `10px` 카드 내 서브박스는 `6px`.
  - 컬러 스트립 두께: 좌 `3px`(`급식`, `루틴 템플릿`) / 좌 `2.5px`(`달력 이벤트`, `인스펙터`) / 상 `2.5px`(`기념일`).

| 브레이크포인트 | 사이드바 & 툴바 | 3대 아키타입 레이아웃 동작 |
|---|---|---|
| **`≥1280px` (Desktop Wide)** | `224px` 고정(`⌘\` 접기) + `48px` 풀 툴바 | Bento 3열 / Master-Detail 2열(`우측 인스펙터 292~360px` 상시 노출) |
| **`1024~1279px` (Laptop)** | `224px` 유지 + 툴바 2차 필터 칩 자동 압축 | `홈` `<1180px` 2열(분류 대기+할 일 / 일정+노트); Master-Detail 인스펙터 `320px` 유지 |
| **`768~1023px` (Tablet)** | 사이드바 기본 접힘(`⌘\` 오버레이) + 툴바 핵심 세그먼트만 | Master-Detail 우측 인스펙터가 `@base-ui/react` **`Sheet` 드로어**로 전환 |
| **`<768px` (Mobile)** | 하단 `BottomNavigation`(`h-16` + safe-area, 상단 `2px` `--ct-accent`) + `MobileSidebar`(`280px`, 행 `40px`) | 전 화면 1열 스택, 390px 가로 스크롤 **0건**, 호버 전용 버튼 **0건**(모두 상시 또는 `···` 메뉴) |

### 2-6. macOS Sequoia 심미성 마이크로 디테일 & 인터랙션
1. **다크 스페큘러 상단 에지**: `.dark`의 모든 floating 모달·팝오버·드롭다운·`⌘K`에 `--ct-specular-top`(`inset 0 1px 0 rgba(255,255,255,0.06)`) 적용.
2. **모션 타이밍**: `--ct-ease: cubic-bezier(0.2, 0.8, 0.2, 1)` (`hover 120ms`, `tab/segment 160ms`, `modal/popover 180ms`), `prefers-reduced-motion: reduce` 전면 비활성화.
3. **포커스 링 & 프레스감**: `:focus-visible`에만 `2px solid var(--ct-accent)` + `offset 2px`, 클릭 시 포커스 링 미노출. 버튼 `active:scale-[0.98]` 미세 눌림 피드백.
4. **6px 오버레이 스크롤바**: 트랙 투명, 썸 `6px` `--ct-border-strong`로 스크롤/호버 시에만 노출.
5. **단축키 키캡 툴팁**: 사이드바 토글(`⌘\`), 빠른 검색(`⌘K`), 새 일정(`N`), 오늘(`T`), 새로고침(`R`) 툴팁에 `Zone 4` 키캡 병기.
6. **CLS 0 스켈레톤 · 빈 상태 · 토스트 표준**: 스켈레톤 높이를 실데이터 행/패널과 1:1 일치시키고(`--ct-bg-subtle`), 빈 상태는 `<SpotIllustration />` + `balance` 제목 + 단일 CTA, 알림은 `sonner`(`bottom-center`) 일원화.

### 2-7. 앱 아이콘 계약(`0b7da52c`) · 3-Tier 에셋 · `@base-ui/react` 아키텍처
- **메인 앱 아이콘 단일 원본(`06번 Paper Flip Sheet`, `v0.6.0`, 커밋 `09abdf1`)**:
  - 소스 단일 원본: [src/lib/appVersion.ts](../src/lib/appVersion.ts) (`APP_ICON_URL`, `APP_ICON_LARGE_URL`, `APP_LOGO_WEBP_URL`, `APP_VERSION_LABEL`) + `public/icon-*.png` + `public/assets/icons/macos/app-logo.webp` + `src/app/icon.png`·`apple-icon.png`·`favicon.ico`.
  - **렌더링 필수 규칙**: `object-contain` 사용(**`rounded-xl` 재클리핑 금지**), `<Image unoptimized ... />` 필수(`?v=${APP_VERSION}` 쿼리 대응), 라이트 `drop-shadow-[0_1px_2px_rgba(15,23,42,0.14)]` / 다크 `dark:drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]` 적용.
  - **확정 부착 위치 7곳**: ① 데스크톱 사이드바 브랜드(`CalendarClient.tsx`, `20~22px`) ② 모바일 사이드바(`MobileSidebar.tsx`, `28~32px` + 하단 `{APP_VERSION_LABEL}`) ③ 설정 모달(`SettingsModal.tsx` 상단 `{APP_VERSION_LABEL}` 배지 + 좌측 탭 하단 `26×26px` 브랜드 푸터) ④ 로딩(`CalentaskLoadingScreen.tsx`, `64×64px`) ⑤ 인증 3페이지(`/login`, `/signup`, `/recovery`, `36×36px`) ⑥ 외부 연동/프로필 폴백(`GoogleSyncTab.tsx`, `ProfileTab.tsx`) ⑦ PWA 설치 가이드 모달(`src/components/pwa/*`).
  - **부착 금지 구역**: 48px 통합 툴바 좌측, 사이드바 16개 내비 행, 일반 콘텐츠 카드 헤더.
- **3-Tier 커스텀 에셋**: Tier 1 `<MacIcon />` (`public/assets/icons/macos/*.webp` — 연동 프로바이더, 노트 6종 보드 스위처, 설정 탭 전용, 기존 `app-logo.webp` 덮어쓰기 금지) · Tier 2 `<SpotIllustration />` (`spot-empty-calendar.webp`, `spot-import-tray.webp`) · Tier 3 `<UiIcon />` (`src/components/system/icons.ts` 48종 `1.55px` 모노크롬 매핑).
- **헤드리스 UI (`@base-ui/react ^1.4.1`) & 폴더 정규화**:
  - 기존 9종(`button`, `checkbox`, `dialog`, `input`, `popover`, `sheet`, `tabs`, `tooltip`, `label`, `textarea`, `input-group`, `calendar`, `command`) + 신규 8종(`select`, `dropdown-menu`, `switch`, `alert-dialog`, `accordion`, `toggle-group`, `separator`, `badge`)을 `src/components/ui/`에 구축.
  - 비즈니스 컴포넌트 5종(`MobileSidebar.tsx`, `BottomNavigation.tsx` → `src/components/shell/`; `DateTimePickerPopover.tsx`, `TimeSelect.tsx`, `ShortcutsModal.tsx` → `src/components/shared/`) 분리.
  - 공용 레이아웃 키트 `src/components/system/` 12종: `PageShell`, `ToolbarSlot`, `SurfacePanel`, `SurfaceWell`, `PanelHeader`, `HairlineRow`, `MetricCard`, `EmptyState`, `ConfirmAlertDialog`, `InspectorSplit`, `MacIcon`/`SpotIllustration`, `UiIcon`.
  - **단일 `⌘K` 통합**: 기존 4갈래(`ui/CommandPalette`, `archive/CommandPalette`, `ArchiveCommandPalette`, `SpotlightSearch`)를 폐기하고 `ui/command.tsx` 기반 단일 `<GlobalCommandPalette />`로 통합.

---

## Part 3. 정제된 정보 구조(IA) · 네비게이션 · 단축키 · 권한 계약

### 3-1. 4대 그룹 · 16개 탭 네비게이션 (`src/config/navigation.ts`)
| 그룹 | 정제 인덱스 | `viewMode` | 레이아웃 아키타입 | 접근/표시 조건 |
|---|---|---|---|---|
| **오늘** | `홈` | `home` | B · Bento (`288px:1.35fr:310px`) | 전 사용자 |
| | `캘린더` | `monthly\|weekly\|list\|semester` | A · Full-Bleed (`1fr:292px`) | 전 사용자 |
| | `할 일` | `archive_agenda` | C · Master-Detail (`1.3fr:350px`) | 전 사용자 |
| | `노트` | `archive_notes` | A · Full-Bleed (`2단 84px` + `760px` A4) | 전 사용자 |
| **학교** | `급식` | `school_meals` | C · Bento 2×2 (`max-w-[1080px]`) | 전 사용자 |
| | `학사일정` | `school_schedule` | A · Full-Bleed (`1fr` + `296px` 팝오버) | 전 사용자 |
| | `학사 시트` | `academic_data` | C · Utility (`1.55fr:1fr`) | 전 사용자 |
| | `복무 가져오기` | `nice_import` | C · Master-Detail (`1.25fr:360px`) | 전 사용자 |
| **기록 · 분석** | `인사이트` | `insights` | B · Bento Analytics (`4 KPI` + `3차트` + `2요약`) | 전 사용자 |
| | `루틴 템플릿` | `template_center` | B · Bento (`점유율 바` + `2×2` + `빠른 등록`) | 전 사용자 |
| | `기념일` | `anniversary` | C · Master-Detail (`1.35fr:340px`) | 전 사용자 |
| | `카테고리` | `tags` | B · Bento-Detail (`1.35fr:350px`) | 전 사용자 |
| **연동 · 운영** | `외부 연동` | `integrations` | C · Sync Split (`1.35fr:1fr`) | 전 사용자 |
| | `Tidy 통계` | `tidy_stats` | B · Analytics (`1.75fr:1fr`, **12px+ 불변**) | `canViewTidyStats === true` |
| | `슉쇽 통계` | `shookshok_stats` | B · Analytics (`1.6fr:1fr`, **12px+ 불변**) | `canViewTidyStats === true` |
| | `휴지통` | `trash` | C · Master-Detail (`1.35fr:340px`) | 전 사용자 |

### 3-2. 기해결·필수 보존 라우팅 · 권한 · 단축키 계약
- **기해결·필수 보존 라우팅**: `useCalendarStore.ts`의 `normalizeViewMode`(`google_sync` → `integrations`, `link_lounge` → `home`) 및 `CalendarClient.tsx`의 `IntegrationQuerySync`(`/?panel=integrations`, OAuth `result=google_linked`·`google_linked_mirror_check`·`tab=profile` 복귀)를 어떤 리팩터에서도 100% 유지한다.
- **통계 접근·데이터 불변 계약 (`docs/Tidy-Task-통계.md`, `docs/Shookshok-통계.md`)**: `rudgnswh12` + `TIDY_STATS_ALLOWED_USER_IDS` 이중 검증, KST 기준, `production`, 내부/테스트 계정 제외, 미관측 `null`→`—` 단절, `window_used` 비혼합, 활동 분 표현 준수, **전 텍스트 `12px` 이상**.
- **전역 단축키 매트릭스**: `⌘K`/`Ctrl+K`(통합 팔레트), `⌘\`/`Ctrl+\`(사이드바 접기/펼치기), `N`(현재 탭 맥락 새 항목), `T`(오늘 날짜 이동), `[`/`]`(이전/다음 기간), `ESC`(상단 오버레이 닫기). 입력 필드 포커스 시 단일 문자 단축키 자동 억제.
- **모바일 보호 규칙**: `useSwipeable` 좌우 탭 전환 시 급식 카드·캘린더·노트 보드 등 상호작용 영역에 `.no-swipe` 클래스 유지.

---

## Part 4. 전 17개 화면(`00`~`16`) 픽셀 단위 상세 명세

### 4-00. 공용 앱 셸 · 설정 · 통합 ⌘K · 인증 · 로딩 (`00-app-shell-settings.png`)
- **매핑 `src/` 파일**: `CalendarClient.tsx`, `CalendarHeader.tsx`, `shell/MobileSidebar.tsx`, `shell/BottomNavigation.tsx`, `ui/command.tsx`, `SettingsModal.tsx`, `ProfileTab.tsx`, `CalendarSettingsTab.tsx`, `DisplayTab.tsx`, `ProfileDropdown.tsx`, `ClearAllDataDialog.tsx`, `UpcomingAnniversaryWidget.tsx`, `CalentaskLoadingScreen.tsx` + `.module.css`, `app/login|signup|recovery/page.tsx`, `components/pwa/*`.
- **시안 픽셀·컬럼 규격**:
  - 사이드바 `224px`(`px-2 py-2.5`) = 상단 `48px` 브랜드(06번 앱 아이콘 `20~22px` `object-contain` + `Paperlogy 14px Calentask` + `⌘\` 모노 힌트) + 4그룹 16행(`h-[30px] px-[9px] gap-2 text-[13px]`) + 푸터(`D-12` 슬림 핀 1행 + `1px` 구분선 + `설정` / 사용자명).
  - 통합 상단 툴바 `48px`: 좌측 뷰 타이틀(`Paperlogy 14.5px`), 중앙 뷰 전용 세그먼트/스테퍼(`h-7`), 우측 검색 칩(`w-[160px] h-7`) + 새로고침(`28×28px`) + 아바타(`24×24px`).
  - 설정 모달 `620×492px`(`md:max-w-[720px]`), 상단 `44px` 타이틀+`v0.6.0` 배지+단일 닫기 X, 좌측 `172px` 탭(`프로필 · 보안` / `캘린더 표시` / `화면 · 서체`) + 하단 `26×26px` 06번 앱 아이콘 푸터, `<768px` 상단 수평 스크롤 탭 전환.
  - 단일 `⌘K` 팔레트 `w-[320px~520px]`: 상단 `40px` 입력 + `ESC` 키캡, 그룹별 결과 `px-2 py-1.5` 단일 행 + 우측 `↵`.
- **타이포·정렬·줄바꿈 방지**: 모든 사이드바 행·툴바 버튼·세그먼트 `whitespace-nowrap shrink-0`, 사용자 이름·D-Day 제목 `min-w-0 truncate`, ⌘K 검색 결과 1줄 제목 + 1줄 메타.
- **시선 위계·카피 소거**: 탭별 무지개 헤더(`CalendarHeader` 컬러 변신) 전면 폐기, 상단 좌측 중복 아이콘 제거.
- **심미성 & 에셋**: 06번 앱 아이콘(`unoptimized`, 다크/라이트 섀도우) + 다크 모달 상단 `--ct-specular-top`, `DisplayTab` 테마 프리뷰 카드(시스템/라이트/다크 3열 SVG/순수 CSS 대각 분할).
- **보존 & 결함 수정**: Realtime 동기화·PWA 설치·세션 관리·PIN 잠금 보존. 수정: `DEF-01` 이중 X, `DEF-02` 시스템 테마 복구 + 서체/달력 크기 컨트롤 통합, `DEF-03` `innerHTML` 제거, `DEF-13` 로딩 라디얼 제거 + PWA 모달 `APP_ICON_URL` 연동.

### 4-01. 홈 (`01-home.png`, `01-home-dark.png`)
- **매핑 `src/` 파일**: `home/HomeDashboard.tsx`, `PendingClassification.tsx`, `QuickActions.tsx`, `ScheduleTimeline.tsx`, `SmartAgenda.tsx`, `RecentNotes.tsx`.
- **시안 픽셀·컬럼 규격**: Bento(`max-w-[1360px]`, `px-6 py-5`, `gap-4`).
  - 브리핑 헤더: 날짜(`11.5px`) + `Paperlogy 23px` 인사 + `tnum 12.5px` 스캔 지표(`일정 3 · 할 일 4 · 미분류 2`) / 우측 `+ 새 일정`(`.btn-cta` 유일) · `+ 할 일` · `+ 노트`.
  - 중앙 3열(`288px : 1.35fr : 310px`, `<1180px` 2열, `<768px` 1열): ① 좌 **분류 대기**(`Surface well`, 카드 내 select+배정 버튼) ② 중 **오늘 일정**(종일 칩 + `1.5px` 타임라인 선/점 + 진행 중 항목 `--ct-accent-soft` 강조) ③ 우 **할 일**(헤어라인 4행 + 하단 인라인 추가 바).
  - 하단 **최근 노트**: 단일 `.panel` 내 3열 수직 헤어라인 분할(각 1행 제목 + 1줄 요약 + 1줄 메타).
- **타이포·정렬·줄바꿈 방지**: 브리핑 지표 `whitespace-nowrap`, 타임라인 시간 `mono tnum whitespace-nowrap shrink-0`, 할 일 제목만 예외적 `line-clamp-2`, 최근 노트 `truncate`.
- **보존 & 결함 수정**: 6시간대 인사말(`localStorage`), 기간 드롭다운, 인라인 추가, 최근 3건 노트. 수정: `PendingClassification` 다크 토큰+raw SVG 교체, 호버 전용 `···` 상시화(`DEF-14`), `SmartAgenda` `confirm()` 제거(`DEF-12`).

### 4-02. 급식 (`02-school-meals.png`)
- **매핑 `src/` 파일**: `school-meals/SchoolMealsClient.tsx`, `SchoolMealCard.tsx`, `AddSchoolPlaceholderCard.tsx`, `SchoolSearchCard.tsx`, `SortableItem.tsx`, `colorUtils.ts`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 중앙 날짜 스테퍼(`‹ 2026년 12월 1일 (화) › 오늘`), 본문 `max-w-[1080px]` 2×2 카드 그리드(`<768px` 1열). 카드 좌측 `3px` 학교 컬러 스트립, 헤더(`⋮⋮` + `Paperlogy 15px` 학교명 + 교육청 + `홈페이지 ↗` + 상시 `⚙`), 조/중/석식 배지 + `tnum` kcal, 2열 식단 메뉴, 알레르기 배지(`h-auto` flex-wrap `whitespace-nowrap` 칩), 하단 접기/펼치기 바, 4번 점선 빈 슬롯 추가 카드.
- **타이포·정렬·줄바꿈 방지**: 학교명 `truncate min-w-0`, 알레르기 번호+명칭 `whitespace-nowrap`, 날짜 `tnum whitespace-nowrap`.
- **보존 & 결함 수정**: 최대 4개 학교, `@dnd-kit` 정렬·저장, NEIS 검색, `.no-swipe`. 수정: 중복 H1·`mt-16`·`SchoolSearchCard` `blur-3xl` 제거, 상시 `⚙`.

### 4-03. 캘린더 (`03-my-calendar.png`, `03-my-calendar-dark.png`)
- **매핑 `src/` 파일**: `calendar/MonthlyView.tsx`, `WeeklyView.tsx`, `WeeklyViewWithDnd.tsx`, `ListView.tsx`, `SemesterView.tsx`, `LegacyCalendarViews.tsx`, `AddEventDialog.tsx`, `EventDetailPopover.tsx`, `DaySummarySheet.tsx`, `DeleteConfirmDialog.tsx`, `EditCategoryDialog.tsx`, `CategoryPresetMenu.tsx`, `GlobalCategoryFilter.tsx`, `MobileCategoryBar.tsx`, `RecurringMoveScopeDialog.tsx`, `DatePickerPopover.tsx`, `lib/calendarFontSize.ts`.
- **시안 픽셀·컬럼 규격**: Full-Bleed `1fr : 292px`(`<1024px` 1열 + 클릭 시 `DaySummarySheet` 드로어). 48px 툴바 내 카테고리 세그먼트(`전체|교무|연수|개인` → `<1024px` `Select`/`Popover`) + 날짜 스테퍼 + 뷰 세그먼트(`월|주|목록|학기`) + `+ 새 일정`. 7열 월간 그리드(`today` `20×20px` `--ct-accent` 원형) + 좌 `2.5px` 컬러 칩(`color-mix 11%`). 우측 `292px` 날짜 인스펙터(선택 날짜 일정 상세 + `Google`/`Naver CalDAV` 연동 배지 + 하단 `공휴일 · 절기` / `필터 프리셋`).
- **타이포·정렬·줄바꿈 방지**: 이벤트 칩 `h-[19px] truncate whitespace-nowrap`, 인스펙터 시간 `mono tnum`, `🔒` 이모지 대신 `<UiIcon name="lock" />`.
- **보존 & 결함 수정**: 4뷰 전환, 5단계 폰트, 공휴일/국경일/기념일/24절기, 멀티카테고리, D&D+반복범위. 수정: `DEF-04` `AddEventDialog` `#f8f9fc` 다크 파괴 복구, `WeeklyView` 네온 glow 제거, 필터·카테고리 `window.confirm()` `DEF-12` 5곳 교체.

### 4-04. 학사일정 (`04-school-schedule.png`)
- **매핑 `src/` 파일**: `school-schedule/SchoolScheduleClient.tsx`, `AcademicMonthlyView.tsx`, `AcademicEventDetailPopover.tsx`.
- **시안 픽셀·컬럼 규격**: `03 캘린더`와 100% 동일 그리드 토큰 + 48px 툴바 중앙 스테퍼 & `월|주|학기` + 우측 `학사 시트 →`. 오버레이 상세 팝오버 `w-[296px]`(`40px` 헤더 + 기간/대상/비고 행 + 우측 하단 `.btn-cta` `캘린더에 추가`).
- **타이포·정렬·줄바꿈 방지**: `+N 더보기` 칩 `whitespace-nowrap`, 팝오버 키 열 고정폭 `w-[44px] shrink-0`.
- **보존 & 결함 수정**: 앞뒤 달 프리로드, 공휴일/폰트/시작요일 설정 공유. 수정: `DEF-05` `AcademicMonthlyView` **`+N 더보기` 클릭 시 `DaySummarySheet`형 날짜 전체 일정 시트 오픈 구현**, `DEF-06` `AcademicEventDetailPopover:99` `Coming Soon` 비활성 해제 및 실제 내 캘린더 추가 연결, `주/학기` 뷰 일관화.

### 4-05. 학사 시트 (`05-academic-data.png`)
- **매핑 `src/` 파일**: `school-schedule/AcademicDataClient.tsx`, `AcademicSourceCard.tsx`, `AcademicEventTable.tsx`, `ExclusionRulesPanel.tsx`, `SheetImportDialog.tsx`.
- **시안 픽셀·컬럼 규격**: Utility(`max-w-[1160px]`). 48px 툴바 세그먼트(`시트 소스 (2) | 일정 데이터 (48) | 제외 규칙 (5)`). 본문 3단: ① `SurfaceWell` 1줄 URL 등록 바(`URL 입력 + 학년도 Select + 시트 별칭 + 분석 CTA`) ② 2열 소스 카드(파서 배지 + 3열 `well` 메트릭 `반영/카테고리/동기화` + `원본 ↗ / 재동기화 / 해제`) ③ `1.55fr : 1fr` 하단 테이블(고정폭 `w-[82px] mono tnum` 날짜 + 제목 `truncate` + 소스명) & 제외 키워드 칩 패널.
- **보존 & 결함 수정**: 규칙/Gemini 파서 미리보기(`SheetImportDialog`), 별칭 수정, 300ms 검색·일괄삭제, 제외 키워드 CRUD. 수정: 3색 충돌 정리, `confirm()`→`ConfirmAlertDialog`(`DEF-12`).

### 4-06. 할 일 (`06-agenda.png`)
- **매핑 `src/` 파일**: `archive/ArchiveAgendaView.tsx`, `agenda/AgendaKanbanView.tsx`, `agenda/AgendaMatrixView.tsx`, `AddAgendaTaskDialog.tsx`, `EditAgendaTaskDialog.tsx`, `AgendaTaskContextMenu.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 뷰 세그먼트(`리스트 | 칸반 | 매트릭스`) + 상태 세그먼트(`할 일 N | 완료 N | 휴지통`). 상단 `44px` NLP 빠른 입력 바(인라인 파싱 날짜 배지 + `+ 상세` + `추가` CTA). 본문 `1.3fr : 350px`(`칸반`은 4열 보드, `매트릭스`는 2×2 4분면, `<1024px` 인스펙터 `Sheet`): 좌측 헤어라인 리스트(원형 체크 + 제목 `truncate` + 중요 `★` + 서브태스크 `2/3` + 카테고리 + 우측 정렬 `w-10` D-Day), 우측 `350px` 상세 인스펙터(제목 + 2열 메타 `well` + 하위 작업 체크 + 메모 + 하단 `삭제`/`저장`).
- **타이포·정렬·줄바꿈 방지**: 한/영 상태·사분면 라벨 100% 한국어 통일(`예정/진행 중/완료`, `즉시 집중/다음/나중에/완료`), 우측 D-Day 열 `whitespace-nowrap tabular-nums`.
- **보존 & 결함 수정**: `parseNLPDate`, 3뷰/3상태, `@dnd-kit` 칸반, 캘린더 등록. 수정: `DEF-07` `ArchiveAgendaView:546` 동적 `replace()` 클래스 버그 & raw `<svg>` 제거.

### 4-07. 기념일 (`07-anniversary.png`)
- **매핑 `src/` 파일**: `anniversary/AnniversarySettingsView.tsx`, `AnniversaryTimeline.tsx`, `DynamicAnniversaryForm.tsx`, `AnniversarySummaryModal.tsx`, `AnniversaryConfetti.tsx`, `UpcomingAnniversaryWidget.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 세그먼트(`그리드 | 타임라인`) + `+ 새 기념일`. 본문 `1.35fr : 340px`(`<1024px` 1열+`Sheet`): 좌측 2열 카드(상단 `2.5px` 컬러 스트립 + 유형/수정·삭제 + `Paperlogy 30px D-Day` + 제목 + `tnum` 기준일/옵션 푸터), 우측 `340px` 편집 인스펙터(프리셋 5종 칩 + 제목/날짜 음력 토글 + 사이드바 핀/캘린더 오버레이 `Switch` + `취소`/`저장`).
- **보존 & 결함 수정**: 5프리셋+`CUSTOM` 2단계, 음력 변환, 주말 보정, 100일/주년, 사이드바 핀·콘페티. 수정: 다크 그라디언트 5종·3중 블롭 제거, `DEF-11` **삭제 `ConfirmAlertDialog` 추가**, 타임라인 raw enum/`'매년 반복'` 오표기/`locale: ko` 누락 수정.

### 4-08. 외부 연동 (`08-integrations.png`)
- **매핑 `src/` 파일**: `calendar/GoogleSyncTab.tsx`, `SyncHistoryTab.tsx`, `AdvancedSyncSettingsModal.tsx`, `SyncProgressModal.tsx`, `WidgetGuideModal.tsx`. *(※ `src/lib/caldav/*`, `src/lib/sync/*`, `src/app/actions/syncIntegrations.ts` 로직 불변)*
- **시안 픽셀·컬럼 규격**: 48px 툴바 세그먼트(`연결 · 이력 | 그룹 라우팅 | 위젯 가이드`) + `↻ 즉시 동기화` CTA. 상단 2열 프로바이더 카드(`Google Calendar` + `Naver Calendar CalDAV v2`: 좌측 `40×40px` 스퀴클 에셋 `APP_ICON_URL`/`spot-empty-calendar`, 상태 `● 양방향 활성`/`대기`, 계정·설명 + `고급 설정` 버튼). 하단 `1.35fr : 1fr` 동기화 트리(`전체|Google|Naver` 필터 + 상태 `정상/대기/오류/충돌/분리` 배지) & 라이브 타임라인(모노 시각 + `truncate` 1줄 + 구분).
- **보존 & 결함 수정**: OAuth 연결/해제, 3경로 초기 설정, Naver CalDAV v2 설정, 4탭 고급 설정(`@dnd-kit` 라우팅·프라이버시·원격삭제·중복정리), `SyncProgressModal`/`SyncStatusPill`. 수정: 4개 파일 다크모드·하드코딩 제거, 영문 상태 배지 한국어 통일, `normalizeViewMode`·`IntegrationQuerySync` 회귀 방지.

### 4-09. 노트 (`09-archive-notes.png`)
- **매핑 `src/` 파일**: `archive/ArchiveNotesView.tsx`, `ArchiveSidebar.tsx`, `AddNoteDialog.tsx`, `PinPadOverlay.tsx`, `SlashGuideModal.tsx`, `boards/DocumentBoard.tsx`, `CanvasBoard.tsx`, `MasonryBoard.tsx`, `SpreadsheetBoard.tsx`, `MediaBoard.tsx`, `JournalBoard.tsx`, `GraphBoard.tsx`, `CalendarBoard.tsx`, `boards/extensions/*`, `lib/documentFonts.ts`.
- **시안 픽셀·컬럼 규격**: Full-Bleed `p-0`. ① **2단 슬림 상단 바(`48px` + `36px` = `84px`)**: `48px` 툴바 안으로 문서 탭(`Reorder`) 통합 + `시냅스`/`+ 새 노트`, 그 아래 `36px` 보드 스위처(`문서|화이트보드|갤러리|시트|미디어|저널`) & 통합 포맷바(`Eulyoo1945 ▾`, `16px ▾`, 서식 버튼, 글자수 `tnum`, `DOCX`, `집중 모드`). ② **캔버스**: `Well` 바탕 위에 `max-w-[760px]` 순백 A4 페이퍼(`p-[34px_48px]`) + `Zone 3 (Eulyoo1945/RIDIBatang)` 본문. 집중 모드 시 사이드바 `84px` 슬림 또는 `0px` 숨김(`⌘\`).
- **타이포·정렬·줄바꿈 방지**: 상단 문서 탭·보드 스위처·포맷바 모두 `whitespace-nowrap shrink-0` + 가로 넘침 시 `overflow-x-auto no-scrollbar`로 2단 줄바꿈 절대 차단.
- **보존 & 결함 수정**: 8종 보드, 4자리 PIN 잠금, DOCX 내보내기, `/` 메뉴, `Reorder`. 수정: `PinPadOverlay` 3중 블러 제거(`DEF-13`), `CalendarBoard`/`JournalBoard` 다크모드 복구, `CanvasBoard:368`·`DocumentBoard:574,853` `window.prompt()` 다이얼로그 교체(`DEF-12`), `documentFonts.ts` 외부 CDN 제거, 단일 `⌘K` 통합.

### 4-10. 인사이트 (`10-insights.png`)
- **매핑 `src/` 파일**: `app/insights/InsightsClient.tsx`, `insights/OverviewTab.tsx`, `TimeAnalysisTab.tsx`, `ExecutionTab.tsx`, `WeeklySummaryCard.tsx`, `ActivityBreakdownGrid.tsx`, `ActivityHeatmap.tsx`, `ActivityPunchCard.tsx`, `AnnualGoalWidget.tsx`, `DDayWidget.tsx`, `DashboardFilterBar.tsx`, `SharedPeriodDropdown.tsx`, `SmartInsightComment.tsx`, `SubjectDetailSheet.tsx`, `QuickAddCarousel.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 세그먼트(`개요|시간 분석|실행력`) + 월/카테고리 드롭다운. 3단 Bento: ① 4 KPI(`Paperlogy clamp(22px,2vw,28px) whitespace-nowrap tnum`) ② `1.35fr : 1fr : 1fr` 차트(주간 투입 바 + 카테고리 도넛 + 5축 균형 레이더) ③ `1.5fr : 1fr` 하단(140일 잔디 히트맵 `color-mix` 5단계 + 활동 인사이트·연간 목표 프로그레스).
- **보존 & 결함 수정**: 3탭 차트, `SubjectDetailSheet`, `QuickAddCarousel`. 수정: `DEF-08` `WeeklySummaryCard:26` `data.value` → `data.hours` 오타 수정, `/insights` 폭·영문 더미 제거, Recharts 축/툴팁/래퍼 다크모드 `--ct-*` 토큰화.

### 4-11. 루틴 템플릿 (`11-template-center.png`)
- **매핑 `src/` 파일**: `insights/TemplateCenterTab.tsx`, `TemplateSparkline.tsx`, `TemplateAnalyticsSheet.tsx`, `TemplateActivityLinker.tsx`, `TemplateFormDialog.tsx`, `TemplateManagementSheet.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 기간 드롭다운 + `+ 새 템플릿` CTA. 3단 Bento: ① 상단 100% 점유율 랭킹 바(`총 54.0h · Top 3 비중 89%`) ② 2×2 템플릿 카드(좌 `3px` 스트립 + 제목 `truncate` + 단위 배지 `45분 / 1차시` `whitespace-nowrap` + `Paperlogy 26px` 누적 시간 + SVG 스파크라인 + `연결 일정 14건 / 편집 · 연결 관리`) ③ 하단 `well` 빠른 등록 바.
- **보존 & 결함 수정**: 스파크라인, 4종 차트+미니달력 시트, 연결 모달, 생성 폼. 수정: `DEF-09` **`TemplateCenterTab:391` 커스텀 차시 prop 누락 수정**, `TemplateManagementSheet:36`·`TemplateFormDialog:168,331`·`TemplateCenterTab:64` `window.confirm()` 4건 `ConfirmAlertDialog` 교체(`DEF-12`), `QuickAddCarousel` `#374151` 다크 수정.

### 4-12. Tidy 통계 (`12-tidy-stats.png`)
- **매핑 `src/` 파일**: `tidy-stats/TidyStatsDashboard.tsx`, `TidyStatsDashboard.module.css`, `TidyStatsMotion.module.css`, `AnimatedNumber.tsx`, `RefreshControls.tsx`, `StatsSkeleton.tsx`, `app/tidy-stats/page.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 기간(`오늘|7일|30일|90일`) + 버전(`5.6.3+ ▾`) + `자동 갱신` + `CSV`. ① 4 KPI(`Paperlogy 28px`, 12px+? 설명 트리거) ② `1.75fr : 1fr` 일별 추이(미관측 구간 단절 유지·`미관측 (—)` 라벨) & 도구 순위(5.6.3+) ③ 2열 하단(`버전별 활동 비중` + `수집 점검`).
- **타이포·계약 절대 불변**: **`docs/Tidy-Task-통계.md` 계약 — 모든 텍스트 `≥12px` 엄수**, KST, `production`, 미관측 `null`→`—`, `window_used` 비혼합, `rudgnswh12`+허용ID 이중 검증. CSS `--ts-*` 변수를 `--ct-*`에 브리지한다.

### 4-13. 슉쇽 통계 (`13-shookshok-stats.png`)
- **매핑 `src/` 파일**: `shookshok-stats/ShookshokStatsDashboard.tsx`, `app/shookshok-stats/page.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 5중 필터(기간 + `버전|채널|OS|production` 드롭다운, `<1024px` 2행 또는 필터 팝오버 폴백) + `CSV`. ① 4 KPI(`일평균 DAU` / `활성 설치·일 (연인원)` 구분 유지) ② `1.6fr : 1fr` 일별 DAU 막대 & 12대 도구 순위 ③ 하단 4열 `채널 × OS 분포` 카드.
- **타이포·계약 절대 불변**: **`docs/Shookshok-통계.md` 계약 — 전 텍스트 `≥12px` 엄수**, KST 회전 ID, 비식별 프록시 안내, 공용 `--ts-*`/`--ct-*` 패널 추출.

### 4-14. 복무 가져오기 (`14-nice-import.png`)
- **매핑 `src/` 파일**: `calendar/NiceImportView.tsx`.
- **시안 픽셀·컬럼 규격**: 상단 점선 드롭존(`spot-import-tray` `58×58px` `rounded-[10px]` + 안내 + `파일 선택` CTA). 하단 `1.25fr : 360px`(`<1024px` 1열+`Sheet`): 좌측 업로드 이력(구분 배지 + 파일명 `truncate` + `+14건 (중복 2 제외)` + `mono` 일시 + **상시 `삭제`** 버튼), 우측 `360px` 반영 일정 미리보기.
- **보존 & 결함 수정**: `.xlsx`/`.xls`/`.csv` 파싱·중복 제외, 3지선다 삭제 다이얼로그. 수정: 하드코딩 31회 제거, `sonner` 토스트 통일, 호버 전용 삭제 상시화(`DEF-14`).

### 4-15. 카테고리 (`15-category-hub.png`)
- **매핑 `src/` 파일**: `data-center/TagsView.tsx`, `components/CategoryDetailPanel.tsx`, `components/SmartInsightWidget.tsx`.
- **시안 픽셀·컬럼 규격**: 상단 3 KPI(실제 데이터: `전체 카테고리` / `최다 활동` / **`이번 달 활성 카테고리`**). 좌측: `44px` 인라인 추가 바(입력 + 5~10색 팔레트 스와치 + `+ 추가` CTA) + 점유율 프로그레스 리스트(색 점 + 이름 `truncate` + 게이지 + `38건 · 34%` `tnum` + 상시 `수정 · 삭제`). 우측 `350px`: 선택 카테고리 연결 일정·할 일 타임라인 인스펙터(`<1024px` `Sheet`).
- **보존 & 결함 수정**: 카테고리 CRUD·점유율·타임라인. 수정: `DEF-10` `SmartInsightWidget:29` 3번 더미 카드 실제 집계 교체, 3색 그라디언트 카드·블러 오브 제거.

### 4-16. 휴지통 (`16-trash.png`)
- **매핑 `src/` 파일**: `data-center/TrashView.tsx`.
- **시안 픽셀·컬럼 규격**: 48px 툴바 분류 세그먼트(`전체|캘린더|할 일|노트|기념일`) + 우측 `비우기`(`.btn-ghost` danger). 상단 1줄 `well`(`30일 보관 후 자동 영구 삭제`). 하단 `1.35fr : 340px`: 좌측 헤어라인 리스트(유형 배지 + 제목 `truncate` + 만료 D-Day `tnum` + 상시 `복구`/`삭제`), 우측 `340px` 선택 항목 원본 일시·만료 상세 인스펙터 + 하단 `영구 삭제` / `원래 위치로 복구` CTA.
- **보존 & 결함 수정**: 30일 자동 만료·휴지통 비우기·유형 필터 보존. 수정: 하드코딩 33회 제거, 숨김 복원/삭제 버튼 상시화(`DEF-14`).

---

## Part 5. 효율적 우선순위 기반 Phase 실행 계획 (`Phase 0` ~ `Phase 6`)

우선순위 산정 기준: **① 하위 의존성 차단 해소** (토큰·폰트·헤드리스 UI) → **② 일간 체류 빈도 & 시각 품질 80%** (앱 셸·홈·캘린더·할 일) → **③ 도메인 업무 연결성** (학교 4탭 → 노트/외부연동 → 분석·통계·유틸리티) → **④ 동시 세션 작업물(`0b7da52c` 아이콘, CalDAV v2) 무충돌 격리**.

| Phase | 우선순위 | 핵심 범위 | 선행 조건 | 병행 경계 · 보호 대상 | 완료 게이트 |
|---|---|---|---|---|---|
| **Phase 0** | **P0** (기반 자산 · 토큰 · 가드) | 폰트 복사/`fonts.ts`/`layout.tsx`, 포컬/스팟 에셋, `tokens.css`/`globals.css`(+`keep-all`·6px 스크롤바·스페큘러), `colorTokens.ts`/`navigation.ts`/`palette.ts`, `verify-design-tokens.mjs` | 없음 | `app-logo.webp`, `public/icon-*.png`, `appVersion.ts` 보존(덮어쓰기 금지) | `tsc` + `verify-design-tokens` |
| **Phase 1** | **P0** (헤드리스 UI · 공용 키트 · `⌘K`) | `@base-ui/react` 8종 추가(총 17종), `components/system/*` 12종, `ui/`→`shell/`·`shared/` 5파일 분리, 단일 `<GlobalCommandPalette />` | Phase 0 | 기존 shadcn 9종 export 호환 유지 | `tsc` + 타깃 ESLint |
| **Phase 2** | **P0** (앱 셸 · 설정 · 인증 · 로딩) | `CalendarClient`(`224px`·`D-12` 핀)·`CalendarHeader`(`48px`), `MobileSidebar`/`BottomNavigation`, `SettingsModal`/`DisplayTab`/`ProfileTab`/`CalendarSettingsTab`, `/login·/signup·/recovery`, 로딩 `--ct-*` 브리지, PWA 모달 | Phase 1 | `06번 아이콘` `unoptimized`·섀도우 계약 준수, `IntegrationQuerySync`·`normalizeViewMode` 보존 | `tsc` + 타깃 ESLint + `DEF-01~03,13` 확인 |
| **Phase 3** | **P1** (핵심 일간 워크스페이스) | `01 홈`, `03 캘린더`(월/주/목록/학기 + 인스펙터 + 모달·필터 6종 + `calendarFontSize.ts`), `06 할 일`(마스터-인스펙터 + 칸반/매트릭스) | Phase 2 | `lib/calendarMonth.ts`·`expandActivities.ts` 로직 불변 | `test:calendar` + `tsc` + 타깃 ESLint + `DEF-04,07,12,14` 확인 |
| **Phase 4** | **P1** (학교 업무 도메인) | `02 급식`, `04 학사일정`(`+N` 시트 + 캘린더 추가), `05 학사 시트`, `14 복무 가져오기`(`spot-import-tray`) | Phase 2 | NEIS·XLSX 파서 및 `.no-swipe` 보존 | `tsc` + 타깃 ESLint + `DEF-05,06,12,14` 확인 |
| **Phase 5** | **P2** (지식 저술 · 외부 연동) | `09 노트`(2단 `84px` 바 + `Eulyoo1945` + 8종 보드 + `PinPadOverlay`), `08 외부 연동`(Google+Naver CalDAV v2 UI 레이어 + 4모달) | Phase 2 | `src/lib/caldav/*`, `src/lib/sync/*`, `syncIntegrations.ts` 로직 무수정 | `tsc` + `sync-*` 단위 테스트 + 타깃 ESLint + `DEF-12,13` 확인 |
| **Phase 6** | **P2/P3** (분석 · 통계 · 유틸 · QA) | `10 인사이트`, `11 루틴 템플릿`, `07 기념일`, `15 카테고리`, `12 Tidy 통계`, `13 슉쇽 통계`, `16 휴지통` + **전수 QA(정적·테스트·빌드·`aside-qa`·DOM Anti-Wrap)** | Phase 3~5 | Tidy/슉쇽 `≥12px`·KST·`production`·`null→—`·이중 인증 계약 불변 | 5대 검증 게이트 전체 통과 |

- **Phase별 상세 완료 검증 명령어**:
  - Phase 0~5 각 종료: `node scripts/verify-design-tokens.mjs && npx tsc --noEmit && npx eslint <해당 Phase 변경 파일>`
  - Phase 3 추가: `npm run test:calendar`
  - Phase 5 추가: `npx tsx --test tests/caldav-client.test.ts tests/caldav-ics.test.ts tests/sync-*.test.ts tests/note-resource-loading.test.ts`
  - Phase 6 최종 게이트: `node scripts/verify-design-tokens.mjs && npx tsc --noEmit && npx eslint <리뉴얼 전 변경 파일> && npx tsx --test tests/calendar-month.test.ts tests/tidy-stats.test.ts tests/shookshok-stats.test.ts && npm run build` + `aside-qa` (`1440px`/`390px` × Light/Dark) + Playwright DOM Anti-Wrap 검사.

---

## Part 6. 확인된 결함 수정 대장 (`DEF-01`~`DEF-14`) · 동시 세션 경계 · 최종 수용 기준 (DoD)

### 6-1. 실제 코드베이스 확인 결함 대장
| ID | 대상 파일 (라인) | 결함 내용 | 해결 방법 & 담당 Phase |
|---|---|---|---|
| **DEF-01** | `SettingsModal.tsx:45` | `DialogContent` 기본 닫기 X와 `DialogHeader` 수동 `<X />` 버튼이 이중 노출 | 수동 `<X />` 제거 후 `@base-ui/react` 단일 닫기 버튼 통일 (**Phase 2**) |
| **DEF-02** | `DisplayTab.tsx:24-60` | `ThemeProvider`는 `defaultTheme="system"`이나 UI에 라이트/다크 2버튼만 있어 시스템 테마 복귀 불가 | 시스템·라이트·다크 3카드 + 4-Zone 서체·달력 크기 통합 (**Phase 2**) |
| **DEF-03** | `ProfileTab.tsx` | DOM `btn.innerHTML` 직접 변조 안티패턴 | React 상태 기반 버튼 UI로 교체 (**Phase 2**) |
| **DEF-04** | `AddEventDialog.tsx` | 인라인 `#f8f9fc` 하드코딩으로 다크모드 시 흰 배경 깨짐 | `--ct-bg-well` / `--ct-bg-canvas` 치환 (**Phase 3**) |
| **DEF-05** | `AcademicMonthlyView.tsx` | `+N` 더보기 표시만 있고 클릭 시 일별 전체 목록 시트 미오픈 | `DaySummarySheet` 패턴으로 일별 전체 학사일정 시트 구현 (**Phase 4**) |
| **DEF-06** | `AcademicEventDetailPopover.tsx:99` | `"내 캘린더에 추가 (Coming Soon)"` 비활성 스텁 | 클릭 시 `useCalendarStore.openAddEventWithPrefill` 또는 직접 저장 연결 (**Phase 4**) |
| **DEF-07** | `ArchiveAgendaView.tsx:546` | Tailwind v4 스캐너 무효화 위험이 있는 동적 `.replace()` 클래스 조합 + raw `<svg>` | 정적 토큰 맵 `Record<Status, string>` + `<UiIcon />` 치환 (**Phase 3**) |
| **DEF-08** | `WeeklySummaryCard.tsx:26` | `{data.value}시간` 오타로 툴팁 시간 미표시(또는 오표시) | 실제 필드 `{data.hours}시간` 수정 (**Phase 6**) |
| **DEF-09** | `TemplateCenterTab.tsx:391` | `LazyTemplateAnalyticsSheet` 호출 시 커스텀 단위(`unitType`·`unitLabel`·`unitMinutes`) props 누락 | 시트 props 전달 연결 (**Phase 6**) |
| **DEF-10** | `SmartInsightWidget.tsx:29` | 3번째 KPI 카드가 더미 데이터(`categories[1]`) 표시 | 실제 `이번 달 활성 카테고리 수` 집계로 교체 (**Phase 6**) |
| **DEF-11** | `AnniversarySettingsView.tsx`, `AnniversaryTimeline.tsx` | 삭제 즉시 실행(확인 창 부재), raw enum 노출, `'매년 반복'` 분기 오류, `locale: ko` 누락 | `ConfirmAlertDialog` 추가, 한국어 라벨 매핑, `ko` 로케일 지정 (**Phase 6**) |
| **DEF-12** | `TemplateManagementSheet:36`, `TemplateFormDialog:168,331`, `TemplateCenterTab:64`, `EditCategoryDialog:63`, `CategoryPresetMenu:86`, `GlobalCategoryFilter:48,64,191,207`, `CanvasBoard:368`, `DocumentBoard:574,853`, `SmartAgenda`, `AcademicData` | `window.confirm()` / `window.prompt()` 13건+ 네이티브 팝업 남발 | `@base-ui/react` `ConfirmAlertDialog` / `Dialog` 전수 교체 (**Phase 3~6**) |
| **DEF-13** | `PinPadOverlay.tsx`, `CalentaskLoadingScreen.tsx` | `PinPadOverlay` 3중 블러 중첩, `LoadingScreen` 라디얼 그라디언트 잔재 | 블러 제거·`--ct-bg-canvas` 1겹 + `--loader-*`→`--ct-*` 브리지 (**Phase 2, 5**) |
| **DEF-14** | `PendingClassification`, `NiceImportView`, `TrashView` | 호버 전용(`opacity-0 group-hover:opacity-100`) 파괴·편집 버튼으로 터치 접근 불가 | 상시 노출 버튼 또는 `···` `DropdownMenu`로 전환 (**Phase 3, 4, 6**) |

### 6-2. 기해결 · 회귀 방지 필수 보존 항목 (2건)
1. **외부 연동 `google_sync` → `integrations` 통일**: `useCalendarStore.ts:8-12` `normalizeViewMode` 및 `CalendarClient.tsx:80-132` `IntegrationQuerySync`가 현행 트리에 이미 반영 완료됨. Phase 2·5에서 100% 보존한다.
2. **메인 앱 아이콘 `06번 Paper Flip Sheet` (`v0.6.0` · 커밋 `09abdf1`)**: `0b7da52c` 세션에서 8종 에셋 + `appVersion.ts` + 6개 화면 반영 완료. Phase 0·2에서 덮어쓰지 않고 `--ct-*` 다크 섀도우·`SettingsModal` 푸터 연동만 확장한다.

### 6-3. 동시 작업 충돌 방지 경계
- **CalDAV Hybrid Sync 경계**: `src/lib/caldav/*`, `src/lib/sync/*`, `src/app/actions/syncIntegrations.ts`, `supabase/migrations/*`는 본 UI 리뉴얼 Phase 0~6 동안 수정하지 않는다.
- **앱 아이콘 자산 경계**: `public/icon-*.png`, `public/manifest.json`, `public/sw.js`, `public/assets/icons/macos/app-logo.webp`, `src/app/icon.png`·`apple-icon.png`·`favicon.ico`, `src/lib/appVersion.ts`는 `0b7da52c` 완료분(`09abdf1`)을 단일 원본으로 유지한다.
- **기존 ESLint 부채 분리**: 저장소 전체 `npm run lint`에는 미수정 레거시 파일 에러(~319건)가 존재하므로, 각 Phase 완료 게이트는 `npx eslint <해당 Phase 변경·신규 파일>` **0 errors**로 판정한다.

### 6-4. 최종 완료 기준 (Definition of Done)
1. **Zero-Hardcoding 통과**: `node scripts/verify-design-tokens.mjs` exit 0 (AI Slop·하드코딩 팔레트·네이티브 팝업 **0건**).
2. **결함 & 계약 100% 충족**: `DEF-01`~`DEF-14` 전수 해결, `tests/calendar-month.test.ts`·`tests/tidy-stats.test.ts`·`tests/shookshok-stats.test.ts` 및 `npx tsc --noEmit`, `npm run build` 통과.
3. **Playwright DOM Anti-Wrap 자동 검증 통과**: 전 16탭(`1440px` & `390px`)에서 ① `document.documentElement.scrollWidth <= window.innerWidth` (가로 오버플로 0건) ② 단일 행 잠금 요소(`[data-nowrap]`, 버튼, 세그먼트 항목, 사이드바 내비, 배지)의 실제 렌더 높이 `el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) * 1.45` (의도치 않은 2줄 꺾임 **0건**).
4. **전수 시각 검수(`aside-qa`) 통과**: 16개 탭 × Light/Dark × Desktop(`1440×900`)/Mobile(`390×844`) 스크린샷 확인 후 프로젝트 규칙([AGENTS.md](../AGENTS.md))에 따라 임시 스크린샷 아티팩트 삭제.
