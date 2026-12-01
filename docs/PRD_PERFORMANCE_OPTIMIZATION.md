# PRD — Calentask 성능·안정성 최적화 및 구조 정리 (v2)

> 작성일: 2026-12-01
> 상태: **v2 보강 확정안 — 전수 감사(Antigravity) + Claude Opus 5.5 직접 대조 + 운영 DB S0 읽기 전용 실측(2026-12-01) + Claude Opus 5.5 xhigh 교차 검수(조건부 승인 C1~C7 전량 반영)**
> 범위: ① 전 탭 진입 속도·아카이브 노트 장애 ② **5대 기능 전면 보존 정책**(아젠다·학교급식정보·기념일 설정·인사이트 대시보드·아카이브 노트) 및 **P0 미인증 RPC 2건 차단** ③ 나의 캘린더 로딩·렌더링 ④ 기념일 → 나의 캘린더·Google·Naver 반영 ⑤ 유령 코드·임시 파일·병렬 세션 경계
> 관계 문서: `docs/PRD_HYBRID_CALENDAR_SYNC.md`(동기화 허브 v2, **구현 진행 중**), `design.md`(UI/UX 리뉴얼 규약, 진행 중), `REFACTORING_REPORT.md`(2026-07 1차 정리)
> 근거 표기: **✓** = 코드·실행·운영 DB 읽기 전용 조회로 직접 확인함 · **△** = 감사 보고 기준(파일:줄은 감사가 제시, 착수 시 재확인) · `[미확인]` = 실측이 필요함
> 줄 번호: 2026-12-01 작업 트리 기준. 하이브리드 동기화·디자인 리뉴얼 작업이 같은 파일을 고치는 중이라 줄이 움직인다 — **식별자(함수·상수 이름)로 찾는다.** `CalendarClient.tsx`의 Realtime 블록은 `supabase.channel('db_realtime')`, 복귀 처리는 `onVisible`로 찾는다.
> 검증 상태: **문서 보강 + 운영 DB S0 읽기 전용 실측 완료(2026-12-01 23:01~23:55 KST, `supabase db query --linked`).** 빌드·시험·브라우저 실측·KASI 실호출·운영 DB 쓰기는 **미실행**. 실측 결과는 11.4절에 기록했다.

---

## 0. 한눈에 보기

### 0.1 근본 원인 상위 18개

| # | 원인 | 근거 | 영향 | 우선 |
|---|---|---|---|---|
| R1 | **읽기용 서버 액션이 한 줄로 직렬 처리된다.** Next 16 클라이언트는 서버 함수를 "한 번에 하나씩 보내고 기다린다". 읽기 `queryFn` 약 20곳 + Zustand 스토어 읽기 + 자동 저장 + PIN 확인이 같은 줄에 선다 ✓ | `node_modules/next/dist/docs/01-app/01-getting-started/07-mutating-data.md:206`, `src/hooks/useCalendarQueries.ts`(9곳), `useInsightsQueries.ts`(7곳), `useAgendaStore.ts:51-59` | 전 탭 · PIN | P0 |
| R2 | **요청마다 인증 서버 왕복 2~3회.** 프록시가 모든 요청(API·서버 액션·RSC 포함)에서 `getUser()`, 페이지·서버 액션·`/api/view-data`가 다시 `getUser()`. 클라이언트 훅도 `getUser()`로 네트워크를 탄다 ✓ | `src/lib/supabase/middleware.ts:44`, `src/app/page.tsx:8`, 서버 `getUser` 약 120곳, `useAnniversaryOverlay.ts:16` | 전 탭 | P0 |
| R3 | **PIN 확인이 실패하면 숫자판이 영구히 잠긴다**(`try/finally` 없음) ✓ | `src/components/archive/PinPadOverlay.tsx:97-119` | 아카이브·설정 | P0 |
| R4 | **PIN 오버레이 이중 마운트.** `/archive/notes`는 레이아웃과 `ArchiveNotesView` 양쪽에서 `PinPadOverlay`를 연다 → 키 입력 1회에 확인 요청 2회 ✓ | `src/app/archive/layout.tsx:8`, `ArchiveNotesView.tsx:284` | 아카이브 | P0 |
| R5 | **잠금 중에도 노트 본문을 불러와 그리고**, 상태 조회가 실패하면 **잠금 없이 열린다**(fail-open). 초기값도 `isPinLocked: false` ✓ | `PinPadOverlay.tsx:60-79,263-273`, `useArchiveStore.ts:132` | 아카이브 보안·성능 | P0 |
| R6 | **아카이브 전체 노트를 `select('*')`로 최대 5,000행**(본문 JSONB 포함). `notes`·`archive_tabs`에 PK 외 인덱스 0개(✓ S0 실측). 운영 `notes`는 52행(평균 557B, 최대 1,730B)으로 현재 장애는 대용량 본문보다 R1·R3·R4·R7 복합 원인이 핵심이다 ✓ **(구현 중 정정: `prefetchArchive`→`fetchAllNotesDirect` 일괄 조회는 호출처 0건인 죽은 코드였다. 실제 경로는 탭별 `select('*')`이며 죽은 코드는 13절에서 제거했다.)** | `src/lib/archive-queries.ts:51-62`, `migrations/20260531000000_add_archive_notes_agenda.sql`, S0 실측(11.4절) | 아카이브 | P0 |
| R7 | **저장 1회가 요청 4~5건으로 증폭.** 자기 저장이 Realtime으로 돌아와 탭 전체를 재조회. 실측 결과 **8개 테이블이 `REPLICA IDENTITY FULL`**, `pg_stat_statements` 누적 1위가 Realtime WAL 폴링(953,275회 / 누적 4,823,312ms ≈ 1.34시간)이다 ✓ | `CalendarClient.tsx` `db_realtime` `table: 'notes'`, `useArchiveStore.ts:430-453`, `migrations/20260626020000_enable_realtime.sql:50-51`, S0 실측 | 아카이브 · DB | P0 |
| R8 | **활성 탭 본문 조회가 실패하면 탭 바 전체가 스켈레톤에 갇힌다**(`isPrefetched`가 `false`로 남음, 최대 15초+15초) ✓/△ | `useArchiveStore.ts` `fetchTabs`(`if (… !await get().fetchItems(…)) throw`), `ArchiveNotesView.tsx:295` | 아카이브 | P0 |
| R9 | **스프레드시트가 DB에 저장되지 않는다**(localStorage만). 스토어가 바뀔 때마다 전체 동기 직렬화, 용량 초과 시 저장소 통째 삭제 ✓ | `useArchiveStore.ts:313-315,563-569,584-598` | 데이터 유실 | P0 |
| R10 | **음력 30일 기념일 1건이 월 보기 전체를 500으로 깨뜨린다**(작은달에서 `lunar-javascript` 예외) ✓ 실측. S0 기준 운영 `anniversaries` 음력 0건이라 **예방적 핫픽스** ✓ | `src/utils/anniversaryCalculator.ts:58-63`, `node_modules/lunar-javascript/lunar.js:848-859`, S0 실측 | 나의 캘린더 | P0 |
| R11 | **공휴일 API(KASI) 시간 제한 없음 + HTTP 200 XML 오류 30일 캐시 오염.** `data.go.kr`의 키 오류/한도 초과 XML(HTTP 200)을 그대로 30일간 캐시할 위험이 있고, `/api/holidays`는 `src/proxy.ts`를 통과(`Set-Cookie`)하며 연도 범위 제한·인자 누락(`Number(null)=0`)·응답 캐시 헤더가 없다 ✓ | `src/lib/specialDays.server.ts:30`, `src/app/api/holidays/route.ts`, `src/proxy.ts`, `next/dist/.../patch-fetch.js:647` | 나의 캘린더 | P0 |
| R12 | **미인증 `SECURITY DEFINER` 죽은 RPC 2건(`get_activity_insights`, `delete_old_trash_agenda_tasks`).** 둘 다 `search_path` 미고정, `auth.uid()` 검증 없음, `proacl`에 `anon`·`authenticated` EXECUTE 허용, 호출자 0건이다. 특히 `delete_old_trash_agenda_tasks()`는 전체 사용자의 `3일` 경과 휴지통 아젠다를 지워 UI(`TrashView.tsx:77`, 30일 후 삭제 약속)를 위반하며 비로그인 호출 1회로 타인 데이터 영구 삭제가 가능하다 ✓ | `migrations/20260525000000:41-69`, `20260602000000:41-47`, `20261202000000` 누락, S0 실측(11.4절) | 보안(치명) | P0 |
| R13 | 월 스냅샷이 **종료된 반복 마스터까지 매달 전량**, 예외(`activity_exdates`)·읽기 전용 링크를 **기간 조건 없이 전량** 읽는다 ✓ | `actions/calendarMonth.ts` `recurringMasterQuery`(`.lt('start_time', …)`만), `activity_exdates`·`calendar_event_links` 조회 | 나의 캘린더 | P1 |
| R14 | **캐시 이원화 + 3중 무효화.** 월 보기(`calendar-month`)와 주간·목록·학기·홈(`activities`)이 캐시를 공유하지 않고, 변경 1건이 `revalidatePath('/')`(13곳) + 쿼리 전파 + Realtime 자기 반향으로 3번 갱신된다 ✓/△ | `actions/calendar.ts`(`revalidatePath('/')` 13곳), `queryDependencies.ts`, `LegacyCalendarViews.tsx:28-49` | 나의 캘린더 | P1 |
| R15 | **bare `auth.uid()` RLS 정책 37건 + 인덱스 공백 5테이블** 실측 확정 (`notes`, `archive_tabs`, `categories`, `agenda_subtasks`, `activity_category_map` PK 외 0개) ✓ | `supabase/migrations/*`, S0 실측(11.4절) | 전 탭 DB | P1 |
| R16 | **렌더·정렬 병목 & 연도 경계 공휴일 누락:** `SemesterView`(약 252칸)·`AcademicMonthlyView`(42칸)의 O(C×E) 필터, `SemesterView`·`WeeklyView`·`AcademicMonthlyView` 연도 경계 공휴일 누락, `MonthlyView` 호버마다 전체 재렌더, `calendarMonth.ts` `localeCompare('ko')`, 셀렉터 없는 Zustand 구독 30곳 ✓/△ | `SemesterView.tsx:38,86`, `AcademicMonthlyView.tsx:43,71`, `WeeklyView.tsx:71`, `MonthlyView.tsx:92,358-419`, `calendarMonth.ts:130`, `useGlobalShortcuts.ts:11-12` | 렌더·정확성 | P1 |
| R17 | 본문 글꼴 `RIDIBatang.otf` 1.45MB(OTF·서브셋 없음)를 모든 첫 방문에서 미리 받는다 ✓ | `src/app/layout.tsx:10-14` | 첫 진입 | P1 |
| R18 | **기념일은 어떤 동기화 경로에도 없다**(v1·v2 모두 `activities`만 읽음). S0 실측에서 soft-deleted 기념일 9건 실존 확인 → **주간·목록·홈·위젯 유령 노출(AN1) 실제 발생 중** ✓ | `rg -i anniversar src/lib/sync src/lib/caldav` 0건, `useAnniversaryOverlay.ts:18-21`, `useUpcomingAnniversary.ts:14-17`, S0 실측 | 기념일 | P0(표시)·P2(외부) |

### 0.2 실행 순서 요약 (상세 9절)

| 단계 | 내용 | 병렬 세션(하이브리드 동기화·`design.md`)과의 관계 |
|---|---|---|
| **S0 선행** | 운영 DB 읽기 전용 실측 **완료**(11.4절 기록). JWT 비대칭 키 전환(사람)·브라우저 기준선 측정 대기 | 무관 |
| **W1-SEC 보안** *(승인 즉시)* | 미인증 `SECURITY DEFINER` RPC 2건(`get_activity_insights`, `delete_old_trash_agenda_tasks`) 단독 `DROP FUNCTION` + 마이그레이션 파일(`20261201235900`) 기록. **`supabase db push` 금지(C1)** | `20261202000000` 앞 번호로 충돌 방지(C2). 코드 불변 |
| **Wave 1B 안정성** *(격리 worktree)* | AN1(삭제 기념일 필터)·AN2(음력 30일 보정), PIN `try/finally`·이중 오버레이 제거·fail-closed·잠금 중 `children` 미렌더, `Cmd+K` 중복 제거 | **동기화 미커밋 56파일과 충돌 0건.** 별도 `git worktree`에서 항목별 커밋, `design.md` Wave 3·4 전 완료 |
| **Wave 1A 순수 성능** *(격리 worktree)* | KASI 엔드포인트별 1일 `unstable_cache`·3초 타임아웃·XML 차단·`/api/holidays` 503 `no-store`·`src/proxy.ts` 제외, `useSpecialDaysForYears`, `indexEventsByDay`/`fastDateKey`, `AcademicMonthlyView` O(N) Map·연도 경계 공휴일 | **충돌 0건.** `className`/시각 스타일 무변경(`design.md` 비충돌). `ScheduleTimeline`은 C6 준수로 제외/포맷만 |
| **Wave 2 (S2·S3·S4)** *(동기화 커밋 뒤)* | S2(아카이브 목록/본문 분리·인덱스·`REPLICA IDENTITY`·자기 반향 차단·시트 DB 이전·PIN 서버 검증), S3(읽기 서버 액션 제거·`getClaims()`·`revalidatePath` 제거·SSR 프리페치·셀렉터), S4(`MonthlyView`·`SemesterView`·`WeeklyView`·`ListView`·`calendarMonth.ts`·`insights.ts`·RLS 재작성). **`SpotlightSearch`·`CalendarClient` 셸은 `design.md` Wave 2와 통합** | `actions/calendar.ts`·`calendarMonth.ts`·`syncIntegrations.ts`·`MonthlyView`·`SemesterView`·`WeeklyView`·`ListView`·`CalendarClient` 등 동기화 작업 커밋·`C18 node:crypto` 분리 완료 뒤 착수 |
| **S6 기념일 외부 반영** *(허브 P3 뒤)* | 허브에 기념일 읽기 전용 투영 추가 | 하이브리드 허브 P3(어댑터) 완료 뒤 |
| **S7 정리** | 유령 코드·산출물·의존성·글꼴 정리 (`src/components/ui/command.tsx`는 `design.md`용으로 보존) | `design.md` Wave 2·4와 조율 |

> **폐기 철회 안내:** 기존 v1의 인사이트 대시보드 폐기 단계는 실사용자 보호를 위한 사용자 방침 변경(5.1절)에 따라 **전면 철회·삭제**하였다.

---

## 1. 목표 · 비목표 · 불변식

### 1.1 목표
1. 로그인 후 첫 화면(나의 캘린더 월 보기)에 **데이터가 보이기까지 p75 1.5초 이하**. 이미 받은 청크의 탭 전환 300ms 이하.
2. 아카이브 PIN 입력 → 본문 표시 **p95 1초 이하**. 실패·끊김에도 숫자판이 다시 입력 가능해야 한다(멈춤 0건).
3. 아카이브 편집 중 **저장 1회당 요청 1건**(현재 4~5건, 4.6절).
4. 기념일이 나의 캘린더 **모든 보기에서 같은 규칙·같은 데이터**로 보이고, 사용자가 켜면 Google·Naver에 **읽기 전용 투영**으로 반영된다.
5. **기존 5대 기능(아젠다·학교급식정보·기념일 설정·인사이트 대시보드·아카이브 노트)과 운영 데이터를 100% 보존한 상태에서 보안 구멍(미인증 RPC 2건)을 즉시 차단하고, 병렬 진행 중인 하이브리드 동기화·디자인 리뉴얼과 충돌 없이 점진적으로 최적화한다.**

### 1.2 비목표
- SPA 구조(`CalendarClient`의 `viewMode` 전환)를 라우트 기반 RSC로 바꾸는 일. Next 16 `cacheComponents`·PPR·`unstable_instant`는 이 구조에서 이득이 작아 제외한다(12절 후속 검토).
- 디자인 변경. 화면은 그대로 유지한다(`className`·JSX 구조 불변). 잠금 화면 블러 축소는 `design.md`의 다중 블러 금지 규약과 같은 방향이라 그쪽 작업과 맞춘다.
- 유료 플랜 전제. Vercel Hobby·Supabase 현 플랜 안에서 해결한다(하이브리드 PRD 7절과 같은 전제).

### 1.3 불변식
- **5대 기능 및 운영 데이터 전면 보존 (최우선 불변식).** S0 운영 DB 실측에서 실사용자 14명(당일 활동 실사용자 포함)이 확인됨에 따라 아젠다, 학교급식정보, 기념일 설정, 인사이트 대시보드, 아카이브 노트를 **삭제·비활성화·훼손하지 않는다.** `Tidy Task 통계`, `슉쇽 통계`, `archive_media` 버킷(캘린더 첨부 4.73MB 포함), `user_security_pin`, `user_settings`, `link_lounge_*`(60/9행)도 모두 보존한다.
- **데이터 무손실.** 스프레드시트 localStorage 데이터는 서버 저장이 확인될 때까지 지우지 않는다. 5대 기능의 테이블·컬럼·라우트·UI는 삭제하지 않는다(호출자 0건이며 비로그인 타인 접근·삭제 위험이 있는 미인증 `SECURITY DEFINER` RPC 2건 `get_activity_insights`, `delete_old_trash_agenda_tasks`만 예외로 차단/DROP한다, 5.3절).
- **보안 후퇴 금지.** 성능을 위해 RLS를 끄거나 서비스 키를 클라이언트로 옮기지 않는다. `getClaims()`는 서명 검증이 유지되는 범위에서만 쓴다.
- **병렬 세션 비충돌 및 `db push` 금지.** 하이브리드 동기화 미커밋 56파일과 같은 파일을 동시 수정하지 않는다(9.0절·0.2절 순서). Wave 1B·1A는 별도 `git worktree`에서 실행하며 `design.md` Wave 3·4 착수 전에 커밋하고 스타일(`className`)을 건드리지 않는다. **공유 작업 트리에서는 `supabase db push`를 절대 실행하지 않는다(C1).**
- 통계(`docs/Tidy-Task-통계.md`, `docs/Shookshok-통계.md`) 집계 로직은 건드리지 않는다.

---

## 2. 측정 기준선과 성능 예산

| 지표 | 측정 방법 | 목표 |
|---|---|---|
| 월 보기 데이터 표시(첫 진입) | `performance.mark` — `CalendarClient` 마운트 ~ 월 데이터 `isSuccess` | p75 ≤ 1.5s |
| 화면 진입 시 읽기 서버 액션 수 | 네트워크 탭 `POST /`(`Next-Action` 헤더) 개수 | 0건(현재 약 6~8건 △) |
| 인증 왕복 수 | 네트워크 탭 `auth/v1/user` | 화면당 0~1건 |
| PIN 해제 시간 | 4번째 숫자 입력 ~ 오버레이 사라짐 | p95 ≤ 1s |
| 잠금 중 아카이브 조회 | 해제 전 `/rest/v1/notes`·`archive_tabs` 요청 | 0건 |
| 아카이브 목록 응답 크기 | `notes` 목록 응답 바이트 | ≤ 50KB |
| 저장 1회당 요청 수 | 타이핑 멈춤 후 2초간 요청 | 1건 |
| 월 이동(프리페치 미적중) | 클릭 ~ 새 달 표시, 빈 스켈레톤 노출 여부 | 이전 달 유지, ≤ 600ms |
| 일정 1건 드래그 후 `/api/view-data` 호출 | 네트워크 탭 | 영향 월 1회(현재 3~6회 △) |
| 공휴일 API 지연 시 | KASI 응답 지연 주입 | 3초 안에 폴백 렌더 |
| 첫 방문 전송량 | Lighthouse(모바일), `npx next experimental-analyze`(Next 16.1+) | 글꼴 ≤ 400KB |
| DB 상위 쿼리 | Supabase Query Performance(`pg_stat_statements`), Performance Advisor | 평균 50ms 초과 0건, `auth_rls_initplan` 경고 0건 |

---

## 3. 공통 기반 — 전 탭 진입 속도

### 3.1 읽기 서버 액션 직렬화 (R1) — P0 ✓
- **사실:** Next 16 문서는 "클라이언트는 서버 함수를 한 번에 하나씩 보내고 기다린다"고 적는다(`07-mutating-data.md:206`). 이 앱은 읽기에도 서버 액션을 쓴다: `getCategoryPresets`, `getDeletedActivities`, `getIntegrationsHubStateAction`, `getActivitySyncLinksAction`, `getUserProfile`, `getAcademicSources`, `getAcademicEvents`, `getExclusionRules`, `getPendingActivities`(`useCalendarQueries.ts`), 인사이트 7곳, `getDeletedArchiveTabs`(`useDataHub.ts:58`), `getUserSessions`, `getSchoolMeals`, Zustand의 `useAgendaStore.fetchTasks` → `getAgendaTasks()`(중복 방지 없음), 아카이브 대체 경로 `getArchiveTabs`·`getArchiveNotes`.
- **첫 진입에 동시에 발사되는 것(△ 감사):** `ProfileDropdown` → `getUserProfile`(내부 `users` 2회 순차), 닫힌 `CategoryPresetMenu` → `getCategoryPresets`, 닫힌 `AddAgendaTaskDialog` → `useCategories`, `UpcomingAnniversaryWidget`·`AnniversaryConfetti` → `useUpcomingAnniversary`, `RefreshButton` → `useSyncConnections`(데스크톱·모바일 2개 마운트지만 같은 쿼리 키라 React Query가 요청을 합친다 ✓ — 영향 작음).
- **결과:** 화면 진입 쿼리가 실제로는 한 줄로 처리되고, 각 액션은 프록시 `getUser` + 액션 내부 `getUser` + 쿼리로 최소 3번 왕복한다. 그 뒤에 자동 저장·PIN 확인이 줄을 선다. **"어느 탭이든 느림"과 "PIN 입력 후 진입이 안 됨"을 함께 설명하는 가장 넓은 원인이다.**
- **개선:**
  1. 읽기는 이미 있는 `POST /api/view-data`(Route Handler, `src/lib/loadViewData.ts`) 패턴 또는 새 `GET` Route Handler로 옮긴다. Route Handler는 병렬 처리되고 `Cache-Control: private, max-age`를 쓸 수 있다.
  2. RLS만으로 충분한 단순 조회(카테고리·프리셋·학사 출처·제외 규칙·프로필·아젠다)는 브라우저 Supabase 클라이언트로 직접 조회한다(`archive-queries.ts` 방식).
  3. 닫힌 팝오버·모달의 쿼리는 `enabled: open`으로 바꾸거나 열릴 때 마운트한다.
  4. 서버 액션은 **쓰기 전용**으로 남긴다. `eslint no-restricted-imports`로 `src/hooks/**`·`src/store/**`의 `queryFn`·읽기 함수에서 `@/app/actions/*` 사용을 금지한다.

### 3.2 인증 왕복 줄이기 (R2) — P0 ✓
- **사실:** `updateSession`이 모든 요청에서 `supabase.auth.getUser()`를 부른다(`src/lib/supabase/middleware.ts:44`). `src/proxy.ts` matcher는 정적 자산만 빼므로 `/api/*`, 서버 액션 POST, RSC 요청, 프리페치까지 인증 서버를 다녀온다. 그 뒤 페이지(`page.tsx:8`), `/api/view-data` 안의 `getCalendarMonthSnapshot`, 각 서버 액션이 다시 `getUser()`를 부른다.
- **개선:**
  1. **[사람 작업]** Supabase 대시보드 → Auth → JWT Signing Keys에서 비대칭 키(ES256)로 전환. 전환 전에는 `getClaims()`도 내부적으로 네트워크 검증을 해서 이득이 없다(`@supabase/auth-js` `GoTrueClient.d.ts`의 `getClaims` 설명). 현재 키 종류 `[미확인]`.
  2. 프록시: `getUser()` → `getClaims()`(JWKS 캐시로 로컬 검증, 만료 임박 시 갱신). `/api/webhooks`, `/api/cron`, **`/api/holidays`**는 `src/lib/supabase/middleware.ts`의 `isPublicApi`가 아니라 **`src/proxy.ts`의 `matcher`에서 아예 제외한다(C3)**(이유: `updateSession`이 응답에 `Set-Cookie`를 붙여 `public, s-maxage` 공유 캐시와 충돌/오염 위험이 있으며, `/api/holidays`는 연도 범위 검증만 수행하고 인증이 불필요하다).
  3. 서버 공용 헬퍼 `requireUserId()`: React `cache()`로 요청당 1회 `getClaims()` → `sub` 반환. 서버 액션·Route Handler의 `getUser()` 약 120곳을 바꾼다. 사용자 메타데이터가 정말 필요한 곳(프로필·계정 삭제·Google 연동)만 `getUser()` 유지.
  4. 클라이언트 `queryFn`의 `auth.getUser()`(기념일 훅 2곳·`AnniversarySettingsView` 3곳·`useDataHub` 2곳·`ProfileTab`·`GoogleSyncTab`)는 `getSession()`(로컬)로 바꾸거나 RLS에 맡긴다. 권한 판단은 DB가 한다.
  5. `page.tsx`의 `getUser()` + `canUserViewTidyStats`(허용 목록이면 `users` 추가 조회)는 `Promise.all`로 묶고 `requireUserId()`를 쓴다.

### 3.3 RLS 행 단위 평가와 인덱스 (R15) — P1
- **사실 ✓ (S0 실측 확정):** bare `auth.uid()` RLS 정책 **37건**이 행마다 함수를 평가한다(하이브리드 마이그레이션 13곳만 `(select auth.uid())` 사용).
- **인덱스 공백(✓ S0 실측 확정):** `notes`, `archive_tabs`, `categories`, `agenda_subtasks` 4개 테이블에 PK 외 보조 인덱스 **0개**, `activity_category_map`도 `PK (activity_id, category_id)` 1개만 존재한다.

  | 테이블 | 권장 인덱스 | 쓰는 곳 |
  |---|---|---|
  | `notes` | `(tab_id, updated_at DESC) WHERE deleted_at IS NULL`, `(user_id, updated_at DESC) WHERE deleted_at IS NULL` | 탭 목록·최근 노트 |
  | `archive_tabs` | `(user_id, position) WHERE deleted_at IS NULL` | 탭 바 |
  | `categories` | `(user_id, created_at)` | 매 진입 |
  | `agenda_tasks` | `(user_id, created_at DESC)` | 아젠다 |
  | `agenda_subtasks` | `(task_id)` (FK, 현재 PK 외 0개) | 아젠다 |
  | `activity_category_map` | `(category_id, activity_id)` | 카테고리 역조회 |
  | `academic_sources` | `(user_id, category_id)` | 월 스냅샷 |
  | `activity_exdates` | `(user_id, original_start_time) INCLUDE (activity_id)` | 월 스냅샷(기간 필터 도입 후) |
  | `calendar_event_links` | `(user_id, activity_id) WHERE read_only` 부분 인덱스 | 월 스냅샷 |
  | `activities` | `(user_id, recurrence_until, start_time) WHERE recurrence_rule IS NOT NULL AND deleted_at IS NULL`(6.3절 열 추가 후), 휴지통 `(user_id, deleted_at DESC) WHERE deleted_at IS NOT NULL` | 반복 마스터·휴지통 |

- **개선:** 먼저 9.0절 절차대로 드리프트 6건의 `migration repair` 및 하이브리드 동기화 마이그레이션(`20261202000000`~`030000`) 정합을 완료한 뒤, 새 마이그레이션에서 각 정책을 `ALTER POLICY … USING ((select auth.uid()) = user_id) WITH CHECK (…)`로 이름·의미를 유지한 채 바꾼다. 인덱스는 `CREATE INDEX CONCURRENTLY IF NOT EXISTS`를 트랜잭션 밖에서 개별 실행한다.
- `activities` 월 겹침 조회를 GiST(`tstzrange`)로 바꾸자는 감사 제안(△)은 **실행 계획을 본 뒤에만** 채택한다. 하한 없는 `start_time < end` 조건은 `end_time > start` 조건과 B-tree 복합 인덱스로도 대부분 해결되고, `btree_gist` 확장은 운영 변경 부담이 있다.

### 3.4 Realtime 구독 재설계 (R7) — P0/P1 ✓
- **사실 (S0 실측):** `db_realtime` 채널 하나가 테이블 14개(동기화 작업으로 `activity_exdates` 추가 중)의 `postgres_changes`를 필터 없이 구독한다. Postgres Changes는 변경마다 구독자별 RLS 검사를 해서 DB 부하가 크다. 자기 기기에서 저장한 변경도 돌아와 재조회를 부른다. S0 실측 결과 **`activities`, `activity_category_map`, `agenda_subtasks`, `agenda_tasks`, `anniversaries`, `archive_tabs`, `categories`, `notes` 8개 테이블이 `REPLICA IDENTITY FULL`(`'f'`)**이며(`user_security_pin`만 `'d'`), `pg_stat_statements` 누적 시간 1위가 Realtime WAL 폴링(`SELECT wal->>...`, **953,275회 / 누적 4,823,312ms ≈ 1.34시간**)이다.
- **개선(단계적):**
  1. **즉시:** 구독마다 `filter: 'user_id=eq.<uid>'`. 현재 화면과 무관한 표(아카이브 화면 밖의 `notes`·`archive_tabs`, 인사이트·템플릿 화면 밖의 `activity_templates` 계열)는 그 화면이 보일 때만 구독.
  2. **자기 반향 무시:** 클라이언트 UUID로 저장하므로, 최근 2초 안에 내가 쓴 `id`의 변경은 건너뛴다(쓰기 경로에서 `recentLocalWrites`에 기록).
  3. **재조회 대신 패치:** `payload.new`로 해당 행만 스토어·캐시에 반영. 월 캐시는 영향 받은 `monthKey`만 무효화.
  4. **`REPLICA IDENTITY DEFAULT` 복원**: 큰 JSONB가 있는 `notes`·`archive_tabs`부터. DEFAULT면 DELETE 이벤트의 이전 행에 PK만 실리므로, 삭제 처리기는 `id`만으로 동작하도록 먼저 고친다.
  5. **후속(S4 이후):** Supabase 권장 확장 방식인 Broadcast from Database(`realtime.broadcast_changes` 트리거 + 비공개 채널 `user:<uid>`). 하이브리드 PRD 7.6과 함께 설계한다.

### 3.5 클라이언트 전용 SPA 워터폴 — P1 ✓
- **사실:** `page.tsx`는 인증 후 빈 `CalendarClient`만 내보내고 모든 보기가 `dynamic(…, { ssr: false })`다. HTML → JS 실행 → 보기 청크 → 데이터 요청이 직렬이다.
- **개선:**
  1. `page.tsx`에서 기본 보기(월) 스냅샷을 서버에서 미리 조회해 TanStack Query `HydrationBoundary`로 넘긴다(`getCalendarMonthSnapshot` 재사용). 같은 `Promise.all`에 `categories`·`userProfile`을 넣는다.
  2. 기본 보기 청크(`MonthlyView`)는 같은 페이지에서 `import()`를 즉시 시작해 데이터 요청과 겹친다.
  3. `useViewWarmup`은 지금 `monthly`·`template_center`·`insights`만 지원한다(△). `home`·`weekly`·`archive_notes`·`archive_agenda`도 사이드바 hover·idle 시점에 청크·데이터를 미리 받게 넓힌다(`insights`·`template_center` 등 5대 기능 전부 유지).
  4. 초기 셸에 정적 import된 무거운 모듈: `framer-motion`(셸 5곳 △), 보드의 `@fortune-sheet/react`·`luckyexcel`·`xlsx`·`file-saver`·`emoji-picker-react`·`katex`·`reactflow`(△). 보드 진입·삽입 클릭 시 동적 import로 바꾼다. `googleapis`·`html-to-docx`는 서버 전용이라 클라이언트 번들 유입 없음(△). 착수 전 `npx next experimental-analyze`로 실제 청크를 확인한다.

### 3.6 Zustand 구독 (R16 일부) — P1 ✓
- 2026-07 정리(`REFACTORING_REPORT.md` 3절)는 `useCalendarStore`만 셀렉터로 바꿨다. `useArchiveStore()` 18곳, `useAgendaStore()` 9곳, `useGlobalUIStore()` 3곳이 남았다.
- 루트의 `GlobalShortcutsProvider` → `useGlobalShortcuts.ts:11-12`가 `useGlobalUIStore()`·`useArchiveStore()` 전체를 구독해 노트 타이핑마다 다시 그린다. `useAutoLock`은 `mousemove`·`scroll`마다 타이머를 다시 건다(△ 1초 throttle 권장).
- **개선:** `useShallow`(zustand 5.0.13) 셀렉터로 필요한 필드만. 동작 변화 없음. 검사: `rg "use(Archive|Agenda|GlobalUI)Store\(\)" src` 0건.

### 3.7 글꼴 (R17) — P1 ✓
- `RIDIBatang.otf` 1,453,448바이트를 `next/font/local` 기본값(`preload: true`)으로 모든 페이지에서 미리 받는다.
- **개선:** WOFF2 변환 + 서브셋(KS X 1001 완성형 2,350자 + 영숫자·기호). 드문 글자는 나머지를 `unicode-range` 분할 WOFF2로 필요할 때만. 라이선스의 변환·서브셋 허용 여부 `[미확인]` — 착수 전 확인.

### 3.8 외부 API 시간 제한·캐시 (R11) — P0 ✓ (C3·C5 반영)
- **현황과 결함:** `getSpecialDaysForYear`(`specialDays.server.ts:30`)는 KASI OpenAPI 5개 엔드포인트(연말·연초 범위는 2년치 최대 10개 △)를 `fetch(url, { next: { revalidate: 30일 } })`로 부른다. ① **시간 제한이 없어** KASI 지연 시 월 스냅샷 `Promise.all` 전체가 멈춘다. ② **캐시 오염 위험:** Next 16 `patch-fetch.js:647`은 본문과 무관하게 `res.status === 200`이면 응답을 저장하므로, `data.go.kr`이 키 오류·한도 초과 시 보내는 **HTTP 200 + XML(`<OpenAPI_ServiceResponse>`)** 응답이 30일간 캐시되어 `json()` 실패로 빈 결과가 고정된다. ③ `/api/holidays/route.ts`는 `Cache-Control` 헤더가 없고, 쿼리 미전달 시 `Number(null) === 0`이 되어 `{}`를 반환하며, 연도 범위 제한이 없어 `src/proxy.ts` 제외 시 KASI 일일 한도 고갈 표적이 된다(C3).
- **개선 (Next 16.2.6 검증 완료, C3 + C5 a~f):**
  1. **엔드포인트별 `(endpoint, year)` 단위 `unstable_cache`**: 연 단위 `Promise.all`을 통째로 throw하면 1개 엔드포인트 실패 시 공휴일 전체가 지워지고 근로자의 날만 남는다(C5-a). `(endpoint, year)` 단위로 캐시하고 실패는 엔드포인트별로 격리한다(`unstable_cache`는 거부된 Promise를 저장하지 않고, 만료 갱신 실패 시 직전 성공값을 반환한다 — `unstable-cache.js:179-206` ✓).
  2. **캐시 TTL 1일(`revalidate: 86400`) & 3초 타임아웃**: 임시공휴일은 1~3주 전에 지정되기도 해 30일은 너무 길다(C5-c; 일 호출량 5×연도 수로 한도 부담 미미). 내부 `fetch`는 `signal: AbortSignal.timeout(3000)` + `cache: 'no-store'`를 쓴다(`next.revalidate`와 혼용 금지 — `fetch.md:74`). `KASI_API_KEY` 미설정 시 캐시를 타지 않고 즉시 폴백.
  3. **엄격한 응답 파싱·검증(순수 모듈 분리):** `server-only`가 없는 순수 파서 모듈로 분리해 단위 시험한다. `text()` → `JSON.parse()` 실패 시 throw(XML 감지 — `content-type`만 믿지 않는다), `String(header?.resultCode) === '00'` 허용, NODATA(`'03'`)·`items: ""`·`totalCount: 0`은 정상 빈 배열로 저장(미발표 연도 조회마다 한도를 쓰지 않게 함, C5-b), `totalCount > numOfRows` 시 잘림 감지 경고. **`ServiceKey`에 `encodeURIComponent`를 추가하지 않는다**(이중 인코딩 방지). 착수 시 KASI 실제 응답 필드명 1회 실호출 확인 필요.
  4. **콜드 캐시 장애 방어:** 캐시가 비어 있는 상태에서 KASI 장애가 나면 매 요청 3초 대기할 수 있으므로 모듈 수준 짧은 실패 캐시(약 5분)를 둔다(C5-d).
  5. **호출자별 계약 분리:**
     - `getSpecialDaysForYear(year)`는 `calendarMonth.ts:238` `Promise.all` 계약 유지를 위해 non-throwing으로 두고, 실패/폴백 시 근로자의 날(`YYYY-05-01`) 포함 가용 데이터만 반환한다.
     - `/api/holidays/route.ts`는 메타 판별 함수(`getSpecialDaysForYearWithMeta` 등)를 써서 **폴백 발생 시 HTTP 503 + `Cache-Control: no-store`**를 돌려준다(C5-e: 200 + `no-store`를 주면 `useSpecialDays`의 `staleTime` 24시간 동안 브라우저가 폴백 값을 붙잡고 재시도하지 못한다). 정상 응답에만 `Cache-Control: public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400`.
  6. **연도 인자 및 프록시 제외(C3·C5-f):** `src/proxy.ts` `matcher`에서 `/api/holidays`를 제외하고(`Set-Cookie` 배제), 라우트에서 미전달 `searchParams.get('year') === null` 시 올해로 처리하며 허용 연도 범위를 제한한다(예: 올해 `-5` ~ `+2`, 범위 밖은 `400`).
  7. **후속:** `unstable_cache`의 Next 16 `use cache` 전환은 프로젝트가 `cacheComponents`를 켠 뒤 검토한다(`unstable_cache.md:6-8`).

### 3.9 그 밖의 공통 정리
- `revalidatePath('/')` 13곳(`actions/calendar.ts`) ✓: SPA라 서버 컴포넌트를 다시 그릴 필요가 없는데, 액션 응답마다 `/` RSC를 다시 만들어 `page.tsx`의 인증·통계 권한 조회가 매번 돈다. 클라이언트 쿼리 무효화로 이미 갱신되므로 제거한다.
- `RefreshButton`의 인자 없는 `invalidateQueries()`(△)는 24시간 캐시인 공휴일까지 버린다 → `predicate`로 현재 보기 쿼리만.
- `CalendarClient`의 `onVisible`은 `visibilitychange`와 `focus`를 둘 다 들어 복귀 1회에 2번 돈다 ✓(아젠다 `fetchTasks`는 중복 방지가 없어 실제로 2번 나간다). 하나로 합친다.
- `QueryProvider`는 `refetchOnWindowFocus: false`다. Realtime이 끊긴 채 복귀하면 낡은 화면이 남으므로, 채널 상태가 `SUBSCRIBED`가 아닐 때만 현재 보기 쿼리를 무효화한다.
- `updateArchiveNote` 등 액션의 `.select()` 전체 반환 ✓ → 필요한 열(`id, updated_at`)만. Next 문서도 "UI가 필요한 것만 돌려주라"고 권한다(`use-server.md:190`).

---

## 4. 아카이브 노트 — 진입·PIN·"DB 끊김" (최우선)

### 4.1 PIN 입력 후 진입 불가 (R3) — P0 ✓
- `handleVerifyPin`(`PinPadOverlay.tsx:97-119`)은 `await hashText(…)`, `await verifyPinMutation.mutateAsync(…)`를 `try/finally` 없이 부른다. 다음 중 하나면 `setIsProcessing(false)`(`:118`)에 닿지 못한다: 네트워크 끊김·500, 새 배포 뒤 열려 있던 탭의 액션 ID 불일치, 3.1절 대기열 지연 끝의 실패, 비HTTPS 접속(로컬 IP 등)에서 `crypto.subtle` 없음(△).
- 그러면 숫자판 버튼이 모두 `disabled={isProcessing}`로 잠기고, 키보드 처리도 `!isProcessing`에서 막히며, 입력된 4자리도 지워지지 않는다. **새로고침 전까지 다시 입력할 수 없다.** 오류 알림도 없다. (같은 파일의 `handleSetupSecurity`·`handleResetVerify`에는 `try/catch/finally`가 있다.)
- **수정:** `try { … } catch { toast.error('확인 중 연결이 끊겼습니다. 다시 입력해 주세요.') } finally { setIsProcessing(false); setPin('') }` + 8초 제한. 3.1절에 따라 PIN 확인은 대기열을 타지 않는 Route Handler `POST /api/archive/unlock`로 옮긴다(4.4절 서버 검증과 같은 경로).

### 4.2 PIN 오버레이 이중 마운트 (R4) — P0 ✓
- `/archive/notes`는 `app/archive/layout.tsx:8`의 `PinPadOverlay` 안에 `ArchiveNotesView`가 있고, 그 안(`:284`)에서 또 `PinPadOverlay`를 연다. 설정 모달(`SettingsModal.tsx:75`)·`ProfileTab.tsx:12`도 같은 전역 잠금 상태를 쓴다.
- 오버레이마다 `window` `keydown` 리스너(`PinPadOverlay.tsx:179`)와 `useAutoLock` 타이머를 단다. 키보드로 입력하면 **두 오버레이가 각자 4자리를 모아 확인 요청을 2번** 보내고 블러도 2겹이다. 하나만 실패하면 그쪽이 4.1의 멈춤 상태로 남는다.
- **수정 (C7 계약 준수):** 레거시 `app/archive/layout.tsx:8` 래퍼를 제거해 단일 인스턴스로 만든다(SPA 아카이브는 `ArchiveNotesView` 안쪽 래퍼에만 의존한다). **`PinPadOverlay`의 export 이름과 `{ children }` props 시그니처는 절대 바꾸지 않는다(C7)**(`SettingsModal.tsx`·`ProfileTab.tsx`는 하이브리드 동기화 세션이 수정 중). 자동 잠금 타이머도 전역 1개로 통일한다.

### 4.3 잠금 상태 판정 결함 (R5) — P0 ✓
- `useArchiveStore.ts:132`는 `isPinLocked: false // Secure by default`다(주석과 값이 반대). 상태 조회 중에는 잠금 없이 DOM이 그려지고 조회가 시작된다.
- 상태 조회(`useSecurityPinStatus`)가 실패하면 React Query 기본 재시도 3회(약 7초) 동안 "보안 확인 중"에 머문 뒤 `status`가 `undefined`가 된다. `PinPadOverlay.tsx:60-79`는 `isError`를 보지 않으므로 `status?.isSetup`이 거짓 → **잠금 없이 열리거나**, 이미 잠긴 상태면 `setup_pin` 모드로 들어가 기존 PIN 확인 없이 새 PIN으로 덮어쓸 수 있다.
- 재설정(`verifySecurityAnswer`)은 답이 맞으면 서버에서 먼저 `enabled = false`로 바꾼다(`security.ts:118`). 새 PIN 설정을 끝내지 않고 나가면 **보호가 꺼진 채 남는다.**
- **수정:** 잠금 상태를 `'checking' | 'locked' | 'unlocked'` 세 값으로 바꾼다. 처음은 `'checking'`(본문을 그리지 않음) → 상태가 확정되면 PIN 설정 사용자는 `'locked'`, **미설정 사용자는 즉시 `'unlocked'`**(단순히 `isPinLocked: true`로 시작하면 지금 effect는 잠금을 켜기만 하고 풀지 않아, PIN을 쓰지 않는 사용자가 `setup_pin` 화면으로 끌려간다). 조회 실패 시 `'checking'` 유지 + "다시 시도"(fail-closed), 상태 조회 `retry: 1`. 재설정은 "답 확인 + 새 PIN 저장"을 서버 한 번의 호출로 원자 처리(`reset_archive_pin(answer, new_pin)`).

### 4.4 잠금이 화면 가림일 뿐이다 (R5) — P0 보안·성능 ✓
- 잠금 중에도 `children`(`PinPadOverlay.tsx:264`)이 렌더되고, `ArchiveNotesView`가 마운트되자마자 `fetchTabs()`·`fetchItems()`를 부른다. 본문이 DOM과 네트워크 응답에 그대로 있다. 이 조회가 실패하면 서버 액션 대체 경로가 3.1절 대기열에 들어가 **PIN 확인을 뒤로 민다.** 홈 `RecentNotes`(`archive-queries.ts:77`)는 PIN과 무관하게 최근 노트 본문을 보여 준다.
- PIN은 4자리 + 솔트 없는 SHA-256(`PinPadOverlay.tsx:24-30`, `ProfileTab.tsx:73-79`)이라 1만 개 후보로 즉시 역산된다. `user_security_pin` 정책이 `FOR ALL`이라 로그인한 브라우저에서 `hashed_pin`을 읽거나 `enabled = false`로 직접 바꿀 수 있다. 시도 제한은 React 상태뿐이라 새로고침하면 초기화된다.
- **개선안:**
  - **L1(이번 범위, 필수):**
    1. 잠금 중에는 `children`을 렌더하지 않고 가벼운 자리표시만 둔다(C7: `{ children }` 시그니처를 유지한 채 `PinPadOverlay` 내부에서만 조건부 마운트하며, `SettingsModal`의 열림/잠금 해제 동작을 함께 검증한다). 아카이브 조회·Realtime 구독은 해제 뒤 시작. `RecentNotes`는 PIN 설정 사용자에게 잠금 표시(기존 카드 디자인 유지).
    2. `user_security_pin`의 `hashed_pin`·`security_answer` 열에서 `authenticated`의 SELECT·UPDATE 권한을 회수(열 단위 `REVOKE`, 정책은 상태 열만 읽게)하고, 확인·설정·재설정은 `SECURITY DEFINER` RPC(`SET search_path = ''`, 내부에서 `(select auth.uid())`로 본인만)로만 한다.
    3. 해시는 서버에서 `pgcrypto` `crypt(pin, gen_salt('bf', 10))`. 기존 SHA-256 값은 다음 성공 입력 때 bcrypt로 다시 저장(무중단 이전, `hash_algo` 열). 클라이언트 SHA-256 전처리는 호환을 위해 당분간 유지하고 서버에서 그 값을 bcrypt로 감싼다.
    4. 서버 시도 제한: `failed_attempts`, `locked_until`. 5회 실패 → 30초, 이후 지수 증가.
  - **L2(선택, 강한 보호):** 세션 단위 해제 표 `archive_unlocks(session_id, user_id, expires_at)` + `notes`·`archive_tabs` RLS에 "PIN을 켠 사용자는 현재 세션(`auth.jwt()->>'session_id'`)의 해제 기록이 유효할 때만 읽기" 조건. 기기별 잠금을 서버가 강제한다. 홈 최근 노트·명령 팔레트 검색에도 똑같이 걸리므로 L1 뒤 별도 판단.

### 4.5 아카이브 데이터 조회 (R6·R8) — P0 ✓
- `prefetchArchive` → `fetchAllNotesDirect()`는 모든 탭 노트를 `select('*')`로 최대 5,000행 받는다(`content_data` JSONB 통째). `fetchItems`도 탭 전체를 `select('*')`.
- `notes`에는 PK 외 인덱스가 없다(S0 실측 확정). `tab_id`·`user_id` 필터가 순차 스캔 + 행마다 RLS 평가가 되고 큰 JSONB의 TOAST 해제가 겹친다. S0 실측 결과 현재 운영 `notes`는 **52행(평균 557B, 최대 1,730B)**이므로, 현재 체감 장애의 주원인은 1MB 본문이 아니라 R1·R3·R4·R7 복합 현상이다. 다만 데이터 증가 대비 및 인덱스 0개 해소를 위해 S2 최적화를 유지한다.
- 직접 조회가 실패하면 서버 액션(`getArchiveNotes`)으로 다시 시도하고 15초 제한(`withReadTimeout`)을 둔다. `Promise.race`는 진행 중인 서버 액션 HTTP 요청을 끊지 못한다(△). 최악은 15초 + 대기열 + 15초다.
- **탭 바 갇힘(R8):** `fetchTabs()`는 탭 목록을 받아도 활성 탭 본문 조회(`fetchItems`)가 성공해야만 `isPrefetched: true`를 세운다. 활성 탭 ID는 localStorage에 남아 있으므로 **큰 노트 탭 하나가 실패하면 다음 진입부터 계속 탭 바 전체가 스켈레톤**이고 다른 탭으로 옮길 수도 없다.
- `fetchTabs`는 탭을 받은 뒤에야 활성 탭 노트를 요청한다(직렬). 같은 결과 비교에 보드 전체를 `JSON.stringify`로 두 번 직렬화한다.
- **개선:**
  1. **목록/본문 분리.** 목록은 `id, tab_id, tags, is_pinned, updated_at, title:content_data->>title, position:content_data->position` 같은 가벼운 열만(PostgREST JSON 경로 선택). 본문은 노트를 열 때 `id`로 1건. 미리보기가 필요한 보드(Masonry·Journal)는 생성 열 `preview`(앞 200자).
  2. 4.4·3.3절 인덱스.
  3. 탭 목록 성공 즉시 `isPrefetched = true`로 탭 바를 연다. 본문 실패는 **그 탭만** 오류·재시도 표시.
  4. 탭·활성 탭 노트를 병렬 조회. 서버 액션 대체 경로를 없애고 같은 직접 조회를 1회 재시도(`AbortSignal`로 실제 취소)한 뒤 오류 표시.
  5. ~~비교는 `id + updated_at` 목록으로.~~ **(13절 정정: `notes`에는 `updated_at` 갱신 트리거가 없어 내용을 고쳐도 값이 그대로다. 트리거 마이그레이션 전까지는 현행 내용 비교를 유지한다. 3.4-2의 "`updated_at`으로 자기 반향 판정"도 같은 전제가 필요하다.)**
  6. 홈의 아카이브 사전 로딩 제거(PIN 뒤로 이동).

### 4.6 저장 1회가 부르는 요청 증폭 (R7) — P0 ✓
타이핑을 500ms 멈출 때마다 지금은 다음이 일어난다.

| 순서 | 일 | 근거 |
|---|---|---|
| 1 | 서버 액션 `updateArchiveNote`(대기열 진입, 전체 `content_data` 전송) | `useArchiveStore.ts:430-453` |
| 2 | 프록시 `getUser()` 왕복 | `middleware.ts:44` |
| 3 | 액션 내부 `getUser()` + `update … select().single()`(전체 행 반환) | `actions/archive.ts:120-135` |
| 4 | `REPLICA IDENTITY FULL`로 이전·이후 JSONB가 WAL → Realtime 전송 | `20260626020000_enable_realtime.sql:50-51` |
| 5 | Realtime `notes` 변경 → 250ms 뒤 `fetchTabs()` → `archive_tabs select *` → 활성 탭 `notes select *` + `JSON.stringify` 비교 | `CalendarClient.tsx` `db_realtime` `table: 'notes'` |
| 6 | 스토어 `set()`마다 persist가 `spreadsheetData` 포함 전체를 localStorage에 동기 기록 | `useArchiveStore.ts:563-569` |

- 문서 보드는 평문 `content`와 Tiptap JSON `data.contentJSON`을 **이중 저장**한다(△ `DocumentBoard.tsx:349-351`). 북마크 확장은 파비콘 data URI를 JSONB에 넣을 수 있다(△). `next.config.ts`에 `serverActions.bodySizeLimit`이 없어 본문이 1MB를 넘으면 저장 요청 자체가 실패한다(△ — Next 기본 한도).
- 저장 실패는 `console.error`뿐이라 **조용히 유실**된다 ✓.
- **개선:** 저장은 브라우저 직접 `update`(RLS) 또는 Route Handler 1요청, 반환 열은 `id, updated_at`. 4·5는 3.4절로, 6은 4.7절로 없앤다. 평문 `content`는 검색용 요약(500자)으로 줄이고 정본은 `contentJSON` 하나. 저장 실패는 재시도 큐 + 기존 저장 상태 자리에 "저장 안 됨" 표시. `flushPendingUpdates`·`reorderItems`의 타임아웃 없는 직렬 `await` 루프(△)는 일괄 RPC 1회로.

### 4.7 스프레드시트 데이터 (R9) — P0 데이터 유실 위험 ✓
- `updateSpreadsheetData`는 스토어만 바꾸고 DB에 쓰지 않는다. persist `partialize`가 localStorage에만 남긴다. **다른 기기에서는 보이지 않고, 브라우저 데이터를 지우면 사라진다.**
- localStorage 한도(약 5MB)를 넘으면 대체 경로가 `archive-store` 전체를 지운 뒤 다시 쓴다. 다시 실패하면 탭 설정·보기 설정·스프레드시트가 모두 사라진다. `.xlsx` 가져오기 한 번으로도 넘을 수 있다.
- 스토어의 어떤 `set()`이든 persist가 전체를 동기 `JSON.stringify` → 노트 타이핑마다 큰 시트를 다시 직렬화해 메인 스레드를 막는다.
- `SpreadsheetBoard.tsx:342` `key={workbook-${zoom}}`는 확대 단계마다 FortuneSheet 전체를 다시 마운트한다. `sheetData`가 저장값에 의존해(`:192`) 디바운스 저장 뒤 `data`가 다시 주입된다. **(13절 확인: FortuneSheet `Workbook`은 내부 시트가 비었을 때만 `data`를 읽으므로 재초기화 반복은 없다 — `@fortune-sheet/react` `index.esm.js` `if (_.isEmpty(draftCtx.luckysheetfile))`. 대신 마운트 때 `onChange`가 한 번 불려 편집 없이도 저장이 예약된다.)**
- **개선:**
  1. 시트를 전용 표 `archive_sheets(tab_id PK, user_id, data jsonb, updated_at)`에 저장(행이 크므로 `notes`와 분리). 디바운스 1.5초 유지.
  2. **무손실 이전:** 첫 로드 때 localStorage에 시트가 있고 서버에 없으면 업로드 → 서버 `updated_at` 확인 뒤에만 그 탭 로컬 데이터를 지운다. 양쪽 다 있으면 서버본 유지 + 로컬본을 "복원 사본" 탭으로 남긴다. 실패하면 로컬본을 절대 지우지 않는다.
  3. persist에서 `spreadsheetData` 제외. persist 기록은 idle 디바운스(`requestIdleCallback`).
  4. 확대는 다시 마운트 대신 FortuneSheet 확대 설정 또는 CSS 변환.

### 4.8 보드별 병목 (△ 감사, 착수 시 재확인) — P1
| 보드 | 문제 | 개선 |
|---|---|---|
| Graph | 모든 노트 키워드를 이중 루프 + `includes`로 매칭(`O(N²×W²)`, `GraphBoard.tsx:186-204`) | 역색인 `Map<keyword, Set<id>>`(`O(N×W)`) + idle 계산 또는 Web Worker |
| Canvas | 드래그 매 프레임 `updateItem` → 전체 `items` 복사·구독자 재렌더(`CanvasBoard.tsx:303-315`) | 드래그 중엔 로컬 상태, `onNodeDragStop`에만 저장 |
| Document | `docItem` 변경마다 `JSON.stringify` 두 번 비교(`DocumentBoard.tsx:375-404`), 이모지·수식 라이브러리 정적 import | 버전 번호 비교, 삽입 클릭 시 동적 import |
| Media | 외부 썸네일 평균색 계산(CORS fetch)을 기다림(`MediaBoard.tsx:78-80`) | 계산 결과 저장, 지연 계산 |

### 4.9 잠금 화면 렌더 비용 — P1 ✓
- 블러 3겹: 아래 콘텐츠 `blur-xl` + 애니메이션되는 `backdropFilter: blur(24px)` + 카드 `backdrop-blur-3xl`. 아래에 Tiptap·FortuneSheet·force-graph DOM이 있어 모바일에서 숫자 입력이 끊겨 보인다.
- **개선:** 4.4-L1-1로 아래 콘텐츠를 그리지 않으면 대부분 사라진다. 정적 블러 1겹 + 반투명 배경, `prefers-reduced-motion`이면 애니메이션 생략. `design.md`의 다중 블러 금지 규약과 같은 방향이다.

---

## 5. 5대 기능 전면 보존 정책 및 인사이트·보안 안전 정리

### 5.1 폐기 철회 사유 (불변식)
- S0 운영 DB 실측에서 실사용자 14명(당일 활동 실사용자 A 포함, 11.4절)이 확인됨에 따라, 사용자 결정으로 **아젠다·학교급식정보·기념일 설정·인사이트 대시보드·아카이브 노트 5대 기능의 폐기를 전면 철회**한다.
- 이에 따라 v1에서 계획했던 인사이트 18개 파일 삭제 및 템플릿 모듈 이동(대시보드를 유지하는 상태에서 파일만 이동하면 위험만 있고 이득이 없음)은 **실행하지 않는다.** 관련 라우트·컴포넌트·액션·훅·DB 테이블·컬럼은 모두 100% 보존한다.

### 5.2 인사이트·템플릿 무변경 안전 개선 (Wave 2 — 동기화 커밋 뒤)
기능·화면은 그대로 두고, 동기화 세션 작업이 끝난 뒤 아래 2건만 안전하게 개선한다.
1. **`src/app/actions/insights.ts` `getAllTemplatesSummary`:** 이미 파싱한 `a.startMs`를 재사용해 `getKSTDate(a.start_time)` 중복 호출을 없애고 중복 범위 조건을 통합한다.
2. **`src/app/actions/calendar.ts` 카테고리 색상 연동 버그(✓):** 카테고리 색 변경 시 `activity_templates`에 없는 `category_ids` 열로 `.contains` 조회해 조용히 실패하는 기존 버그를 `template_category_map` 조인으로 수정한다(동기화 커밋 후 독립 수정).

### 5.3 즉시 차단할 P0 미인증 `SECURITY DEFINER` RPC 2건 (W1-SEC, 운영 DB 승인 필요)
기능 보존과 무관하게 `src/` 호출자 0건·외부 노출 상태인 치명적 보안 RPC 2건은 **즉시 단독 차단**한다(S0 실측 11.4절).
1. **`public.get_activity_insights(p_user_id uuid, p_start_date timestamptz, p_end_date timestamptz)`** (`20260525000000_add_activity_templates.sql:41-69`): `SECURITY DEFINER`, `proconfig = null`(search_path 미고정), `auth.uid()` 검증 없음, `proacl`에 `PUBLIC`·`anon`·`authenticated` 모두 `EXECUTE` 허용 → 임의 `p_user_id`로 타인의 활동 집계를 읽을 수 있다.
2. **`public.delete_old_trash_agenda_tasks()`** (`20260602000000_add_agenda_tasks.sql:41-47`): `SECURITY DEFINER`, `proconfig = null`, `auth.uid()` 검증 없음, `proacl`에 `anon`·`authenticated` 모두 `EXECUTE` 허용 → 전체 사용자의 `status = 'trash' AND deleted_at < now() - 3일` 아젠다 행을 영구 삭제한다. UI(`TrashView.tsx:77`)는 **"30일 후 자동 영구 삭제"**를 약속하므로 **비로그인 `anon` 호출 1회로 타인의 3~30일 휴지통 데이터까지 영구 삭제되는 치명적 결함**이다.
3. **실측 근거(S0):** `src/` `.rpc(` 호출 0건, `pg_cron` 0개(`has_cron_ns = 0`), `supabase_functions` 0개, 타깃 테이블 트리거 0건, `public` 뷰 0건, 진행 중인 `20261202000000_p0_security_hardening.sql`에서 두 함수 모두 누락.
4. **조치 (C1·C2):** 사용자 최종 승인 후 마이그레이션 파일 `supabase/migrations/20261201235900_drop_unauthenticated_dead_rpcs.sql`을 생성하고(C2: 동기화 파일 `20261202000000`보다 앞 번호), 공유 트리에서 `supabase db push`를 쓰지 않고(C1) 아래 **단독 멱등 SQL만 운영 DB에 실행**한다.
   ```sql
   BEGIN;
   SET LOCAL lock_timeout = '5s';
   DROP FUNCTION IF EXISTS public.get_activity_insights(uuid, timestamptz, timestamptz);
   DROP FUNCTION IF EXISTS public.delete_old_trash_agenda_tasks();
   NOTIFY pgrst, 'reload schema';
   COMMIT;
   ```
5. **후속 확인:** 아젠다 휴지통의 실제 "30일 후 자동 영구 삭제"를 수행하는 다른 서버/크론 경로가 존재하는지 별도 확인한다(현재 이 RPC 외에는 미확인).

---

## 6. 나의 캘린더 로딩 및 렌더링

### 6.1 첫 화면까지의 요청 순서 (현재)
```
요청 ─▶ proxy getUser(1) ─▶ page.tsx getUser(2) + canUserViewTidyStats(users 조회)
     ─▶ HTML(빈 CalendarClient) ─▶ JS 실행 ─▶ MonthlyView 청크
     ─▶ POST /api/view-data ─▶ proxy getUser(3) ─▶ getCalendarMonthSnapshot getUser(4)
        └ Promise.all: 활동 4쿼리 + exdates(전량) + 읽기전용 링크(전량) + 아젠다 + 학사 + 기념일 + KASI 공휴일(시간 제한 없음)
        └ 기념일 계산(음력 30일이면 예외 → 500 → 재시도 3회)
     ─▶ 동시에: 헤더·위젯·닫힌 모달의 읽기 서버 액션 6~8개가 한 줄로 대기(3.1)
```

### 6.2 병목과 개선 (근거·영향)
| # | 병목 | 근거 | 영향 | 개선 |
|---|---|---|---|---|
| C1 | 음력 30일 기념일 예외로 월 스냅샷 전체 실패 | 7.2 AN2 ✓ | 높음(예방적) | 7.2 |
| C2 | KASI 시간 제한 없음, XML 캐시 오염 위험, 공휴일 1~2년치가 월 응답마다 중복 | 3.8 ✓ | 높음 | 3.8 (C3·C5 반영) |
| C3 | 인증 왕복 4회 | 3.2 ✓ | 높음 | 3.2 |
| C4 | SSR 프리페치 없음 + `ssr: false` 직렬 | 3.5 ✓ | 높음 | 3.5 |
| C5 | 종료된 반복 마스터까지 매달 전량(`recurringMasterQuery`가 `.lt('start_time', end)`만) | ✓ | 높음(오래 쓴 사용자일수록) | `activities.recurrence_until`(RRULE의 `UNTIL`/`COUNT`에서 계산해 저장, 무한 반복은 NULL) + `.or('recurrence_until.is.null,recurrence_until.gte.<start>')` + 3.3 인덱스. 백필은 기존 행에서 계산(무손실) |
| C6 | `activity_exdates`·읽기 전용 `calendar_event_links` 전량 조회 | ✓ (동기화 작업의 미커밋 코드) | 중간 | 기간 필터 + 마스터 ID 범위로 제한, 장기적으로 `get_calendar_month_bundle` RPC 1회로 묶기. **동기화 작업 담당과 합의 후** |
| C7 | 월 보기·주간·목록·학기·홈 캐시 이원화 | ✓/△ | 높음 | 주간·목록·학기·홈도 같은 "기간 스냅샷"(`/api/view-data` `range` 종류 추가)을 쓰게 통일. 주간은 해당 주가 걸친 월 스냅샷을 그대로 재사용 |
| C8 | 월 이동 시 빈 스켈레톤(`placeholderData` 없음) | ✓ `useCalendarMonth.ts` | 중간 | `placeholderData: keepPreviousData` |
| C9 | 변경 1건에 3중 갱신(`revalidatePath('/')` 13곳 + 광역 무효화 + Realtime 자기 반향) | ✓/△ | 높음 | 3.9 + 영향 `monthKey`만 무효화 + 3.4 자기 반향 무시 |
| C10 | `getPendingActivities`가 사용자 전체 일정을 읽어 JS로 거름(△) | `actions/calendar.ts` | 중간 | `NOT EXISTS` RPC |
| C11 | 학기 보기·학사 월 보기: 칸(학기 약 252개 · 학사 42개)마다 `events.filter(isEventOnDay)`, `useMemo` 0개, 매 셀 `new Date()` | ✓ `SemesterView.tsx:86`, `AcademicMonthlyView.tsx:69,71` | 높음(전환 체감) | `calendarUtils.ts`에 `fastDateKey(date)` 및 `indexEventsByDay(events, rangeStart, rangeEnd)` 추가(기존 `isEventOnDay` 시그니처 불변). `{ D \| D ≥ startOfDay(start) ∧ startOfDay(D) < end }`로 100% 동등하게 색인: ms 가산 대신 로컬 달력 `setDate(d.getDate() + 1)`(DST 안전), `[rangeStart, rangeEnd]` 클램핑, 입력 순서 유지, `NaN` 날짜 0건, 같은 날 `end < start` 일치, `TZ=UTC`·`Asia/Seoul`·`America/New_York` 3종 대조 시험 필수. `AcademicMonthlyView`는 **Wave 1A**, `SemesterView`는 **Wave 2** |
| C12 | 월 보기: 호버 툴팁 상태(`activeTooltip`)가 본체에 있어 호버마다 전체 재렌더, FullCalendar에 인라인 콜백 13개 | △ `MonthlyView.tsx:92,358-419` | 중간 | 툴팁을 외부 micro-store + 포털 자식 컴포넌트로 분리(호버 시 `MonthlyView` 커밋 0회). **콜백 구분 규칙(필수):** **이벤트 핸들러 콜백**(`dateClick`, `eventClick`, `eventDrop`, `moreLinkClick`, `eventAllow`, `eventDidMount`, `eventWillUnmount`)만 ref + `useCallback` 고정(핸들러 내부는 최신 상태를 ref에서 읽음). **렌더 콜백 4종**(`dayCellContent`, `eventContent`, `dayCellClassNames`, `dayHeaderClassNames`)은 **절대 ref로 고정 금지**(고정 시 `showHolidays`·`showSaturdayBlue`·`showAnniversaries` 토글 변경이 셀에 반영되지 않음). `formatCalendarDateKey` → `fastDateKey` **(Wave 2)** |
| C13 | 주간 보기: 1분 타이머가 전체 재렌더, 겹침 계산 매번 | △ `WeeklyView.tsx:73-83` | 중간 | `<CurrentTimeLine />` 분리, 주간 그룹·겹침 클러스터링 `useMemo` **(Wave 2)** |
| C14 | 목록·하루 요약·타임라인 메모이제이션 없음, `DaySummarySheet` 닫혀 있어도 월 변환 | △ `ListView.tsx`, `ScheduleTimeline.tsx` | 낮음 | `ListView` `React.memo`/`useMemo` **(Wave 2)**, `DaySummarySheet` 열릴 때 계산. **`ScheduleTimeline.tsx` C6 주의:** `const now = new Date()` 기반 "진행 중" 실시간 판정은 `useMemo([events])`로 묶으면 멈추므로 **메모이제이션 금지**(`design.md:307` 보존 계약; 시각 문자열 포맷만 선택 메모하거나 생략) |
| C15 | 큰 목록 가상화 없음 | △ | 낮음 | 40건 넘는 목록만 `@tanstack/react-virtual` |
| C16 | `CalendarClient` 셸이 다이얼로그·동기화 상태까지 구독 → heartbeat마다 헤더·사이드바 재렌더 | △ | 중간 | `<SyncJobOverlay />`·`<CalendarModals />` 호스트 분리 + `majorViews` `useMemo` (`design.md` Wave 2·동기화 커밋 뒤 **Wave 2**) |
| C17 | 반복 전개가 매번 `rrulestr()` 재파싱 + 시작일부터 순회 | △ `src/lib/sync/rrule.ts`(미커밋) | 중간 | 파싱 LRU 캐시, `DAILY`/`WEEKLY` 시작점 산술 점프 |
| C18 | **클라이언트 번들 위험:** 브라우저에서 쓰는 `expandActivities.ts`가 `src/lib/sync/types.ts`의 `toOccKey`를 가져오는데, 그 파일 첫 줄이 `import { createHash } from 'node:crypto'` | ✓ (미커밋) | 높음(빌드 실패 가능) | `toOccKey`를 `node:crypto` 없는 `src/lib/sync/occKey.ts`로 분리 — **동기화 작업의 착수 조건으로 전달** |
| C19 | **연도 경계 공휴일 누락 3곳:** 학기(2학기 익년 1~2월 신정·설날), 주간(연말/연초 경계 주), 학사 월간(12월 그리드 1월 날짜) | ✓ `SemesterView.tsx:38`, `WeeklyView.tsx:71`, `AcademicMonthlyView.tsx:43` | 높음(정확성) | `useSpecialDays.ts`에 기존 `useSpecialDays(year)` 유지 + `useSpecialDaysForYears(years)` 추가. TanStack Query 5.100 **`useQueries({ queries, combine })`**로 안정 참조 병합(`useMemo` 배열 재할당 방지) 및 `['special-days', year]` 캐시 100% 공유. `AcademicMonthlyView`는 **Wave 1A**, `SemesterView`·`WeeklyView`는 **Wave 2** |
| C20 | 월간 정렬 비교마다 `localeCompare(..., 'ko')` 호출 + 매 비교마다 duration `new Date` 파싱 | ✓ `src/lib/calendarMonth.ts:127-130` | 낮음~중간 | 모듈 상수 `KO_COLLATOR = new Intl.Collator('ko')` 승격 + duration 사전 계산(Schwartzian transform), `formatCalendarDateKey` → `fastDateKey`, `tests/calendar-month.test.ts` 순서 불변 유지 **(Wave 2)** |
| C21 | `CalendarHeader` 내 `SpotlightSearch` 상시 마운트 | ✓ `CalendarHeader.tsx` | 낮음 | `design.md` Wave 2에서 헤더(652줄 → 52px 단일 툴바) 전면 재작성 및 팔레트 통합 예정이므로 별도 PR을 만들지 않고 **"`next/dynamic({ ssr: false })` + 열림 시 조건부 마운트"를 `design.md` Wave 2 요구사항으로 이관** |

> **번들 최적화 확인(`next.config.ts`):** `node_modules/next/dist/docs/.../optimizePackageImports.md` 직접 확인 결과 `lucide-react`·`date-fns`·`recharts`는 Next 16.2.6 기본 자동 최적화 패키지에 이미 포함되어 있으므로 `next.config.ts` 수정은 불필요하다.

### 6.3 검증
- 네트워크 폭포에서 `/` → `/api/view-data` 직렬 구간이 사라지고(SSR 프리페치), 읽기 서버 액션 0건.
- 월↔주간 전환 시 추가 요청 0건, 일정 1건 드래그 시 `/api/view-data` 1회.
- `EXPLAIN (ANALYZE, BUFFERS)`로 월 스냅샷 쿼리들의 스캔 행 수·버퍼 전후 비교, 응답 KB 전후 비교.
- React DevTools Profiler: 호버 시 `MonthlyView` 커밋 0회, 학기 보기 렌더 10ms 이하.
- 벤치마크: 3년 전에 시작한 매일 반복 10건 기준 `expandActivities` 시간.
- 단위 시험: `indexEventsByDay` vs `isEventOnDay` 3종 시간대(`UTC`·`Asia/Seoul`·`America/New_York`) 무작위 대조 통과, `sortCalendarEventSummaries` 순서 불변.

---

## 7. 기념일 — 나의 캘린더 · Google · Naver

### 7.1 현재 구조 ✓
- 저장: `anniversaries(preset_type, title, base_date DATE, is_lunar, calculation_rule JSONB, deleted_at)`. CRUD는 서버 액션 없이 브라우저에서 직접(`AnniversarySettingsView.tsx`, `useDataHub.ts`).
- 표시 경로가 **둘**:
  - 월 보기: 서버 `getCalendarMonthSnapshot`이 `calculateOverlays`로 `source: 'anniversary'` 요약을 합친다(`deleted_at` 필터 있음).
  - 주간·목록·학기·홈·위젯: 브라우저 훅 `useAnniversaryOverlay`·`useUpcomingAnniversary`가 따로 조회·계산하고 `as unknown as Activity[]`로 섞는다(`deleted_at` 필터 없음).
- 외부 반영: **없음.** v1(`src/lib/google/exportJob.ts`)도 v2(`20261202010000` 트리거·`private.calentask_enqueue_sync()`·`hub.ts`)도 `activities`(`type = 'EVENT'`)만 읽고, `calendar_event_links.activity_id`는 `activities(id)` FK다(△ 감사, 동기화 경로 기념일 언급 0건은 ✓). 하이브리드 PRD도 범위 밖으로 명시했다(`PRD_HYBRID_CALENDAR_SYNC.md:6,116`). **"Google·Naver에 반영이 안 된다"는 결함이 아니라 기능 부재다.**
- 이름 혼동(△): 캘린더 설정의 "기념일 표시"(`showAnniversaries`)는 사용자 기념일이 아니라 법정 기념일(`specialDays` `type === 'anniversary'`) 토글이다. 문구를 "법정 기념일 표시"로 바로잡는다(디자인 유지, 문구만).

### 7.2 확정 결함 — Wave 1B 핫픽스
| # | 결함 | 근거 | 수정 |
|---|---|---|---|
| AN1 | 삭제(휴지통)한 기념일이 주간·목록·학기·홈·D-Day 위젯·폭죽에 계속 보인다 ✓ **(S0 실측: `deleted_at IS NOT NULL` 9건 실존으로 현재 실제 발생 중)** | `useAnniversaryOverlay.ts:18-21`, `useUpcomingAnniversary.ts:14-17`, S0 실측 | `.is('deleted_at', null)` 추가. 근본은 AN5 |
| AN2 | **음력 30일 기념일 하나가 월 보기 전체를 실패시킨다.** 작은달이면 `Lunar.fromYmd(y, m, 30)`이 예외(실측: `Error: only 29 days in lunar year 2025 month 2`). `calculateOverlays`는 범위 앞뒤 해까지 모두 계산한 뒤에야 범위를 거르므로 큰달·작은달이 번갈아 오는 한 **거의 모든 달**에서 터진다. 예외 → `getCalendarMonthSnapshot` → `/api/view-data` 500("화면 데이터를 불러오지 못했습니다.") → 재시도 3회(약 7초) → 월 보기 오류 ✓ **(S0 실측: 운영 음력 기념일 0건 → 예방적 핫픽스)** | `anniversaryCalculator.ts:58-63`, `actions/calendarMonth.ts` `anniversaryEvents` `flatMap`, `app/api/view-data/route.ts:15-28`, S0 실측 | ① 그달 일수(`LunarMonth.fromYm(y, m).getDayCount()`)를 넘으면 말일로 보정(한국 관례) ② `calculateOverlays` 안에서 기념일 1건 실패가 전체를 깨지 않게 건별 `try/catch` + 오류 기록(동기화 작업이 고치는 `calendarMonth.ts`를 건드리지 않고 계산기 파일만 수정) ③ 범위 밖 해는 계산하지 않음 |
| AN3 | 윤달을 표현할 수 없고, 음력 2월 29일·30일은 아예 입력할 수 없다 ✓ | 양력 날짜 칸 + `DATE` 열에 음력 월·일을 넣는 구조, 윤달 열 없음. `fromYmd`는 음수 월로 윤달을 받는다(실측: `fromYmd(2025,-6,1)` → 2025-07-25) | `lunar_month SMALLINT`, `lunar_day SMALLINT`, `lunar_leap_month BOOLEAN` 추가(기존 `base_date`에서 무손실 백필) + 음력 입력 UI(월·일 선택 + 윤달 체크, 기존 폼 디자인 유지). 윤달이 없는 해는 평달로 보정 |
| AN4 | 양력 2월 29일 처리가 갈린다: 매년 반복은 JS `Date` 넘침으로 평년 3월 1일, 매월 반복은 2월 28일(△) | `anniversaryCalculator.ts` `YEAR`·`MONTH` 분기 | 정책 열 `leap_day_policy('FEB_28'·'MAR_1')`, 기본 `FEB_28`(한국 관례) |
| AN5 | 계산 경로가 둘이라 결과가 갈린다(필터·시간대·범위 처리) ✓ | 7.1 | 모든 보기를 서버 기간 스냅샷 1곳(6.2 C7)에서 계산. 브라우저 훅은 결과만 소비 |
| AN6 | 실행 환경 시간대 의존: `new Date('YYYY-MM-DD')`(UTC 자정)를 로컬 메서드로 읽고, `new Date(y, m, d)`(로컬 자정)를 ISO로 바꾼다. 서버(UTC)와 브라우저(KST) 결과가 같은 건 우연이다 ✓ | `anniversaryCalculator.ts:80,90-104` | 계산기를 순수 날짜 키(`YYYY-MM-DD`) 정수 연산으로. 하이브리드 PRD 6.3 KST 부동 전개와 같은 원칙. 시험은 `TZ=UTC`·`Asia/Seoul`·`America/New_York`에서 같은 결과 |
| AN7 | 주간·목록·학기에서 기념일을 누르면 일반 일정으로 오인해 편집·삭제 UI가 뜨고 복합 ID로 실패(△) | `EventDetailPopover.tsx:98-101`, `LegacyCalendarViews.tsx:71` | `type === 'ANNIVERSARY_OVERLAY'` 판정 → 읽기 전용 + "기념일 설정에서 관리". AN5 뒤에는 `source: 'anniversary'` 하나로 |
| AN8 | 월 보기에서 기념일 상세(`getCalendarEventDetail`)는 `'anniversary'` 분기가 없어 `null` → 팝오버 지연·오류(△) | `actions/calendarMonth.ts` `getCalendarEventDetail` | 요약 정보만으로 즉시 표시(서버 왕복 생략) |
| AN9 | 기념일 저장·삭제·Realtime 뒤 `['calendar-month']`·`['upcoming-anniversary']` 무효화 누락(△) | `AnniversarySettingsView.tsx`, `useDataHub.ts` | `queryDependencies`에 `anniversaries → calendar-month, upcoming-anniversary` 전파 등록 |
| AN10 | 설정 카드 상단 "D+N"이 음력·사용자 정의 반복을 양력으로 계산(△) | `AnniversarySettingsView.tsx:167-182` | 같은 계산기 사용 |
| AN11 | 클라이언트 훅이 조회마다 `auth.getUser()` 왕복, `[...all, ...overlays]` 반복 복사(`O(K²)`) ✓/△ | `useAnniversaryOverlay.ts:16,35-38` | 3.2-4, `flatMap` |

### 7.3 외부 반영 설계 — S6 (하이브리드 허브 P3 이후)

#### 7.3.1 두 안 비교
| | 안 A — 파생 `activities` 행(감사 제안) | **안 B — 허브 투영(권고)** |
|---|---|---|
| 방식 | 기념일마다 시스템 관리 `activities` 행(`source_kind='anniversary'`)을 만들어 기존 트리거→outbox→어댑터를 그대로 탄다 | 기념일을 `activities`에 넣지 않고, 허브가 기념일에서 바로 `LocalSeries`(어댑터 입력 정규화 모델, `src/lib/sync/types.ts:157`)를 만들어 어댑터에 넘긴다 |
| 재사용 | 트리거·outbox·어댑터·링크 100% | 어댑터·outbox·워커 재사용, 링크 표에 열 1개 추가 |
| 위험 | `activities` 조회 **90곳 / 10파일**에 "파생 행 제외" 필터가 필요. 하나라도 빠지면 이중 표시·편집 가능·미분류 목록·휴지통·검색·통계 오염 | 허브에 "push 전용" 분기 추가(pull 없음) |
| 화면 | 동기화 켠 기념일은 오버레이를 끄고 파생 행을 보여 줘야 해 표시 경로가 다시 둘 | 화면은 7.2 AN5의 서버 계산 1경로 유지 |
| 하이브리드 작업 충돌 | `activities` 계약 변경 → 진행 중인 작업과 정면 충돌 | additive(새 열·새 분기) |

**권고: 안 B.** 사용자가 원하는 "나의 캘린더에 제대로 맞물림"은 화면 정본이 하나여야 하고, 동기화 작업이 `activities` 계약을 굳히는 중에 그 표에 시스템 행을 섞는 것은 가장 위험하다. 감사가 제안한 정본 우선 규칙·롤링 윈도우·외부 표현 규칙은 안 B에 그대로 가져온다.

#### 7.3.2 안 B 상세
- **원칙:** 기념일은 Calentask가 정본이다. 외부는 **읽기 전용 투영**(외부 수정은 가져오지 않음). 끄면 투영한 일정만 지운다(사용자 일정에 손대지 않음).
- **대상 캘린더:**
  - Google: 전용 보조 캘린더 "Calentask 기념일"을 만든다(Google 연결은 `can_create_calendar: true`, 기존 코드도 `calendars.insert` 사용 ✓).
  - Naver: 연결 기능값이 `can_create_calendar: false`(✓ `api/calendar/connections/naver/route.ts:147`)라 새 캘린더를 만들지 않는다. 사용자가 고른 기존 쓰기 가능 캘린더(기본: 기본 쓰기 캘린더)에 넣고, UID 접두어 `anniv-`와 `CATEGORIES:Calentask 기념일`로 구분한다.
- **표현 규칙:**
  | 종류 | 외부 표현 |
  |---|---|
  | 양력 매년(생일·결혼기념일, `RECURRENCE`/`YEAR`) | 종일 반복 1건 `RRULE:FREQ=YEARLY;INTERVAL=N` |
  | 양력 2월 29일 | `leap_day_policy`대로 롤링 윈도우 개별 일정(RFC 5545 `FREQ=YEARLY` + `DTSTART:…0229`는 평년에 발생하지 않음) |
  | 음력 매년(윤달 포함) | `RSCALE=CHINESE`(RFC 7529)는 Google API·`rrule`·`ical.js`가 지원하지 않고 Naver 처리도 보장되지 않는다 → **롤링 윈도우(올해~+3년, 상한 60건) 개별 종일 일정** |
  | 일수·개월·주차 마일스톤 | 개별 종일 일정(롤링 윈도우). 매주·매월 표시는 기본 끔(외부 캘린더 소음 방지) |
  | 월급일(주말 회피) | RRULE로 표현 불가 → 12개월 개별 일정 |
  | `D_DAY`·`YEAR_MONTH_DAY` | 기준일 1건 |
- **데이터(additive):**
  - `anniversaries`: `sync_to_external BOOLEAN DEFAULT false`, `sync_horizon_years SMALLINT DEFAULT 3`, (7.2의 음력·윤달·윤일 열).
  - `calendar_event_links`: `anniversary_id UUID NULL REFERENCES anniversaries(id) ON DELETE CASCADE`, `anniversary_slot TEXT NULL`(예: `lunar:2027`, `milestone:1000d`, `series`), 제약 `CHECK (num_nonnulls(activity_id, anniversary_id) = 1)`, 부분 유니크 `(connection_id, anniversary_id, anniversary_slot) WHERE anniversary_id IS NOT NULL`. `activity_id`의 NOT NULL을 푸는 것은 하이브리드 담당과 합의(대안: 기념일 전용 링크 표 `calendar_anniversary_links`).
  - outbox: `entity_kind TEXT DEFAULT 'activity'` + `anniversary_id`. `anniversaries` AFTER 트리거가 `sync_to_external`인 행 변경을 적재.
- **워커:** 기념일 항목을 꺼내면 → 7.2 계산기(순수 날짜 키)로 슬롯 목록 계산 → 링크 표와 비교 → 새 슬롯 생성·바뀐 슬롯 제자리 수정·빠진 슬롯 삭제 → 각 슬롯을 `LocalSeries`(종일 `VALUE=DATE`, 배타적 `DTEND`)로 만들어 `adapter.pushActivity`.
- **식별자:** `ical_uid = anniv-<anniversary_id>-<slot>@calentask`. 결정적이라 재시도·중복에 안전하다.
- **정본 우선:** 원격에서 고치면 다음 대조 때 덮어쓴다. 원격에서 지우면 무한 재생성하지 않고 `sync_state = 'remote_deleted'`로 두고 설정 화면에 "다시 보내기"를 보인다.
- **롤링:** 일 1회 크론(기존 `renew-watch` 또는 `sync-poll`에 합침)이 연 경계에서 다음 해 슬롯을 적재한다.
- **Naver 특이점:** 쓰기 응답 ETag 없음·`If-Match` 불일치 시 500(`CALDAV_HYBRID_SYNC_DECISIONS.md`)이므로 조건부 쓰기 없이 "UID 기준 덮어쓰기 + 주기적 전체 대조"로 단순화한다(투영은 정본 우선이라 충돌 판정이 필요 없다).
- **UI:** 기념일 카드에 "Google·Naver에 표시" 토글(연결된 계정만), Naver는 대상 캘린더 선택. 기존 설정 카드 디자인을 따른다.
- **검증:** `tests/anniversary-calculator.test.ts`(음력 작은달 30일 보정, 윤달 보정, 2/29 정책 2종, 시간대 3종 동일 결과), `tests/anniversary-projection.test.ts`(슬롯 diff·고아 0건·멱등성·`icsCore` 왕복·원격 삭제 시 재생성 0회), Google·Naver 실기 각 1건(고유 UID 생성 → 확인 → `finally` 삭제, 하이브리드 PoC 원칙과 같음).

---

## 8. 유령 코드·임시 파일·리팩터

### 8.1 정리 대상 (△ 감사, Claude 일부 재확인)
| 구분 | 대상 | 조치 |
|---|---|---|
| 미사용 UI | `src/components/ui/command.tsx`, `ui/input-group.tsx` | **`ui/command.tsx` 삭제 금지**(`design.md:276`이 `<GlobalCommandPalette />` 기반으로 사용 예정). `ui/input-group.tsx`만 실제 사용처 확인 후 정리 |
| 명령 팔레트 3중 | `ui/CommandPalette`(전역, `Cmd+K`) ✓ · `archive/CommandPalette`(`ArchiveNotesView` 안, 역시 `Cmd+K`) ✓ · `archive/ArchiveCommandPalette`(`/archive` 레이아웃, "Dummy implementation", 역시 `Cmd+K`) ✓ → SPA 아카이브 보기에서 `Cmd+K`를 누르면 **두 팔레트가 동시에 열린다.** `archive/CommandPalette`의 "빠른 액션" 3개는 `onSelect`가 없다(△) | **Wave 1B:** `archive/CommandPalette`의 중복 `Cmd+K` 제거. **S7:** 전역 팔레트 하나로 합치고(`design.md` Wave 2 통합) 아카이브 명령은 그 안의 그룹으로 |
| 레거시 경로 | `/archive/agenda/page.tsx`는 하드코딩 더미 데이터 프로토타입(△). 진입은 `useGlobalShortcuts`의 `Cmd+2` → `router.push('/archive')` 1곳 | `Cmd+2`를 `setViewMode('archive_notes')`로 바꾼 뒤 `/archive/*`·`ArchiveSidebar`·`ArchiveCommandPalette` 제거(4.2 이중 오버레이 제거 후 정리) |
| 이름만 Legacy | `LegacyCalendarViews.tsx`(주간·목록·학기 활성 렌더), `WeeklyView.tsx` | **삭제 금지.** 6.2 C7 통일 뒤 `CalendarRangeViews.tsx`로 개명 |
| 커밋된 산출물 | `supabase/.temp/*`(`pooler-url`·`linked-project.json` 포함) ✓, `supabase/.branches/_current_branch`(△) | `git rm --cached` + `.gitignore` 등록 |
| 문서·설정 | `REFACTORING_REPORT.md`(루트 일회성 보고서) → `docs/`로 이동. `TESTING.md`에 테스터 계정 비밀번호가 평문으로 있다(△) → 값을 지우고 Bitwarden(`dev`)에서 꺼내 쓰도록 안내. `.vscode/launch.json` 기본 템플릿(△) | 이동·정리 |
| 스크립트 | `scripts/recovery/diagnose.sql`(개인 이메일 하드코딩 △), `scripts/recovery/restore_sync_deleted_activities.sql`(일회성 완료 △), `scripts/start-chrome-debug.ps1`(Windows 전용) | 이메일을 매개변수로 바꾸거나 삭제. 복구 SQL은 `docs/` 기록으로 옮긴 뒤 삭제 |
| `public/assets/` 샘플 5개 | 코드 참조 0건, 2026-07에 사용자가 "수동 시험 픽스처로 유지" 결정 | 유지하되 **공개 경로**(누구나 URL로 받음)이므로 개인정보 포함 여부를 확인하고, 있으면 `tests/fixtures/`로 이동 |
| 의존성 | 중복·불필요: `playwright`(`@playwright/test`가 포함), `postinstall-postinstall`(Yarn v1 전용). 선언 없이 import: `zod`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/extension-bullet-list`·`ordered-list`, `@next/env`(△) | 제거·명시 추가. `@fortune-sheet/react`는 패치(`patches/@fortune-sheet+core+1.0.4.patch`, 한글화·폰트, **삭제 금지**)와 맞게 `"1.0.4"` 고정 |
| 죽은 DB 함수 | `get_activity_insights`, `delete_old_trash_agenda_tasks` (5.3절) | **W1-SEC 즉시 단독 `DROP FUNCTION`**(사용자 승인 필요) |
| 진단 SQL | `scripts/sync-diagnostics.sql`(동기화 작업 신규) | 동기화 작업 소유, 손대지 않음 |

### 8.2 순서와 검증 (위험 낮은 것부터)
1. 산출물·일회성 스크립트·문서 정리 → `git status`, `git ls-files`.
2. 의존성 정리(`ui/command.tsx` 보존) → `npm install`(패치 적용 확인) + `npx tsc --noEmit` + `npm run build`.
3. 명령 팔레트·레거시 `/archive/*` 통합(`design.md` Wave 2 조율) → `Cmd+K` 단일 열림, `Cmd+2`, 아카이브 노트·아젠다 동작 확인.
4. `src/types/supabase.ts` 재생성(하이브리드 동기화 커밋 + W1-SEC 반영 뒤 1회) 및 `actions/calendar.ts` `category_ids` 버그 수정(5.2절) → 스키마 비교 + `npx tsc --noEmit`.

---

## 9. 단계별 실행 계획

### 9.0 3갈래 병렬 세션 소유권·마이그레이션 드리프트 안전 규칙 (필수)

1. **작업 트리 격리 규칙 (하이브리드 동기화 미커밋 56파일 충돌 방지):**
   - 현재 `main` 공유 작업 트리에는 하이브리드 동기화 세션의 미커밋 56개 파일이 존재한다(`git status`). 공유 트리에서 `tsc`나 빌드를 돌리면 동기화 작업의 미완성/변경분과 섞여 실패 원인을 가를 수 없다.
   - 따라서 **Wave 1B·Wave 1A 코드 작업은 `main` HEAD 기준 별도 `git worktree`에서 실행**한다(`npm ci` 등 무거운 작업은 `resource-guard` 사용). 반영 시에는 겹치지 않는 파일만 선별 반입(cherry-pick)하거나 브랜치 푸시 후 통합한다.
   - 문서(`docs/PRD_PERFORMANCE_OPTIMIZATION.md`)는 충돌이 없으므로 `main`에서 단독 스테이징(`git add docs/PRD_PERFORMANCE_OPTIMIZATION.md`)으로만 다룬다.
2. **운영 DB 마이그레이션 드리프트 및 `db push` 금지 규칙 (C1·C2):**
   - **공유 작업 트리에서 `supabase db push` 절대 금지 (C1):** `supabase/migrations/` 폴더에 동기화 세션의 미커밋 파일 4개(`20261202000000`~`20261202030000`)가 있으며, `p0_security_hardening.sql`은 **"반드시 P0 코드 배포 완료 후 실행"**을 전제한다. `supabase db push`는 git 상태와 무관하게 폴더 내 모든 파일을 반영하므로 오작동한다.
   - **마이그레이션 드리프트 정합 (S0 확인):** `supabase_migrations.schema_migrations`는 `20260627000000`에서 멈춰 있고 `20260825000000`~`20260826010000` **6건**이 수동 적용 상태다(11.4절). 특히 **`20260825030000_reset_bad_calendar_backfill.sql`은 데이터 `UPDATE`이므로 재실행 절대 금지.** 다음 `db push` 전 6건 모두 `supabase migration repair --status applied <version>`으로 이력만 정합한다.
   - **W1-SEC 마이그레이션 번호(C2):** `20261202000000`보다 앞선 **`20261201235900_drop_unauthenticated_dead_rpcs.sql`**로 생성하여 동기화 번호(`20261202*`)와 이력 순서 충돌을 피하고, 운영 DB에는 사용자 승인 후 **해당 멱등 SQL만 단독 실행**한다.
3. **`design.md` Phase 2와의 파일 소유권 경계표:**
   - **Wave 1B·1A 선행 대상**(`AcademicMonthlyView.tsx`, `ScheduleTimeline.tsx`, `PinPadOverlay.tsx`, `archive/CommandPalette.tsx`): `design.md` Phase 2 Wave 3·4 시작 전 커밋하고, `className`·JSX 시각 구조를 절대 변경하지 않는다.
   - **`design.md` Wave 2 이관 대상**: `CalendarHeader.tsx`(`SpotlightSearch` 동적 import·조건부 마운트, 6.2 C21) 및 `CalendarClient.tsx` 셸 리팩터는 `design.md` Wave 2(52px 단일 툴바 + 팔레트 통합) 및 동기화 커밋 완료와 합친다.
   - **보존:** `src/components/ui/command.tsx`(`design.md:276` `<GlobalCommandPalette />` 기반).

### 9.1 단계표

각 단계는 독립 커밋 단위이고, 단계 안에서도 항목별로 따로 되돌릴 수 있게 나눈다. "파일 충돌" 열은 2026-12-01 기준 하이브리드 동기화 작업의 미커밋 56개 파일과 겹치는지다.

| 단계 | 항목 | 파일 충돌 / 실행 위치 | 검증 |
|---|---|---|---|
| **S0 (완료)** | 11.3절 읽기 전용 SQL 실행·기록(인덱스·정책·행 수·노트 크기·음력 30일·상위 쿼리·미인증 RPC 2건·REPLICA IDENTITY·드리프트 6건) | 없음(**완료**, 11.4절 기록) | 결과 기록 완료 |
| | JWT 비대칭 키 전환 **[사람 작업, 대시보드]** · 2절 브라우저 기준선 측정 | 없음(대기) | 전환 후 `getClaims()` 네트워크 요청 0건 · 수치 기록 |
| **W1-SEC** *(승인 즉시)* | 5.3 미인증 `SECURITY DEFINER` RPC 2건(`get_activity_insights`, `delete_old_trash_agenda_tasks`) 단독 `DROP FUNCTION` + 마이그레이션 파일 `20261201235900` (`supabase db push` 금지) | 없음(단독 SQL, C1·C2) | `pg_proc` 0건 · `NOTIFY pgrst` · 기존 앱 정상 |
| **Wave 1B** *(격리 worktree, 1A보다 먼저, 항목별 분리 커밋)* | ① `7.2 AN1` 삭제 기념일 필터(`useAnniversaryOverlay.ts`, `useUpcomingAnniversary.ts`) | 없음(CLEAN) | 삭제된 기념일 미노출 확인 |
| | ② `7.2 AN2` 음력 말일 보정 + 건별 `try/catch`(`anniversaryCalculator.ts`) | 없음(CLEAN) | `tests/anniversary-calculator.test.ts` |
| | ③ `4.1` PIN `try/finally` + 8초 제한(`PinPadOverlay.tsx`, C7 export/props 불변) | 없음(CLEAN) | 오프라인·500 모킹 1초 내 오류 토스트·재입력 |
| | ④ `4.2` 이중 오버레이 제거(`app/archive/layout.tsx` 래퍼 제거; 더미 `/archive/agenda`는 잠금 해제되며 `/archive`는 notes로 리다이렉트) | 없음(CLEAN) | SPA·`/archive/notes` 키 입력당 1회 검증 |
| | ⑤ `4.3` fail-closed(`checking/locked/unlocked`, `isError` 처리) | 없음(CLEAN) | 조회 실패 시 잠금 유지, 미설정 시 즉시 열림 |
| | ⑥ `4.4-L1-1` 잠금 중 `children` 미렌더(`SettingsModal` 열림/해제 동시 검증) | 없음(CLEAN) | 해제 전 `notes`·`archive_tabs` 요청 0건 + 설정 모달 정상 |
| | ⑦ `8.1` `archive/CommandPalette.tsx` 중복 `Cmd+K` 제거 | 없음(CLEAN) | `Cmd+K` 1개만 열림 *(참고: `main` 푸시 시 운영 자동 배포라면 1B 브라우저 확인 후 푸시)* |
| **Wave 1A** *(격리 worktree, 1B 직후)* | ① **PERF-1:** `specialDays.server.ts`(엔드포인트별 1일 `unstable_cache` + 순수 파서 + 3초 타임아웃 + XML/NODATA 처리 + 5분 실패 캐시) + `holidays/route.ts`(연도 범위 제한 + `Number(null)` 수정 + 폴백 시 503 `no-store`) + `src/proxy.ts` matcher `/api/holidays` 제외 | 없음(CLEAN, C3·C5) | `tests/kasi-parser.test.ts`, 지연 주입 3초 내 폴백, `curl -I` 헤더 |
| | ② **PERF-2:** `useSpecialDays.ts`(`useSpecialDaysForYears` `combine`) + `calendarUtils.ts`(`fastDateKey`, `indexEventsByDay`) | 없음(CLEAN, 기존 `isEventOnDay` 불변) | `tests/calendar-day-index.test.ts`(3-TZ 대조) |
| | ③ **PERF-3:** `AcademicMonthlyView.tsx`(O(N) Map + `todayKey` + `useSpecialDaysForYears`, `className` 불변). `ScheduleTimeline.tsx`는 C6 준수로 제외(또는 시각 포맷만 메모) | 없음(CLEAN, `design.md` Wave 3 전 커밋) | `npx tsc --noEmit` + `npm run build` |
| **Wave 2 (S2)** *(동기화 56파일 커밋·`C18` 분리 뒤)* | 4.5 목록/본문 분리·탭 바 갇힘 해소·병렬 조회 · 3.3 아카이브 인덱스 + `REPLICA IDENTITY DEFAULT` · 4.6 저장 경로 · 4.7 시트 DB 이전(무손실) · 4.8·4.9 보드/블러 | 아카이브 파일은 대체로 무관(단 `CalendarClient.tsx`·`ProfileTab.tsx`·`SettingsModal.tsx`는 동기화 커밋 뒤) | 목록 ≤ 50KB, `EXPLAIN` Index Scan, 저장 1회 요청 1건, Profiler |
| **Wave 2 (S3·S4)** *(동기화 커밋 뒤)* | S3: 3.1 읽기 서버 액션 제거 · 3.2 `getClaims()` · 3.9 `revalidatePath('/')` 제거·`onVisible` 통합 · 3.5 SSR 프리페치 · 3.6 셀렉터<br>S4: `MonthlyView`(툴팁 분리+이벤트 핸들러만 ref+`fastDateKey`), `SemesterView`(O(N) Map+다년 공휴일), `WeeklyView`(`<CurrentTimeLine />`+`useMemo`+다년 공휴일), `ListView`(`React.memo`/`useMemo`), `calendarMonth.ts`(`KO_COLLATOR`+Schwartzian), `insights.ts` `startMs` 재사용, `actions/calendar.ts` `category_ids` 버그, RLS `(select auth.uid())`, `AN3~AN11`, `CalendarHeader`/`CalendarClient` 셸(`design.md` Wave 2 통합) | 동기화 미커밋 파일과 직접 겹침 → **동기화 커밋·`C18` 분리·드리프트 정합 완료 뒤 착수** | 6.3 검증 · Advisor 경고 0건 · `types/supabase.ts` 1회 재생성 |
| **S6** *(허브 P3 뒤)* | 7.3 기념일 외부 투영 | 동기화 모듈(담당과 합의) | 7.3.2 검증 |
| **S7** | 8장 정리(`ui/command.tsx` 보존), 3.7 글꼴, 레거시 `/archive/*` 제거 | `design.md` Wave 2·4와 조율 | 8.2 검증 |

**동기화 작업 쪽에 전달할 착수 조건(이 PRD가 아니라 그쪽 범위):** 6.2 C18 `node:crypto` 분리(`src/lib/sync/occKey.ts`), C6 `activity_exdates`·링크 기간 필터, 드리프트 6건 `migration repair` 정합 후 배포 순서 준수.

---

## 10. 위험과 완화

| 위험 | 완화 |
|---|---|
| 하이브리드 동기화 작업(`56파일`)과 같은 파일을 동시에 고쳐 충돌·덮어쓰기 | 9.0절·9.1절 격리 worktree 및 Wave 1/Wave 2 분할 엄수 |
| 공유 트리 `supabase db push` 오실행으로 미배포 `p0_security_hardening`·드리프트 `20260825030000` 재실행 | 공유 트리 `db push` 금지(C1), 드리프트 6건 `migration repair --status applied` 선행, W1-SEC 파일명 `20261201235900`(C2) 및 단독 SQL 실행 |
| `MonthlyView` 렌더 콜백까지 ref로 고정해 공휴일/토요일 색 토글 미반영 | 이벤트 핸들러 콜백만 ref 고정, 렌더 콜백 4종(`dayCellContent`·`eventContent`·`dayCellClassNames`·`dayHeaderClassNames`) 제외 |
| `PinPadOverlay` 잠금 중 `children` 미렌더로 `SettingsModal` 회귀 | C7 export/props 시그니처 불변 유지 + 설정 모달 열림/잠금 해제 수동·자동 동시 검증 |
| KASI 연 단위 통째 throw 또는 폴백 200 캐시 고정 | `(endpoint, year)` 단위 캐시 + `/api/holidays` 폴백 시 503 `no-store` 반환 + `src/proxy.ts` 제외 |
| fail-closed 전환으로 정상 사용자가 잠금에 갇힘 | "다시 시도"·재설정 경로 유지, 상태 조회 실패율을 PostHog로 관찰(기존 `production` 이벤트 규약 준수) |
| PIN 서버 검증 전환 중 기존 PIN 불일치 | `hash_algo` 열로 SHA-256·bcrypt 둘 다 받고, 성공 때 bcrypt로 다시 저장 |
| 스프레드시트 이전 중 유실 | 서버 확인 전 로컬 삭제 금지, 양쪽 존재 시 복원 사본, 실패 시 로컬 유지 |
| `REPLICA IDENTITY DEFAULT`로 DELETE 처리기 오동작 | 처리기를 `id`만으로 동작하게 먼저 바꾼 뒤 전환 |
| `getClaims()` 전환 후 세션 갱신 누락 | 프록시에서만 갱신을 맡고(쿠키 쓰기), 서버 컴포넌트·액션은 읽기만. 키 전환 전에는 동작 동일(네트워크 검증) |
| RLS 재작성 실수로 권한 누수 | 정책 이름·의미 유지, 적용 전후 `pg_policies` 비교 + 다른 사용자 토큰으로 접근 거부 시험 |
| 인덱스 생성이 운영 쓰기를 막음 | `CREATE INDEX CONCURRENTLY`, 사용량 적은 시간 |
| 기념일 외부 투영이 외부 캘린더를 어지럽힘 | 기본 끔, 매주·매월 마일스톤 기본 제외, 롤링 상한 60건, 끄면 투영만 삭제 |
| 성능 목표 미달 | 2절 지표를 단계마다 측정해 다음 단계 우선순위 재조정 |

---

## 11. 검증 계획

### 11.1 자동 시험 (단계별 바뀐 범위만, 커밋 직전 대표 검사 1회)
- 기존: `tests/archive-loading.test.ts`, `note-resource-loading.test.ts`, `view-loading.test.ts`, `calendar-month.test.ts`, `anniversary.spec.ts`(e2e 12케이스), `tidy-stats.test.ts`·`shookshok-stats.test.ts`(통계 로직을 건드릴 때만).
- 신규: `tests/calendar-day-index.test.ts`(`indexEventsByDay` vs `isEventOnDay` 3종 시간대 동등성 + `fastDateKey`), `tests/kasi-parser.test.ts`(HTTP 200 XML 오류·`resultCode='00'`/`'03'`·`items:''`·`totalCount > numOfRows`), `tests/anniversary-calculator.test.ts`, `tests/archive-lock.test.ts`(fail-closed·이중 마운트 없음·실패 후 재입력), `tests/archive-sheets-migration.test.ts`(무손실 이전), S6에서 `tests/anniversary-projection.test.ts`.
- 무거운 검사는 `resource-guard run --profile test|build -- …`로 한 번에 하나.

### 11.2 브라우저 실측 (개발 서버)
2절 표의 지표를 S0 기준선과 단계 완료 때 같은 방법으로 잰다. 화면 크기별 최종 확인은 `aside-qa <개발 URL>`.

### 11.3 운영 DB 읽기 전용 점검 SQL (S0 기준 쿼리)
```sql
-- ① 인덱스 현황
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public'
  and tablename in ('notes','archive_tabs','agenda_tasks','agenda_subtasks','categories',
                    'activity_category_map','activities','activity_exdates','calendar_event_links','academic_sources')
order by tablename, indexname;

-- ② 행마다 auth.uid()를 평가하는 정책
select tablename, policyname, qual, with_check from pg_policies
where schemaname = 'public'
  and (qual ~ 'auth\.uid\(\)' or with_check ~ 'auth\.uid\(\)')
  and coalesce(qual, '') || coalesce(with_check, '') !~* 'select\s+auth\.uid';

-- ③ 노트 규모와 본문 크기
select count(*) as notes, round(avg(pg_column_size(content_data))) as avg_bytes,
       max(pg_column_size(content_data)) as max_bytes
from public.notes where deleted_at is null;

-- ④ 음력 30일 기념일 보유 (AN2 영향 여부)
select count(*) as lunar_day30
from public.anniversaries
where deleted_at is null
  and (is_lunar or calculation_rule->>'unit' = 'LUNAR_YEAR')
  and extract(day from base_date) = 30;

-- ⑤ 누적 시간 상위 쿼리
select left(query, 160) as query, calls, round(mean_exec_time::numeric, 1) as mean_ms,
       round(total_exec_time::numeric) as total_ms
from extensions.pg_stat_statements
order by total_exec_time desc limit 20;

-- ⑥ 위험 함수 권한
select proname, prosecdef, proconfig, proacl from pg_proc
where proname in ('get_activity_insights', 'delete_old_trash_agenda_tasks');

-- ⑦ REPLICA IDENTITY (f = FULL, d = DEFAULT)
select relname, relreplident from pg_class
where relname in ('activities','activity_category_map','agenda_subtasks','agenda_tasks','anniversaries','archive_tabs','categories','notes','user_security_pin');
```
④·⑤는 사용자 데이터 집계라 결과에 개인 식별 정보를 남기지 않는다(개수·시간만 기록).

### 11.4 S0 운영 DB 읽기 전용 실측 결과 (2026-12-01 23:01~23:55 KST, 익명 집계)
`supabase db query --linked`로 운영 DB(`pksjjgogmxoyrvsaqzes`)를 직접 조회해 v1의 DB `[미확인]` 항목을 해소하였다. **개인 식별 정보(아이디·성명·이메일·본문)는 일절 기록하지 않는다(C4).**

| 점검 항목 | 실측 결과 | 설계 영향 |
|---|---|---|
| 사용자 활동 분포 | `auth.users` 총 **175계정** = 테스트·E2E·점검 계정 **161개** + 실사용자 계정 **14명** (`실사용자 A`: **2026-12-01 당일 활동**, 일정 97건·아젠다 5건·노트 1건·NEIS 급식 설정 / `소유자 계정`: 당일 활동, 일정 248건·아젠다 3건·노트 17건·기념일 1건·템플릿 5건·2차 PIN / 나머지 12명: 6~11월 이후 비활성) | **5대 기능 전면 보존 정책 확정 근거** |
| 테이블 규모·노트 크기 | `notes` **52행**(평균 **557B**, 최대 **1,730B**), `archive_tabs` **21행**, `activities` **594행**, `agenda_tasks` **38행** | 1MB 초과 본문이 아닌 R1·R3·R4·R7이 현 장애 주원인 |
| 미인증 `SECURITY DEFINER` RPC 2건 | `public.get_activity_insights(uuid, timestamptz, timestamptz)` 및 `public.delete_old_trash_agenda_tasks()` 모두 `prosecdef=true`, `proconfig=null`, `proacl={=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`. `src/` `.rpc(` 호출 0건 | **W1-SEC 즉시 단독 `DROP FUNCTION` 필수** |
| `REPLICA IDENTITY` | `activities`, `activity_category_map`, `agenda_subtasks`, `agenda_tasks`, `anniversaries`, `archive_tabs`, `categories`, `notes` **8개 모두 `'f'`(FULL)** (`user_security_pin`만 `'d'`) | 3.4절 `DEFAULT` 복원 대상 확정 |
| `pg_stat_statements` 상위 쿼리 | 1위: Realtime WAL 조회(`SELECT wal->>...`) **953,275회 / 평균 5.1ms / 누적 4,823,312ms(≈1.34시간)** · 2위: `SELECT name FROM pg_timezone_names` 1,589회 / 평균 427.0ms / 누적 678,573ms | Realtime/WAL 부하 감소 최우선 입증 |
| 인덱스·RLS·민감 열 | `notes`, `archive_tabs`, `categories`, `agenda_subtasks` **4테이블 PK 외 보조 인덱스 0개**, `activity_category_map` PK 1개뿐 · bare `auth.uid()` RLS 정책 **37건** · `users.google_refresh_token` `authenticated` SELECT=`true`(`20261202000000` 미적용) | S2/S4 인덱스·RLS 보강 근거 확정 |
| 기념일(`anniversaries`) | `is_lunar = true` **0건** · `deleted_at IS NOT NULL` **9건(`EXAM`)** | AN1 유령 노출 현재 발생 중, AN2 예방적 핫픽스 |
| 의존성·보존 데이터 | `pg_cron` 미설치(`0`), `supabase_functions` 미설치(`0`), `public` 뷰 `0건`, 대상 5표 트리거 `0건` · `archive_media`: `calendar/` 2건 4,732,662B(최근 `2026-11-24`) + 아카이브·문서 이미지 5건 1,153,911B · `link_lounge_bookmarks` 60행(소유자 단독, 마지막 `2026-06-19`)·`link_lounge_categories` 9행 | 모두 보존, RPC 2건 DROP 부작용 0건 확인 |
| 마이그레이션 드리프트 6건 | `schema_migrations` 마지막 이력 `20260627000000_add_academic_data` 이후 **6건이 수동 적용 상태**: `20260825000000`(`google_ical_uid`+인덱스 4개 실존), `20260825010000`(`google_sync_jobs` 실존), `20260825020000`(`google_content_hash` 실존), `20260825030000`(데이터 `UPDATE` — 재실행 금지), `20260826000000`(월간 인덱스 실존), `20260826010000`(`mode CHECK (...,'FORCE')` 실존). `20261202000000`~`030000` 4건은 미적용 | 9.0절 `migration repair` 선행·`db push` 금지 근거 |

---

## 12. 후속 검토 · 미확인 목록

### 12.1 미확인
1. Supabase JWT 서명 키 종류(대칭/비대칭).
2. 번들 실제 크기·청크 구성(`npx next experimental-analyze` 미실행), Vercel 콜드스타트·인증 왕복 ms.
3. `RIDIBatang` 글꼴 라이선스의 변환·서브셋 허용 범위.
4. FortuneSheet `data` 재주입이 재초기화를 반복하는지(4.7).
5. Naver CalDAV에서 과거 시작 양력 RRULE의 기간 조회 포함 여부 등 하이브리드 PRD 0.5절 2차 실측 항목(기념일 투영에도 영향).
6. KASI OpenAPI 실제 응답 필드(`header.resultCode`·`totalCount`·NODATA 코드 실호출 1회 확인).
7. Vercel의 `Set-Cookie` 응답 캐시 정책 및 `main` 푸시 시 운영 자동 배포 여부.
8. Supabase CLI에서 원격 이력보다 앞선 마이그레이션 번호 추가 시 `--include-all` 요구 실측 동작.
9. 아젠다 휴지통의 실제 "30일 후 자동 영구 삭제" 구현 경로 존재 여부.
10. `TESTING.md`·`public/assets/` 샘플의 개인정보 포함 여부와 공개 의도.
11. 하이브리드 동기화 미커밋 56파일의 최종 커밋 시점 및 변동 여부.

### 12.2 후속 검토
- SPA → 라우트 기반 RSC + Next 16 `cacheComponents`·`unstable_instant`·`use cache` 전환의 비용·이득.
- Realtime Broadcast from Database 전면 전환(하이브리드 PRD 7.6과 통합 설계).
- 아카이브 L2(세션 단위 서버 강제 잠금).
- 학기 보기 서버 전개 일원화 또는 Web Worker.

---

## 13. 구현 기록 (2026-12-02)

> **기준선:** Wave 1B·1A는 다른 세션이 먼저 구현해 `origin/main`에 올렸다(3cbea2b~bd260e0: W1-SEC 마이그레이션, AN1·AN2, PIN fail-closed `lockPhase`/`archiveLockState.ts`·이중 마운트·잠금 중 미렌더·`Cmd+K` 단일화, KASI 캐시·`/api/holidays`, `useSpecialDaysForYears`·날짜 색인, `AcademicMonthlyView`). 이 절은 그 위에 Claude Opus 5.5가 얹은 추가 수정이다(별도 worktree에서 작업 후 `origin/main` 기준으로 병합, 겹친 24개 파일은 원격 설계를 바탕으로 수동 병합).
> **검증:** `npx tsc --noEmit` 통과 · 전체 단위 시험 128건 통과(동기화·원격 Wave 1 시험 포함, 신규 3파일·변경 3파일) · 원격 `main` 기준 바뀐 파일 56개 린트 신규 문제 0건(180 → 177) · `npm run build` 통과 · 교차 검수 1회(높음 3·중간 3건 모두 반영, 각 건 회귀 시험 추가). 브라우저 실측·e2e(운영 DB에 계정을 만드는 방식)는 **미실행**.

### 13.1 Claude가 추가한 항목
| 구분 | 항목 | 파일 |
|---|---|---|
| R1·4.1 | PIN 확인을 서버 액션(대기열) 대신 `POST /api/archive/unlock`(같은 출처 검사·형식 검증·상수 시간 비교·PIN 켜짐 확인)으로. 호출부는 8초 뒤 요청을 실제로 끊고, 세션 만료(리다이렉트)를 구분 | `api/archive/unlock/route.ts`, `lib/archiveUnlock.ts`, `lib/http/sameOrigin.ts`, `PinPadOverlay.tsx`(원격판 위 확인 호출만 교체) |
| 4.4·R7 | 스토어 단 잠금 게이트(`lockPhase !== 'unlocked'`면 `fetchTabs`/`fetchItems` 생략) — 잠금 중·아카이브를 열지 않은 화면에서 Realtime·새로고침이 부르는 재조회 차단 | `useArchiveStore.ts` |
| 4.5·R8 | 탭 바는 본문 결과와 무관하게 먼저 열고 본문 실패는 그 탭만 오류, 기억한 활성 탭 본문을 탭 목록과 병렬 요청, 죽은 일괄 조회 제거 | `useArchiveStore.ts`, `archive-queries.ts` |
| 4.6 일부 | 노트·탭 수정 저장을 브라우저 직접 갱신(RLS, `id`만 반환)으로 — 대기열·배포 불일치 회피. 생성 중 노트는 생성 완료 뒤 저장(회귀 시험 포함), 잠금 직전 저장(flush)은 생성 대기 뒤의 최신 내용을 보냄, 저장 중 걸린 다음 타이머를 지우지 않음, 저장 실패 알림, 새 노트 생성 실패 시 입력 유지 | `useArchiveStore.ts`, `archive-queries.ts`, `AddNoteDialog.tsx` |
| 4.7 일부·B-036·B-057·B-077 | 스프레드시트 저장 예약 인스턴스별·이탈/확대 전 즉시 저장·가져오기 시 예약 취소와 재마운트, 파일명 로컬 날짜, 빈 리스너 제거. 영속 저장은 바뀐 필드 없으면 생략·400ms 묶음·이탈 시 즉시, 용량 초과 시 기존 저장본 보존 | `SpreadsheetBoard.tsx`, `useArchiveStore.ts` |
| 7.2 AN9·AN11·B-062 | 기념일 공용 조회(로컬 세션·필요 열만·삭제 제외), 설정 저장 뒤 월 보기 무효화, 삭제 오류 표시, 중복 제출 방지, 기준일 시간대 독립 해석 | `anniversaryQueries.ts`, `anniversaryDate.ts`, 기념일 훅 2개, `AnniversarySettingsView.tsx` |
| 3.2 일부·B-008·B-009 | 프록시 `getUser()` → `getClaims()`(대칭 키면 동작 동일), `/recovery` 비로그인 접근, 로그인 상태 `/auth/callback` 튕김 제거, matcher에서 `/api/webhooks`·`/api/cron`도 제외 | `middleware.ts`, `proxy.ts` |
| R1 일부·B-041 | 아젠다 조회 브라우저 직접 조회, 요청 합치기·최신 요청만 반영 | `useAgendaStore.ts`, `lib/agendaQueries.ts` |
| 8.1 ⑦ 보강 | 아카이브 팔레트 빠른 액션 2개 연결(원격은 `Cmd+K`를 전역 팔레트로 단일화), 아카이브 화면 얕은 셀렉터 구독 | `archive/CommandPalette.tsx`, `ArchiveNotesView.tsx` |
| B-052·#3 | SPA 아카이브 잠금 중 전역 단축키 차단, 아카이브 보기 `Cmd+N` 이중 열림 제거, 셀렉터 구독, 자동 잠금 1초 throttle·잠그기 전 저장 | `useGlobalShortcuts.ts`, `useAutoLock.ts` |
| B-046 | 배포 불일치 감지(`unstable_isUnrecognizedActionError`) → "새 버전" 안내 | `lib/deploymentSkew.ts`, `QueryProvider.tsx` |
| 3.8 보정 | 운영 실측: `/api/holidays`가 늘 503·`no-store`(공유 캐시 0%)였다. **원인은 키가 아니라 코드**였다 — 572e037부터 KASI에 없는 오퍼레이션 `getNationalDayInfo`를 불러 게이트웨이가 늘 `NO_OPENAPI_SERVICE_ERROR`("해당 오픈API 서비스가 없습니다")를 돌려줬다(같은 키로 `getHoliDeInfo`·`getRestDeInfo`·`getAnniversaryInfo`·`get24DivisionsInfo` 정상, 키 교체 불필요). 호출을 지웠다(국경일 중 공휴일은 `getHoliDeInfo`에 들어 있다). 또 공휴일(`getHoliDeInfo`) 실패일 때만 503, 장식용 조회만 실패하면 200 + 1시간 캐시. 참고: 설정의 "국경일 표시"는 처음부터 받아 온 자료가 없어 효과가 없었다(별도 판단) | `api/holidays/route.ts`, `lib/specialDays.server.ts` |
| 보안 B-001·B-014 | 이메일 소유 확인 없는 비밀번호 재설정(계정 탈취 가능) 서버에서 중단, 복구 화면 제출 처리 보강 | `actions/recovery.ts`, `recovery/page.tsx` |
| 보안 B-003 | 문서 내보내기 인증·같은 출처·4MB 상한, `<img>`는 따옴표를 인식해 속성을 나눈 뒤 data URI·프로젝트 Storage 공개 객체 src 하나일 때만 허용 속성(src·alt·크기·안전한 style)으로 다시 만듦(값 안의 `src=`·중복 src·문자 참조·안 닫힌 태그 우회 차단), SVG `image`·`picture`·`script`·`style` 등 외부 자원 태그 제거 | `api/export-docx/route.ts`, `lib/docxHtmlSanitizer.ts` |
| 보안 B-010 | 링크 미리보기 DNS 실제 주소 검사(CGNAT·문서용 대역, IPv6는 여덟 워드로 펼쳐 `::ffff:a9fe:a9fe`·`0:0:0:0:0:0:0:1` 같은 다른 표기, NAT64·6to4 안의 IPv4, Teredo까지 판단), 리다이렉트 단계별 재검사, 512KB 상한, 이미지 http(s)만. 기존 `192.0.0.0/16` 차단이 공개 대역(예: 192.0.78.x)까지 막던 과잉 차단은 `/24` 두 개로 바로잡음 | `api/metadata/route.ts`, `lib/ssrfGuard.ts` |
| 보안 B-007·B-012·B-064 | 가입 아이디 중복 확인·로그인 아이디 다듬기(공백 저장 아이디 호환)·계정 연결 중복 검사 보강, 켜진 PIN 덮어쓰기 차단·상수 시간 비교·0행 성공 보고 제거, PIN 변경 시 서버가 현재 PIN을 다시 확인(확인한 PIN을 조건으로 건 갱신, 화면 수정 없이 훅이 확인한 해시를 메모리로만 전달), 아젠다 하위 할 일 인증·식별 열 보호 | `actions/auth.ts`, `signup/page.tsx`, `actions/security.ts`, `hooks/useSecurityQueries.ts`, `actions/agenda.ts` |
| 데이터 B-027 | 삭제 탭 노트의 최근 노트·휴지통 중복 노출, 탭 복구가 따로 지운 노트까지 되살리던 결함 | `archive-queries.ts`, `actions/archive.ts` |
| 4.4-L1-1 | 홈 최근 노트: PIN 사용자는 해제 전 조회·표시 안 함 | `RecentNotes.tsx` |
| 기타 | B-015·B-016·B-040(업로드 고착·리스너 누수), B-030(어제 종일 일정 이월), B-035·B-039(문서 보드 타이머·쪽수), B-037(아젠다 폼), B-038(TimeSelect), B-042(학사일정 경합), B-056(학기 2월 말일), B-066 일부(NEIS 제한 시간·인자 검증), B-069(IP 경로 주입), B-071(SW 캐시 상한), B-072(급식 설정 되돌리기), 서비스 워커 시험의 캐시 이름 보정(원격 `v0.6.0` 변경 반영) | 각 파일 |

### 13.2 확인 결과 · 사람 작업
1. **W1-SEC 운영 반영 확인:** 운영 DB에서 `get_activity_insights`·`delete_old_trash_agenda_tasks` 잔존 0건(2026-12-02 읽기 전용 조회).
2. **NEIS 하드코딩 대체 키(B-066) — 노출된 키로 본다:** 저장소가 공개(PUBLIC)이고 대체 키가 eca95bc(2026-07-06)부터 공개 이력에 남아 있다. 운영에 `NEIS_API_KEY`가 없으면 지금은 이 대체 키로 동작한다. 순서: ① NEIS 오픈API에서 새 키 발급 → ② Bitwarden(운영 값)에 저장 → ③ Vercel `NEIS_API_KEY` 등록·재배포(사람) → ④ 코드의 대체 키 제거(에이전트) → ⑤ 옛 키 폐기. ③ 전에 ④를 하면 급식·학사일정이 멈춘다. 이력에 남은 값은 지워지지 않으므로 ⑤가 실제 조치다. **진행(2026-12-02):** ①·③ 사용자 완료 → ④ 대체 키 제거·키 없으면 503(`/api/neis`) → 운영 호출로 새 키 동작 확인. ⑤ 옛 키 폐기는 사람이 한다.
3. **JWT 비대칭 서명 키 전환(3.2-1):** 전환 뒤 `getClaims()`가 인증 서버 왕복 없이 동작한다. "다른 기기 로그아웃"은 접근 토큰 만료(기본 1시간)까지 늦게 반영된다(민감 액션은 `getUser()` 유지).
4. **비밀번호 재설정 재개(B-001):** 이메일 일회용 코드·링크 흐름(발송 수단 결정 필요)을 마련한 뒤 다시 연다.

### 13.3 남은 일 (Wave 2)
- 링크 미리보기 DNS 재바인딩: 주소 검사 뒤 `fetch`가 이름을 다시 풀 때 다른 주소가 나올 수 있다(검사·연결 사이 경합). 연결 단계에서 검사한 주소로 고정하는 방식은 Wave 2.
- 3.1 나머지 읽기 서버 액션 제거(`useCalendarQueries`·`useDataHub` 등), 3.4 Realtime 재설계(`CalendarClient`), 3.5 SSR 프리페치(첫 화면은 홈 — 쿼리 키를 KST 기준으로 서버·브라우저 일치), 3.9 `revalidatePath('/')` 제거, 6.2 캘린더 렌더·범위 조회, RLS `(select auth.uid())` 재작성·인덱스(마이그레이션), 4.7 시트 DB 이전 후 B-004(로그아웃 시 이전 사용자 데이터 정리), 4.4-L1-2~4 PIN 서버 해시·시도 제한, `notes.updated_at` 트리거, AN3·AN4(2월 29일 정책)·AN5·AN7·AN8·AN10, 감사 원장의 나머지 항목(B-005·B-006·B-013·B-020~B-026·B-029·B-031·B-043~B-045·B-047~B-050·B-053~B-055·B-058~B-061·B-063·B-065·B-067·B-068·B-070·B-073~B-076·B-078~B-080), "환경설정" 빠른 액션(`CalendarClient` 지역 상태).
- UI/UX 세션 몫: 블러·색·아이콘 등 시각 요소, 대화상자 접근성(B-053·B-080), 명령 팔레트 4종 통합(`design.md` 7-2).
