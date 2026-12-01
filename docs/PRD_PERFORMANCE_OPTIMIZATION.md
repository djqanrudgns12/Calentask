# PRD — Calentask 성능·안정성 최적화 및 구조 정리 (v1)

> 작성일: 2026-12-01
> 상태: **v1 확정안 — 전수 감사(Antigravity `gemini-pro-orchestrator-neon`, 읽기 전용, 하위 조사 3갈래 병렬) + Claude Opus 5.5 직접 대조·보강**
> 범위: ① 전 탭 진입 속도·아카이브 노트 장애 ② 인사이트 대시보드 폐기(메타데이터 보존) ③ 나의 캘린더 로딩 ④ 기념일 → 나의 캘린더·Google·Naver 반영 ⑤ 유령 코드·임시 파일·리팩터
> 관계 문서: `docs/PRD_HYBRID_CALENDAR_SYNC.md`(동기화 허브 v2, **구현 진행 중**), `design.md`(UI/UX 리뉴얼 규약, 진행 중), `REFACTORING_REPORT.md`(2026-07 1차 정리)
> 근거 표기: **✓** = Claude가 코드·실행으로 다시 확인함 · **△** = 감사 보고 기준(파일:줄은 감사가 제시, 착수 시 재확인) · `[미확인]` = 운영 DB·실측이 필요함
> 줄 번호: 2026-12-01 작업 트리 기준. 하이브리드 동기화·디자인 리뉴얼 작업이 같은 파일을 고치는 중이라 줄이 움직인다 — **식별자(함수·상수 이름)로 찾는다.** `CalendarClient.tsx`의 Realtime 블록은 `supabase.channel('db_realtime')`, 복귀 처리는 `onVisible`로 찾는다.
> 검증 상태: **문서 작성만 수행.** 빌드·시험·운영 DB 조회·브라우저 실측은 **미실행**. 운영 DB 상태는 마이그레이션 파일 기준 추정이다(11.3절 읽기 전용 SQL로 확인).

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
| R6 | **아카이브 전체 노트를 `select('*')`로 최대 5,000행**(본문 JSONB 포함). `notes`·`archive_tabs`에 PK 외 인덱스 0개 ✓ | `src/lib/archive-queries.ts:51-62`, `migrations/20260531000000_add_archive_notes_agenda.sql` | 아카이브 | P0 |
| R7 | **저장 1회가 요청 4~5건으로 증폭.** 자기 저장이 Realtime으로 돌아와 탭 전체를 재조회. `notes`·`archive_tabs`가 `REPLICA IDENTITY FULL`이라 WAL에 이전·이후 JSONB가 모두 실린다 ✓ | `CalendarClient.tsx` `db_realtime` `table: 'notes'`, `useArchiveStore.ts:430-453`, `migrations/20260626020000_enable_realtime.sql:50-51` | 아카이브 · DB | P0 |
| R8 | **활성 탭 본문 조회가 실패하면 탭 바 전체가 스켈레톤에 갇힌다**(`isPrefetched`가 `false`로 남음, 최대 15초+15초) ✓/△ | `useArchiveStore.ts` `fetchTabs`(`if (… !await get().fetchItems(…)) throw`), `ArchiveNotesView.tsx:295` | 아카이브 | P0 |
| R9 | **스프레드시트가 DB에 저장되지 않는다**(localStorage만). 스토어가 바뀔 때마다 전체 동기 직렬화, 용량 초과 시 저장소 통째 삭제 ✓ | `useArchiveStore.ts:313-315,563-569,584-598` | 데이터 유실 | P0 |
| R10 | **음력 30일 기념일 1건이 월 보기 전체를 500으로 깨뜨린다**(작은달에서 `lunar-javascript` 예외) ✓ 실측 | `src/utils/anniversaryCalculator.ts:58-63`, `node_modules/lunar-javascript/lunar.js:848-859` | 나의 캘린더 | P0 |
| R11 | **공휴일 API(KASI) 호출에 시간 제한이 없다.** 월 스냅샷의 필수 경로라 외부 지연이 곧 캘린더 지연. `/api/holidays`는 캐시 헤더가 없다 ✓ | `src/lib/specialDays.server.ts:30`, `src/app/api/holidays/route.ts` | 나의 캘린더 | P0 |
| R12 | **`get_activity_insights` RPC가 `SECURITY DEFINER`인데 호출자 확인이 없다.** 임의 `p_user_id`로 남의 활동 집계를 읽을 수 있다. 호출자 0건, 진행 중인 보안 강화 마이그레이션에도 빠져 있다 ✓ | `migrations/20260525000000_add_activity_templates.sql:41-69` | 보안 | P0 |
| R13 | 월 스냅샷이 **종료된 반복 마스터까지 매달 전량**, 예외(`activity_exdates`)·읽기 전용 링크를 **기간 조건 없이 전량** 읽는다 ✓ | `actions/calendarMonth.ts` `recurringMasterQuery`(`.lt('start_time', …)`만), `activity_exdates`·`calendar_event_links` 조회 | 나의 캘린더 | P1 |
| R14 | **캐시 이원화 + 3중 무효화.** 월 보기(`calendar-month`)와 주간·목록·학기·홈(`activities`)이 캐시를 공유하지 않고, 변경 1건이 `revalidatePath('/')`(13곳) + 쿼리 전파 + Realtime 자기 반향으로 3번 갱신된다 ✓/△ | `actions/calendar.ts`(`revalidatePath('/')` 13곳), `queryDependencies.ts`, `LegacyCalendarViews.tsx:28-49` | 나의 캘린더 | P1 |
| R15 | RLS 정책 41개가 `auth.uid()`를 행마다 평가, `categories(user_id)`·`agenda_subtasks(task_id)` 등 인덱스 공백 ✓ | `supabase/migrations/*` | 전 탭 DB | P1 |
| R16 | 렌더 병목: `SemesterView` 칸(약 252개)마다 전체 일정 필터 ✓, `MonthlyView` 호버마다 전체 재렌더 △, 셀렉터 없는 Zustand 구독 30곳 ✓ | `SemesterView.tsx:86`, `MonthlyView.tsx:92,358-419`, `useGlobalShortcuts.ts:11-12` | 렌더 | P1 |
| R17 | 본문 글꼴 `RIDIBatang.otf` 1.45MB(OTF·서브셋 없음)를 모든 첫 방문에서 미리 받는다 ✓ | `src/app/layout.tsx:10-14` | 첫 진입 | P1 |
| R18 | **기념일은 어떤 동기화 경로에도 없다**(v1·v2 모두 `activities`만 읽음). 삭제한 기념일이 주간·목록·홈·위젯에 계속 보인다 ✓ | `rg -i anniversar src/lib/sync src/lib/caldav` 0건, `useAnniversaryOverlay.ts:18-21`, `useUpcomingAnniversary.ts:14-17` | 기념일 | P0(표시)·P2(외부) |

### 0.2 실행 순서 요약 (상세 9절)

| 단계 | 내용 | 하이브리드 동기화 작업과의 관계 |
|---|---|---|
| **S0 선행** | 운영 DB 읽기 전용 점검, JWT 비대칭 키 전환(사람), 기준선 측정 | 무관 |
| **S1 긴급 핫픽스** | PIN 멈춤·이중 오버레이·fail-closed, 음력 30일·삭제 필터, KASI 시간 제한·공휴일 캐시, `get_activity_insights` 차단, `Cmd+K` 중복 | **동기화 작업이 고치는 파일을 건드리지 않고** 바로 착수 가능 |
| **S2 아카이브 데이터·보안** | 목록/본문 분리, 인덱스·`REPLICA IDENTITY`, 자기 반향 차단, 스프레드시트 DB 이전, PIN 서버 검증 | `CalendarClient.tsx` Realtime 블록만 겹침 → 동기화 작업 커밋 뒤 |
| **S3 공통 요청 경로** | 읽기 서버 액션 제거, `getClaims()`, `revalidatePath` 제거, SSR 프리페치, 셀렉터 | `actions/calendar.ts`·`calendarMonth.ts`·`syncIntegrations.ts`가 수정 중 → **동기화 작업 커밋 뒤** |
| **S4 나의 캘린더** | 캐시 일원화, 범위 조회, 인덱스·RLS 재작성, 렌더 최적화 | 동일 |
| **S5 인사이트 폐기** | 템플릿 분리 → 대시보드 삭제 | `actions/insights.ts`·`CalendarHeader.tsx` 수정 중 → 커밋 뒤 |
| **S6 기념일 외부 반영** | 허브에 기념일 투영 추가 | 하이브리드 허브 P3(어댑터) 완료 뒤 |
| **S7 정리** | 유령 코드·산출물·의존성·글꼴 | 대부분 무관 |

---

## 1. 목표 · 비목표 · 불변식

### 1.1 목표
1. 로그인 후 첫 화면(나의 캘린더 월 보기)에 **데이터가 보이기까지 p75 1.5초 이하**. 이미 받은 청크의 탭 전환 300ms 이하.
2. 아카이브 PIN 입력 → 본문 표시 **p95 1초 이하**. 실패·끊김에도 숫자판이 다시 입력 가능해야 한다(멈춤 0건).
3. 아카이브 편집 중 **저장 1회당 요청 1건**(현재 4~5건, 4.6절).
4. 기념일이 나의 캘린더 **모든 보기에서 같은 규칙·같은 데이터**로 보이고, 사용자가 켜면 Google·Naver에 **읽기 전용 투영**으로 반영된다.
5. 인사이트 대시보드 코드를 걷어내되 템플릿·활동 연결·카테고리 데이터는 그대로 둔다.

### 1.2 비목표
- SPA 구조(`CalendarClient`의 `viewMode` 전환)를 라우트 기반 RSC로 바꾸는 일. Next 16 `cacheComponents`·PPR·`unstable_instant`는 이 구조에서 이득이 작아 제외한다(12절 후속 검토).
- 디자인 변경. 화면은 그대로 유지한다. 잠금 화면 블러 축소는 `design.md`의 다중 블러 금지 규약과 같은 방향이라 그쪽 작업과 맞춘다.
- 유료 플랜 전제. Vercel Hobby·Supabase 현 플랜 안에서 해결한다(하이브리드 PRD 7절과 같은 전제).

### 1.3 불변식
- **데이터 무손실.** 스프레드시트 localStorage 데이터는 서버 저장이 확인될 때까지 지우지 않는다. 인사이트 폐기에서 테이블·컬럼은 지우지 않는다(사용처 0건인 함수만 예외, 5.4절).
- **보안 후퇴 금지.** 성능을 위해 RLS를 끄거나 서비스 키를 클라이언트로 옮기지 않는다. `getClaims()`는 서명 검증이 유지되는 범위에서만 쓴다.
- **하이브리드 동기화 작업과 같은 파일을 동시에 고치지 않는다**(0.2절 순서).
- 통계(`docs/Tidy-Task-통계.md`) 집계 로직은 건드리지 않는다.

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
- **사실:** `updateSession`이 모든 요청에서 `supabase.auth.getUser()`를 부른다(`middleware.ts:44`). matcher는 정적 자산만 빼므로 `/api/*`, 서버 액션 POST, RSC 요청, 프리페치까지 인증 서버를 다녀온다. 그 뒤 페이지(`page.tsx:8`), `/api/view-data` 안의 `getCalendarMonthSnapshot`, 각 서버 액션이 다시 `getUser()`를 부른다.
- **개선:**
  1. **[사람 작업]** Supabase 대시보드 → Auth → JWT Signing Keys에서 비대칭 키(ES256)로 전환. 전환 전에는 `getClaims()`도 내부적으로 네트워크 검증을 해서 이득이 없다(`@supabase/auth-js` `GoTrueClient.d.ts`의 `getClaims` 설명). 현재 키 종류 `[미확인]`.
  2. 프록시: `getUser()` → `getClaims()`(JWKS 캐시로 로컬 검증, 만료 임박 시 갱신). `/api/webhooks`, `/api/cron`은 matcher에서 아예 빼고, `/api/holidays`는 공개 경로로 둔다(인증 불필요).
  3. 서버 공용 헬퍼 `requireUserId()`: React `cache()`로 요청당 1회 `getClaims()` → `sub` 반환. 서버 액션·Route Handler의 `getUser()` 약 120곳을 바꾼다. 사용자 메타데이터가 정말 필요한 곳(프로필·계정 삭제·Google 연동)만 `getUser()` 유지.
  4. 클라이언트 `queryFn`의 `auth.getUser()`(기념일 훅 2곳·`AnniversarySettingsView` 3곳·`useDataHub` 2곳·`ProfileTab`·`GoogleSyncTab`)는 `getSession()`(로컬)로 바꾸거나 RLS에 맡긴다. 권한 판단은 DB가 한다.
  5. `page.tsx`의 `getUser()` + `canUserViewTidyStats`(허용 목록이면 `users` 추가 조회)는 `Promise.all`로 묶고 `requireUserId()`를 쓴다.

### 3.3 RLS 행 단위 평가와 인덱스 (R15) — P1
- **사실 ✓:** 정책 41개가 `USING (auth.uid() = user_id)` 형태다. Supabase Performance Advisor 규칙 `auth_rls_initplan`이 지적하는 패턴으로 행마다 함수를 평가한다. 하이브리드 마이그레이션 13곳만 `(select auth.uid())`를 쓴다.
- **인덱스 공백(마이그레이션 기준, 운영은 `[미확인]`):**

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

- **개선:** 새 마이그레이션(번호는 `20261202030000` 뒤): 정책은 `ALTER POLICY … USING ((select auth.uid()) = user_id) WITH CHECK (…)`로 이름·의미를 유지한 채 바꾼다. 인덱스는 `CREATE INDEX CONCURRENTLY IF NOT EXISTS`를 트랜잭션 밖에서 개별 실행. 적용 전 11.3절 SQL로 실제 상태·느린 쿼리를 보고 목록을 확정한다.
- `activities` 월 겹침 조회를 GiST(`tstzrange`)로 바꾸자는 감사 제안(△)은 **실행 계획을 본 뒤에만** 채택한다. 하한 없는 `start_time < end` 조건은 `end_time > start` 조건과 B-tree 복합 인덱스로도 대부분 해결되고, `btree_gist` 확장은 운영 변경 부담이 있다.

### 3.4 Realtime 구독 재설계 (R7) — P0/P1 ✓
- **사실:** `db_realtime` 채널 하나가 테이블 14개(동기화 작업으로 `activity_exdates` 추가 중)의 `postgres_changes`를 필터 없이 구독한다. Postgres Changes는 변경마다 구독자별 RLS 검사를 해서 DB 부하가 크다. 자기 기기에서 저장한 변경도 돌아와 재조회를 부른다. `notes`·`archive_tabs`·`anniversaries`·`agenda_*`·`categories` 등 9개 표가 `REPLICA IDENTITY FULL`이다.
- **개선(단계적):**
  1. **즉시:** 구독마다 `filter: 'user_id=eq.<uid>'`. 현재 화면과 무관한 표(아카이브 화면 밖의 `notes`·`archive_tabs`, 인사이트 폐기 후의 템플릿 계열)는 그 화면이 보일 때만 구독.
  2. **자기 반향 무시:** 클라이언트 UUID로 저장하므로, 최근 2초 안에 내가 쓴 `id`의 변경은 건너뛴다(쓰기 경로에서 `recentLocalWrites`에 기록).
  3. **재조회 대신 패치:** `payload.new`로 해당 행만 스토어·캐시에 반영. 월 캐시는 영향 받은 `monthKey`만 무효화.
  4. **`REPLICA IDENTITY DEFAULT` 복원**: 큰 JSONB가 있는 `notes`·`archive_tabs`부터. DEFAULT면 DELETE 이벤트의 이전 행에 PK만 실리므로, 삭제 처리기는 `id`만으로 동작하도록 먼저 고친다.
  5. **후속(S4 이후):** Supabase 권장 확장 방식인 Broadcast from Database(`realtime.broadcast_changes` 트리거 + 비공개 채널 `user:<uid>`). 하이브리드 PRD 7.6과 함께 설계한다.

### 3.5 클라이언트 전용 SPA 워터폴 — P1 ✓
- **사실:** `page.tsx`는 인증 후 빈 `CalendarClient`만 내보내고 모든 보기가 `dynamic(…, { ssr: false })`다. HTML → JS 실행 → 보기 청크 → 데이터 요청이 직렬이다.
- **개선:**
  1. `page.tsx`에서 기본 보기(월) 스냅샷을 서버에서 미리 조회해 TanStack Query `HydrationBoundary`로 넘긴다(`getCalendarMonthSnapshot` 재사용). 같은 `Promise.all`에 `categories`·`userProfile`을 넣는다.
  2. 기본 보기 청크(`MonthlyView`)는 같은 페이지에서 `import()`를 즉시 시작해 데이터 요청과 겹친다.
  3. `useViewWarmup`은 지금 `monthly`·`template_center`·`insights`만 지원한다(△). `home`·`weekly`·`archive_notes`·`archive_agenda`도 사이드바 hover·idle 시점에 청크·데이터를 미리 받게 넓힌다(`insights`는 5절에서 제거).
  4. 초기 셸에 정적 import된 무거운 모듈: `framer-motion`(셸 5곳 △), 보드의 `@fortune-sheet/react`·`luckyexcel`·`xlsx`·`file-saver`·`emoji-picker-react`·`katex`·`reactflow`(△). 보드 진입·삽입 클릭 시 동적 import로 바꾼다. `googleapis`·`html-to-docx`는 서버 전용이라 클라이언트 번들 유입 없음(△). 착수 전 `npx next experimental-analyze`로 실제 청크를 확인한다.

### 3.6 Zustand 구독 (R16 일부) — P1 ✓
- 2026-07 정리(`REFACTORING_REPORT.md` 3절)는 `useCalendarStore`만 셀렉터로 바꿨다. `useArchiveStore()` 18곳, `useAgendaStore()` 9곳, `useGlobalUIStore()` 3곳이 남았다.
- 루트의 `GlobalShortcutsProvider` → `useGlobalShortcuts.ts:11-12`가 `useGlobalUIStore()`·`useArchiveStore()` 전체를 구독해 노트 타이핑마다 다시 그린다. `useAutoLock`은 `mousemove`·`scroll`마다 타이머를 다시 건다(△ 1초 throttle 권장).
- **개선:** `useShallow`(zustand 5.0.13) 셀렉터로 필요한 필드만. 동작 변화 없음. 검사: `rg "use(Archive|Agenda|GlobalUI)Store\(\)" src` 0건.

### 3.7 글꼴 (R17) — P1 ✓
- `RIDIBatang.otf` 1,453,448바이트를 `next/font/local` 기본값(`preload: true`)으로 모든 페이지에서 미리 받는다.
- **개선:** WOFF2 변환 + 서브셋(KS X 1001 완성형 2,350자 + 영숫자·기호). 드문 글자는 나머지를 `unicode-range` 분할 WOFF2로 필요할 때만. 라이선스의 변환·서브셋 허용 여부 `[미확인]` — 착수 전 확인.

### 3.8 외부 API 시간 제한·캐시 (R11) — P0 ✓
- `getSpecialDaysForYear`(`specialDays.server.ts:30`)는 KASI OpenAPI를 `fetch(url, { next: { revalidate: 30일 } })`로 부른다. 시간 제한이 없다. 1년치 5개 엔드포인트, 연말·연초 범위면 2년치 최대 10개(△). 데이터 캐시가 비거나 만료된 첫 요청은 공공 API 응답을 그대로 기다리고, 이 호출이 월 스냅샷 `Promise.all` 안에 있어 **캘린더 전체가 같이 기다린다.**
- `/api/holidays`는 `Cache-Control` 헤더가 없고, 공개 경로가 아니라 매 호출 인증 조회를 한다 ✓. `/api/neis`도 시간 제한·캐시 헤더가 없다(△).
- **개선:** `AbortSignal.timeout(3000)` + 실패 시 직전 성공값(또는 빈 값) 폴백으로 월 스냅샷을 막지 않는다. 공휴일은 월 스냅샷에서 분리해 `['special-days', year]` 별도 쿼리(24시간 캐시)로 받는다(월 응답에서 1~2년치 중복 제거). `/api/holidays`에 `Cache-Control: public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400`.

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
- `/archive/notes`는 `app/archive/layout.tsx:8`의 `PinPadOverlay` 안에 `ArchiveNotesView`가 있고, 그 안(`:284`)에서 또 `PinPadOverlay`를 연다. 설정 모달(`SettingsModal.tsx`)도 같은 전역 잠금 상태를 쓴다.
- 오버레이마다 `window` `keydown` 리스너(`PinPadOverlay.tsx:179`)와 `useAutoLock` 타이머를 단다. 키보드로 입력하면 **두 오버레이가 각자 4자리를 모아 확인 요청을 2번** 보내고 블러도 2겹이다. 하나만 실패하면 그쪽이 4.1의 멈춤 상태로 남는다.
- **수정:** 잠금 UI를 **단일 인스턴스**로. `ArchiveLockGate` 한 곳(SPA 아카이브 보기 진입점, `/archive/*` 레거시 경로는 8절에서 정리)만 숫자판을 그리고, 나머지는 `useArchiveLock()` 훅으로 상태만 읽는다. 자동 잠금 타이머도 전역 1개.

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
    1. 잠금 중에는 `children`을 렌더하지 않고 가벼운 자리표시만 둔다. 아카이브 조회·Realtime 구독은 해제 뒤 시작. `RecentNotes`는 PIN 설정 사용자에게 잠금 표시(기존 카드 디자인 유지).
    2. `user_security_pin`의 `hashed_pin`·`security_answer` 열에서 `authenticated`의 SELECT·UPDATE 권한을 회수(열 단위 `REVOKE`, 정책은 상태 열만 읽게)하고, 확인·설정·재설정은 `SECURITY DEFINER` RPC(`SET search_path = ''`, 내부에서 `(select auth.uid())`로 본인만)로만 한다.
    3. 해시는 서버에서 `pgcrypto` `crypt(pin, gen_salt('bf', 10))`. 기존 SHA-256 값은 다음 성공 입력 때 bcrypt로 다시 저장(무중단 이전, `hash_algo` 열). 클라이언트 SHA-256 전처리는 호환을 위해 당분간 유지하고 서버에서 그 값을 bcrypt로 감싼다.
    4. 서버 시도 제한: `failed_attempts`, `locked_until`. 5회 실패 → 30초, 이후 지수 증가.
  - **L2(선택, 강한 보호):** 세션 단위 해제 표 `archive_unlocks(session_id, user_id, expires_at)` + `notes`·`archive_tabs` RLS에 "PIN을 켠 사용자는 현재 세션(`auth.jwt()->>'session_id'`)의 해제 기록이 유효할 때만 읽기" 조건. 기기별 잠금을 서버가 강제한다. 홈 최근 노트·명령 팔레트 검색에도 똑같이 걸리므로 L1 뒤 별도 판단.

### 4.5 아카이브 데이터 조회 (R6·R8) — P0 ✓
- `prefetchArchive` → `fetchAllNotesDirect()`는 모든 탭 노트를 `select('*')`로 최대 5,000행 받는다(`content_data` JSONB 통째). `fetchItems`도 탭 전체를 `select('*')`.
- `notes`에는 PK 외 인덱스가 없다. `tab_id`·`user_id` 필터가 순차 스캔 + 행마다 RLS 평가가 되고 큰 JSONB의 TOAST 해제가 겹친다. PostgREST `authenticated` 역할 기본 statement timeout(8초) 근처에서 끊기면 사용자에게는 "DB가 뻗은 듯 끊김"으로 보인다. `[미확인: 실제 행 수·본문 크기·응답 시간, 11.3절 ②③]`
- 직접 조회가 실패하면 서버 액션(`getArchiveNotes`)으로 다시 시도하고 15초 제한(`withReadTimeout`)을 둔다. `Promise.race`는 진행 중인 서버 액션 HTTP 요청을 끊지 못한다(△). 최악은 15초 + 대기열 + 15초다.
- **탭 바 갇힘(R8):** `fetchTabs()`는 탭 목록을 받아도 활성 탭 본문 조회(`fetchItems`)가 성공해야만 `isPrefetched: true`를 세운다. 활성 탭 ID는 localStorage에 남아 있으므로 **큰 노트 탭 하나가 실패하면 다음 진입부터 계속 탭 바 전체가 스켈레톤**이고 다른 탭으로 옮길 수도 없다.
- `fetchTabs`는 탭을 받은 뒤에야 활성 탭 노트를 요청한다(직렬). 같은 결과 비교에 보드 전체를 `JSON.stringify`로 두 번 직렬화한다.
- **개선:**
  1. **목록/본문 분리.** 목록은 `id, tab_id, tags, is_pinned, updated_at, title:content_data->>title, position:content_data->position` 같은 가벼운 열만(PostgREST JSON 경로 선택). 본문은 노트를 열 때 `id`로 1건. 미리보기가 필요한 보드(Masonry·Journal)는 생성 열 `preview`(앞 200자).
  2. 4.4·3.3절 인덱스.
  3. 탭 목록 성공 즉시 `isPrefetched = true`로 탭 바를 연다. 본문 실패는 **그 탭만** 오류·재시도 표시.
  4. 탭·활성 탭 노트를 병렬 조회. 서버 액션 대체 경로를 없애고 같은 직접 조회를 1회 재시도(`AbortSignal`로 실제 취소)한 뒤 오류 표시.
  5. 비교는 `id + updated_at` 목록으로.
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
- `SpreadsheetBoard.tsx:342` `key={workbook-${zoom}}`는 확대 단계마다 FortuneSheet 전체를 다시 마운트한다. `sheetData`가 저장값에 의존해(`:192`) 디바운스 저장 뒤 `data`가 다시 주입된다(재초기화 반복 가능성 `[미확인, 실측 필요]`).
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

## 5. 인사이트 대시보드 폐기 (메타데이터 보존)

### 5.1 원칙
인사이트(대시보드)와 템플릿 센터(`viewMode === 'template_center'`)·일정 추가의 템플릿 연동(`AddEventDialog`)이 **같은 폴더·같은 파일에 섞여 있다**(△ 감사 전수). 그래서 "템플릿 분리 → 대시보드 삭제" 두 단계로 한다. 테이블·컬럼은 하나도 지우지 않는다.

### 5.2 삭제 대상 (18개 파일, △ 감사 — 착수 시 `rg`로 임포터 0건 재확인)
- 라우트: `src/app/insights/page.tsx`, `src/app/insights/InsightsClient.tsx`
- 대시보드 전용 컴포넌트 14개(`src/components/insights/`): `OverviewTab`, `TimeAnalysisTab`, `ExecutionTab`, `ActivityBreakdownGrid`, `ActivityHeatmap`, `ActivityPunchCard`, `AnnualGoalWidget`, `DDayWidget`, `DashboardFilterBar`, `QuickAddCarousel`, `SmartInsightComment`, `SubjectDetailSheet`, `TemplateManagementSheet`, `WeeklySummaryCard`
- 스토어: `src/store/useInsightsFilterStore.ts`
- 태그 허브 더미 위젯: `src/components/data-center/components/SmartInsightWidget.tsx`(인사이트 API를 쓰지 않는 정적 카드 3장)
- 파일 안 부분 삭제: `actions/insights.ts`의 대시보드 액션 7개(`getInsightsData`, `getSubjectDetails`, `getCategoryMonthlyTrend`, `getOverviewKPI`, `getExecutionAnalytics`, `getAnnualGoalProgress`, `getOverviewDashboardSnapshot`)와 호출자 0건 액션 4개(`getTemplateUsageStats`, `getTemplateMonthlyTrend`, `getTemplateWeeklyTrend`, `getTemplateDailyTrend`), `useInsightsQueries.ts`의 대시보드 훅 7개, `insightsQueryOptions.ts`의 `overviewDashboardQueryOptions`

### 5.3 보존·이동 대상
| 자산 | 쓰는 곳(△) | 조치 |
|---|---|---|
| `TemplateCenterTab`, `TemplateFormDialog`, `TemplateAnalyticsSheet`, `TemplateActivityLinker`, `TemplateSparkline`, `SharedPeriodDropdown` | 템플릿 센터 | `src/components/templates/`로 이동 |
| 템플릿 액션 11개 | 템플릿 센터·`AddEventDialog` | `src/app/actions/templates.ts`로 이관(동기화 작업이 넣은 `kickSyncAfterTemplateMutation` 함께 보존) |
| 템플릿 훅 10개(`useActivityTemplates` 등) | 같음 | `src/hooks/useTemplateQueries.ts` |
| `useSharedPeriodStore`, `templatesSummaryQueryOptions` | 템플릿 센터·`useViewWarmup`·시험 | 보존 |
| `insightsAggregation.ts` | 템플릿 집계·시험·`scripts/verify-view-loading.ts` | `templateAggregation.ts`로 개명 |
| DB: `activity_templates`, `activities.template_id`, `template_category_map`, `template_activity_links`, `categories`, `activity_category_map` | 캘린더·템플릿 | **보존(변경 없음)** |

### 5.4 걷어낼 참조와 깨질 수 있는 곳
1. `useCalendarStore`: `ViewMode`에서 `'insights'` 제거, **`normalizeViewMode('insights') → 'home'`** 추가. 기존 사용자 localStorage(`calendar-storage`)에 `viewMode: 'insights'`가 남아 있으면 빈 화면이 되므로 필수.
2. `CalendarClient`: 데이터 센터 메뉴를 눌렀을 때 기본으로 `'insights'`로 가는 분기(△ `if (!isDataCenterMenuOpen) setViewMode('insights')`)를 `'template_center'`로. 사이드바 메뉴·보기 렌더·Realtime 무효화 키(`overviewDashboard`, `executionAnalytics`) 제거.
3. `CalendarHeader`(`isInsights` 분기·`insights-left`), `MobileSidebar`("인사이트 대시보드" 메뉴), `TagsView`(`SmartInsightWidget` 2줄), `queryDependencies`(대시보드 키 7개), `useViewWarmup`(`insights` 분기), `/api/view-data`·`types/viewData.ts`(`overview`·`time`·`execution`), `tests/view-loading.test.ts`·`scripts/verify-view-loading.ts`.
4. `/insights` 북마크: `next.config.ts` `redirects()`로 `/insights → /`.
5. **함께 처리할 보안 결함(R12, ✓):** 인사이트 전용 DB 객체는 RPC `public.get_activity_insights` 하나뿐이고 호출자 0건이다. `SECURITY DEFINER`인데 `auth.uid()` 확인도 `search_path` 고정도 없어 **누구든 남의 `p_user_id`로 활동 집계를 읽을 수 있다.** 데이터가 아니라 함수이므로 메타데이터 보존 원칙에 어긋나지 않는다 → **S1에서 즉시 `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`**, S5에서 `DROP FUNCTION`.
6. 부수 결함(✓): `actions/calendar.ts`의 카테고리 색 변경이 `activity_templates`에 없는 `category_ids` 열로 `.contains` 조회해 조용히 실패한다(오류를 확인하지 않음). 템플릿 이관 때 `template_category_map` 조인으로 고친다. `src/types/supabase.ts`에 템플릿 관련 타입이 빠져 있으면(△) 재생성한다.

### 5.5 검증
`npx tsc --noEmit`, `npx tsx --test tests/view-loading.test.ts`, `npm run build`. 브라우저: `AddEventDialog` 템플릿 선택, 템플릿 센터 CRUD·분석·연결, 태그 허브, localStorage에 `viewMode: 'insights'`를 넣고 새로고침했을 때 홈으로 열리는지, `/insights` 접속 시 `/`로 가는지.

---

## 6. 나의 캘린더 로딩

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
| C1 | 음력 30일 기념일 예외로 월 스냅샷 전체 실패 | 7.2 AN2 ✓ | 높음(해당 사용자) | 7.2 |
| C2 | KASI 시간 제한 없음, 공휴일 1~2년치가 월 응답마다 중복 | 3.8 ✓ | 높음 | 3.8 |
| C3 | 인증 왕복 4회 | 3.2 ✓ | 높음 | 3.2 |
| C4 | SSR 프리페치 없음 + `ssr: false` 직렬 | 3.5 ✓ | 높음 | 3.5 |
| C5 | 종료된 반복 마스터까지 매달 전량(`recurringMasterQuery`가 `.lt('start_time', end)`만) | ✓ | 높음(오래 쓴 사용자일수록) | `activities.recurrence_until`(RRULE의 `UNTIL`/`COUNT`에서 계산해 저장, 무한 반복은 NULL) + `.or('recurrence_until.is.null,recurrence_until.gte.<start>')` + 3.3 인덱스. 백필은 기존 행에서 계산(무손실) |
| C6 | `activity_exdates`·읽기 전용 `calendar_event_links` 전량 조회 | ✓ (동기화 작업의 미커밋 코드) | 중간 | 기간 필터 + 마스터 ID 범위로 제한, 장기적으로 `get_calendar_month_bundle` RPC 1회로 묶기. **동기화 작업 담당과 합의 후** |
| C7 | 월 보기·주간·목록·학기·홈 캐시 이원화 | ✓/△ | 높음 | 주간·목록·학기·홈도 같은 "기간 스냅샷"(`/api/view-data` `range` 종류 추가)을 쓰게 통일. 주간은 해당 주가 걸친 월 스냅샷을 그대로 재사용 |
| C8 | 월 이동 시 빈 스켈레톤(`placeholderData` 없음) | ✓ `useCalendarMonth.ts` | 중간 | `placeholderData: keepPreviousData` |
| C9 | 변경 1건에 3중 갱신(`revalidatePath('/')` 13곳 + 광역 무효화 + Realtime 자기 반향) | ✓/△ | 높음 | 3.9 + 영향 `monthKey`만 무효화 + 3.4 자기 반향 무시 |
| C10 | `getPendingActivities`가 사용자 전체 일정을 읽어 JS로 거름(△) | `actions/calendar.ts` | 중간 | `NOT EXISTS` RPC |
| C11 | 학기 보기: 칸(약 252개)마다 `events.filter(isEventOnDay)`, `useMemo` 0개 | ✓ `SemesterView.tsx:86` | 높음(전환 체감) | `Map<YYYY-MM-DD, Activity[]>` 1회 색인 + `content-visibility: auto` |
| C12 | 월 보기: 툴팁 상태가 본체에 있어 호버마다 전체 재렌더, FullCalendar에 인라인 콜백 13개 | △ `MonthlyView.tsx:92,358-419` | 중간 | 툴팁을 자식 컴포넌트로, 콜백 `useCallback`/ref 고정 |
| C13 | 주간 보기: 1분 타이머가 전체 재렌더, 겹침 계산 매번 | △ `WeeklyView.tsx:73-83` | 중간 | `<CurrentTimeLine />` 분리, 계산 `useMemo` |
| C14 | 목록·하루 요약 메모이제이션 없음, `DaySummarySheet` 닫혀 있어도 월 변환 | △ | 낮음 | `React.memo`/`useMemo`, 열릴 때 계산 |
| C15 | 큰 목록 가상화 없음 | △ | 낮음 | 40건 넘는 목록만 `@tanstack/react-virtual` |
| C16 | `CalendarClient` 셸이 다이얼로그·동기화 상태까지 구독 → 4초 heartbeat마다 헤더·사이드바 재렌더 | △ | 중간 | 모달·동기화 오버레이를 별도 호스트 컴포넌트로 |
| C17 | 반복 전개가 매번 `rrulestr()` 재파싱 + 시작일부터 순회 | △ `src/lib/sync/rrule.ts`(미커밋) | 중간 | 파싱 LRU 캐시, `DAILY`/`WEEKLY` 시작점 산술 점프 |
| C18 | **클라이언트 번들 위험:** 브라우저에서 쓰는 `expandActivities.ts`가 `src/lib/sync/types.ts`의 `toOccKey`를 가져오는데, 그 파일 첫 줄이 `import { createHash } from 'node:crypto'` | ✓ (미커밋) | 높음(빌드 실패 가능) | `toOccKey`를 `node:crypto` 없는 `src/lib/sync/occKey.ts`로 분리 — **동기화 작업의 착수 조건으로 전달** |

### 6.3 검증
- 네트워크 폭포에서 `/` → `/api/view-data` 직렬 구간이 사라지고(SSR 프리페치), 읽기 서버 액션 0건.
- 월↔주간 전환 시 추가 요청 0건, 일정 1건 드래그 시 `/api/view-data` 1회.
- `EXPLAIN (ANALYZE, BUFFERS)`로 월 스냅샷 쿼리들의 스캔 행 수·버퍼 전후 비교, 응답 KB 전후 비교.
- React DevTools Profiler: 호버 시 `MonthlyView` 커밋 0회, 학기 보기 렌더 10ms 이하.
- 벤치마크: 3년 전에 시작한 매일 반복 10건 기준 `expandActivities` 시간.

---

## 7. 기념일 — 나의 캘린더 · Google · Naver

### 7.1 현재 구조 ✓
- 저장: `anniversaries(preset_type, title, base_date DATE, is_lunar, calculation_rule JSONB, deleted_at)`. CRUD는 서버 액션 없이 브라우저에서 직접(`AnniversarySettingsView.tsx`, `useDataHub.ts`).
- 표시 경로가 **둘**:
  - 월 보기: 서버 `getCalendarMonthSnapshot`이 `calculateOverlays`로 `source: 'anniversary'` 요약을 합친다(`deleted_at` 필터 있음).
  - 주간·목록·학기·홈·위젯: 브라우저 훅 `useAnniversaryOverlay`·`useUpcomingAnniversary`가 따로 조회·계산하고 `as unknown as Activity[]`로 섞는다(`deleted_at` 필터 없음).
- 외부 반영: **없음.** v1(`src/lib/google/exportJob.ts`)도 v2(`20261202010000` 트리거·`private.calentask_enqueue_sync()`·`hub.ts`)도 `activities`(`type = 'EVENT'`)만 읽고, `calendar_event_links.activity_id`는 `activities(id)` FK다(△ 감사, 동기화 경로 기념일 언급 0건은 ✓). 하이브리드 PRD도 범위 밖으로 명시했다(`PRD_HYBRID_CALENDAR_SYNC.md:6,116`). **"Google·Naver에 반영이 안 된다"는 결함이 아니라 기능 부재다.**
- 이름 혼동(△): 캘린더 설정의 "기념일 표시"(`showAnniversaries`)는 사용자 기념일이 아니라 법정 기념일(`specialDays` `type === 'anniversary'`) 토글이다. 문구를 "법정 기념일 표시"로 바로잡는다(디자인 유지, 문구만).

### 7.2 확정 결함 — S1 핫픽스
| # | 결함 | 근거 | 수정 |
|---|---|---|---|
| AN1 | 삭제(휴지통)한 기념일이 주간·목록·학기·홈·D-Day 위젯·폭죽에 계속 보인다 ✓ | `useAnniversaryOverlay.ts:18-21`, `useUpcomingAnniversary.ts:14-17` | `.is('deleted_at', null)` 추가. 근본은 AN5 |
| AN2 | **음력 30일 기념일 하나가 월 보기 전체를 실패시킨다.** 작은달이면 `Lunar.fromYmd(y, m, 30)`이 예외(실측: `Error: only 29 days in lunar year 2025 month 2`). `calculateOverlays`는 범위 앞뒤 해까지 모두 계산한 뒤에야 범위를 거르므로 큰달·작은달이 번갈아 오는 한 **거의 모든 달**에서 터진다. 예외 → `getCalendarMonthSnapshot` → `/api/view-data` 500("화면 데이터를 불러오지 못했습니다.") → 재시도 3회(약 7초) → 월 보기 오류 ✓ | `anniversaryCalculator.ts:58-63`, `actions/calendarMonth.ts` `anniversaryEvents` `flatMap`, `app/api/view-data/route.ts:15-28` | ① 그달 일수(`LunarMonth.fromYm(y, m).getDayCount()`)를 넘으면 말일로 보정(한국 관례) ② `calculateOverlays` 안에서 기념일 1건 실패가 전체를 깨지 않게 건별 `try/catch` + 오류 기록(동기화 작업이 고치는 `calendarMonth.ts`를 건드리지 않고 계산기 파일만 수정) ③ 범위 밖 해는 계산하지 않음. **보유자 여부 `[미확인: 11.3절 ④]` — 있으면 "나의 캘린더 불러오기 실패·지연"의 직접 원인** |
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
| 미사용 UI | `src/components/ui/command.tsx`, `ui/input-group.tsx`(죽은 `command.tsx`만 가져옴) | 삭제 |
| 명령 팔레트 3중 | `ui/CommandPalette`(전역, `Cmd+K`) ✓ · `archive/CommandPalette`(`ArchiveNotesView` 안, 역시 `Cmd+K`) ✓ · `archive/ArchiveCommandPalette`(`/archive` 레이아웃, "Dummy implementation", 역시 `Cmd+K`) ✓ → SPA 아카이브 보기에서 `Cmd+K`를 누르면 **두 팔레트가 동시에 열린다.** `archive/CommandPalette`의 "빠른 액션" 3개는 `onSelect`가 없다(△) | 전역 팔레트 하나로 합치고 아카이브 명령은 그 안의 그룹으로 |
| 레거시 경로 | `/archive/agenda/page.tsx`는 하드코딩 더미 데이터 프로토타입(△). 진입은 `useGlobalShortcuts`의 `Cmd+2` → `router.push('/archive')` 1곳 | `Cmd+2`를 `setViewMode('archive_notes')`로 바꾼 뒤 `/archive/*`·`ArchiveSidebar`·`ArchiveCommandPalette` 제거(4.2 이중 오버레이도 함께 사라짐) |
| 이름만 Legacy | `LegacyCalendarViews.tsx`(주간·목록·학기 활성 렌더), `WeeklyView.tsx` | **삭제 금지.** 6.2 C7 통일 뒤 `CalendarRangeViews.tsx`로 개명 |
| 커밋된 산출물 | `supabase/.temp/*`(`pooler-url`·`linked-project.json` 포함) ✓, `supabase/.branches/_current_branch`(△) | `git rm --cached` + `.gitignore` 등록 |
| 문서·설정 | `REFACTORING_REPORT.md`(루트 일회성 보고서) → `docs/`로 이동. `TESTING.md`에 테스터 계정 비밀번호가 평문으로 있다(△) → 값을 지우고 Bitwarden(`dev`)에서 꺼내 쓰도록 안내. `.vscode/launch.json` 기본 템플릿(△) | 이동·정리 |
| 스크립트 | `scripts/recovery/diagnose.sql`(개인 이메일 하드코딩 △), `scripts/recovery/restore_sync_deleted_activities.sql`(일회성 완료 △), `scripts/start-chrome-debug.ps1`(Windows 전용) | 이메일을 매개변수로 바꾸거나 삭제. 복구 SQL은 `docs/` 기록으로 옮긴 뒤 삭제 |
| `public/assets/` 샘플 5개 | 코드 참조 0건, 2026-07에 사용자가 "수동 시험 픽스처로 유지" 결정 | 유지하되 **공개 경로**(누구나 URL로 받음)이므로 개인정보 포함 여부를 확인하고, 있으면 `tests/fixtures/`로 이동 |
| 의존성 | 중복·불필요: `playwright`(`@playwright/test`가 포함), `postinstall-postinstall`(Yarn v1 전용). 선언 없이 import: `zod`, `@tiptap/core`, `@tiptap/pm`, `@tiptap/extension-bullet-list`·`ordered-list`, `@next/env`(△) | 제거·명시 추가. `@fortune-sheet/react`는 패치(`patches/@fortune-sheet+core+1.0.4.patch`, 한글화·폰트, **삭제 금지**)와 맞게 `"1.0.4"` 고정 |
| 죽은 DB 함수 | `get_activity_insights`(5.4-5) | S1 권한 회수, S5 DROP |
| 진단 SQL | `scripts/sync-diagnostics.sql`(동기화 작업 신규) | 동기화 작업 소유, 손대지 않음 |

### 8.2 순서와 검증 (위험 낮은 것부터)
1. 산출물·일회성 스크립트·문서 정리 → `git status`, `git ls-files`.
2. 미사용 UI·의존성 정리 → `npm install`(패치 적용 확인) + `npx tsc --noEmit` + `npm run build`.
3. 템플릿 모듈 분리(5.3) → `tsc` + `tests/view-loading.test.ts` + 템플릿 수동 확인.
4. 인사이트 폐기(5.2·5.4) → `tsc` + `npm run test:calendar` + `build` + 브라우저.
5. 명령 팔레트·레거시 `/archive/*` 통합 → `Cmd+K` 단일 열림, `Cmd+2`, 아카이브 노트·아젠다.
6. DB 정리(`get_activity_insights` DROP, 타입 재생성, `category_ids` 버그) → 스키마 비교 + `scripts/verify-view-loading.ts`.

---

## 9. 단계별 실행 계획

각 단계는 독립 커밋 단위이고, 단계 안에서도 항목별로 따로 되돌릴 수 있게 나눈다. "파일 충돌" 열은 2026-12-01 기준 하이브리드 동기화 작업의 미커밋 수정 파일과 겹치는지다.

| 단계 | 항목 | 파일 충돌 | 검증 |
|---|---|---|---|
| **S0** | 11.3절 읽기 전용 SQL 실행·기록(인덱스·정책·행 수·본문 크기·음력 30일 보유·상위 쿼리·`get_activity_insights` 권한·REPLICA IDENTITY) | 없음 | 결과를 이 문서 부록에 기록 |
| | JWT 비대칭 키 전환 **[사람 작업, 대시보드]** | 없음 | 전환 후 `getClaims()` 네트워크 요청 0건 |
| | 2절 기준선 측정 | 없음 | 수치 기록 |
| **S1** | 4.1 PIN `try/finally` + 제한 시간 | 없음(`PinPadOverlay.tsx`) | 오프라인·500 모킹에서 1초 안 오류 알림·재입력 가능 |
| | 4.2 이중 오버레이 제거 — **레거시 `app/archive/layout.tsx` 쪽 래퍼를 제거**한다(SPA의 아카이브 보기는 `CalendarClient`가 `ArchiveNotesView`를 직접 그려 안쪽 래퍼에만 의존하므로 안쪽을 지우면 SPA에서 잠금이 사라진다). `/archive/agenda`는 더미 프로토타입이라 S7에서 경로째 제거 | 없음 | `/archive/notes`·SPA 아카이브 모두 키보드 입력당 확인 요청 1회, SPA에서 잠금 유지 |
| | 4.3 fail-closed(`checking/locked/unlocked` 3상태, `isError` 처리) | 없음 | 상태 조회 실패 시 잠금 유지, PIN 미설정 사용자는 바로 열림 |
| | 4.4-L1-1 잠금 중 `children` 미렌더 | 없음 | 해제 전 `notes`·`archive_tabs` 요청 0건 |
| | 7.2 AN1 삭제 필터, AN2 음력 보정 + 건별 예외 처리(계산기 파일만) | 없음 | `tests/anniversary-calculator.test.ts` 신규 |
| | 3.8 KASI `AbortSignal.timeout(3000)` + 폴백, `/api/holidays` 캐시 헤더·공개 경로 | `middleware.ts`·`specialDays.server.ts`·`holidays/route.ts`는 미수정 파일 | 지연 주입 시 3초 안 렌더, `curl -I` 헤더 |
| | 5.4-5 `get_activity_insights` `REVOKE EXECUTE` 마이그레이션 | 없음(새 마이그레이션) | `pg_proc.proacl` 확인 |
| | 8.1 `archive/CommandPalette`의 `Cmd+K` 바인딩 제거 | 없음 | `Cmd+K` 1개만 열림 |
| **S2** | 4.5 목록/본문 분리·탭 바 갇힘 해소·병렬 조회 | 없음(`useArchiveStore`·`archive-queries`·`ArchiveNotesView`) | 목록 응답 ≤ 50KB, 큰 탭 실패 시 탭 바 표시 |
| | 3.3 아카이브 인덱스 + `notes`·`archive_tabs` `REPLICA IDENTITY DEFAULT` | 새 마이그레이션 | `EXPLAIN` Index Scan |
| | 4.6 저장 경로(직접 update·최소 반환·실패 표시) | `actions/archive.ts` 미수정 | 저장 1회 요청 1건 |
| | 3.4-1~3 Realtime 필터·자기 반향·패치 | **`CalendarClient.tsx` 충돌 → 동기화 작업 커밋 뒤** | 타이핑 후 2초간 재조회 0건 |
| | 4.7 스프레드시트 DB 이전(무손실) | 없음 | 두 브라우저에서 같은 시트, 로컬 데이터 보존 확인 |
| | 4.4-L1-2~4 PIN 서버 검증·bcrypt·시도 제한 | `ProfileTab.tsx`·`SettingsModal.tsx` 충돌 → 커밋 뒤 | 브라우저에서 `hashed_pin` 조회 거부, 6회째 잠금 |
| | 4.8 보드별·4.9 블러 | 없음 | Profiler |
| **S3** *(동기화 작업 커밋 뒤)* | 3.1 읽기 서버 액션 제거 + 린트 규칙 | `useCalendarQueries.ts`·`useDataHub.ts` 등 | 진입 시 읽기 액션 0건 |
| | 3.2 `getClaims()`·`requireUserId()` | 서버 액션 전반 | 화면당 인증 왕복 0~1건 |
| | 3.9 `revalidatePath('/')` 제거·`invalidateQueries` predicate·`onVisible` 통합 | `actions/calendar.ts`·`RefreshButton.tsx` | 변경 후 `/` RSC 요청 0건 |
| | 3.5 SSR 프리페치(`HydrationBoundary`)·청크 선로딩 | `page.tsx` | 폭포에서 직렬 구간 소멸 |
| | 3.6 Zustand 셀렉터 | 여러 파일 | `rg` 0건 |
| **S4** | 6.2 C5~C9(범위 조회·`recurrence_until`·캐시 통일·`keepPreviousData`·무효화 축소), C11~C16 렌더 | `calendarMonth.ts`·`MonthlyView.tsx` 등 | 6.3 |
| | 3.3 RLS `(select auth.uid())` 일괄 재작성 + 나머지 인덱스 | 새 마이그레이션 | Advisor 경고 0건 |
| | 7.2 AN3~AN11 | `AnniversarySettingsView.tsx` 등 | 계산기 시험 + 브라우저 |
| **S5** | 5장 인사이트 폐기 | `actions/insights.ts`·`CalendarHeader.tsx`·`queryDependencies.ts` | 5.5 |
| **S6** *(허브 P3 뒤)* | 7.3 기념일 외부 투영 | 동기화 모듈(담당과 합의) | 7.3.2 검증 |
| **S7** | 8장 정리, 3.7 글꼴, 레거시 `/archive/*` 제거 | 대부분 없음 | 8.2 |

**동기화 작업 쪽에 전달할 착수 조건(이 PRD가 아니라 그쪽 범위):** 6.2 C18 `node:crypto` 분리, C6 `activity_exdates`·링크 기간 필터.

---

## 10. 위험과 완화

| 위험 | 완화 |
|---|---|
| 하이브리드 동기화 작업과 같은 파일을 동시에 고쳐 충돌·덮어쓰기 | 0.2·9절 순서. S1·S2 일부는 미수정 파일만. 겹치는 단계는 그쪽 커밋 뒤 |
| fail-closed 전환으로 정상 사용자가 잠금에 갇힘 | "다시 시도"·재설정 경로 유지, 상태 조회 실패율을 PostHog로 관찰(기존 `production` 이벤트 규약 준수) |
| PIN 서버 검증 전환 중 기존 PIN 불일치 | `hash_algo` 열로 SHA-256·bcrypt 둘 다 받고, 성공 때 bcrypt로 다시 저장 |
| 스프레드시트 이전 중 유실 | 서버 확인 전 로컬 삭제 금지, 양쪽 존재 시 복원 사본, 실패 시 로컬 유지 |
| `REPLICA IDENTITY DEFAULT`로 DELETE 처리기 오동작 | 처리기를 `id`만으로 동작하게 먼저 바꾼 뒤 전환 |
| `getClaims()` 전환 후 세션 갱신 누락 | 프록시에서만 갱신을 맡고(쿠키 쓰기), 서버 컴포넌트·액션은 읽기만. 키 전환 전에는 동작 동일(네트워크 검증) |
| RLS 재작성 실수로 권한 누수 | 정책 이름·의미 유지, 적용 전후 `pg_policies` 비교 + 다른 사용자 토큰으로 접근 거부 시험 |
| 인덱스 생성이 운영 쓰기를 막음 | `CREATE INDEX CONCURRENTLY`, 사용량 적은 시간 |
| 인사이트 폐기 후 빈 화면 | `normalizeViewMode('insights') → 'home'`, `/insights` 리다이렉트 |
| 기념일 외부 투영이 외부 캘린더를 어지럽힘 | 기본 끔, 매주·매월 마일스톤 기본 제외, 롤링 상한 60건, 끄면 투영만 삭제 |
| 성능 목표 미달 | 2절 지표를 단계마다 측정해 다음 단계 우선순위 재조정 |

---

## 11. 검증 계획

### 11.1 자동 시험 (단계별 바뀐 범위만, 커밋 직전 대표 검사 1회)
- 기존: `tests/archive-loading.test.ts`, `note-resource-loading.test.ts`, `view-loading.test.ts`, `calendar-month.test.ts`, `anniversary.spec.ts`(e2e 12케이스), `tidy-stats.test.ts`(통계 로직을 건드릴 때만).
- 신규: `tests/anniversary-calculator.test.ts`, `tests/archive-lock.test.ts`(fail-closed·이중 마운트 없음·실패 후 재입력), `tests/archive-sheets-migration.test.ts`(무손실 이전), S6에서 `tests/anniversary-projection.test.ts`.
- 무거운 검사는 `resource-guard run --profile test|build -- …`로 한 번에 하나.

### 11.2 브라우저 실측 (개발 서버)
2절 표의 지표를 S0 기준선과 단계 완료 때 같은 방법으로 잰다. 화면 크기별 최종 확인은 `aside-qa <개발 URL>`.

### 11.3 운영 DB 읽기 전용 점검 SQL (S0, Supabase SQL Editor)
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
where proname = 'get_activity_insights';

-- ⑦ REPLICA IDENTITY (f = FULL, d = DEFAULT)
select relname, relreplident from pg_class
where relname in ('notes','archive_tabs','anniversaries','agenda_tasks','agenda_subtasks','categories','activity_category_map');
```
④·⑤는 사용자 데이터 집계라 결과에 개인 식별 정보를 남기지 않는다(개수·시간만 기록).

---

## 12. 후속 검토 · 미확인 목록

### 12.1 미확인
1. 운영 DB의 실제 인덱스·정책·행 수·본문 크기·쿼리 시간(11.3 ①~⑤).
2. 음력 30일 기념일 보유자 존재 여부(11.3 ④) — 있으면 AN2가 "캘린더 실패"의 직접 원인.
3. Supabase JWT 서명 키 종류(대칭/비대칭).
4. 번들 실제 크기·청크 구성(`npx next experimental-analyze` 미실행), Vercel 콜드스타트·인증 왕복 ms.
5. `RIDIBatang` 글꼴 라이선스의 변환·서브셋 허용 범위.
6. FortuneSheet `data` 재주입이 재초기화를 반복하는지(4.7).
7. Naver CalDAV에서 과거 시작 양력 RRULE의 기간 조회 포함 여부 등 하이브리드 PRD 0.5절 2차 실측 항목(기념일 투영에도 영향).
8. `TESTING.md`·`public/assets/` 샘플의 개인정보 포함 여부와 공개 의도.
9. 하이브리드 동기화 작업의 최종 형태(커밋 전이라 6.2 C6·C17·C18과 9절 충돌 판정이 바뀔 수 있음).

### 12.2 후속 검토
- SPA → 라우트 기반 RSC + Next 16 `cacheComponents`·`unstable_instant` 전환의 비용·이득.
- Realtime Broadcast from Database 전면 전환(하이브리드 PRD 7.6과 통합 설계).
- 아카이브 L2(세션 단위 서버 강제 잠금).
- 학기 보기 서버 전개 일원화 또는 Web Worker.
