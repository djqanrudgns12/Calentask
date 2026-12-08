# PRD — 외부 캘린더 동기화 실패 처리 · 읽기 전용 보호 · 원격 복구 · Naver `already_linked_uid` 근본 해결 (v1.0)

> 작성일: 2026-12-08  
> 상태: **원인 실측 완료 · 구현 반영**  
> 근거: 운영 계정의 외부 연동 히스토리 실측(Google 실패 2건, Naver 실패 25건, Naver `already_linked_uid` 반복 CONFLICT 238건/500건) 및 동기화 엔진 정적 감사  
> 선행 문서: `docs/PRD_HYBRID_CALENDAR_SYNC.md`, `docs/PRD_NAVER_CALDAV_GROUP_ROUTING.md`, `docs/CALDAV_HYBRID_SYNC_DECISIONS.md`

---

## 0. 한 장 요약

### 핵심 정책 전환
기존 동기화 엔진은 **"원래 쓸 수 없는 일정(읽기 전용·Google 특수 타입·비주최자/잠금)"**, **"원격 참조가 이미 죽은 일정(삭제 후 재생성·서버 정준 href 변경)"**, **"실제 전송 장애"**를 구분하지 않고 `sync_state = 'error'` 또는 반복 `CONFLICT`로 고착시켰습니다.  
본 PRD는 **4계층 방어·자가 치유 원칙**을 DB 트리거 → 워커 → 어댑터 → UI 전 구간에 일관 적용합니다.

1. **Skip (사전 차단)**: 읽기 전용 링크(`read_only = true` 또는 `sync_role = 'import'` / `is_writable = false` 캘린더 소속)는 Outbox 적재·워커 푸시·수동 재전송 어느 경로에서도 오류로 만들지 않고 정상 건너뛴다.
2. **Quarantine (1회 자동 격리, 결정 1-A)**: 원격 서버가 수정 불가로 확정한 일정(Google `birthday`/`fromGmail`/`workingLocation`/`focusTime`/`outOfOffice`, `locked`, 비주최자 `guestsCanModify=false`)은 `error`로 재시도하지 않고 1회 판정 후 `read_only = true, sync_state = 'synced'` + `component_hashes.__immutable_remote` 표식으로 자동 격리한다.
3. **Heal / Recreate (자동 재생성, 결정 2-A)**: `remote_deleted`이거나 원격 조회에서 `404`/`410`/`status = 'cancelled'`가 확인된 참조는 기존 캘린더에 억지 `move`/`patch`하지 않고 현재 라우팅 대상 쓰기 캘린더에 자동 재생성한다(결정적 Google ID가 영구 소진된 경우 서버 발급 신규 ID + `extendedProperties.private.calentask_id` 태그 사용).
4. **Canonical Self-Heal (CalDAV UID 정준 href 자가 치유, 결정 3-B)**: Naver CalDAV에서 같은 캘린더 내 동일 UID 일정이 다른 href(`*.ics`)로 관측될 때 중복 수입(`already_linked_uid` CONFLICT)으로 매번 건너뛰지 않고 정준 href로 링크를 자가 치유한다. 동시에 신규/재생성 `PUT` 파일명을 안전한 경우 `${uid}.ics`로 맞춰 발생 자체를 차단한다.

### 진단 요약 (실측 + 정적 감사)

| # | 구분 | 실측/발견 증상 | 근본 원인 | 심각도 |
|---|---|---|---|---|
| 1 | 실측 (Naver 25건) | `네이버 예약` 일정 25건이 `읽기 전용 CalDAV 일정입니다.`로 `실패 25` 영구 고착 | DB 트리거(`calentask_enqueue_sync`) `UPSERT` 분기 + 워커 `doPush`에 `read_only` 스킵 누락 → 어댑터가 `permanent` 오류 반환 → `sync_state = 'error'` 고정 후 자연 회복 불가 | **치명** |
| 2 | 실측 (Google 1건) | `Happy birthday!`가 `'birthday' event type must not have private extended properties.`(400)로 매 동기화 반복 실패 | v1 백필 잔존 `birthday` 특수 이벤트에 `extendedProperties.private` patch 시도 + 400 시 자동 격리 없음 | **높음** |
| 3 | 실측 (Google 1건) | `성환형님, 희엽형님 밥약속`이 `Forbidden`(403)으로 반복 실패 | `Calentask` 캘린더에서 원격 삭제(`remote_deleted`) 후 `개인` 캘린더로 이동·재생성 시 `move`(400/403 폴백) → 죽은 `Calentask` 이벤트 `patch` → 403 반환. 이후 `sync_state`가 `'error'`로 덮여 `status: 'confirmed'` 부활 조건마저 유실 | **높음** |
| 4 | 실측 (Naver 238건/500건) | `AI 정보과학`, `AI 이음`, `학예회` 등이 매 pull마다 `동일 UID 일정이 이미 연결되어 중복 수입을 차단했습니다.` (`already_linked_uid`) 반복 기록 | `NaverCalDavAdapter.pushActivity`가 `<activityId>.ics`로 `PUT`하지만 Naver CalDAV가 내부 정준 파일명(`<UID>.ics` 등)으로 저장·보고 → 이후 pull에서 동일 캘린더·동일 UID·다른 href가 `already_linked_uid`로 오판되어 링크가 옛 href에 고정됨 | **높음** |
| A-1 | 감사 발견 | Google `events.move`가 `404`/`410`을 반환하면 재생성 경로를 타지 못함 | `GoogleAdapter.pushActivity`가 `400`/`403`만 잡고 `404`/`410`은 `throw`하여 복구 분기를 건너뜀 | **높음** |
| A-2 | 감사 발견 | 휴지통 삭제 일정/읽기 전용 링크가 허브 `실패 N`과 히스토리 `오류·충돌` 사이에서 불일치 가능 | `getIntegrationsHubStateAction`의 `errLinksRes`에 `activities.deleted_at IS NULL`, `parent_activity_id IS NULL`, `read_only = false` 필터 누락 | 중간 |
| A-3 | 감사 발견 | 히스토리 상세에서 읽기 전용 일정도 `[다시 보내기]` 클릭 가능 | `SyncHistoryTab` 상세 패널 및 `forceSyncActivityV2Action`이 `read_only`를 차단하지 않음 | 중간 |
| A-4 | 감사 발견 | Google 증분 pull 중 예외 인스턴스의 마스터 단독 재조회 시 `eventType` 필터 누락 | `GoogleAdapter.pullChanges`의 마스터 재조회 분기에 `masterEv.eventType !== 'default'` 검사 없음 | 낮음 |

---

## 1. 목표 · 비목표 · 신규 불변식

### 1.1 목표
1. **거짓 실패 0건**: 읽기 전용 캘린더(`네이버 예약`, 구독·공유 캘린더 등)의 일정에 카테고리를 배정하거나 타 프로바이더와 교차 연동해도 `실패 N`이 증가하지 않는다.
2. **반복 실패 루프 차단**: Google 특수 이벤트(`birthday`, `fromGmail`, `workingLocation`, `focusTime`, `outOfOffice`) 및 비주최자/잠금 이벤트는 최초 1회 판정 후 `read_only`로 자동 격리되어 이후 동기화에서 다시 실패하지 않는다.
3. **삭제 충돌·이동 시 무손실 복구**: 원격에서 삭제된 일정을 로컬 수정으로 살릴 때(특히 라우팅 대상 캘린더가 바뀐 경우), `403`/`404`/`410`에 막히지 않고 대상 쓰기 캘린더에 정상 재생성된다.
4. **CalDAV 정준 href 일치 및 자가 치유**: 동일 CalDAV 캘린더 내 동일 UID의 href 불일치는 중복으로 막지 않고 정준 href로 자동 갱신하며, 신규·재생성 `PUT`도 안전한 UID 기반 파일명을 우선 사용한다.
5. **지표 일치와 즉시 탐색**: 허브 카드의 `실패 N`과 히스토리 센터 `오류·충돌` 개수가 항상 1:1로 일치하며, 실패 배지 클릭으로 즉시 원인 확인·조치 화면으로 이동할 수 있다.

### 1.2 비목표
- 읽기 전용 원격 캘린더(`is_writable = false`)에 대한 강제 쓰기 우회.
- Google `birthday` 등 특수 이벤트 타입의 원격 속성 수정(Google API 정책상 불가).
- 서로 **다른** 캘린더(공유·구독 사본 등)에 존재하는 동일 UID 사본의 중복 수입 허용 — 이는 기존대로 `already_linked_uid`로 차단한다.

### 1.3 신규 불변식 (`I-9` ~ `I-14`)

| # | 불변식 | 강제 지점 |
|---|---|---|
| **I-9** | `read_only = true` 링크(또는 `sync_role = 'import'` / `is_writable = false` 캘린더 소속 링크)는 자동·수동 어떤 `UPSERT`/`DELETE` 경로에서도 `sync_state = 'error'`로 전이되지 않는다. | `calentask_enqueue_sync`, `sync_enqueue_outbox_items`, `worker.ts`, `forceSyncActivityV2Action`, `SyncHistoryTab` |
| **I-10** | 원격 서버가 수정 불가(특수 `eventType`, `locked`, 비주최자 권한 없음)로 확정한 이벤트는 `error` 상태로 재시도하지 않고 1회 판정 후 `read_only = true` + `__immutable_remote`로 격리한다. | `GoogleAdapter`, `worker.ts`, `hubCore.ts` |
| **I-11** | `sync_state = 'remote_deleted'` / `__needs_recreate`이거나 원격 조회(`GET`)에서 `404`/`410`/`status = 'cancelled'`가 확인된 참조는 기존 캘린더에 `move`/`patch`를 고집하지 않고 현재 라우팅 대상 쓰기 캘린더(`target.calendarKey`)에 재생성한다. | `GoogleAdapter.pushActivity`, `NaverCalDavAdapter.pushActivity`, `hubCore.ts` |
| **I-12** | 외부 연동 허브의 `실패 N`과 히스토리 센터 `오류·충돌` 카운트는 동일한 활성·쓰기 가능 모집단(`activities.deleted_at IS NULL AND parent_activity_id IS NULL AND read_only = false`)만 집계한다. | `getIntegrationsHubStateAction`, `getSyncHistoryV2Action` |
| **I-13** | 영구 오류는 단일 `failed_permanent`로 뭉개지 않고 사유(`reason`)별 상태 전이 표(스킵 / 읽기 전용 격리 / 캘린더 권한 강등 / 실제 오류)를 따른다. | `types.ts`, `worker.ts`, `pushPolicy.ts` |
| **I-14** | 동일 CalDAV 캘린더 내에서 동일 `ical_uid`가 다른 `href`로 관측되면(같은 배치 내 이미 매칭된 활동 제외), 중복 수입으로 차단하지 않고 기존 링크의 `remote_event_id`를 서버 정준 href로 자가 치유한다. | `merge.ts`, `hubCore.ts`, `caldav/adapter.ts` |

---

## 2. 강화된 오류·예외 처리 매트릭스

| 시나리오 | 감지 계층 | 판정 기준 | `calendar_event_links` 상태 전이 | Outbox 처리 | `sync_history` 기록 | 사용자 UI |
|---|---|---|---|---|---|---|
| **1. 읽기 전용 링크 로컬 변경** | DB 트리거 + 워커 `doPush` | `link.read_only = true` 또는 소속 캘린더 `sync_role = 'import'` / `is_writable = false` | `read_only = true`, 기존 `'error'`였다면 `'synced'`로 자가 치유, `last_error = null` | 트리거 미적재; 이미 들어온 항목은 `skipped` 삭제 | `ERROR` 미기록 | `실패 N` 제외, `READ ONLY` 배지 유지 |
| **2. 캘린더 역할 변경 (`write ↔ import`)** | 설정 저장 액션 | `calendar_calendars.sync_role` 변경 시 | `→ import`: 소속 링크 일괄 `read_only = true`, `error`였다면 `synced` 복원 / `→ write`: `__immutable_remote` 미보유 링크만 `read_only = false` | `→ import` 시 대기 중 Outbox `CANCELLED` | 설정 변경 로그 | 즉시 반영 |
| **3. Google 특수 `eventType` (`birthday` 등)** | Pull(마스터 + 인스턴스 재조회) + Push 400/403 진단 | Pull: `ev.eventType !== 'default'` 무시 / Push: 오류 메시지 또는 `events.get`에서 `eventType !== 'default'` 확인 | **`read_only = true`, `sync_state = 'synced'`**, `__immutable_remote: 'event_type'` | `skipped` (재시도 종료) | `CONFLICT` / `SKIPPED` 1회만 기록 | `실패 N` 제외, `READ ONLY` 표시 |
| **4. Google `403 Forbidden` 정밀 분기** | `GoogleAdapter.pushActivity` (`events.get` 1회 진단) | ① **`404`/`410` 또는 `status === 'cancelled'`** | 대상 쓰기 캘린더에 재생성(결정적 ID 소진 시 서버 발급 신규 ID + `calentask_id` 태그) → `synced` | `synced` 삭제 | `CREATED` / `SUCCESS` | 정상 동기화 |
| 〃 | 〃 | ② **활성 + `eventType !== 'default'` / `locked` / 비주최자(`organizer.self === false && guestsCanModify === false`)** | **`read_only = true`, `sync_state = 'synced'`**, `__immutable_remote` | `skipped` | `CONFLICT` / `SKIPPED` 1회 | `실패 N` 제외, `READ ONLY` 표시 |
| 〃 | 〃 | ③ **캘린더 자체 쓰기 권한 상실** (`calendarList.get` `accessRole`이 `reader`/`freeBusyReader`) | 캘린더 `is_writable = false, sync_role = 'import'` + 소속 링크 일괄 `read_only = true, sync_state = 'synced'` | `skipped` | `CONFLICT` / `SKIPPED` | 해당 캘린더 읽기 전용 전환 안내 |
| 〃 | 〃 | ④ **위 ①~③ 외 실제 403** | `sync_state = 'error'`, 상세 사유 저장 | `SKIPPED` (`failed_permanent`) | `ERROR` / `FAILED` | `실패 N` 집계 + 조치 안내 |
| **5. `remote_deleted` / `__needs_recreate` 재생성** | `GoogleAdapter` / `NaverCalDavAdapter` | `link.syncState === 'remote_deleted'` 또는 `componentHashes.__needs_recreate` | **Google**: `currentCalKey !== target.calendarKey`면 `move` 생략 후 `target.calendarKey` 직접 `insert`. **Naver**: `targetCollection`에 신규 `PUT`. | 성공 시 `synced` 삭제; 일시 실패 시 `__needs_recreate` 유지 | `CREATED` / `SUCCESS` | 정상 복구 |
| **6. Google `events.move` 실패 (`400`/`403`/`404`/`410`)** | `GoogleAdapter.pushActivity` | `404`/`410` → 즉시 재생성 / `400`/`403` → `events.get` 진단 | 죽은 이벤트면 `target.calendarKey` 직접 `insert`, 살아있는 공유 일정이면 제자리 `patch` + `__move_blocked` | 정상 진행 | 이동 폴백 | 오류 없이 유지/복구 |
| **7. Naver 동일 캘린더 내 UID 정준 href 변경** | `merge.ts` + `caldav/adapter.ts` | 동일 연결·동일 캘린더·동일 `ical_uid`, 같은 배치 미매칭 | `matched`로 판정해 `remote_event_id`를 새 href로 갱신(`synced`) | 해당 없음 | `CONFLICT` 미발생 | 타임라인 중복 노이즈 제거 |
| **8. 사용자 수동 `[다시 보내기]`** | `forceSyncActivityV2Action` + `SyncHistoryTab` | `link.readOnly === true` | 거부(버튼 비활성화 + 서버 가드 차단) | 미적재 | 미기록 | 안내 문구 표시 |

---

## 3. 계층별 구현 사양

1. **DB 마이그레이션 (`supabase/migrations/20261208000000_sync_error_hardening.sql`)**:
   - `private.calentask_enqueue_sync`: `UPSERT` 분기에서 `read_only = true`, `sync_state = 'detached'`, 또는 소속 캘린더 `is_writable = false OR sync_role = 'import'`인 대상 연결 링크를 사전 제외(`DELETE` 분기도 `read_only = true` 제외).
   - `public.sync_enqueue_outbox_items`: `read_only = true` 또는 비쓰기 캘린더 링크 적재 차단.
   - 멱등 데이터 정리: `read_only = true AND sync_state = 'error'` 링크를 `synced`로 정상화하고 해당 `PENDING` Outbox를 `CANCELLED` 처리.
2. **배포 순서 안전성**:
   - 워커는 기존 `sync_record_push` RPC가 이미 지원하는 `outcome: 'skipped'`를 사용하고, `read_only` 격리/자가 치유는 `admin` 클라이언트로 직접 갱신하므로 코드 배포와 DB 마이그레이션 적용 순서가 어긋나도 Outbox가 `RUNNING`에 고착되지 않는다.
3. **UI (`GoogleSyncTab.tsx`, `AdvancedSyncSettingsModal.tsx`, `SyncHistoryTab.tsx`)**:
   - 허브 카드 `실패 N` 클릭 시 고급 설정 모달의 **히스토리 관리 → 해당 프로바이더 · 오류·충돌 필터**로 즉시 이동.
   - `READ ONLY` 일정 상세 드로어에서 `[다시 보내기]` 비활성화 및 중립 보호 안내 표시.

---

## 4. 운영 적용 런북 (코드 배포 후)

1. Supabase SQL Editor 또는 마이그레이션 파이프라인으로 `supabase/migrations/20261208000000_sync_error_hardening.sql`을 실행한다(멱등 SQL).
2. 적용 직후 확인:
   - **Naver 캘린더 카드**: `대기 0 · 실패 0` 확인 (`네이버 예약` 25건 즉시 해소).
3. **Google 캘린더 카드 → `[지금 동기화]`** 1회 실행 후 확인:
   - `Happy birthday!`: 자동 격리되어 `READ ONLY` · `sync_state = 'synced'` 전환.
   - `성환형님, 희엽형님 밥약속`: Google `개인` 캘린더에 신규 재생성되어 `SYNCED` 전환.
   - 최종 허브 카드: **Google `대기 0 · 실패 0`**, **Naver `대기 0 · 실패 0`**.
4. 타임라인 확인: 이후 Naver 동기화 실행 시 `AI 정보과학` / `AI 이음` 등의 `already_linked_uid` CONFLICT가 더 이상 새로 쌓이지 않는지 확인한다.
