# Google + Naver CalDAV 양립 통합 동기화 — 사전 전수 감사 기준선

> 작성일: 2026-12-01  
> 목적: Claude Opus 5.5 xhigh 심층 검수 및 최종 통합 PRD 수립을 위한 **리팩토링 0 목표 전수 감사 기준선**  
> 선행 문서: `docs/SYNC_ARCHITECTURE.md`, `docs/PRD_SYNC_RELIABILITY.md`, `docs/CALDAV_HYBRID_SYNC_DECISIONS.md`

---

## 1. 기준 체계 및 필수 원칙

- **확정 전제 (`docs/CALDAV_HYBRID_SYNC_DECISIONS.md`)**:
  - 네이버 Open API 배제, **네이버 CalDAV (`https://caldav.calendar.naver.com`) 실측 GO** (2026-12-01 `--write`).
  - Calentask(SSOT 허브) + `CalendarSyncAdapter` 4메서드(`pushActivity`, `deleteActivity`, `pullChanges`, `listCalendars`)로 Google과 Naver CalDAV를 메서드/모듈 분리 양립.
  - **네이버 실측 특이점 2건(설계 반영 필수)**:
    1. `GET`/`PUT` 응답 헤더에 `ETag` 미반환 + 잘못된 `If-Match` 시 `HTTP 500` 반환(`getEtagPresent: false`, `staleEtagPutStatus: 500`) → ETag는 `PROPFIND`/`REPORT` `<D:getetag>`에서 수집하고, 충돌 방어는 **`CTag`/`sync-token` 선행 체크 + `content_updated_at`/`last_pushed_hash`/`SEQUENCE` 기반 낙관적 병합**으로 구현.
    2. 빈 `sync-token` 기반 `REPORT sync-collection`에서 `syncCollectionItemCount: 0` 관측 → 초기 시드는 반드시 `REPORT calendar-query`(기간 창) + 토큰 확보로 수행하고 증분부터 `sync-collection` 사용.
- **비파괴·보안 원칙**:
  - 기존 Supabase `activities`/`users`, Google Calendar 이벤트, Naver 캘린더 일정 **무손실**(Additive 마이그레이션 + Expand-and-Contract만 허용).
  - 비밀값(`google_refresh_token`, 네이버 앱 비밀번호, 암호화 키)은 화면·클라이언트·로그·커밋에 절대 노출 금지.

---

## 2. 기존 코드 전수 감사 — 결함 및 필수 요구사항

### 2.0 기존에 식별된 6대 버그 (반드시 함께 해소)
1. `activities.updated_at` 트리거(`20260519000000_init.sql:54-69`) 오염으로 `LATEST_WINS`(`google-calendar.ts:2113-2119`)가 모바일 수정을 옛 버전으로 되덮어씀.
2. `placeEvent`(`google-calendar.ts:764`)가 `events.update`(PUT)를 사용해 외부 입력 `location`/`attendees`/`conferenceData` 증발.
3. `primary` 캘린더의 `writableCalendarIds` 불일치(`google-calendar.ts:405-418, 3077`)로 라우팅/해시 스킵 영구 불일치.
4. `applyDelta`/`buildActivityRow`(`google-calendar.ts:2237-2263`)에 `deleted_at`·`google_content_hash` 미반영.
5. `handleRecurringExceptionInstance`(`google-calendar.ts:2432-2434`) 종일 반복 예외 `originalStartTime.date` 9시간(KST/UTC) 오차 및 `google_calendar_id` 누락.
6. `cron/renew-watch`(`vercel.json`, `renew-watch/route.ts`) 1일 1회 제한·`CRON_SECRET` 의존 및 `assignCategoryToPendingActivity` sync 누락.

### 2.A 보안 및 데이터 노출 (CRITICAL)

| # | 결함 / 파일:라인 근거 | 위험 / 영향 | 필수 보완 요구사항 |
|---|---|---|---|
| S1 | `public.users` RLS 및 `getUserProfile()` (`supabase/migrations/20260519000000_init.sql:78-79`, `src/app/actions/profile.ts:11-22`, `GoogleSyncTab.tsx:47`) | `SELECT *`로 평문 `google_refresh_token`이 브라우저에 노출되며, 사용자가 `google_sync_token`/`google_channels`/`sync_lock_at`을 직접 변조 가능. | Google 토큰·Naver 앱 비밀번호·웹훅 시크릿은 **서버 전용 `calendar_connection_secrets` 테이블**(RLS ENABLE + FORCE + `authenticated` 정책 0개 = `service_role` 전용, 앱 레벨 AES-256-GCM + `key_version` + 12B IV + AuthTag)로 분리. 클라이언트는 `has_credentials: boolean` 등 상태 뷰만 조회. |
| S2 | `/api/webhooks/google` 및 `google_channels` (`src/app/api/webhooks/google/route.ts:21-72`, `src/lib/google-calendar.ts:1564-1578`) | `x-goog-channel-token`에 평문 `userId` 전송, `x-goog-resource-id` 미검증, `expiration` 만료 미검증, `resourceState === 'not_exists'` 미처리, 캘린더 1건 변경에도 전체 캘린더 pull. | 전용 `calendar_watch_channels` 테이블(`channel_id PK`, `connection_id`, `external_calendar_id`, `resource_id`, `token_hash`, `expires_at`) 도입. 랜덤 32B 토큰 해시 `timingSafeEqual` 검증 + `resource_id`·만료 검증 + 해당 캘린더만 증분 pull. |
| S3 | OAuth `state` CSRF & `Host` 헤더 신뢰 (`src/app/api/auth/google/sync/route.ts:14-19,39`, `src/app/api/auth/google/callback/route.ts:12-14,29-31`) | `state`에 평문 `user.id`만 전달(1회용 nonce 없음), `Host` 헤더를 그대로 `redirectUri`/리다이렉트 origin으로 신뢰. | 고정 `NEXT_PUBLIC_SITE_URL`(허용 origin 화이트리스트) + 서명/HttpOnly nonce 쿠키 검증. |
| S4 | `activity_category_map` RLS 허점 (`20260519000000_init.sql:88-94`) | `activities.user_id = auth.uid()`만 검사하고 `categories.user_id = auth.uid()`를 검증하지 않음. | `USING` 및 `WITH CHECK`에 `categories.user_id = (select auth.uid())` 검증 추가. |

### 2.B 파괴·해제·정리 경로의 데이터 손실 및 고아 상태

| # | 결함 / 파일:라인 근거 | 위험 / 영향 | 필수 보완 요구사항 |
|---|---|---|---|
| D1 | `emptyTrash()` & `getDeletedActivities()` (`src/app/actions/calendar.ts:531-542, 615-629`) | `emptyTrash`가 `deleted_at IS NOT NULL`을 조건 없이 하드 삭제해 **반복 일정의 EXDATE 툼스톤(`parent_activity_id IS NOT NULL AND deleted_at IS NOT NULL`)이 전부 파괴 → 삭제한 회차가 Calentask/Google/Naver에서 일괄 부활**. 휴지통 UI에도 EXDATE 노출 + 외부 삭제 확인 사살 누락. | EXDATE를 별도 `activity_exdates` 테이블(또는 명확히 분리된 구조)로 무손실 이관해 휴지통 조회·비우기 대상에서 영구 격리. `emptyTrash`는 영구 삭제 전 외부 링크 확인 사살(`Outbox` 또는 일괄 삭제) 수행. |
| D2 | `hardDeleteAllActivities()` (`src/app/actions/calendar.ts:665-685`) | `activities`와 `upload_history`만 삭제하고 외부 이벤트 삭제/링크 정리, 실행 중 `sync_jobs` 취소, `sync_token` 초기화를 누락 → 재수입 부활. | 정책 결정(로컬 전용 리셋 vs 외부 일괄 삭제) 후 실행 중 잡 취소 + 연결 커서/링크 동시 리셋. |
| D3 | `POST /api/auth/google-unlink` (`src/app/api/auth/google-unlink/route.ts:26-51`) & 계정 교체 (`google/callback/route.ts:53-70`, `auth/callback/route.ts:33-57`) | `channels.stop()`/`revokeToken()` 미호출, `google_channels`·`google_sync_settings`·`sync_lock_at`·잡 취소·`activities.google_*` 초기화 누락 → 해제 후 웹훅 지속 실행, **타 Google 계정 재연결 시 구 계정의 `google_event_id`/`google_content_hash` 잔존으로 오탐·스킵**. | 연동 해제 시 `channels.stop()` + OAuth revoke + 진행 잡 취소 + 연결/링크 테이블 완전 정리. OAuth 콜백에서 외부 계정(`provider_account_id`/email) 변경 감지 시 기존 링크 분리 후 신규 시드. |
| D4 | `POST /api/auth/delete-account` (`src/app/api/auth/delete-account/route.ts:17-23`) | DB는 `ON DELETE CASCADE`로 지워지나 삭제 전 Google 채널 중지·토큰 폐기·CalDAV 자격 정리 누락(최대 7일 웹훅 유입). | `admin.deleteUser` 호출 전 연결별 `channels.stop()` + 토큰 폐기 실행. |
| D5 | `verifyGoogleTokenAction` (`calendar.ts:891-905`) & `unlinkGoogleEventAction` (`calendar.ts:1149-1163`) | 토큰 취소 시 `is_google_linked`/`google_channels`/`sync_lock_at` 미정리; 단건 unlink 시 `google_event_id`만 비워 `placeEvent:730`의 `everLinked`가 `true`로 남음. | 연결 상태 `revoked` 일괄 마킹; unlink 시 해당 링크 행 전체 초기화/삭제. |

### 2.C 반복 일정 5중 구조 결함 & CalDAV `.ics` 번들링 계약

CalDAV(RFC 4791)는 하나의 반복 시리즈(마스터 `VEVENT` + `EXDATE` + 모든 예외 `RECURRENCE-ID` `VEVENT`)를 **동일 `UID`의 단일 `.ics` 리소스**로 원자적 `PUT`해야 한다.

| # | 결함 / 파일:라인 근거 | 깨지는 지점 | 필수 보완 요구사항 |
|---|---|---|---|
| R1 | `THIS_EVENT` 수정 (`AddEventDialog.tsx:303-310`, `calendar.ts:721-728`, `google-calendar.ts:2436-2442`) | 자식 예외 생성 시 `recurrence_rule`을 `null`로 지우지 않음; 이미 수정된 회차를 다시 수정하면 `update` 대신 새 행 중복 INSERT(UNIQUE 없음 → `.maybeSingle()` `PGRST116` 무한 중복). | `(user_id, parent_activity_id, original_start_time)` UNIQUE 제약(EXDATE 분리 후) + `THIS_EVENT` 수정 시 항상 `recurrence_rule = null` 강제 & 기존 자식 예외 Upsert. |
| R2 | `THIS_EVENT` 삭제 (`calendar.ts:774-789`, `calendar.ts:340`) | 이미 수정된 자식 예외 행이 있는 회차를 삭제하면 기존 자식 행과 별도 삭제 행이 공존하며 Google 예외 이벤트도 미삭제 → CalDAV 번들에서 동일 시각에 `EXDATE` + 활성 `RECURRENCE-ID` `VEVENT` 공존(RFC 5545 위반). `getActivities()`는 `deleted_at IS NULL`만 읽어 EXDATE 미반영. | 수정된 회차를 삭제할 때는 기존 override 자식 행을 제거(또는 `activity_exdates`로 대체)하고 CalDAV 번들 생성 시 **동일 시각 `EXDATE`와 `RECURRENCE-ID` 상호 배타 보장**. `getActivities()`도 `activity_exdates` 일관 조회. |
| R3 | `THIS_AND_FOLLOWING` 4중 결함 (`calendar.ts:69-83, 735-751, 792-799`) | ① 자식 행에서 호출 시 `originalActivity.recurrence_rule`이 빈 값이라 부모 RRULE을 `';UNTIL=...'`로 파괴 ② `setRRuleUntil`이 기존 `COUNT`를 제거하지 않아 `COUNT+UNTIL` 공존(RFC 5545 위반) ③ `is_all_day=true`에도 `UNTIL`을 UTC `...Z`로 직렬화(`VALUE=DATE`에는 `YYYYMMDD` 필수) ④ 분할 시점 이후 기존 자식 예외/EXDATE 미이관. | 항상 부모 마스터에서 RRULE 로드, `COUNT` 상호 배제, 종일/시간 `UNTIL` 형식 분기, 분할 시각 이후 예외·EXDATE를 새 마스터로 트랜잭션 이관. |
| R4 | `ALL_EVENTS` 수정/삭제 (`calendar.ts:730-733, 790-791`, `expandActivities.ts:60-64`) | 부모만 삭제하고 활성 자식 예외를 방치 → `expandActivities:60-64`가 단독 일정으로 계속 렌더하고 `exportJob`이 독립 이벤트로 부활 push. | `ALL_EVENTS` 삭제/이동 시 자식 예외·`activity_exdates` 일괄 캐스케이드 정리; 부모 시각/카테고리 변경 시 자식 동기화 반영. |
| R5 | 배치 정렬 역전·EXDATE 누락·`attachRecurringParent`·비표준 생성 (`exportJob.ts:377`, `google-calendar.ts:862-874, 954-991, 3061`, `expandActivities.ts:31-35`, `AddEventDialog.tsx:154-160, 308`, `DeleteConfirmDialog.tsx:44`) | ① `start_time DESC` 정렬로 미래 자식이 과거 마스터보다 먼저 push돼 독립 강등 ② 배치 push에 `exDatesUtc` 누락 ③ `attachRecurringParent`가 DB `google_event_id` 미참조 ④ Google `events.insert + recurringEventId` 비표준(실제는 `events.instances` 후 `patch`) ⑤ `expandActivities` UTC 전개로 KST `BYDAY` 밀림 ⑥ `AddEventDialog`가 복합 RRULE 덮어쓰고 `split('_').slice(0,5).join('-')`로 ID 파손. | **시리즈 루트(마스터) 단위 동기화 디스패치로 통일**: 자식 예외 변경 시에도 루트 시리즈 전체를(Google: 마스터 + `instances` 패치 / CalDAV: 단일 `.ics` 번들 `PUT`) 동기화. 배치 정렬 `parent_activity_id ASC NULLS FIRST` + `exDates` 조회 포함. KST 기준 RRULE 전개·복합 RRULE 보존·`split('_')[0]` ID 파싱 통일. |

### 2.D 동기화 누락 경로, 데이터 유실, 대상 경계

1. **원본 훼손 & 영구 실패 경로 (`src/lib/google-calendar.ts`)**:
   - **`privacyMapping`("바쁨") 원본 유실 (`515-517, 2248-2249`)**: 비공개 카테고리가 외부에서 시각만 수정돼 돌아오면 Calentask의 `title`/`memo`를 `'바쁨'`/`''`으로 덮어씀 → `is_masked_private` 플래그 또는 직전 마스킹 해시 비교로 외부 요약이 마스킹 값과 동일할 때 원본 보존.
   - **읽기 전용 구독 캘린더 403 반복 (`637-656, 745-765`)**: `importCalendarIds` 등에서 유입된 일정에 배치 push가 쓰기 시도 → `calendar_calendars.is_writable = false` 또는 링크 `is_read_only = true`인 항목은 push 대상에서 원천 제외.
   - **`CALENTASK_WINS` 수입 차단 (`1781`)**: 충돌 해결 전략인데 신규 외부 일정 수입까지 중단시킴 → 신규 수입은 허용하고 기존 충돌 행만 로컬 우선 적용.
   - **`pushBackToGoogle` 25건 절단 (`1903`)**: 커서 커밋 후 25건 초과분을 잘라내 역push 유실 → Outbox 큐로 적재해 전량 처리.
   - **`getSyncedActivitiesTreeAction` 쿼리 오류 (`calendar.ts:1188`)**: 존재하지 않는 `categories.color`(`hex_color`가 정식명) 조회로 에러가 묵살되어 전부 `'미분류'` 표시.
2. **동기화 호출 누락 서버 액션**:
   - `restoreActivity()` (`calendar.ts:564-568`): `afterGoogleSync`에서 요청 스코프 `supabase` 사용으로 RLS 빈 카테고리 → admin client 조회로 통일 (`resyncMasterToGoogle` `89-102` 포함).
   - `assignCategoryToPendingActivity()` (`calendar.ts:1341-1353`): 동기화·`revalidatePath` 누락; `getPendingActivities()` (`1316-1338`) `parent_activity_id IS NULL AND type = 'EVENT'` 필터 누락; `handleRecurringExceptionInstance` (`google-calendar.ts:2493`) 부모 카테고리 미상속.
   - `deleteCategory()` (`174-188`) / `updateCategory()` (`191-251`): 매핑 정리 및 연관 일정 재라우팅/색상 동기화 누락.
   - `processNiceImport()` (`niceImport.ts:137-165`), `deleteUploadHistoryWithActivities()` (`niceImport.ts:243-268`), `createActivityFromTemplate()` / `updateActivityTemplate()` (`insights.ts:161-203, 224-281`): 대량 생성·삭제·색상 변경 시 Outbox/배치 동기화 트리거 누락.
3. **동기화 대상 경계 확정**:
   - `activities.type = 'EVENT'`만 외부 동기화 대상(`syncActivityToGoogle`·`countTargets`·`buildFingerprintIndex` 모두 `type = 'EVENT'` 강제).
   - `agenda_tasks`, `anniversaries`(음력 RRULE 불가), `academic_events`는 이번 PRD 동기화 범위 밖. 단 `calendar.ts:391`과 `calendarMonth.ts:106`의 가짜 `google_event_id: 'ACADEMIC_SHEET'`는 `calendar_source === 'academic'` 전용 분기로 정리해 링크 로직 오염 차단.

### 2.E 동시성 · 락 · 배치 잡 · Realtime · 크론

1. **연결(`connection_id`) 단위 Fencing Lease Lock**:
   - 현재 `users.sync_lock_at`은 Fencing Token 없이 `finally`에서 무조건 `null`로 풀어(`google-calendar.ts:1715-1756`) 만료 탈취 시 동시 진입 발생, 멀티 프로바이더 간 `sync_rerun_requested` 신호 충돌.
   - **해결**: `calendar_connections`별로 `(lock_owner uuid, lock_expires_at timestamptz, rerun_requested boolean, generation bigint)` 관리. 해제 시 `WHERE id = $1 AND lock_owner = $2` CAS, 커서/링크 커밋 시 `generation` 불일치(연동 해제/재설정 발생)면 결과 폐기.
2. **배치 잡(`calendar_sync_jobs`) & Outbox (`calendar_sync_outbox`)**:
   - `google_sync_jobs`(`20260825010000:50-52`, `exportJob.ts:113-388`)의 비-UNIQUE 인덱스 TOCTOU, OFFSET 밀림, `CANCELLED` 덮어쓰기 경합 제거 → `UNIQUE (user_id, connection_id) WHERE status IN ('RUNNING', 'PAUSED')`, Keyset 또는 스냅샷 ID 기반 진행, `WHERE status <> 'CANCELLED'` 조건부 flush.
   - 단건 `after()` 실패 무음 유실을 막기 위해 `calendar_sync_outbox` + `FOR UPDATE SKIP LOCKED` 기반 재시도(지수 백오프, 영구 오류 `SKIPPED` 분류) 도입.
3. **커서 부분 유실 방지 (`google-calendar.ts:1823, 1894-1899`)**:
   - `nextCursors`를 `{}`로 초기화하지 말고 `calendar_calendars` 행 단위로 **성공한 캘린더의 `sync_token`/`ctag`만 개별 갱신**.
4. **Realtime 브로드캐스트 폭풍 차단 & 크론 제약 대응**:
   - `activities`는 `REPLICA IDENTITY FULL` Realtime 발행 중(`20260626020000`). 동기화 메타(`etag`, `synced_at`, `content_hash`, `raw_ics`)를 `calendar_event_links`(Realtime 제외)에 분리해 `activities` 불필요 갱신 0건 유지. (`academic_events`, `activity_templates` 등 누락 publication은 별도 점검.)
   - `cron/renew-watch`(`renew-watch/route.ts:21-50`)의 `google_sync_calendar_id IS NOT NULL` 필터 제거(활성 Google 연결 전체 대상 + 만료 임박 순 정렬/청크 처리).
   - **Vercel Hobby 1일 1회 크론 제약 대응**: Naver CalDAV pull은 ① **앱 포커스/복귀 시 쿨다운(60~120초) 경량 `CTag` 체크**, ② **수동 새로고침 버튼**, ③ **선택적 외부 무료 크론(GitHub Actions 등 → `CRON_SECRET` Bearer 엔드포인트)** 3중 경로로 지연 최소화.

---

## 3. 기술 스택 · Postgres 모범사례 · 무손실 마이그레이션 규칙

1. **`ical.js` (Mozilla AST) 라운드트립 규칙**:
   - `runtime = 'nodejs'` 서버 전용(Server Actions / Route Handlers)으로만 임포트하며 `next.config.ts`의 `serverExternalPackages`(필요 시 `transpilePackages`) 검토.
   - 외부 유입 일정 수정 시 DB 컬럼만으로 `.ics`를 재생성하지 않고 `calendar_event_links.preserved_raw_payload`(`raw_ics`)를 `ICAL.parse()` → 수정 필드(`SUMMARY`, `DTSTART`/`DTEND`, `DESCRIPTION`, `RRULE`, `EXDATE`, `RECURRENCE-ID`, `SEQUENCE++`)만 패치 → `comp.toString()`으로 직렬화해 `ATTENDEE`, `LOCATION`, `VALARM`, `VTIMEZONE`, `X-*` 무손실 보존.
2. **자격증명 암호화**:
   - 다중 사용자 격리를 위해 Supabase Vault 대신 **Next.js 앱 레벨 AES-256-GCM(`CALDAV_CREDENTIAL_KEY` / `SYNC_SECRET_KEY`, `key_version`, 12B IV, AuthTag) + `calendar_connection_secrets` deny-all RLS** 적용.
3. **Postgres / Supabase 모범사례**:
   - 모든 RLS 정책에 `(select auth.uid()) = user_id` 캐싱 래핑 + `user_id` 선두 인덱스 적용.
   - 모든 제약조건 추가는 `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint ...) THEN ... END IF; END $$;` 멱등 블록 사용.
4. **무손실(Additive) 백필 4원칙**:
   - ① 선행 중복 탐지·정규화 이후에만 `UNIQUE` 인덱스 생성.
   - ② 기존 `activities` 행을 직접 `UPDATE`해 백필하지 않는다(`on_activities_updated` 트리거가 `updated_at = now()`로 덮어 역push 폭풍을 유발하므로 `INSERT INTO ... SELECT FROM activities`로만 백필).
   - ③ `activities.google_calendar_id IS NULL` 레거시 행을 `google_sync_calendar_id`로 추측 백필하지 않는다(`20260825030000` 교훈: `NULL`/미확정 상태로 두고 첫 동기화 실측으로 확정).
   - ④ **Expand-and-Contract**: `GoogleSyncTab`·`EventDetailPopover` 등이 기존 컬럼(`google_refresh_token`, `google_event_id` 등)을 읽으므로, 새 스키마 추가 → 백필 → Dual-Read/Write 전환 및 검증 완료 후에만 레거시 컬럼 정리.

---

## 4. UI/UX 전수 감사 결과 및 변경 체크리스트

### 4.1 현재 UI/UX 구조적 결함 (파일:라인 근거)
- **진입 경로 중복 및 OAuth 경로 불일치**: `GoogleSyncTab.tsx:117`은 `/api/auth/google/sync` 커스텀 OAuth를 쓰지만, `src/components/profile/ProfileTab.tsx:390-400`은 구 `supabase.auth.linkIdentity()`를 호출함. 또한 `/api/auth/google/callback/route.ts:77`의 `/?tab=profile&success=google_linked` 리다이렉트를 `CalendarClient`가 처리하지 않아 홈으로 떨어짐.
- **Google 전용 하드코딩**: 사이드바(`CalendarClient.tsx:497-507`, `MobileSidebar.tsx:313-320`), 헤더(`CalendarHeader.tsx:385-410`), `GoogleSyncTab.tsx`, `AdvancedSyncSettingsModal.tsx`(네이버-구글 미러 전제 문구 `466, 529-544, 590-594, 677`), `SyncHistoryTab.tsx`(무조건 `SYNCED` 표기), `SyncProgressModal.tsx`, `useSyncJobStore.ts`(단일 잡 슬롯).
- **위젯 가이드 & 삼각 루프 위험 (`WidgetGuideModal.tsx:15-147`, `GoogleSyncTab.tsx:163-169`)**: `!isGoogleLinked`이면 위젯 가이드 자체가 차단되어 Naver CalDAV 단독 유저 진입 불가; Step 1~2가 네이버 앱에 Google 계정을 추가하도록 안내해 CalDAV와 병행 시 **삼각 순환 루프** 유발.
- **일정 상세 팝오버 (`EventDetailPopover.tsx:57-75, 157-188`) & 월간 뷰 (`CalendarClient.tsx:201-208`, `calendarMonth.ts:94`)**: ① 캘린더명/시각/에러 진단 정보 부재 ② `google_event_id`가 이미 있으면 재전송 버튼 숨김 ③ 월간 뷰 클릭 시 `google_event_id: null` 임시 요약 객체로 먼저 열어 `"구글 캘린더 미연동"` 깜빡임 ④ 재전송 시 `['calendar-month']` 캐시 무효화 누락(`useSyncJob.ts:76`·`queryDependencies.ts:8` 동일 누락).
- **모바일 UI 겹침/이중 스크롤**: `SyncStatusPill`(`SyncProgressModal.tsx:313` `bottom-24 right-5`)과 캘린더 `+` FAB(`CalendarClient.tsx:797` `bottom-24 right-6`) 위치 충돌; `SyncHistoryTab.tsx:246` `h-[700px]` 고정 높이로 모달 내부 이중 스크롤; `GoogleSyncTab.tsx:419`·`AdvancedSyncSettingsModal.tsx:693` `whitespace-nowrap` 및 `830` 팝오버 우측 정렬 잘림.
- **포커스/새로고침 & 분류 대기**: `QueryProvider.tsx:16`이 `refetchOnWindowFocus: false`이고 `CalendarClient.tsx:308-325`·`RefreshButton.tsx:27-46`이 외부 CalDAV pull을 호출하지 않음; `getPendingActivities`(`calendar.ts:1316-1338`)가 `google_event_id IS NOT NULL`만 필터링해 Naver 유입 미분류 일정 누락.

### 4.2 양립 시 필수 UI/UX 변경 항목
1. **외부 캘린더 연동 허브화**: 메뉴/헤더를 `"외부 캘린더 연동"` / `"캘린더 연동 센터"`로 통합, Google 카드 + Naver CalDAV 카드 2단 구성, `ProfileTab` 중복 섹션은 허브 이동 요약 카드로 일원화, OAuth 콜백 리다이렉트 복구.
2. **Naver CalDAV 온보딩 & 보안 UX**: 2단계 인증 → 앱 비밀번호 발급 3단계 인라인 가이드 → 연결 테스트(`PROPFIND`) → 탐색된 네이버 캘린더 목록(이름/쓰기권한/기본 선택) 미리보기 → 저장 후 평문 미노출(`재설정 전용`) 및 `401` 만료 배너.
3. **삼각 루프 방지 게이트 & `WidgetGuideModal` 분기**: Google+Naver 동시 활성화 시 `"네이버 앱 설정 > 외부 계정에서 Google 연동 해제 확인"` 필수 체크 게이트 + 상시 경고 칩. `WidgetGuideModal`에 `syncMode: 'google_only' | 'naver_direct' | 'both'` 분기 적용.
4. **고급 설정 모달 프로바이더 스위처**: 상단 `[Google]` / `[Naver CalDAV]` 탭 전환(Core/Group/Danger/History 분기) + capability 기반 원격 메타 편집 허용/숨김 + 모바일 팝오버/버튼 잘림 수정.
5. **진단성 & 캐시 일관성**: `EventDetailPopover` 프로바이더별 상태 배지·캘린더명·오류·상시 재전송 버튼 + `calendar_is_summary` 스켈레톤 + `['calendar-month']` 동시 무효화; `SyncHistoryTab` 프로바이더 필터(`ALL`/`GOOGLE`/`NAVER_CALDAV`) 및 실제 상태 표기; `SyncStatusPill` FAB 회피 배치.
6. **경량 CalDAV Pull & 미분류 통합**: `CalendarClient` 포커스 훅(60~120초 쿨다운 + in-flight 락) 및 `RefreshButton` 경량 `CTag` pull(변경 시에만 쿼리 무효화 + 1줄 토스트); `PendingClassification` Google+Naver 통합 조회·출처 배지·배정 후 외부 재동기화.

---

## 5. Claude Opus 5.5 xhigh 검수 및 PRD 설계 의뢰 체크리스트

> Claude 한도 해제 후 이 문서와 `docs/CALDAV_HYBRID_SYNC_DECISIONS.md`를 입력으로 아래 5가지 핵심 판단을 검수받아 최종 통합 PRD를 확정한다.

1. **데이터 모델 정합성**: `calendar_connections`, `calendar_connection_secrets`, `calendar_calendars`, `calendar_event_links`, `calendar_watch_channels`, `calendar_sync_jobs`, `calendar_sync_outbox`, `activity_exdates` 구조의 과부족·RLS·인덱스 검토.
2. **시리즈 루트 동기화 & 반복 편집 계약**: `THIS_EVENT` / `THIS_AND_FOLLOWING` / `ALL_EVENTS`와 Google `instances` vs CalDAV 단일 `.ics` 번들(`EXDATE` + `RECURRENCE-ID` 상호 배타) 변환의 엣지케이스 완결성 검증.
3. **3자 교차 전파 & 루프/충돌 방어**: `Google ⇄ Calentask ⇄ Naver CalDAV` 환경에서 `originProvider` 기반 1-hop fan-out, `content_updated_at` vs `last_pushed_hash`, Google `events.patch(If-Match)` vs Naver `CTag/sync-token` 기반 충돌 병합(실측 특이점 `500` 회피)의 무결성 검증.
4. **무료 인프라 운영성**: Vercel Hobby(크론 1일 1회, 60s/300s 제한) 환경에서 앱 포커스 `CTag` 폴링 + 수동 새로고침 + 외부 무료 크론 + Outbox `SKIP LOCKED` 워커의 실행 한도/경합 검토.
5. **Expand-and-Contract 단계별 이행 및 롤백**: 기존 데이터 0% 손실 조건 하의 Phase별 마이그레이션 순서, Feature Flag, 자동 검증(단위·통합 테스트) 수용 기준 확정.
