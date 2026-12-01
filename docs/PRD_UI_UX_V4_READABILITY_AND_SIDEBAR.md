# Calentask UI/UX v4.1 마스터 교정 PRD — 절제된 광학 가독성 · 조용한 아코디언 사이드바 · 전 16개 탭 정밀 보완

> **문서 버전**: `v4.1 Final` (Sequoia Pro v2.2 — Goldilocks Precision)  
> **작성일**: `2026-12-02` (`origin/main: e7317d2` 기준)  
> **기준 문서**: [`design.md`](../design.md) (`v2.2`) · [`PRD_UI_UX_RENEWAL_MASTER.md`](./PRD_UI_UX_RENEWAL_MASTER.md) (`v3.0`)  
> **핵심 원칙**: 기존 Sequoia Pro의 고요하고 가벼운 macOS 비율(`48px` 툴바, 여백, 순백/쿨미스트 평면 헤어라인)을 100% 보존하되, **필요한 만큼의 `+0.5~1px` 광학 보정**, **`10.5px` 이하 깨알 텍스트 퇴출**, **조용한 1단 접이식 Finder 사이드바**, **단일 Lucide 24×24 칼정렬**, **과도한 줄바꿈 절대 금지(Anti-Wrap Lock)**만 정교하게 적용한다.

---

## 1. 교정 원칙 (왜 과대 확대가 아니라 '절제된 정밀 보정'인가)

1. **촌스러운 과대 UI 배제**: `15~17px` 컨트롤, `32px` 대형 수치, 사이드바 내 박스/그림자·`(4)` 카운트 배지·투박한 트리 선을 모두 배제한다.
2. **가독성 실측 기반 최소·최대 균형**: `Freesentation` 산세리프의 좁은 장평을 `+0.5~1px` 및 명도 대비 개선(`--ct-text-muted`: `#7e8594` → `#687080` / 다크 `#9097a6`)만으로 즉시 해결하고, **한눈에 전체 월과 일정을 파악할 수 있는 캘린더 정보 밀도**를 지킨다.
3. **과도한 줄바꿈 절대 차단 (`Anti-Wrap Lock`)**: 컨트롤 높이와 폰트를 키우더라도 `whitespace-nowrap shrink-0`, `min-w-0 truncate`, 2줄 이상 꺾임 금지를 전 탭에서 유지한다.

---

## 2. `Tidy 통계` · `슉쇽 통계` `rudgnswh12` 전용 권한 확인 및 보강 3건

1. **기존 잠금 확인**: [`src/lib/posthog-stats/auth.ts`](../src/lib/posthog-stats/auth.ts)의 `STATS_OWNER_USERNAME = 'rudgnswh12'` 3중 fail-closed 검증(`TIDY_STATS_ALLOWED_USER_IDS` UUID + `@calentask.com` 이메일 일치 + `users.username` DB 확인)을 `Tidy 통계`와 `슉쇽 통계` 페이지/API/UI가 모두 공유한다.
2. **v4.1 보강 3건**:
   - `CalendarHeader.tsx`: `tidy_stats`뿐 아니라 `shookshok_stats`에서도 상단 캘린더 `<RefreshButton />` 숨김.
   - `tests/shookshok-stats-auth.test.ts`: `shookshok-stats` 페이지·API·`navigation.ts` `adminOnly: true`·차단 계약을 자동 회귀 테스트로 추가.
   - 사이드바 본인(`rudgnswh12`) 화면의 `Tidy 통계`·`슉쇽 통계` 우측에 조용한 `11.5px` 모노크롬 자물쇠 아이콘 1개 표시(무거운 텍스트 배지 금지).

---

## 3. 정밀 타이포 토큰 · 셸 치수 (`design.md` v2.2 · `src/styles/tokens.css`)

| 토큰 / 영역 | 기존 | **v4.1 확정 규격** | 비고 |
|---|---|---|---|
| `--ct-sidebar-width` | `224px` | **`232px`** | 슬림 레일 `84px` 유지 |
| `--ct-toolbar-height` | `48px` | **`48px` 유지** | macOS 툴바 경쾌함 보존 |
| `--ct-panel-header-height` | `40px` | **`42px`** | 패널 제목 숨쉬는 여백만 보강 |
| `--ct-text-muted` | `#7e8594` | **Light `#687080` / Dark `#9097a6`** | 작은 글씨 대비/가독성 즉시 개선 |
| `--ct-bg-active-row` / `hover` | `0.065` / `0.045` | **Light `0.08` / `0.038` · Dark `0.10` / `0.045`** | 활성 vs 호버 변별력 강화 |
| `--ct-fs-micro` | `10~11.5px` | **`11.5px`** (`clamp(11px, calc(11.5px * scale), 12.5px)`) | Chrome 내 `10.5px` 이하 퇴출 |
| `--ct-fs-meta` | `11~12px` | **`12.5px`** (`× --ct-font-scale`) | KPI 라벨/부제, 그룹 헤더, 메타 |
| `--ct-fs-control` | `12~12.5px` | **`13px`** (`× --ct-font-scale`) | 버튼, 입력, 셀렉트, 세그먼트 |
| `--ct-fs-nav` | `13px` | **`13.5px`** (`× --ct-font-scale`) | 사이드바 내비 16행 |
| `--ct-fs-body` / `panel` | `13~13.5px` | **`14px`** (`× --ct-font-scale`) | 리스트 제목, 본문, `PanelHeader` |
| `--ct-fs-toolbar` | `15px` | **`15.5px`** (`× --ct-font-scale`) | `48px` 상단 툴바 제목 |
| `--ct-font-scale` | 없음 | **`0.95` (컴팩트) · `1` (표준) · `1.06` (여유 있게)** | `설정 > 화면 · 서체`에서 선택 저장 |

---

## 4. `232px` 조용한 아코디언 사이드바 & `lucide-react` 24×24 칼정렬

- **수작업 20×20 `NAV_MONO_PATHS` 제거**: 17개 내비·설정 글리프를 전부 `lucide-react` `24×24` (`strokeWidth=1.65`)로 단일화하고 `18×18px` 고정폭 슬롯 안에 중앙 정렬해 세로 아이콘 열 1px 오차 없이 통일.
- **아코디언 동작 (`useGlobalUIStore.ts`)**: `expandedNavGroups`를 `localStorage` 영속화하되 기본은 활성 `viewMode` 소속 그룹(`today`)만 펼침. `⌘K`·링크 등으로 타 그룹 이동 시 `ensureNavGroupExpanded` 자동 펼침.
- **절제된 Finder 스타일**: 그룹 사이 `1px` 극세 구분선, 접힌 그룹 우측에는 **카운트 `(4)` 없이** 활성/연동 경고가 있을 때만 `6px` 미세 상태 점 표시. 활성 행은 박스 테두리/그림자 없이 `--ct-bg-active-row` 배경 + 좌측 `2.5px` `--ct-accent` 수직 인디케이터 + 코발트 아이콘으로 마감.

---

## 5. 홈 · 캘린더 · 16개 전 탭 정밀 개선 및 실행 5-Phase

1. **Phase 0**: `design.md` v2.2, `tokens.css`, `globals.css`(월간 달력 `12px` 일정 바 / `12.5px` 날짜 / `21px` 행 높이로 한눈에 파악 + 가독성), `icons.ts` / `UiIcon.tsx` 단일화, `verify-design-tokens.mjs` Rule 6 (`sub-11px-chrome`) 추가.
2. **Phase 1**: `useGlobalUIStore` 아코디언+폰트배율, `CalendarClient` `232px` 아코디언, `MobileSidebar` 동기화, `CalendarHeader`(`shookshok_stats` 새로고침 숨김), `ui/*` · `system/*` · `SpotIllustration`(라이트 모드 회색 상자 제거) · `TimeSelect.tsx`(`setInputValue` `useEffect` 제거).
3. **Phase 2**: `HomeDashboard` 7:5 균형(`최근 노트` 좌측 하단 이동, `PendingClassification` 초기 4건 + 1줄 조용한 메타 + `더보기` 토글, `ScheduleTimeline`/`SmartAgenda` 중복 `+ 추가` 버튼 제거) & 캘린더 상세 모달/팝오버/필터 정리.
4. **Phase 3 (3-Way 병렬)**:
   - Wave A: `GoogleSyncTab`, `WidgetGuideModal`, `AdvancedSyncSettingsModal`, `SyncHistoryTab`, `SyncProgressModal`, `NiceImportView`, `school-meals/*`, `school-schedule/*`
   - Wave B: `ArchiveAgendaView`, `agenda/*`, `AddAgendaTaskDialog`, `EditAgendaTaskDialog`, `ArchiveNotesView`, `DocumentBoard`(툴바만), `anniversary/*`
   - Wave C: `InsightsClient`, `insights/*`, `TagsView`, `TrashView`, `DisplayTab`(3단계 글자 배율 선택), `ProfileTab`, `CalendarSettingsTab`, `ProfileDropdown`, `SettingsModal`
5. **Phase 4**: `tests/shookshok-stats-auth.test.ts` 신설 → `verify-design-tokens` / 미정의 `--ct-*` 0건 / `tsc` / 대상 `eslint` / 전 단위 테스트 / `npm run build` / Playwright Light·Dark × `1440×900`·`390×844` QA / `gitleaks` / 커밋·푸시·Vercel Production 확인 / 임시 worktree 삭제 및 `agent-cleanup mine`.
