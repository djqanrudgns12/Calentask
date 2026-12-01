# CalenTask 하이브리드 캘린더 정합성·필드 확장·전역 디버깅·UI/UX 마감 PRD

- **문서 ID**: `PRD-HYBRID-SYNC-V2.1-FIDELITY`
- **작성일**: 2026-12-02 (KST)
- **버전**: **v1.1 (Claude 독립 교차 검수 반영 · 최종 고도화 확정판)**
- **기반 문서**: [PRD_HYBRID_CALENDAR_SYNC.md](file:///Users/bodyking/Desktop/Architecture/calentask/docs/PRD_HYBRID_CALENDAR_SYNC.md), [CALDAV_HYBRID_SYNC_DECISIONS.md](file:///Users/bodyking/Desktop/Architecture/calentask/docs/CALDAV_HYBRID_SYNC_DECISIONS.md)
- **작성 목적**: Google + Naver CalDAV v2 배포 후 확인된 **데이터 손실 위험(Naver 알림 44건 + Google override/전환 충돌)·프로토콜 경합·잡 교착·일정 요소 비대칭(알림·비공개·색상·장소)·대량 푸시 속도·UI/UX 마감 버그**를 전수 감사하고, 무중단 원칙 하에 **Phase 0~3 우선순위·세부 구현 계약·시뮬레이션(14대 시나리오)·승인 게이트**를 확정한다.

---

## 검수 · 고도화 이력

| 판 | 일시 (KST) | 변경 요약 | 검수자 |
|---|---|---|---|
| v1.0 | 2026-12-02 02:02 | 전역 코드/SQL/UI 감사 + 운영 DB 실측 기준선 + Phase 0~3 설계 + 9대 시뮬레이션 초안 작성 | Antigravity |
| **v1.1** | **2026-12-02 02:18** | **Claude(`claude-opus-5-5/high`) 독립 교차 검수 반영**: ① 치명 6건(**C1** Naver 44건 4단계 무손실 복구, **C2** Google `useDefault`·5개/40320분 제약, **C3** Google 알림 전환 `FORCE`+로컬 우선, **C4** `location` sparse key·거꾸로 식 수정, **C5** `VALARM` 부분 보존·비공개 제목 마스킹·`includeReminders` 인자 추가, **C6** `BUG-03` 항목 단위 `GET` 해시 보호), ② 현행 `hubCore.ts:523` override 알림 손실 버그 추가, ③ 12개 구현 함정(`content_updated_at` 오염 분리, `presentation_hash` 보존, `BUG-07` 잡 삼킴, `XML sync-collection` 404 정밀화, `pLimit(3)` `'release'` 분기 등) 및 9건 사실/과장 정정 반영, ④ 시뮬레이션 **S10~S14** 신설 및 **S1~S9** 반례 해소 | Antigravity ↔ Claude |

---

## 0. 개요 · 목표 · 6대 아키텍처 불변식 · 운영 실측 기준선

### 0.1 배경 및 문제 정의
1. **이중 알림 손실 위험(최우선 — C1, C3, `hubCore.ts:523`)**:
   - Naver 연결은 `capabilities.reminders = true`라 푸시 후 `base_snapshot`에 알림이 저장되지만 [icsCore.ts](file:///Users/bodyking/Desktop/Architecture/calentask/src/lib/caldav/icsCore.ts)가 `VALARM`을 쓰지 않아 원격 248건에 `VALARM`이 없다. Naver에는 ETag 빠른 스킵 경로가 없으므로(`hubCore.ts:374-384`), 단순 코드 패치 후 **다음 Pull이 돌면 `B=[10], L=[10], R=[]` 판정으로 Calentask 로컬 알림 44건이 `[]`로 덮어써져 소실**된다(**C1**).
   - 동시에 백필된 기존 Google 연결 5건은 `capabilities = {}`(`reminders` 미활성) 상태인데, [hubCore.ts:523](file:///Users/bodyking/Desktop/Architecture/calentask/src/lib/sync/hubCore.ts#L523)이 `includeReminders = false`일 때 **override 회차의 `reminders`를 무조건 `[]`로 덮어쓰는 현행 손실 버그**가 동작 중이다.
2. **프로토콜·엔진·잡 경합**:
   - Naver `capabilities.conditional_write: true` 오설정(stale `If-Match` 시 HTTP 500 실측), 다건 수정 시 매 `PUT` 후 컬렉션 `ctag` 변동으로 인한 패스당 2건 전진 처리량 붕괴(`BUG-03`), `IMPORT_ONLY`/`mirrorGatePending` 중 잡(`FULL`/`ROUTE_MIGRATE`)이 `RUNNING`에 영구 교착해 `sync_enqueue_job`이 이후 모든 요청을 삼키는 버그, 대량 푸시(248건 약 3분 35초) 순차 루프 병목이 확인됐다.
3. **일정 요소(색상·장소·비공개·알림) 비대칭**:
   - Google v2 어댑터에서 알림 삭제(`overrides: []`)·비공개 해제(`visibility: 'default'`)·`colorId`(`colorMapping`/`hex_color`)가 빠졌으며, `activities`에는 별도 `location` 컬럼이 없다(원격 기존 `LOCATION`/`GEO` 보존만 수행).
4. **UI/UX 마감 빈틈**:
   - `mirrorGatePending` 중 생성된 내부 일정 `"대기 N"` 누적·`['activitySyncLinks']` 미무효화로 인한 `"대기 중"` 고정, `SyncProgressModal`의 v2 `unchanged = 0` 고정·재시도 카운트 중복(`processed > total`)·로그 스크롤 역전, 월간 override 클릭 시 마스터 덮어쓰기, 고급 설정 `__UNASSIGNED__`·우선순위 파괴·모바일 터치 누락 등이 겹쳐 있다.

### 0.2 핵심 목표 및 비목표
- **목표**:
  1. 데이터 손실(기존 Naver 알림 44건, Google `useDefault` 기본 알림, Google 알림 전환 충돌, `hubCore.ts:523` override 알림, 월간 override 편집) **0건** 달성.
  2. 에코 루프·처리량 붕괴·배치 `unique` 크래시·잡 고착 **0건** 및 검증된 대량 푸시 3병렬 가속.
  3. **표준 1급 필드**(알림·비공개·장소)와 **단방향 표현 메타**(Google `colorId` · Naver 캘린더 분리/PoC 조건부 색)를 아키텍처적으로 분리·지원.
  4. 데스크톱 + 모바일(375px iOS PWA) UX 마감.
- **비목표 (Non-Goals)**:
  - **제목 말머리 변형(`[카테고리] 제목`) 금지**: 투영 `title`↔원격 `SUMMARY` 불일치로 양방향 에코 오염(`[업무] [업무]`), `fingerprintKey` 지문 매칭 실패를 유발하므로 도입하지 않는다.
  - **`memo`/`description`에 장소·첨부 링크 합치기 금지**: `description` 3-way 병합 시 본문 파손·충돌을 일으키므로 도입하지 않는다.
  - **`attachments`(첨부파일) 양방향 동기화 제외**: Google(Drive URI 한정)·CalDAV 호환성 낮음, 운영 활성 571건 중 `0건`.
  - **비표준 Naver `X-NAVER-CATEGORY-COLOR` 맹목 쓰기 금지**: 3차 실측 PoC(`--probe-color`) 통과 전에는 원형 보존만 유지.

### 0.3 6대 아키텍처 불변식 (v1.1 강화)

| # | 불변식 | 계약 정의 (위반 시 버그) |
|---|---|---|
| F1 | **콘텐츠 해시(`base_hash`) · 콘텐츠 시계 vs 표현 해시(`presentation_hash`) 엄격 분리** | Google `colorId`, 카테고리 색 등 단방향 표시 메타는 `projection.ts` 본문 해시와 **`content_updated_at` 시계 트리거**에 절대 넣지 않는다(`calentask_activity_content_changed`와 Outbox enqueue 판정을 분리). 링크에 `presentation_hash`를 별도 보관해 `baseHash === nextHash && presentationHash === nextPresentationHash`일 때만 스킵한다. Pull·3-way 병합은 표현 메타를 무시하고 `sync_apply_remote`는 기존 `presentation_hash`를 보존한다. |
| F2 | **Push–Pull 왕복 대칭성 & 원형 보존** | `capabilities.reminders === true`면 Adapter Push는 표현 가능한 알림(`ACTION:DISPLAY`, 시작 기준 `secs <= 0`)만 정확히 직렬화하고, 읽지 못하는 외부 `VALARM`(`AUDIO`/`EMAIL`/`RELATED=END`/`VALUE=DATE-TIME`/양수 `DURATION`)은 AST 패치로 원형 보존한다(**C5**). CalDAV 투영과 Push는 `email→popup`·중복 제거·Google `5개/40320분` 클램핑을 동일하게 공유한다. |
| F3 | **표준 1급 호환 + 기존 상태 최소화 덮어쓰기** | `visibility: 'default'`·`CLASS:PUBLIC`은 **기존에 비공개였거나 비공개→공개 전환 시에만** 명시해 원격의 `confidential`/`public` 속성을 불필요하게 덮어쓰지 않는다. `status: 'confirmed'`도 신규 생성/`remote_deleted` 복구 시에만 사용한다. |
| F4 | **배치 내 결정론과 멱등성** | `buildSyncApplyPlan`은 배치 내 동일 `remoteEventId`를 먼저 그룹핑(쓰기 캘린더 우선)한 뒤 동적 `indexes`를 갱신해 읽기 전용 사본 선도착이나 중복 생성을 막는다. DB `sync_apply_remote`·`sync_record_push`는 `calendar_event_links_conn_remote` 충돌까지 `unique_violation` 격리로 방어한다. |
| F5 | **무손실·재푸시 0건 스키마 확장 (Sparse Key & 승인형 4단계 전환)** | `location` 등 선택 필드는 **값이 비었으면 투영 객체에서 키를 생략**(`...(loc ? { location: loc } : {})`)해 다수 무변경 링크의 해시를 보존한다. 기존 원격 데이터에 영향을 주는 `capabilities` 활성화(**C1**, **C3**)는 사전 기준값 재정렬 SQL + `FORCE` push로 보호하며, 운영 DB 조작 단계에는 사용자 승인을 받는다. |
| F6 | **UI 상태·진행률·잡 진실성** | `IMPORT_ONLY`에서 push 잡은 애초에 생성하지 않고, `mirrorGatePending` 대기 잡은 `"완료"`(`SUCCEEDED`)로 위장하지 않는다. 크론/클라이언트 재개 경합은 조건부 상태 전이로 직렬화하며 `processed <= total`을 지킨다. |

### 0.4 운영 Supabase DB 실측 기준선 (2026-12-02 01:48~02:04 KST, 읽기 전용 집계)

- **전체 활성 `EVENT` 분포** (`public.activities`, `deleted_at IS NULL`):
  - 활성 일정: **`571건`**, 개별 `hex_color`: **`110건`**, 알림 `reminders`: **`54건`**, `memo`: **`318건`**, `attachments`: **`0건`**, 다중 카테고리: **`8건`**.
- **연결(`public.calendar_connections`) 실태 (총 6건)**:
  - `google` (5건, 백필 후 `engine_version = 2`): `active` 3건(`link_cnt`: `248`, `11`, `0`), `needs_reauth` 2건. **전원 `capabilities = {}` (결함: `reminders` 비활성 + `hubCore.ts:523` override 손실 위험 노출)**.
  - `naver_caldav` (1건, `active`, `engine_version = 2`): `link_cnt = 274` (`synced: 274`, `readonly_cnt: 26`, `raw_payload` 보유 `273건`), `conditional_write: true` 결함 포함.
- **Naver `VALARM` & `.ics` 실측**:
  - `02:04 KST` 크론 점검 후에도 `naver_active_reminders_cnt = 44건`, `naver_wiped_reminders_cnt = 0건` 유지 확인(단 `ctag` 변동 시 즉시 손실 위험).
  - `raw_payload` 274건 속성 빈도: Calentask 푸시분 248건(`VALARM` 0건, `CLASS` 0건), 네이버 자체 일정(추정 읽기 전용 26건)은 `CLASS:PUBLIC` 26, `LOCATION` 26, `GEO` 26, `VALARM(ACTION:DISPLAY, TRIGGER)` 26, `X-NAVER-CATEGORY-COLOR:0` 26, `X-NAVER-STICKER` 26 사용(RFC `COLOR`·`CATEGORIES` 0).

---

## 1. 전역 디버깅 감사 결과 (BUG-01 ~ BUG-24 전수 및 정정)

| ID | 심각도 | 영역 | 위치(파일 · 라인) | 실측 · 정정된 근본 원인 | 수정 계약 |
|---|---|---|---|---|---|
| **BUG-01** | `P0-Critical` | 알림 소실 | `icsCore.ts:161-179, 348-452`<br>`caldav/adapter.ts:448`<br>`projection.ts:73-78`<br>`hubCore.ts:523` | ① `icsCore.ts` Push가 `VALARM`을 쓰지 않고 `patchOrBuildIcsBundle`에 `includeReminders` 인자도 없음. **이미 올라간 Naver 248건에도 `VALARM`이 없어 코드만 고쳐도 다음 pull에서 44건이 지워짐(C1)**. ② 비표준 `VALARM`(`AUDIO`/`EMAIL`/`RELATED=END`/`VALUE=DATE-TIME`/양수 `DURATION`)을 읽지 못하므로 Push에서 전부 삭제하면 원격 알림 소실 + `DESCRIPTION: comp.title`은 비공개 제목 유출(**C5**). ③ **[신규 추가]** `hubCore.ts:523`은 `includeReminders=false`일 때 override의 `reminders`를 무조건 `[]`로 덮어씀(현재 Google 5연결에서 작동 중). | ① `includeReminders` 전달 + `ACTION:DISPLAY`·시작 기준(`secs <= 0`) 알림만 교체하고 미파싱 `VALARM` 원형 보존 + 비공개 시 `DESCRIPTION: '바쁨'`. ② `projection.ts`에서 `caldav_display`(`email→popup`), 중복 제거, Google `5개/40320분` 클램핑 통일. ③ `hubCore.ts:523`도 `:488`과 동일하게 `includeReminders` 가드 적용. ④ 기존 44건은 **4단계 승인형 복구 프로토콜(§3.1.2)**로 무손실 이관. |
| **BUG-02** | `P0-Critical` | Naver 500 · Google 전환 | `naver/route.ts:161`<br>`20261202020000_backfill.sql:5-27` | ① Naver `conditional_write: true`로 인해 `If-Match` 전송 시 HTTP 500 위험. ② Google 백필 5건 `capabilities = {}`로 알림 미활성. 단 단순히 `reminders: true`로 켜면 `B=[], L=[10], R=[30]` 충돌 시 Google `updated`가 최신이라 로컬 알림이 덮어써질 위험(**C3**). | `naver` `conditional_write: false` + `google` 기본 `capabilities` 패치 SQL 적용하되, **Google 전환은 전체 재시드 대신 로컬 알림 보유건 `FORCE` push 선적재 + 초기 1회 알림 로컬 비공백 우선 병합**(§3.1.2). |
| **BUG-03** | `P1-High` *(정정)* | Naver 처리량 붕괴 | `caldav/adapter.ts:425-438` | *(정정: 신규 생성은 통과해 248건 완료됐으나, 기존 일정 다건 수정 시 1차 PUT 후 원격 `ctag`가 변해 2차 항목마다 `stale`을 내어 **패스당 2건만 전진하는 처리량 붕괴**.)* 배치 1회 사전 확인은 동시 수정 덮어쓰기 및 20건마다 재pull 유발(**C6**). | **항목 단위 보호(안 A)**: `PUT` 직전 대상 `href` 경량 `GET`으로 원격 투영 해시를 `link.base_hash`와 비교(내가 바꿀 대상이 실제로 제3자에 의해 바뀌었을 때만 `stale`). *(대안 B: 배치 시작 전 `sync-collection`으로 타 변경 href만 분리).* |
| **BUG-04** | `P0-Critical` | Google v2 속성 | `google/adapter.ts:507, 510-520, 684-693` | ① 무조건 `overrides: []` 전송 시 Google `useDefault: true` 기본 알림까지 일괄 삭제(**C2**). ② `visibility: 'default'`·`status: 'confirmed'` 무조건 전송 시 원격 `confidential`/R-1·R-2 삭제 방어 우회. ③ override patch에 `visibility`·`reminders` 누락. | ① `reminders: []`는 **`base.master.reminders.length > 0 && series.master.reminders.length === 0`**(실제 삭제)일 때만 `overrides: []` 전송(그 외 생략해 `useDefault` 보존). ② `visibility: 'default'`는 이전에 비공개(`isPrivate` 였거나 해제) 전환 시에만 명시. ③ `status: 'confirmed'`는 신규/tombstone/`remote_deleted` 복구 시에만 사용. ④ override에도 동일 규칙 적용. |
| **BUG-05** | `P0-Critical` | 배치 `unique` 크래시 | `hubCore.ts:208, 247-294`<br>`20261202030000:578, 754` | 같은 pull 배치 내 여러 캘린더에서 동일 `remote_event_id`/`ical_uid` 등장 시 읽기 전용 사본이 먼저 처리되거나 동적 인덱스 미갱신으로 `calendar_event_links_conn_remote` UNIQUE 위반 → 전체 배치 RPC 롤백. | ① 배치 내 `remoteEventId`별 사전 그룹핑(쓰기 가능 캘린더 우선 선택). ② 루프 내 `indexes` 동적 갱신. ③ SQL `sync_apply_remote`·`sync_record_push`에서 `(connection_id, remote_event_id)` `unique_violation` 격리. |
| **BUG-06** | `P1-High` *(정정)* | Outbox 중복 & 진행률 | `20261202030000:1175-1208` | *(정정: 비-force 두 번째 행은 해시로 스킵되나, `RUNNING` 중 `sync_enqueue_job` 호출 시 새 `PENDING`이 추가되어 `force` 시 중복 push 및 `total` 오차 유발; `processed>total` 주원인은 BUG-23 retry 가산).* | `sync_claim_outbox`에서 `distinct on (activity_id)` + 동일 활동 `status = 'RUNNING'` 제외, `sync_enqueue_job`에서 `RUNNING` 중복 적재 시 `rerun` 병합. |
| **BUG-07** | `P0-Critical` | 잡 삼킴 & 교착 | `sync_enqueue_job:1122-1129`<br>`worker.ts:405, 712-800`<br>`cron/sync-poll:44-51`<br>`useSyncJob.ts:124` | *(정정: 기존 `PAUSED` 잡은 30분 내 cron/outbox로 SUCCEEDED 마감되나, heartbeat 만료 기준이 혼재(2분/3분)하고 **진짜 영구 고착은 `IMPORT_ONLY`에서 push 잡을 만들 때** 발생 — `sync_enqueue_job`이 기존 `RUNNING` 잡 ID를 그대로 반환해 이후 모든 `ROUTE_MIGRATE`/`FULL`을 삼킴. `mirrorGatePending` 대기 잡을 `SUCCEEDED`로 마감하면 UI에 "완료"로 오인.)* | ① `IMPORT_ONLY` 연결에는 push 계열 잡 생성 자체를 거부. ② `mirrorGatePending` 중 대기 Outbox는 `job_id = null` 분리 + UI/잡 상태에 명시적 `"확인 대기"` 표시(`SUCCEEDED` 오표시 금지). ③ cron↔클라이언트 `resume` 경합은 `WHERE status = 'PAUSED'` 조건부 원자 전이, heartbeat 기준 `2분` 통일. |
| **BUG-08** | `P1-High` | `from_now` 시각 오류 | `src/lib/sync/hub.ts:377` | `importWindowSinceIso`에 KST 당일 자정 대신 `new Date().toISOString()` 전달. | 공용 `todayKstMidnightIso()` 전달로 통일. |
| **BUG-09** | `P3-Low` *(P1→P3 정정)* | 412 · move · 409 복구 | `caldav/adapter.ts:469-486`<br>`google/adapter.ts:571-615` | *(정정: Naver `412`는 `stale`→pull→`X-CALENTASK-ID` 태그 매칭으로 1주기 내 자가 복구되므로 P3. 반면 Google `events.move` 403 제자리 patch 시 `remoteCalendarKey ≠ dest`가 남아 매번 move를 재시도하는 점과 `404`→`insert` `409` 복구는 중요 보완 대상.)* | Naver 412 시 `GET` 즉시 확인. Google `events.move` 400/403 시 제자리 patch + 진단 메타 기록(`move_blocked`) 및 반복 move 루프 차단. Google `409` 시 `patch({ status: 'confirmed' })` 복구. |
| **BUG-10** | `P1-High` | Cross-provider UID | `caldav/adapter.ts:440`<br>`hub.ts` `loadSingleLocalSeriesForPush` | Naver Push 시 형제 Google 링크의 `ical_uid`를 읽지 않고 `calentask-<id>@calentask` 발급. | `loadSingleLocalSeriesForPush`가 타 연결 `ical_uid`를 함께 조회해 `siblingIcalUid` 전달. |
| **BUG-11** | `P2-Medium` *(%2F P3)* | 제거 커서 & href | `types.ts:284` (`P3`), `hubCore.ts:233, 678-685` | `removed: true` 캘린더가 빈 `nextCursor` 때문에 `cursorsToCommit`에서 탈락해 매 풀 404 반복. `hubCore:233` Naver delete 키 미정규화. (`%2F` 세그먼트 디코딩은 P3). | `cal.removed` 시 `cursorsToCommit` 포함하여 `removed_at = now()` 확정, Naver delete 키 정규화, `decodeSegmentSafe` 적용. |
| **BUG-12** | `P0-Critical` *(P1→P0 상향)* | 증분 `EXDATE` 복원 | `hubCore.ts:404-411, 556-571`<br>`google/adapter.ts:701-712` | *(중요 상향)* `compHashes` 재구성이 `'EXDATE'` 엔트리를 유실해 **Calentask에서 회차를 복원해도 `google/adapter.ts:701` 단계가 돌지 않아 Google에서 계속 `cancelled`로 영구 잔존**. 또한 `EXDATE` 단독 해제도 미반영. | `compHashes` 재구성 시 `prevMeta.hash === 'EXDATE'` 보존, `mastersById` 델타 기준 `EXDATE` 해제 감지 보완. |
| **BUG-13** | `P1-High` | Google 삭제 충돌 | `hubCore.ts:658-666`<br>`google/adapter.ts:582-610` | `keep_local_and_recreate_remote` 시 `sync_state = 'remote_deleted'`를 찍지 않아 Google `patch` 후 `cancelled` 잔류 또는 `If-Match` 412 루프(Naver는 PUT으로 정상 재생성). | `remote_deleted` 명시 + `etag: null` 세팅, `google/adapter`에서 `syncState === 'remote_deleted'` 시 insert/revive 즉시 실행. |
| **BUG-14** | `P1-High` | CalDAV XML/Multiget/ICS | `xmlCore.ts:124-128`, `discovery.ts:124`<br>`caldav/adapter.ts:122-202`<br>`icsCore.ts:127-135, 161, 499` | *(정정: `xmlCore.ts` 일반 `<propstat>` 코드는 정상이며 진짜 위험은 `sync-collection` 삭제 판정 시 `<D:response>` 직하 `status` 대신 `propstat` 404를 삭제로 오인할 위험.)* Discovery 첫 `VTODO` 홈 조기 `break`, Multiget 누락 시 `syncToken` 전진, `ctag` 커서 미참조, 종일 `DURATION:P2D` 1일 잘림, 시간 override `VTIMEZONE` 누락. | `sync-collection` 삭제는 `response` 레벨 `status === 404/410`만 인정, `veventCals > 0` 조건부 `break`, Multiget 결손 fail-closed + `pLimit(3)` GET 폴백, `ctag` 커서 활용, ICS `DURATION:P2D`·`VTIMEZONE` 주입. |
| **BUG-15** | `P2-Medium` *(정정)* | UI `"대기 중"` 미갱신 | `useSyncJob.ts:106-111`<br>`CalendarClient.tsx:322-349`<br>`cron/sync-poll:35-78` | *(정정: `['syncConnections']`는 이미 무효화 중이며, write kick은 서버 `after()`에서 돌아 클라이언트 kick 응답 직후 무효화만으로는 불충분.)* `['activitySyncLinks']` 무효화 경로 부재 + 백오프 대기 `PENDING` outbox가 30분 `next_poll_at`을 기다림. | `useSyncJob` 완료·진행 틱(2초 스로틀) + 포커스 킥 + 백그라운드 푸시 예상 시점(2초 후 1회)에 `['activitySyncLinks']`·`['syncConnections']` 무효화; `cron/sync-poll`은 ready `PENDING` outbox 보유 연결 우선 처리. |
| **BUG-16** | `P1-High` | 월간 override 손상 | `calendarMonth.ts:107-120, 377, 419`<br>`CalendarClient.tsx:257-271`<br>`DeleteConfirmDialog.tsx:42-49` | override 회차 클릭 시 `entityId = parent_activity_id`로 상세 조회해 마스터 값으로 덮어쓰고 `isFirstOccurrence`도 오판. **단 수정 시 `agenda:`/`academic:`/`anniversary:` 합성 ID를 override로 오인하지 않게 주의**. | `summary.parentActivityId != null`로만 override 분기, 마스터 시작일 기준 `isFirstOccurrence` 비교. |
| **BUG-17** | `P1-High` | 다이얼로그·홈 손실 | `AddEventDialog.tsx:226-234, 444, 864, 963`<br>`calendar.ts:1753-1766` | 다중/`email`/비프리셋 알림 손실, 로컬 TZ 종일 Date, 모바일 hover 전용 버튼, `getPendingActivities` 컬럼 누락·`.or(id.in...)` URL 길이/1000행 제한 위험. | 다중/커스텀 알림 배열 보존, `+09:00` 명시, `md:hidden group-hover/cat:flex`, `getPendingActivities` 컬럼 보완 및 RPC/배치 기반 안전 필터. |
| **BUG-18** | `P2-Medium` | 푸시 병렬화 · rerun | `worker.ts:441, 737-745, 946-1003`<br>`20261202030000:124-129` | *(정정: 원인은 `clientFor` 인스턴스가 아니라 **`worker.ts`의 순차 `for ... await` 루프**, `caldav/adapter.ts` `fetchResourcesData` 내 단건 GET 폴백도 순차 루프.)* 또한 `rerun_requested` 루프 내 미해제, 원격 삭제 순차 30초 타임아웃. | `worker.ts` 20건 배치 `pLimit(3)` + `caldav/adapter.ts` GET 폴백 `pLimit(3)` + RPC `'release'` outcome + `sync_consume_rerun` + 삭제 `pLimit(5)` + **`--probe-parallel` PoC 선행**. |
| **BUG-19** | `P2-Medium` | Google 웹훅·크론·OAuth | `webhooks/google:89-101`<br>`cron/renew-watch:47, 124`<br>`auth/google/callback:177-191` | `not_exists`에 즉시 `removed_at`, v2 `needs_reauth`/`paused`의 v1 누수, OAuth 재연결 시 시크릿 유무 확인 및 즉시 pull 누락. | `not_exists` watch null화+타깃 킥, `renew-watch` v2 userId 전면 제외, OAuth 시크릿 검증+즉시 킥. |
| **BUG-20** | `P2-Medium` | 역매핑 · Naver API · 홈 | `hubCore.ts:109-129`<br>`naver/route.ts:79, 127`<br>`naver/test:154`<br>`calendar.ts:1753-1766` | `reverseMapCategoryIds` `description` 누락, `naver` `TASK` 혼입/`shortId`·stale route, `getPendingActivities` 전체 스캔·1000행 잘림 위험(URL 길이 한계). | `title + description` 역매핑, `type='EVENT'`/`shortId`/stale 정리, `getPendingActivities` `.range()` 페이지네이션 또는 서버 필터링 RPC. |
| **BUG-21** | `P2-Medium` | 고급 설정 · 허브 UI | `AdvancedSyncSettingsModal.tsx:282-457, 710, 874-886, 1284, 1979`<br>`GoogleSyncTab.tsx:521-560, 920, 1154, 1513` | `unassigned` 시 `'__UNASSIGNED__'` 미전달, `moveCalendarCardOrder` 우선순위 파괴 & 순서 리셋, `migrationPrompt` 리패치 덮어쓰기, `activeProvider` 불일치, 위험 구역 v2 미정리, 이중 sync 실행, `paused` 재개 버튼 부재, **Pointer+Touch 조합 시 delay 무력화 위험**. | `__UNASSIGNED__` 전달, 우선순위·카드 순서 분리 보존, 프롬프트 보호, `activeProvider` 연동, `paused` 재개 CTA, **`MouseSensor + TouchSensor(delay:200)` 조합** + 드롭다운 이동. |
| **BUG-22** | `P2-Medium` | 주간 DnD · 모바일 블록 | `useEventDragDrop.ts:75, 149-162`<br>`WeeklyView.tsx:203-225, 350, 403` | *(정정: 주간 보기는 종일 드래그 자체가 없고 월간은 배타 다음날 00:00 저장이라 "종일 0분"은 오판. 단 **종일 배타 종료일에 `T23:59:59`를 잘못 붙이면 +1일 늘어남**.)* UTC-5 등 음수 TZ 주간 드롭 `-1일`, 15분 미만 높이 잘림, 모바일 편집 hover 전용. | KST 문자열 날짜 차분(배타 종료일 규칙 유지!), 주간 종일 바 DnD 지원(선택), 최소 높이 `22px`, 모바일 탭 액션 노출. |
| **BUG-23** | `P2-Medium` *(정정)* | 진행 모달 · 훅 오류 | `SyncProgressModal.tsx:107-131, 281, 486`<br>`useSyncJob.ts:124-159` | v2 `unchanged` 항상 0, `failed_retry` 중복 가산으로 `processed > total`, `failed_items` 50건 자르기 순서 역전, `recent_log` 스크롤 최하단 고정, `total===0` 0% 고정, `useSyncJob` `provider: 'google'` 폴백·무지연 즉시 resume. *(단 영구 실패는 `failed`로 분리해야 "모두 동기화됨" 오표시 방지.)* | `calendar_sync_jobs.unchanged` 추가, retry 미가산·**`failed_permanent`는 `failed` 카운트에 유지**, 최신 로그 상단+자동 스크롤 제거, indeterminate 바, 동적 provider. |
| **BUG-24** | `P3-Polish` | 모바일 375px · 안내 | `CalendarHeader.tsx:176-370`<br>`EventDetailPopover.tsx:524`<br>`SyncHistoryTab.tsx:1000`<br>`WidgetGuideModal.tsx:58` | 375px 헤더 툴바 수평 오버플로우(~436px), 상세 팝오버 푸터 줄바꿈, 이력 상세 액션 `catch` 누락, 네이버 앱 캘린더 체크박스 안내 누락. | 모바일 헤더 2단/콤팩트 배치, 팝오버 푸터 `flex-wrap`, 이력 액션 `catch` 토스트, 네이버 가이드/설정 체크 안내 상시 포함. |

---

## 2. Phase 우선순위 로드맵 · 의존성 · 운영 승인 게이트

```
[Phase 0A: 코드 선배포] ──(P0 코드 + fallback + 테스트/빌드/푸시)
        │
[Phase 0B: 운영 DB 4단계 복구 (사용자 승인 필수)] ──(C1 Naver 44건 + C3 Google 알림 전환 + B2 capabilities 백필)
        │
[Phase 1: 3병렬 가속 & UI/UX 디버깅 마감] ──(--probe-parallel PoC -> worker pLimit(3) + BUG-15~24 전수)
        │
[Phase 2: 색상·태그 시스템 고도화] ──(3차 PoC --probe-alarm / --probe-color / --probe-color-reset -> presentation_hash + Google 11색 + 조건부 Naver)
        │
[Phase 3: 정식 `location`(장소) 양방향 확장] ──(Sparse Key 투영 + TS ical.js 백필 + GEO 제거 + UI 입력란)
```

---

## 3. Phase별 세부 기술 설계

### 3.1 Phase 0 — 긴급 안정화 · 데이터 손실 차단

#### 3.1.1 코드 수정 계약 (무중단 선배포)
1. **Naver `VALARM` · `CLASS` · `ICS` (`icsCore.ts`, `projection.ts`, `caldav/adapter.ts`)**:
   - `ProjectionOptions`에 `reminderMethodPolicy?: 'preserve' | 'caldav_display'` 및 `provider?: ProviderId` 추가.
   - `projection.ts` (`projectComponent`):
     - 알림 정규화: `(method, minutes)`에서 유효 범위(`0 <= minutes <= 40320`)만 채택, `reminderMethodPolicy === 'caldav_display'`이면 `'email'`→`'popup'` 정규화, Google이면 최대 **5개**로 정렬 후 `slice(0, 5)` 클램핑, 중복 `(method, minutes)` 제거. Push와 Pull이 완전히 동일한 함수를 통과하므로 해시 불일치 0건.
   - `icsCore.ts`:
     - `patchOrBuildIcsBundle` 입력에 `includeReminders: boolean` 추가(`caldav/adapter.ts:448`에서 `ctx.connection.capabilities?.reminders === true` 전달).
     - `applyComponentToVevent`:
       - **부분 교체 (`C5`)**: `opts.includeReminders`일 때 기존 subcomponent 중 **`ACTION:DISPLAY`이면서 상대 트리거 `secs <= 0`이고 `RELATED !== 'END'`인 `VALARM`만 제거**한다. `AUDIO`·`EMAIL`·`RELATED=END`·`VALUE=DATE-TIME`·양수 `DURATION` 등 파서가 아직 읽지 못하는 `VALARM`은 원형 그대로 보존한다.
       - 새 알림 작성 시 `DESCRIPTION`은 **`opts.isPrivate ? '바쁨' : comp.title || '일정 알림'`** 사용(`C5` 비공개 제목 유출 방지).
       - `CLASS`: `opts.isPrivate`이면 `CLASS:PRIVATE`, 기존 속성이 `PRIVATE`였고 이번에 `!opts.isPrivate`로 풀릴 때만 `CLASS:PUBLIC` 명시(기존 `PUBLIC`/`CONFIDENTIAL` 덮어쓰기 방지).
     - `parseVeventTimes`: `DTEND` 없고 `DURATION` 있는 종일 일정(`DURATION:P2D`) 계산 반영.
     - `patchOrBuildIcsBundle`: override 중 시간 지정 일정이 1건이라도 있으면 `masterIsAllDay` 여부와 무관하게 `VTIMEZONE Asia/Seoul` 주입.
2. **Google v2 Adapter (`src/lib/sync/google/adapter.ts`) (`C2`, `BUG-04`, `BUG-09`)**:
   - `reminders`: `ctx.connection.capabilities?.reminders === true`일 때,
     - `series.master.reminders.length > 0` → `{ useDefault: false, overrides: clampedSlice5.map(...) }`
     - `series.master.reminders.length === 0` AND `Boolean(link && existingBaseRemindersCount > 0)` → `{ useDefault: false, overrides: [] }` (사용자가 명시적으로 지운 경우만 Google 알림 삭제!)
     - `series.master.reminders.length === 0` AND 기존에도 없었으면 `reminders` 필드 생략(`useDefault: true` 기본 알림 보호!).
   - `visibility`: `target.isPrivate ? 'private' : (wasPrivate ? 'default' : undefined)` (`LinkState` 또는 `base_snapshot`/link meta로 이전 비공개 여부 추적).
   - `status`: 신규 `insert`·`remote_deleted` 복구·`409` tombstone 부활 시에만 `'confirmed'` 전달.
   - Override patch(`:684-693`): 동일 `reminders`·`visibility` 반영.
   - `events.move` 400/403 실패 시 제자리 patch 계속 진행 + `link` `last_error`에 안내 메시지 기록 및 `target.calendarKey` 불일치에 의한 무한 재이동 차단(진단/고정 처리). `404`→`insert` `409` 시 `patch({ status: 'confirmed' })` 복구.
3. **Naver `ctag` 항목 단위 보호(`C6`) & UID 계승(`BUG-10`) & 412(`BUG-09`)**:
   - **`BUG-03` 확정 해결(C6)**: `caldav/adapter.ts` `pushActivity`에서 기존 링크 갱신 시 컬렉션 `fetchCollectionMeta(ctag)` 비교를 제거하고, 대신 **`client.request('GET', targetHref)`** 1회로 원격 리소스를 읽어 `parseIcsBundle` → `projectRemoteSeries(projOpts)` 해시가 `link.baseHash`와 다르면 `'stale'` 반환(같거나 404면 즉시 진행). *네트워크 왕복은 기존 PROPFIND 1회와 동일하나, 배치 내 다른 항목 변경이나 직전 내 PUT의 `ctag` 변동에 절대 영향을 받지 않으며 모바일 네이버 앱의 동시 수정은 정확히 보호한다.*
   - `IsCreate` 412 수신 시 `GET targetHref`로 `X-CALENTASK-ID`/`UID` 확인 후 내 리소스면 일반 `PUT` 복구.
   - `loadSingleLocalSeriesForPush`에서 타 연결 `ical_uid`를 `siblingIcalUid`로 조회·전달.
4. **Hub · Merge · XML · Discovery · Routes (`BUG-05`~`BUG-20`)**:
   - `hubCore.ts:523`: `reminders: includeReminders ? val.reminders : undefined` 또는 기존 로컬/원본 override 알림 보존(마스터 `:488`과 동일 가드!).
   - `hubCore.ts`: 배치 내 `remoteEventId` 사전 그룹핑(쓰기 가능 캘린더 우선) + 루프 중 `indexes` 동적 갱신, `cal.removed` 커서 커밋, Naver delete href `canonicalizeCalDavHref`, `compHashes` `'EXDATE'` 보존, `keep_local_and_recreate_remote` 시 `sync_state: 'remote_deleted'`, `hub.ts:377` `todayKstMidnightIso()`.
   - Google `capabilities` 전환 첫 알림 병합 안전 규칙(`C3`): `provider === 'google'`이고 `base?.master.reminders`가 `[]`이면서 `local.reminders.length > 0 && remote.reminders.length > 0`인 과도기(최초 `reminders: true` 편입 직후)에는 `reminders` 필드 충돌 시 **로컬 비공백 알림을 우선**한다.
   - `xmlCore.ts`: `sync-collection` 삭제 판정은 `resNode.status`(response 직하 `HTTP/1.1 404/410`)만 삭제 증거로 인정. `discovery.ts`: `veventCals.length > 0`일 때만 `break`. `caldav/adapter.ts`: `supportsMultiget=false` 시 `pLimit(3)` GET, 결손 item 시 `complete: false`, `ctag` 커서 유지, `naver/route.ts`: `conditional_write: false`·`shortId` 통일·stale route 정리, `naver/test/route.ts`: `type = 'EVENT'`.
   - `worker.ts` & `cron` & `webhooks` & SQL RPC(`20261203000000`): `IMPORT_ONLY`에서 `sync_enqueue_job` push 잡 차단, `sync_claim_outbox` `distinct on (activity_id)` + `RUNNING` 제외 + `'release'` outcome 추가, `sync_apply_remote`·`sync_record_push` `calendar_event_links_conn_remote` `unique_violation` 격리, `webhooks/google` `not_exists` watch null화+타깃 킥, `cron/renew-watch` v2 user 제외, `cron/sync-poll` `PAUSED`/2분 경과 `RUNNING`/ready `PENDING` 우선 실행.

#### 3.1.2 [운영 DB 승인 필수] C1 Naver 44건 + C3 Google 알림 5계정 무손실 복구 런북
> Phase 0 코드 배포 직후, 사용자가 운영 DB 실행을 승인하면 정확히 아래 순서대로 실행한다. (Naver Pull이 중간에 돌지 않도록 Step 1을 가장 먼저 실행)

1. **Step 1 — Naver `reminders` 임시 차단**:
   ```sql
   update public.calendar_connections
   set capabilities = jsonb_set(coalesce(capabilities, '{}'::jsonb), '{reminders}', 'false'::jsonb, true) || '{"conditional_write": false}'::jsonb
   where provider = 'naver_caldav';
   ```
2. **Step 2 — Phase 0 앱 코드 배포 확인** (Vercel Ready 확인).
3. **Step 3 — Naver `VALARM` 미보유 링크 기준값 재정렬 (`base_snapshot` 내 reminders → `[]`)**:
   - `raw_payload`에 `BEGIN:VALARM`이 없는 Naver 링크들에 한해 `base_snapshot`의 `master.reminders = []` 및 각 `overrides[k].reminders = []`로 정렬하고 `base_hash = null`로 설정해 다음 pull 시 `B=[], R=[]`이 되게 한다.
4. **Step 4 — Naver 알림 44건 + Google 로컬 알림 보유건 `FORCE` 적재 & `capabilities` 활성화**:
   - 로컬 `activities.reminders`가 비어 있지 않은 Naver 링크 44건과 Google 활성 연결 링크들에 대해 `sync_enqueue_outbox_items(..., 'UPSERT', true)` 실행 (`FORCE` push 예약).
   - 이어서 `calendar_connections.capabilities`를 정식값(`naver_caldav`: `reminders: true, conditional_write: false`, `google`: 6개 capability 모두 채움)으로 갱신.
   - `runConnectionSync` 1회 실행으로 Naver 44건 `VALARM` 일괄 업로드 + Google `base_snapshot` 알림 동기화 완료 (`B := L, R := L`).

---

### 3.2 Phase 1 — 대량 푸시 3병렬 가속 · 실시간 진행/대기 UX · UI/UX 전수 마감

1. **`--probe-parallel` PoC 선행 확인 (scripts/poc-naver-caldav.mjs)**: 동일 Naver 컬렉션에 다른 UID `.ics` 3건을 동시에 `PUT`할 때 201/200 응답 및 429/500 없음 확인.
2. **워커 병렬화 (`worker.ts`)**:
   - `doPush` 20건 배치 내 `pLimit(3)` 병렬 실행.
   - 시작 전 가드(`if (authFailed || needStalePull || Date.now() > deadlineAt)`) 통과한 항목만 실행; **이미 시작한 항목은 완료 시 반드시 `batchResults`에 기록**; **시작하지 못한 claimed 항목은 신규 `'release'` outcome으로 즉시 `PENDING` 복구(`attempts`·`last_error` 불변)**; `rerun_requested`는 루프 시작 시 `sync_consume_rerun`으로 원자 해제; 연결 해제·전체 삭제 원격 삭제도 `pLimit(5)` 병렬화.
3. **`SyncProgressModal` · `useSyncJob` · `"대기"` UX 마감**:
   - `calendar_sync_jobs`에 `unchanged int not null default 0` 추가, `sync_record_push`는 `failed_retry`/`auth` 시 `processed`/`failed`를 증가시키지 않으며 **`failed_permanent`는 `failed`에 유지**(`skipped`에 숨기지 않음!), `failed_items`는 최신 우선 50건.
   - `mirrorGatePending` 대기 상태는 `"확인 대기"` 뱃지·안내로 분리(완료 오인 방지).
   - `useSyncJob`: `['activitySyncLinks']` 무효화 연동, cron↔클라이언트 `resume` 경합을 SQL 조건부 전이(`WHERE status = 'PAUSED'`)로 안전화, `provider` 캐시/connections 병합 조회, `SyncProgressModal` 최신 로그 상단(자동 스크롤 제거) + `total===0` indeterminate 바 + Naver 앱 당겨 새로고침 안내.
4. **월간/주간/다이얼로그/고급설정/모바일 375px 마감**:
   - `BUG-16`(`parentActivityId != null`), `BUG-17`(다중/`email`/비프리셋 알림 보존 + `+09:00` + `getPendingActivities` `.range()` 페이지네이션·컬럼 추가), `BUG-21`(`'__UNASSIGNED__'` 전달, `priorityOrder`·`calendarOrderKeys` 보존, `migrationPrompt` 보호, `activeProvider` 연동, `paused` 재개 버튼, **`MouseSensor + TouchSensor`** + 드롭다운 이동), `BUG-22`(KST 날짜 차분, 배타 종료일 규칙 엄수, 최소 `22px`, 모바일 탭 액션), `BUG-24`(375px `CalendarHeader`, `EventDetailPopover`, `SyncHistoryTab` `catch`).

---

### 3.3 Phase 2 — 색상·태그 시스템 고도화 + Naver 3차 PoC 게이트

1. **`presentation_hash` 분리 DB/워커 (`20261204000000_presentation_color.sql`)**:
   - `ALTER TABLE public.calendar_event_links ADD COLUMN IF NOT EXISTS presentation_hash text;`
   - **트리거 분리 (`F1`)**: `public.calentask_activity_content_clock()`은 **절대 `hex_color`를 보지 않는다**(콘텐츠 시계 보호!). 별도 `AFTER UPDATE` enqueue 전용 비교에서만 `old.hex_color is distinct from new.hex_color`를 포함해 `calentask_enqueue_sync`를 부른다(단 해당 사용자의 v2 연결 중 `settings.eventColorMode = 'category_and_activity'`가 켜진 연결에만 적재).
   - `categories` `AFTER UPDATE` 트리거: `old.hex_color is distinct from new.hex_color`일 때 `eventColorMode = 'category_and_activity'`인 활성 연결에 대해 일괄 Outbox 적재(대량 시 잡으로 묶어 진행률 노출).
   - `sync_apply_remote` & `sync_record_push`: `v_op->'link'`에 `presentation_hash`가 포함되면 갱신하되 **생략(pull op) 시에는 기존 `public.calendar_event_links.presentation_hash`를 절대 null로 덮어쓰지 않고 보존**한다.
   - `eventColorMode` 기본값은 `'off'`(`nextPresentationHash = ''` 고정 → 배포 직후 불필요한 재푸시 0건). 사용자가 고급 설정에서 켜거나 v1 `colorMapping`을 가졌던 유저만 활성화되며, v2 UI에서 토글·`colorMapping` 저장 시 해당 연결 `SEED_PUSH`/`FULL` 잡을 적재한다.
2. **Google `colorId` 11색 매핑 우선순위 & 초기화 PoC**:
   - 우선순위(합의): **`activity.hex_color`(110건 개별 색) → `settings.colorMapping[catId]` → `category.hex_color` 11색 RGB/Lab 근사 매핑 → `undefined`(캘린더 기본색)**.
   - `--probe-color-reset` PoC 1회 확인: 기존 이벤트의 `colorId`를 "캘린더 기본색"으로 되돌릴 때 Google API가 `colorId: null` vs `""` vs `update` 중 무엇을 수용하는지 확인 후 `adapter.ts`에 반영.
3. **Naver 3차 PoC 게이트 (`scripts/poc-naver-caldav.mjs`)**:
   - `--probe-alarm`: 시간/종일 일정 `VALARM`(`-PT10M`, `-PT15H`, `VALUE=DATE-TIME`) PUT→GET 서버 변형 여부 확인.
   - `--probe-color`: `X-NAVER-CATEGORY-COLOR:1..10` PUT→GET 보존 여부 및 네이버 모바일/웹 팔레트 매핑 확인.
   - **결정**: 네이버 서버가 값을 보존하고 팔레트가 검증될 때만 `eventColorMode`를 Naver까지 확장하고, 그때까지는 **"네이버 앱에서 주제별 캘린더 분리 + 고급 설정 그룹 `routes` 매핑"** UI를 1순위 공식 경로로 유지.

---

### 3.4 Phase 3 — 정식 `location`(장소) 양방향 동기화 & 무손실 이전

1. **DB & Engine 확장 (`F5`)**:
   - `ALTER TABLE public.activities ADD COLUMN IF NOT EXISTS location text;`
   - `calentask_activity_content_changed` + `sync_apply_remote` + `recurrence_edit_occurrence` + `recurrence_split_series`에 `location` 추가.
   - **`merge.ts`**: `MergeFieldKey`에 `'location'` 추가 + `results` + **`merged.master`에 `location` 반드시 포함** + `ProjectedComponent`에 **`...(loc ? { location: loc } : {})` sparse key 적용**(빈 장소는 키 생략 → 장소 없는 다수 링크의 해시 100% 유지).
   - **과도기 레거시 호환 가드 (`C4`)**: `base`에 `'location'` 키가 없을 때 `L.location`이 비어 있고 `R.location`이 있으면 `B_loc := R_loc`(아직 미백필분 보존)가 아니라 **표준 식 `const effectiveBaseLoc = L.location ? R.location : L.location`**? (원격 `R_loc` 존재 + 로컬 `L_loc` 비었음 → `B_loc = undefined`이면 3-way 규칙상 "L이 안 고쳤거나 R이 새로 생김"이어서 `B_loc := L_loc = undefined` -> `L==B`, `R!=B` -> **R 승으로 로컬에 `R.location`을 안전하게 채움!** 반대로 `L.location`이 이미 있으면 `B_loc := R_loc`으로 불필요한 충돌 회피! 즉, **`effectiveBaseLocation = local.master.location ? remote.master.location : undefined`**).
   - **`icsCore.ts`**: Push 시 `LOCATION` 설정/제거 + `location` 문자열이 실제로 변경·삭제될 때만 `vevent.removeAllProperties('geo')` 호출. Pull 시 `LOCATION` 파싱.
   - **`google/adapter.ts`**: `ev.location` ↔ `requestBody.location` (마스터·override 모두, `isPrivate` 시 `''`).
2. **TS + `ical.js` 무손실 1회 백필 스크립트 (`scripts/backfill-location.ts`)**:
   - Naver 링크: `raw_payload`를 `ICAL.parse`로 파싱해(RFC 5545 line folding·다중 VEVENT 정확 처리) 마스터 `LOCATION` 추출 → `activities.location` + `base_snapshot.master.location` + 재계산된 `base_hash` 동시 기록.
   - Google 활성 링크: `needs_reauth` 계정은 안전하게 스킵하고, 활성 계정만 `events.list` 1회 조회로 `ev.location` 추출 → 동일 백필.
3. **UI (`AddEventDialog` · `EventDetailPopover`)**: `MapPin` 장소 입력란(`min-h-[44px]`) 및 상세 표시 한 줄 추가.

---

## 4. UI/UX 사소한 디테일 마감 체크리스트

- **모바일 375px (iOS PWA)**:
  - `CalendarHeader` 툴바 375px 내 수평 스크롤/잘림 0px (`shrink-0` 오버플로우 해소).
  - `AdvancedSyncSettingsModal` `MouseSensor + TouchSensor(delay: 200, tolerance: 5)` 조합 + 모든 카테고리 행 `[캘린더 이동 ▾]` 버튼 제공.
  - `AddEventDialog` 카테고리 편집/삭제 버튼 모바일 상시 터치 노출 + `min-h-[44px]` 장소 입력 + 다중/비프리셋 알림 보존.
  - `EventDetailPopover` 외부 연결 전체 칩 노출 + 푸터 `flex-wrap`.
  - `SyncHistoryTab` 모바일 일괄 작업 바 반응형 폭 + 상세 액션 에러 토스트.
- **대기/진행 피드백**:
  - `SyncProgressModal`: `unchanged` vs `skipped` vs `failed`(영구 실패) 분리, `processed <= total`, 최신 로그 상단(자동 스크롤 안 함), `total===0` indeterminate 진행 바, Naver 모바일 앱 당겨 새로고침 안내.
  - `GoogleSyncTab`: `"대기 N"` 사유 구분 툴팁, `paused` 배너 `[동기화 재개]` 버튼, `handleSync*Now` 중복 실행 제거.

---

## 5. 자체 시뮬레이션 매트릭스 (14개 핵심 시나리오 검증)

> Claude 교차 검수 반례를 반영해 **S1~S9 보정 및 S10~S14 5개 시나리오를 추가**했다.

| # | 시나리오 | 단계별 실행 · 원격 응답 · 해시 · 병합 | 기대 최종 결과 (불변식) |
|---|---|---|---|
| **S1** | **Naver 알림 신규(시간/email/다중) Push→Pull 왕복** | ① 알림 `[email:10, popup:10, popup:30]` 생성 → `caldav_display` 정규화 `[popup:10, popup:30]`(`H1`). ② `VALARM`(`DISPLAY`, `-PT10M`, `-PT30M`) `PUT`. ③ 다음 Pull: 동일 파싱·정규화 → `R === B` (`H1 === H1`). | 3-way 쓰기 0, 재푸시 0, 알림 100% 일치. |
| **S2** | **Naver 다건 5건 연속 수정 + 동시 수정 보호 (`C6`)** | ① 배치 5건 `pLimit(3)` 병렬 진입. ② 3번 일정만 `PUT` 직전 `GET` 해시 ≠ `link.base_hash` 감지 → 3번만 `'stale'` 반환. ③ 나머지 1,2,4,5번은 정상 `PUT` 후 `ctag` 변동에도 멈추지 않고 `synced` 마감. | **모바일 네이버 앱 동시 수정 0% 덮어씀 + 나머지 4건 즉시 완료.** |
| **S3** | **`mirrorGatePending` 중 생성 + 확인 (`BUG-07`)** | ① Gate 확인 전 Calentask 일정 2건 생성(`PENDING`). ② `cron`/수동 킥 시 `mirrorGatePending`이면 push 건너뛰고 `job_id=null` 분리 + UI `"확인 대기 2건"` 표시(`SUCCEEDED` 위장 안 함). ③ `confirmMirrorGateAction` 후 즉시 2건 Push + 링크 캐시 무효화. | `IMPORT_ONLY`/대기 잡 삼킴 0건, Gate 확인 직후 즉시 전송. |
| **S4** | **Google↔Naver + 색 변경 (`F1`)** | ① Google 탭에서 `eventColorMode = 'category_and_activity'` 켜고 카테고리 색 변경(`base_hash` `H1` 불변, `content_updated_at` 불변, `presentation_hash` `P1→P2`). ② Google만 `colorId` patch 1회 실행(`P2` 저장), Naver PoC 전이면 Outbox 적재 자체 생략. ③ 다음 Pull 시 `presentation_hash` 유지 및 원격 색 무시. | `content_updated_at` 오염 0건, Pull 시 `presentation_hash` 유실 0건, 진동 0건. |
| **S5** | **외부 비표준 `VALARM` · `LOCATION`/`GEO` 보존 (`C5`, Phase 3)** | ① Google/Naver 공유·초대 또는 기존 일정(`VALARM AUDIO`, `X-NAVER-STICKER`, `LOCATION: 강남역`, `GEO`)을 Pull. ② Calentask에서 제목 수정 시 `AUDIO` 알림·스티커·`LOCATION`·`GEO` 모두 유지. ③ `LOCATION`을 `판교역`으로 바꾸면 **`GEO`만 깨끗이 제거**. | 미파싱 원격 `VALARM` 소실 0건, 낡은 좌표 잔류 0건. |
| **S6** | **배치 내 공유 캘린더 사본 먼저 도착 (`BUG-05`)** | ① Pull 배치에 읽기 전용 사본(`cal-ro`)이 쓰기 캘린더(`cal-write`)보다 앞 순서로 수신. ② `hubCore` 사전 그룹핑이 동일 `remoteEventId`를 묶어 `cal-write`를 우선 선택 → `indexes` 동적 갱신 후 `cal-ro` 사본은 `duplicate` 스킵. | 사본 오귀속 0건, DB `conn_remote` unique 크래시 0건. |
| **S7** | **Google `events.move` 403 & `409` tombstone (`BUG-09`)** | ① 공유 캘린더에서 `events.move` 403 반환 → warn+진단 기록 후 기존 캘린더 제자리 patch 완료(무한 move 재시도 차단 flag). ② `404`→`insert` `409` 시 `patch({ status: 'confirmed' })` 복구. | 영구 실패 0건, 중복 생성 0건. |
| **S8** | **Phase 3 `location` 도입 + TS `ical.js` 백필 (`C4`, F5)** | ① 대부분 장소 없는 링크는 `location` 키 생략으로 해시 불변(`H_old === H_new`). ② `LOCATION` 보유 링크는 `scripts/backfill-location.ts`가 `location`+`base_snapshot`+`base_hash` 동시 백필(`needs_reauth` 2계정 스킵). ③ 미백필 원격 `R_loc` 유입 시 `B_loc = undefined`→`R` 승으로 로컬 채움(원격 `LOCATION`/`GEO` 삭제 0건). | 대규모 재푸시 0건, 원격 장소 소실 0건. |
| **S9** | **월간 override · 주간 DnD · 모바일 375px 라우팅** | ① override 클릭(`parentActivityId != null`) → 자식 실제 값+정확한 `isFirstOccurrence`. ② 주간 UTC-5 이동 → KST 날짜 차분+종일 배타 규칙 유지(+1일 확장 없음). ③ 모바일 `Mouse+TouchSensor` & `미지정` `'__UNASSIGNED__'` 전달. | 자식 회차 덮어쓰기 0건, 날짜 어긋남 0건. |
| **S10** | **Google `useDefault: true` 일정 편집 (`C2`)** | ① Google에서 기본 알림을 쓰는 일정을 Calentask에서 제목만 수정(`B.reminders=[]`, `L.reminders=[]`). ② Google Adapter가 `reminders` 필드를 생략해 `patch` 전송. | Google 기본 알림 일괄 삭제 0건! |
| **S11** | **기존 Naver 알림 44건 4단계 복구 후 첫 Pull (`C1`)** | ① `reminders=false` → VALARM 코드 배포 → 무`VALARM` `base_snapshot` `[]` 정렬 → 44건 `FORCE` push + `reminders=true` 복원. ② 첫 Pull 시 이미 서버에 올라간 `VALARM`과 `L=[10]`, `B=[10]` 모두 일치. | **기존 알림 44건 손실 0건!** |
| **S12** | **Google 백필 연결 알림 활성화 시 `L=[10], R=[30]` 충돌 (`C3`)** | ① 전환 단계에서 `L=[10]` 보유 Google 활동에 `FORCE` 선적재 (`R := L, B := L`). ② 미전송 사이 원격 Pull이 먼저 돌더라도 과도기 규칙이 로컬 비공백 `[10]`을 우선 채택. | Google `updated` 최신에 의한 로컬 알림 덮어쓰기 0건. |
| **S13** | **비공개 일정 Naver `VALARM` 제목 보호 (`C5`)** | ① 비공개 카테고리 일정(제목 `"병원 진료"`, 알림 10분 전)을 Naver로 Push. ② `.ics` 내 `SUMMARY:바쁨`, `CLASS:PRIVATE`, `VALARM DESCRIPTION:바쁨` 생성 확인. | `VALARM` `DESCRIPTION`을 통한 원문 제목 유출 0건. |
| **S14** | **고착 잡 존재 상태에서 라우트 변경 (`BUG-07`)** | ① `IMPORT_ONLY`에서 push 잡이 애초에 차단되어 고착 잡 자체가 없음. ② `mirrorGatePending` 대기 중 라우트 변경 시 대상을 깔끔하게 분리하고 `SYNC_JOB` ID 삼킴 없이 정상 처리. | 라우팅 변경 요청 무시/삼킴 0건. |

---

## 6. PoC · 자동 검증 · 무중단 배포 런북

### 6.1 신규 PoC 3종 (`scripts/poc-naver-caldav.mjs`, 안전 규칙 준수 · `finally DELETE`)
1. `--probe-alarm`: 시간/종일 일정 `VALARM`(`-PT10M`, `-PT15H`, `VALUE=DATE-TIME`) PUT→GET 서버 자동 변형 여부 확인.
2. `--probe-parallel`: 동일 컬렉션 다른 UID `.ics` 3건 동시 `PUT` 시 HTTP 상태 및 429/500 여부 확인.
3. `--probe-color`: Naver `X-NAVER-CATEGORY-COLOR:1..10` 보존 여부 + Google `colorId` 기본색 초기화(`null` vs `""`) 확인.

### 6.2 자동 검증 게이트
- Phase 0~3마다 `tests/` 단위·통합 회귀 테스트(S1~S14 전수 커버), `npx tsc --noEmit`, 대상 `npx eslint --quiet`, `npm run build`, `.next/static/chunks/` 번들 유출 검사, `gitleaks` 통과 필수.

### 6.3 무중단 배포 · 운영 승인 체크리스트
- **사용자 명시 승인 필요 항목**:
  1. Phase 0B 운영 DB 복구 SQL(`C1` Naver 44건 `reminders=false→재정렬→FORCE→true`, `C3` Google 5연결 `capabilities`+`FORCE` 선적재) 실행 승인.
  2. Phase 2 `presentation_hash` & Phase 3 `location` 컬럼 추가·백필 SQL 실행 승인.
- **롤백**:
  - Phase 0~1: 코드 롤백 또는 `CALENTASK_SYNC_V2=off` 킬스위치.
  - Phase 2: `settings.eventColorMode = 'off'`로 즉시 색상 push 중단(본문 해시 무영향).
  - Phase 3: Additive 컬럼 유지한 채 UI·투영 플래그만 비활성화(기존 데이터 무손실).
