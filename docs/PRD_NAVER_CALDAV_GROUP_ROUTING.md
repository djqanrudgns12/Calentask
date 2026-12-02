# PRD — Naver CalDAV 그룹 라우팅 정합성 · 드래그 UX · 캘린더 생성 (v1.0)

> 작성일: 2026-12-02
> 상태: **진단 완료 · 구현 대기**
> 근거: 코드 정적 분석(파일:줄 인용). 브라우저 재현·운영 DB 실측·네이버 쓰기 PoC는 **미실행**(로그인·네이버 앱 비밀번호가 필요해 사용자 터미널에서만 가능).
> 선행 문서: `docs/PRD_HYBRID_CALENDAR_SYNC.md`(허브-어댑터·불변식), `docs/CALDAV_HYBRID_SYNC_DECISIONS.md`(1차 PoC), `docs/PRD_HYBRID_CALENDAR_SYNC_FIDELITY_AND_DEBUG.md`

---

## 0. 한 장 요약

| # | 사용자 증상 | 확인된 근본 원인 | 심각도 |
|---|---|---|---|
| 1 | 네이버에서 만든 캘린더에 카테고리를 배정하고 동기화해도 네이버 앱에 반영 안 됨 | 네이버 연결 시 **기본 쓰기 캘린더 1개만 `sync_role='write'`**, 나머지와 새로 생긴 캘린더는 전부 `'ignore'`. 푸시 목적지 계산은 `'write'` 캘린더로 가는 라우트만 인정하므로 **라우트가 조용히 무시**되고 일정은 '내 캘린더'에 그대로 남는다. 화면은 드롭 대상으로 보여 주고 "라우팅이 변경되었습니다"까지 띄운다. | **치명** |
| 2 | 드래그앤드롭 중 갑자기 연결이 끊겨 나가짐 | ① 연결 상태 재조회가 일시적 인증 실패로 `null`을 받으면 모달이 **"Naver CalDAV가 연결되지 않았습니다"** 화면으로 바뀜 ② 드래그·저장 중에도 서버 상태가 로컬 배치를 무조건 덮어씀(Realtime이 250ms마다 재조회 유발) ③ 카드 사이 빈틈에 놓으면 충돌 판정이 `null` → 원위치로 튕김 ④ 네이버 이동은 1건이어도 백그라운드 잡 + `z-[100]` 진행 모달이 고급 설정(`z-50`) 위를 덮음 | **높음** |
| 3 | 드롭 후 반영이 지나치게 느림 | 드롭 1회 = 서버 액션 2~3회 **직렬**(매번 Supabase `getUser()` 네트워크 왕복 + `revalidatePath('/')` 페이지 재렌더) + 연결 상태 전체 재조회가 끝나야 확정. 낙관적 업데이트 없음 | 중간 |
| 4 | 미배정 카테고리가 너무 아래 | 모달 `max-w-4xl` 1열 구조에서 미배정 영역이 맨 마지막 카드. 모바일은 터치 드래그(200ms 지연)와 스크롤이 충돌 | 중간 |
| F-1 | (추가 발견) 네이버 앱에서 일정을 다른 캘린더로 옮기면 | 옮겨 간 캘린더가 `'ignore'`면 **Calentask가 이동을 삭제로 오인** → 로컬 휴지통 이동 → **Google까지 삭제 전파** | **치명(데이터 유실)** |
| F-2 | (추가 발견) 캘린더 간 이동 후 원본 삭제 실패 | 경고 로그만 남기고 재시도 기록 없음 → 네이버에 **유령 사본** | 높음 |
| F-3 | (추가 발견) 핵심 동작 탭 "외부 캘린더 수신 범위" 토글 | 쓰기 가능한 네이버 캘린더를 켜면 `'import'`(읽기 전용)이 됨 → 그 캘린더 일정이 Calentask에서 잠기고 라우트도 불가 | 높음 |

**캘린더(그룹) 생성 조사 결론**
- **Google**: 이미 지원한다(Google Calendar REST API `calendars.insert`·`patch`·`delete`). 그룹 탭의 [새 캘린더 그룹 생성]은 Google 탭에서만 보인다.
- **Naver**: 현재 코드는 **미지원**(`can_create_calendar: false`를 연결 시 하드코딩). CalDAV 표준의 캘린더 생성(`MKCALENDAR`, RFC 4791 §5.3.1)은 서버 선택 기능이고, **네이버 공개 문서·커뮤니티 어디에도 지원 여부가 없다.** → 추측하지 않고 **PoC P-9~P-12로 판정**한 뒤, GO면 "유령 방지 프로토콜"로 구현하고 NO-GO면 "네이버에서 만들고 자동 감지·배정" 흐름으로 간다(5절).

---

## 1. 용어

| 용어 | 뜻 |
|---|---|
| 그룹 | 고급 설정 "그룹 및 라우팅"의 카드 1장 = **프로바이더 캘린더 1개**(Naver는 CalDAV 컬렉션, Google은 캘린더). Calentask 내부 그룹이 아니다. |
| 내 캘린더 | 네이버 캘린더의 기본 캘린더 이름. 현재 연결에서 보통 기본 쓰기(`is_default_write`) 캘린더. |
| 라우트(route) | `settings.routes[] = { categoryId, calendarKey, privacy }` — 이 카테고리 일정을 어느 캘린더로 보낼지 |
| `sync_role` | `calendar_calendars.sync_role`: `write`(양방향 읽기·쓰기) / `import`(읽기만, 일정 잠김) / `ignore`(읽지도 쓰지도 않음) |

---

## 2. 현행 동작 분석 (근거)

### 2.1 버그 1 — 라우트가 조용히 무시된다

**흐름**

1. 네이버 연결 저장 시 캘린더 역할: 기본 쓰기 캘린더만 `write`, 나머지는 `ignore`
   - `src/app/api/calendar/connections/naver/route.ts:181-184`
   - 온보딩 마법사도 같은 기본값(기본=write, 기본 캘린더면 import, 그 외 ignore): `src/components/calendar/GoogleSyncTab.tsx:2022-2031`
2. 네이버 앱에서 새 캘린더를 만들고 [캘린더 목록 새로고침]을 누르면 **새 캘린더는 `ignore`로 등록**
   - `src/app/actions/syncIntegrations.ts:744` (`prev ? … : 'ignore'`)
3. 고급 설정은 `isWritable`만 보고 드롭 대상 카드로 보여 준다(`sync_role`을 보지 않음)
   - `src/components/calendar/AdvancedSyncSettingsModal.tsx:312-323`, `:441-450`
4. 드롭하면 이동 미리보기가 `pickDestinationForActivity`로 "실제로 옮겨질 건수"를 센다. 대상이 `ignore`라 라우트를 건너뛰고 현재 위치를 유지하므로 **0건** → "카테고리 라우팅이 변경되었습니다" 성공 토스트
   - 미리보기: `src/lib/sync/worker.ts:1541-1556`
   - 목적지 계산(쓰기 캘린더만 인정): `src/lib/sync/hubCore.ts:72-88`
   - 0건 분기: `AdvancedSyncSettingsModal.tsx:875-886`
5. 라우트는 DB에 저장되지만 실제 푸시 때도 같은 함수가 같은 결과를 내므로, [지금 동기화]를 눌러도 해시·캘린더가 같아 **"변경 사항 없음"으로 건너뜀**
   - `src/lib/sync/worker.ts:624-629`, `:683-704`

**보조 원인(사용자 상태에 따라)**: Google도 연결돼 있고 미러 게이트(네이버 앱의 Google 구독 해제 확인)가 `pending`이면 네이버 푸시 자체가 멈춘다 — `src/lib/sync/worker.ts:372`, `:429`.

**지금 쓸 수 있는 임시 우회(코드 수정 전)**: 고급 설정 → 그룹 및 라우팅 → "기본 대상 캘린더"를 새 네이버 캘린더로 바꿨다가 원래 캘린더로 되돌리면, 새 캘린더가 `write`로 남는다(`syncIntegrations.ts:632-651`에서 이전 기본 캘린더의 `write`는 유지됨). 그 뒤 위험 구역의 "Naver 캘린더로 전체 일정 다시 보내기"를 누르면 이동이 일어난다. 단 컬렉션 간 이동의 네이버 서버 동작(P-11)이 아직 미실측이므로 **카테고리 1개로 먼저 확인**한다.

### 2.2 버그 2 — 드래그 중 "연결 끊김" · 튕김 · 쫓겨남

| 원인 | 근거 | 증상 |
|---|---|---|
| **(a) 일시 인증 실패 = 미연결로 표시** — 연결 상태 조회가 Supabase `getUser()`(네트워크)에서 실패하면 예외 대신 `null`을 돌려준다. 화면 조회 API는 이를 정상 응답으로 전달하고, 모달은 `naverConn`이 없으니 빈 화면 "Naver CalDAV가 연결되지 않았습니다"로 바꾸며 캘린더 목록도 비운다. Google 탭은 프로필 값으로 대체 판정해 버티지만 Naver 탭은 대체 판정이 없다. | `syncIntegrations.ts:152-159`, `AdvancedSyncSettingsModal.tsx:271-275`, `:306-311`, `:1360-1381` | 문자 그대로 "연결이 끊겨서 나가짐" |
| **(b) 서버 상태가 로컬 배치를 무조건 덮어씀** — 서버→로컬 동기화 effect가 3단으로 연쇄(`setTimeout 0` 포함)하며, 드래그 중·저장 대기 중 보호가 없다(이동 확인창 열림만 보호). 재조회 트리거는 Realtime `calendar_event_links` 변경(250ms 디바운스), 잡 완료, 자체 무효화. 동기화가 돌고 있으면 링크가 계속 바뀌어 재조회가 연달아 일어난다. | effect: `AdvancedSyncSettingsModal.tsx:299-439`, `:457-481`, `:483-510` / 트리거: `CalendarClient.tsx:351-352`, `useSyncJob.ts:149`, `AdvancedSyncSettingsModal.tsx:606` | 드롭한 카테고리가 원래 그룹으로 되돌아갔다가 다시 나타남 |
| **(c) 드롭 확정 전 서버 응답 대기** — 드롭 후 미리보기 서버 액션이 끝나야 `settings`를 바꾼다. 그 사이 (b)의 재조회가 이전 매핑으로 되돌린다. | `AdvancedSyncSettingsModal.tsx:866-904` | 튕김 |
| **(d) 충돌 판정 빈틈** — `pointerWithin`만 써서 카드 사이 간격(`gap-3.5`)·스크롤 경계에서 놓으면 `over=null` → 드래그 전 스냅샷으로 복원. 반대로 대상 컨테이너를 못 찾으면 복원 없이 `return`해 화면과 저장 상태가 어긋난다. | `:2067`, `:2072`, `:965-971`, `:981` | 놓는 순간 튕김 / 화면만 옮겨지고 저장 안 됨 |
| **(e) 진행 모달이 덮음** — 네이버는 이동 건수와 무관하게 항상 백그라운드 잡으로 넘기고(`provider === 'naver_caldav' \|\|`), 이어서 진행 패널을 연다. 진행 모달은 `z-[100]` 전체 화면, 고급 설정은 `z-50`. | `syncIntegrations.ts:846`, `AdvancedSyncSettingsModal.tsx:1048-1050`, `SyncProgressModal.tsx:147` | 고급 설정에서 쫓겨난 느낌 |
| **(f) 드래그 미리보기 위치** — `DragOverlay`가 `transform` 애니메이션·`overflow-hidden` 조상 안에 있다. 오른쪽 사이드바 구조(버그 4)로 바꾸면 잘림·좌표 어긋남이 생긴다. | `:1217-1221`, `:2156-2185` | (구조 변경 시 예방 필요) |
| **(g) 실제 연결 일시 정지 가능성(미실측)** — 이동은 새 컬렉션에 같은 UID로 `PUT If-None-Match: *` 후 원본 `DELETE`. 네이버가 계정 전체에서 UID 중복을 거부해 500을 내면 재시도가 반복되고, 연결 연속 실패 10회면 `paused`가 된다. | `adapter.ts:464-481`, `:552-555`, `worker.ts:1081-1087` | PoC P-11로 판정 |

### 2.3 버그 3 — 느린 반영

드롭 1회의 직렬 경로(네이버, 기존 일정 0건 기준):

```
드롭 → previewRouteMigrationAction   (getUser 네트워크 + 쿼리 5회)
     → updateConnectionSettingsV2Action (getUser + select + update + revalidatePath('/') → 페이지 RSC 재렌더)
     → invalidateQueries(syncConnections) → /api/view-data → getIntegrationsHubStateAction(getUser + 쿼리 7회 이상)
     → 그제야 "저장됨" 확정
```

- 기존 일정이 있으면 확인창 → `applyRouteMigrationAction`(미리보기를 한 번 더 계산) → 잡 생성 → `after()` → 리스 → 클레임 → `GET` → `PUT` → `DELETE`.
- Next.js 서버 액션은 클라이언트에서 하나씩 줄 세워 실행되므로, 연속으로 드래그하면 대기열이 쌓인다.
- `syncIntegrations.ts`에 `auth.getUser()` 20회, `revalidatePath` 23회. 프로젝트에는 이미 요청 단위 로컬 검증 헬퍼가 있다(`src/lib/supabase/auth.ts:13-40`, `getClaims`).

### 2.4 버그 4 — 레이아웃

- 모달 폭 `max-w-4xl`(896px): `AdvancedSyncSettingsModal.tsx:1221`
- 그룹 탭 위에서부터: 기본 대상 캘린더(`:1862`) → 다중 우선순위(`:1932`) → 새로고침 안내(`:2022`) → 캘린더 카드 1열(`:2072`) → **미배정은 맨 끝**(`:2130`) → 읽기 전용 구독(`:2188`). 캘린더가 늘수록 미배정까지 스크롤이 길어진다.
- 센서: 마우스 5px, 터치 200ms 지연(`:293-297`). 모바일에서 길게 누르기와 세로 스크롤이 충돌한다. 대체 수단인 카드별 "이동" 선택(`moveOptions`)은 있으나 눈에 띄지 않는다.

### 2.5 추가 발견

**F-1 이동을 삭제로 오인(데이터 유실)**
- `ignore` 캘린더는 아예 읽지 않는다: `src/lib/caldav/adapter.ts:203`
- 네이버 앱에서 일정을 '내 캘린더' → `ignore` 캘린더로 옮기면, '내 캘린더'의 `sync-collection` 결과에 404로 나타난다 → 삭제 후보 → 로컬이 그대로면(L = B) 로컬 soft-delete → 다른 연결(Google)로 삭제 1-hop 전파
  - `hubCore.ts:237-257`, `:729-764`
- 같은 실행에서 다른 *활성* 캘린더에 같은 일정이 보이면 살리는 방어(`upsertedActivityIds`)는 있지만, 옮겨 간 곳이 `ignore`면 보이지 않는다. Google의 `events.move` tombstone 방어는 CalDAV에 해당하지 않는다.

**F-2 이동 후 원본 정리 실패 = 유령 사본**
- `adapter.ts:619-630`: 새 컬렉션 `PUT` 성공 후 원본 `DELETE`가 실패하면 경고 로그만 남긴다. 링크는 새 위치로 바뀌어 원본 사본은 어디에도 기록되지 않는다.

**F-3 수신 토글의 의미 오류**
- `AdvancedSyncSettingsModal.tsx:657-676`: 켜기 = `import`, 끄기 = `ignore`. 쓰기 가능한 캘린더를 `write`로 만드는 경로가 없다.
- `adapter.ts:216`: `import`면 그 캘린더 일정은 읽기 전용으로 수입된다.

**F-4 네이버 → Calentask 폴링 주기**
- `vercel.json`에는 `renew-watch`(매일 03:00 UTC)만 있고 `/api/cron/sync-poll` 스케줄이 없다. 외부 크론 설정 여부는 저장소로 확인되지 않는다(미확인). 외부 크론이 없다면 네이버 앱의 변경은 화면 포커스·새로고침 킥에서만 들어온다.

---

## 3. 목표 · 비목표 · 불변식

### 3.1 목표
1. **라우트 = 실제 위치**: 화면에서 카테고리를 그룹에 넣으면, 그 카테고리의 기존·신규 일정이 네이버 앱의 그 캘린더에 정확히 한 벌만 존재한다.
2. **이동 ≠ 삭제**: 어느 쪽에서 캘린더 간 이동을 해도 일정은 삭제되지 않고 반대편에서도 같은 캘린더로 따라간다.
3. **드롭 즉시 확정**: 드롭 후 한 프레임 안에 화면이 확정되고, 저장·재조회가 위치를 되돌리지 않는다. 모달이 닫히거나 "미연결"로 바뀌지 않는다.
4. **어디서든 배정**: 데스크톱은 오른쪽 트레이에서 끌어 놓고, 모바일은 탭 두 번으로 배정한다.
5. **유령 0**: Calentask가 만들거나 옮긴 네이버 리소스(일정·캘린더)는 항상 DB 기록과 1:1이고, 실패하면 보상 작업이 남는다.

### 3.2 비목표
- 네이버 Open API 재검토(결정 완료: `CALDAV_HYBRID_SYNC_DECISIONS.md` 2절).
- 네이버 공유·구독 캘린더의 메타 편집.
- 일정 단위 색상(네이버는 캘린더 색만 사용, 기존 결정 유지).

### 3.3 추가 불변식 (기존 4대 불변식에 더함)

| # | 불변식 | 검사 위치 |
|---|---|---|
| I-5 | `settings.routes`의 모든 `calendarKey`는 같은 연결의 `sync_role='write' AND is_writable AND removed_at IS NULL` 캘린더다 | 라우트 저장 액션(서버) + 워커 시작 시 자가 복구 + 단위 시험 |
| I-6 | CalDAV 삭제 증거는 "같은 UID가 계정의 다른 쓰기 가능 컬렉션에 없음"을 확인한 뒤에만 확정한다 | `buildSyncApplyPlan` 삭제 확정 직전 |
| I-7 | 원격 쓰기(생성·이동·삭제)가 일부만 성공하면 남은 단계는 반드시 Outbox 보상 항목으로 남는다(로그만 남기기 금지) | 어댑터 결과 → 워커 |
| I-8 | 연결 상태를 모를 때(조회 실패·인증 일시 실패)는 "미연결"로 그리지 않고 마지막으로 알던 상태를 유지한다 | 허브 조회 액션 + 모달 |

---

## 4. 요구사항

### P0 — 데이터 정합성 핫픽스

**R1. 라우트 대상 자동 활성화 (버그 1 해결)**
- 라우트를 저장하는 서버 액션은 대상 캘린더가 `is_writable`이면 `sync_role`을 `write`로 승격하고 `full_resync_required = true`로 둔다(그 캘린더를 처음 읽어 기존 일정을 링크·매칭).
- `is_writable = false`면 저장을 거부하고 화면은 드롭 자체를 막는다(드롭 대상 = `is_writable && supportsVevent`).
- 승격 전 역할은 `sync_history.metadata.prevRole`에 남겨 되돌릴 수 있게 한다.
- 라우트에서 빠진 캘린더는 `write`를 유지한다(이미 일정이 들어 있을 수 있음).

**R2. 무시된 라우트 가시화**
- `pickDestinationForActivity`가 라우트를 건너뛸 때 이유(`target_not_write`·`target_removed`·`target_readonly`)를 돌려주고, 워커는 `sync_history`에 `WARN`을 남긴다.
- 그룹 카드에 "이 캘린더는 아직 동기화 대상이 아닙니다" 배지 + [활성화] 버튼(R1 이전 데이터 대비).

**R3. 기존 데이터 복구 (운영 DB 반영은 사용자 승인 뒤)**
- 멱등 SQL: 네이버 연결의 `routes`가 가리키는 `ignore`·`import` 캘린더 중 `is_writable`인 것을 `write` + `full_resync_required = true`로 바꾼다.
- 이어서 해당 카테고리 일정을 `ROUTE_MIGRATE`로 다시 적재한다.
- 반영 전후 읽기 전용 진단(부록 B)으로 건수를 기록한다.

**R4. 이동 ≠ 삭제 (F-1, I-6)**
- CalDAV 삭제 후보는 확정 전에 계정의 다른 VEVENT 쓰기 가능 컬렉션(`ignore` 포함)에 `REPORT calendar-query`(UID `prop-filter`, `getetag`만)를 보내 같은 UID를 찾는다. 찾으면 **이동**으로 처리한다:
  - 새 위치가 `write` 캘린더 → 링크의 `remote_calendar_key`·`remote_event_id`를 갱신, 카테고리는 라우트 역매핑(1:1일 때만 변경, 아니면 유지).
  - 새 위치가 `ignore` 캘린더 → 로컬 유지 + 링크를 `detached`(사유: 네이버에서 비동기화 캘린더로 이동) + 화면에 "이 일정은 네이버의 [X] 캘린더로 옮겨졌습니다 [X를 동기화 대상으로] [Calentask에서도 지우기]" 선택.
- 조회 요청 수 상한: 한 실행에서 삭제 후보 20건 초과면 컬렉션별 `calendar-query`(시간 창 + UID 목록 대신 전체 `getetag`)로 묶는다.

**R5. 이동 보상 (F-2, I-7)**
- 원본 `DELETE`가 404·410 이외로 실패하면 어댑터가 `pendingCleanup: { href }`를 돌려주고, 워커가 Outbox에 `DELETE` 보상 항목(원격 스냅샷 포함)을 적재한다.
- P-11에서 WebDAV `MOVE`가 지원되면 `MOVE`(원자적 이동)를 우선 쓰고 `PUT + DELETE`는 대체 경로로 둔다.

**R6. 수신 토글 의미 재정의 (F-3)**
- 쓰기 가능한 캘린더: 켜기 = `write`(양방향), 끄기 = `ignore`(라우트가 있으면 끌 수 없고 이유를 표시).
- 읽기 전용 캘린더: 켜기 = `import`, 끄기 = `ignore`.
- 문구: "켜면 Calentask와 이 캘린더가 서로 반영됩니다" / 읽기 전용은 "가져오기만 합니다".

**R7. "미연결" 오판 차단 (버그 2-a, I-8)**
- `getIntegrationsHubStateAction`은 인증 실패를 `null` 반환이 아니라 예외(401)로 처리한다. React Query는 이전 데이터를 유지한다.
- 모달은 "연결 없음"과 "상태 모름"을 구분한다: 직전 데이터에 연결이 있었다면 상단에 "연결 상태를 다시 확인하는 중" 얇은 배너만 띄우고 화면을 바꾸지 않는다.
- 같은 이유로 인증 조회를 `getRequestAuthUser`(로컬 `getClaims` 검증, 실패 시에만 `getUser`)로 바꾼다.

**R8. 진행 모달 자동 팝업 금지 (버그 2-e)**
- 고급 설정 안에서 시작한 이동·재전송은 진행 패널을 자동으로 열지 않는다. 진행률은 해당 그룹 카드 안 칩("이동 중 3/12")으로 보이고, 최소화 Pill만 갱신한다.
- 네이버 이동도 10건 이하이면 즉시 실행한다(Google과 같은 기준). 10건 초과만 잡.

### P1 — 드래그 UX · 성능

**R9. 낙관적 업데이트 (버그 3)**
- 단일 진실: `화면 배치 = 서버 routes ⊕ 대기 중 변경(pendingOps)`. 3단 effect 연쇄를 `useMemo` 파생으로 바꾼다. 서버 재조회는 `pendingOps`가 비기 전까지 배치를 덮지 않는다.
- `useMutation`의 `onMutate`에서 `['syncConnections']` 캐시의 해당 연결 `settings.routes`를 즉시 패치한다(Realtime 재조회가 와도 같은 값을 본다). 실패 시 해당 카테고리만 되돌리고 토스트 [재시도].
- 연결별 쓰기 큐: 마지막 상태만 보내는 합치기(연속 드래그 3회 → 저장 1~2회).
- 칩 상태 표시: 저장 중(얇은 스피너) → 저장됨(1초 체크) → 실패(빨간 점 + 재시도).

**R10. 서버 1왕복 라우트 변경**
- 새 액션 `applyRouteChangeV2Action({ connectionId, categoryId, toCalendarKey | null, priorityOrder })`가 한 번에: 권한 확인 → R1 승격 → routes 저장 → 기존 일정 이동 건수 계산 → `{ routes, promotedCalendarKey?, movableCount, oldName, newName }` 반환.
- `revalidatePath` 제거(화면은 React Query가 소유), 인증은 `getRequestAuthUser`.
- 목표: 화면 확정 ≤ 1프레임, 서버 저장 p95 ≤ 400ms(네이버 왕복 없음).

**R11. 기존 일정 이동 질문을 비차단으로**
- 저장 응답의 `movableCount > 0`이면 대상 카드 안에 인라인 바: "기존 일정 N건이 [내 캘린더]에 있습니다 [지금 옮기기] [새 일정부터]". 모달 위 모달을 띄우지 않는다.
- 사용자가 고르지 않고 다른 작업을 하면 바는 남아 있고(카드당 1개), 고급 설정을 닫을 때 한 번 더 묻는다.

**R12. 드래그 안정성 (버그 2-d·f)**
- 충돌 판정: `pointerWithin` → 없으면 `rectIntersection` → 없으면 마지막으로 머문 컨테이너(`lastOverRef`). 카드 사이 빈틈에서 놓아도 직전 대상에 들어간다.
- 컨테이너를 못 찾으면 스냅샷으로 명시 롤백(조용한 `return` 금지).
- `DragOverlay`는 `createPortal(document.body)`로 렌더한다.
- 드래그 중(`isDraggingRef`)에는 서버 상태 반영을 보류하고 드롭 직후 1회 반영한다.
- `Esc` = 취소, 키보드 드래그 유지.

### P2 — 레이아웃 (버그 4)

**R13. 데스크톱(≥1024px)**
- 모달 폭 `max-w-6xl`(1152px), 높이 `h-[88dvh]` 고정(탭 전환 시 높이 튐 방지).
- 그룹 탭 3열: `[탭 메뉴 192px] [캘린더 그룹 격자: ≥1280px 2열] [오른쪽 카테고리 트레이 288px, sticky]`.
- 트레이 구성(위→아래): 검색 / 필터 칩(`미배정` 기본, `전체`) / 카테고리 목록(색·이름·현재 배정처) / 접이식 "기본 대상 캘린더"·"다중 우선순위".
- 트레이에 놓기 = 배정 해제(기본 캘린더로). 트레이 칩을 끌어 그룹 카드에 놓기 = 배정.
- 다른 탭(핵심 동작·히스토리·위험 구역)은 트레이 없이 기존 2열.

**R14. 태블릿(640~1023px)**
- 트레이를 그룹 영역 위의 가로 스크롤 띠(sticky top)로 접는다. 끌어 놓기와 칩 탭 → 이동 시트 둘 다 지원.

**R15. 모바일(<640px)**
- 전체 화면 시트(`100dvh`, safe-area 여백), 탭 메뉴는 상단 가로 세그먼트.
- 기본 조작은 **탭 → 이동 시트**: 카테고리 칩을 누르면 하단 시트에 캘린더 목록(44px 행, 현재 위치 체크, 읽기 전용 제외)이 뜨고 하나를 누르면 끝.
- 미배정 칩 줄은 그룹 목록 맨 위에 고정. 길게 눌러 끌기는 보조로만 유지.
- 기존 일정 이동 질문(R11)은 시트 하단 인라인 바로.

**R16. 접근성**
- 이동 결과를 `aria-live`로 알림("업무를 [근무]로 옮겼습니다").
- 모든 칩에 "다른 캘린더로 이동" 메뉴 버튼(키보드·스크린 리더용 대체 경로).

### P3 — Calentask 안에서 캘린더(그룹) 만들기

**R17. 판정 PoC** — 5절 P-9~P-12. 사용자 터미널에서 숨김 입력, 고유 이름 `calentask-poc-<uuid>`, `finally`에서 무조건 원복.

**R18. 판정 GO일 때: 네이버 캘린더 생성·편집·삭제**
- 그룹 탭의 [새 캘린더 그룹 생성]을 Naver에도 노출(`capabilities.can_create_calendar`는 하드코딩이 아니라 연결·새로고침 때 P-9 검사 결과로 채운다).
- 하이브리드(둘 다 연결)일 때 생성 창에 "만들 곳: [Google] [Naver]" 체크(기본 둘 다), 같은 이름으로 만들고 고른 카테고리를 두 연결에 함께 라우팅.
- 이름·색 변경(`PROPPATCH displayname / calendar-color`)은 P-10에서 앱 반영이 확인된 항목만 연다.
- 삭제는 비어 있을 때만 바로, 아니면 "일정 N건을 [대상]으로 옮긴 뒤 삭제"를 강제하고 영구 삭제 확인을 받는다(컬렉션 삭제 = 안의 일정 전부 삭제).
- 유령 방지 프로토콜(5.3)을 반드시 거친다.

**R19. 판정 NO-GO일 때: "네이버에서 만들고 돌아오기"**
- [새 캘린더 그룹 생성] 대신 [네이버에서 새 캘린더 만들기] 안내(앱·웹 경로 2줄) + 돌아오면 자동 감지(R20) → "새 캘린더 '업무'가 생겼습니다. 어떤 카테고리를 보낼까요?" 배정 시트.

**R20. 새 캘린더 자동 감지(판정과 무관하게 공통)**
- 폴링 때 `calendar-home-set`을 `PROPFIND Depth:1`로 한 번 읽어 DB와 대조한다(캘린더 수가 적어 1요청이면 충분).
- 새 캘린더는 `ignore`로 등록하되 그룹 탭에 "새로 감지됨" 배지. 카테고리를 배정하는 순간 R1로 `write` 승격.
- 원격에서 사라진 캘린더: `removed_at` 기록 + 그 캘린더로 가던 라우트는 비활성 표시(자동 삭제 금지, 사용자가 다른 캘린더로 재배정).

---

## 5. 캘린더 생성 조사 · PoC · 유령 방지

### 5.1 조사 결과

| 항목 | Google | Naver CalDAV |
|---|---|---|
| Calentask에서 생성 | **지원**(REST `calendars.insert`, `createGoogleCalendarV2Action`) | **미지원**(코드에 하드코딩 `can_create_calendar:false`: `connections/naver/route.ts:152-160`) |
| 이름·색 변경 | 지원(`updateGoogleCalendarMetaV2Action`) | 미지원(`can_edit_calendar_meta:false`) |
| 삭제 | 지원(`deleteGoogleCalendarV2Action`) | 미지원 |
| 표준 근거 | Google CalDAV 자체는 `MKCALENDAR` 미지원이지만 우리는 REST를 쓰므로 무관 | `MKCALENDAR`(RFC 4791 §5.3.1)·확장 `MKCOL`(RFC 5689)은 **서버 선택 기능** |
| 공개 자료 | 공식 문서 있음 | 네이버 공식 문서·개발자 자료에 기재 없음(2026-12-02 검색). 일반 클라이언트(Thunderbird 등)도 "서버에서 먼저 만들고 연결"을 권하는 사례가 많음 |
| 결론 | 지금 바로 사용 가능 | **실측으로만 판정 가능** |

### 5.2 PoC 설계 (`scripts/poc-naver-caldav.mjs` 확장, 기존 안전 규칙 그대로)

| ID | 모드 | 절차 | GO 기준 |
|---|---|---|---|
| P-9 | `--read-only` | `OPTIONS <home-set>`의 `Allow`·`DAV` 헤더, `PROPFIND Depth:0 <home-set>`의 `current-user-privilege-set`(`bind`), `supported-report-set` | `Allow`에 `MKCALENDAR`(또는 `DAV`에 `extended-mkcol`) **그리고** `bind` 권한 |
| P-10 | `--probe-mkcalendar` | `MKCALENDAR <home>/calentask-poc-<uuid>/`(displayname·calendar-color·VEVENT) → `PROPFIND`로 확인 → **[사람 확인] 네이버 앱·웹에 보이는가** → `PROPPATCH` 이름·색 → **[사람 확인] 바뀌었는가** → 테스트 일정 `PUT`·`GET` → **[사람 확인] 그 캘린더에 보이는가** → `DELETE` 컬렉션 → `PROPFIND` 404 → **[사람 확인] 앱·웹에서 사라졌는가**. `finally`: 컬렉션이 남아 있으면 `DELETE` | 4개 사람 확인 모두 예 + 마지막 404 |
| P-11 | `--probe-move` | 기본 캘린더에 테스트 일정 생성 → (a) `MOVE`(Destination 헤더)로 두 번째 캘린더로 이동 시도, 실패 시 (b) 같은 UID `PUT If-None-Match:*`를 두 번째 캘린더에 → 원본 `DELETE` → 두 컬렉션 `calendar-query`(UID)로 사본 수 확인 → **[사람 확인] 앱에서 한 벌만 보이는가**. `finally`: 두 곳 모두 정리 | 사본 정확히 1벌, 500·409 없음. `MOVE` 지원 여부 기록 |
| P-12 | `--read-only` | 네이버 앱에서 만든 캘린더의 `calendar-color` 형식, `calendar-order`, `displayname` 길이·이모지 보존 | 형식 기록(색 매핑 표 작성용) |

PoC 결과는 기존처럼 익명화된 `POC SUMMARY` JSON만 `CALDAV_HYBRID_SYNC_DECISIONS.md`에 추가한다.

### 5.3 유령 방지 프로토콜 (GO일 때, Google에도 같은 틀 적용)

```
① 예약   calendar_calendars에 행 선기록: provisioning_state='creating',
          remote_key='<home>/calentask-<uuid>/', created_by_calentask=true   ← 멱등 키
② 생성   MKCALENDAR → 201
③ 검증   PROPFIND Depth:0 (resourcetype=calendar, VEVENT, write 권한)
          + home-set Depth:1 목록에 포함되는지
④ 활성   sync_role='write', ctag·sync-token 확보 → provisioning_state='active'
보상     ②가 201인데 ③ 실패 → DELETE 후 행 삭제
          ② 응답 유실(타임아웃) → 다음 실행에서 remote_key PROPFIND:
              있으면 ③부터 계속 / 없으면 행 삭제
대조     폴링마다 home-set 목록 ↔ DB:
          DB에만 있음 → removed_at 기록, 라우트 비활성 표시
          원격에만 있는 'calentask-' 컬렉션 → provisioning_state='orphan',
              화면에서 [연결해서 쓰기] / [네이버에서 삭제] 선택 (자동 삭제 금지)
삭제     provisioning_state='deleting' → 안의 일정 이동 완료 확인 → DELETE → 404 확인 → 행 정리
```

---

## 6. 데이터 모델 · 서버 변경 (Additive만)

| 대상 | 변경 |
|---|---|
| `calendar_calendars` | `provisioning_state text not null default 'active' check (in 'creating','active','orphan','deleting')`, `created_by_calentask boolean not null default false` |
| `calendar_connections.capabilities` | `can_create_calendar`·`can_edit_calendar_meta`·`supports_move`를 P-9·P-11 검사 결과로 채움 |
| 서버 액션 | 신규 `applyRouteChangeV2Action`(R10), `createProviderCalendarV2Action`·`updateProviderCalendarMetaV2Action`·`deleteProviderCalendarV2Action`(provider 공용, R18). 기존 `previewRouteMigrationAction`·`applyRouteMigrationAction`은 내부 재사용 후 단계적 폐기 |
| `getIntegrationsHubStateAction` | 인증 실패 시 예외(R7), `getRequestAuthUser` 사용 |
| `CalDavClient` | `MKCALENDAR`·`PROPPATCH`·`MOVE` 메서드, `OPTIONS` 헤더 파싱 |
| `NaverCalDavAdapter` | 이동 보상 결과(`pendingCleanup`), UID 교차 조회(R4), 컬렉션 생성·삭제 |
| `hubCore` | `pickDestinationForActivity`가 건너뛴 이유 반환(R2), 삭제 확정 전 이동 판정 훅(R4) |
| 워커 시작 | I-5 자가 복구(라우트 대상이 `write`가 아니면 승격 + 이력) |

---

## 7. 라우트 변경 시퀀스 (목표 상태)

```
사용자 드롭
 ├─(0ms) 화면: pendingOps에 {cat→B} 추가, 캐시 routes 패치, 칩 '저장 중'
 └─ applyRouteChangeV2Action (1왕복)
      ├ 대상 B 검증(쓰기 가능·VEVENT) → 아니면 거부 → 칩만 롤백 + 토스트
      ├ B가 ignore/import → write 승격 + full_resync_required (이력: prevRole)
      ├ routes 저장
      └ movableCount 계산 → 응답
 ├─ 화면: pendingOps 제거, 칩 '저장됨'
 └─ movableCount > 0 → 카드 인라인 바 [지금 옮기기] [새 일정부터]
        └ [지금 옮기기] ≤10건: 즉시 Outbox + 실행 / >10건: ROUTE_MIGRATE 잡
              각 일정: MOVE(지원 시) 또는 PUT(B) → DELETE(A) [실패 시 보상 항목]
              진행은 카드 칩으로 표시(진행 모달 자동 팝업 없음)
```

---

## 8. 수용 기준

| ID | 시나리오 | 기준 |
|---|---|---|
| AC-1 | 네이버 앱에서 새 캘린더 X 생성 → Calentask 자동 감지(또는 새로고침) → 카테고리 드래그 → [지금 옮기기] | 네이버 앱 X에 해당 일정 N건 전부, '내 캘린더'에 사본 0건. 킥 후 60초 이내 |
| AC-2 | 기존 연결(라우트가 `ignore` 캘린더를 가리키던 상태)에 R3 적용 | 승격 건수 = 진단 SQL 건수, 이후 전체 재전송에서 이동 완료, 삭제·중복 0 |
| AC-3 | 드래그 10회 연속(동기화 잡이 도는 중) | 모달 닫힘·"미연결" 표시·튕김 0회, 저장 호출 ≤ 10, 최종 화면 = DB routes |
| AC-4 | 카드 사이 빈틈·스크롤 경계에서 놓기 | 직전 대상 그룹에 들어감(튕김 0) |
| AC-5 | 인증 일시 실패를 흉내 낸 재조회 | 화면 유지 + 얇은 배너, "연결되지 않았습니다" 화면 0회 |
| AC-6 | 네이버 앱에서 일정을 `ignore` 캘린더로 이동 | Calentask에서 삭제되지 않음, Google 삭제 전파 0, 화면에 선택지 표시 |
| AC-7 | 네이버 앱에서 일정을 `write` 캘린더끼리 이동 | Calentask 링크 갱신, 카테고리는 라우트 역매핑대로, Google은 해당 라우트 캘린더로 1-hop 이동 |
| AC-8 | 이동 중 원본 DELETE 실패를 흉내 | Outbox 보상 항목 생성 → 다음 실행에서 정리 → 유령 0 |
| AC-9 | 1440px 데스크톱 | 그룹 탭에서 미배정 트레이가 스크롤 없이 항상 보임 |
| AC-10 | 375px 모바일 | 드래그 없이 탭 2번으로 배정, 모든 터치 대상 ≥ 44px |
| AC-11 | (P-10 GO 시) Calentask에서 네이버 캘린더 생성 → 이름 변경 → 삭제 | 각 단계가 네이버 앱·웹에 반영, 고아 컬렉션 0 |

---

## 9. 시험 계획

- **단위**(`npx tsx --test tests/<파일>.test.ts`, 저장소 `node:test` 관례)
  - `tests/sync-routing.test.ts`(신규): I-5 승격 규칙, `pickDestinationForActivity` 건너뜀 이유, 다중 카테고리 우선순위 유지
  - `tests/sync-merge.test.ts`(추가): R4 이동 판정 — 같은 UID가 다른 컬렉션에 있을 때 soft-delete 금지, `ignore`로 이동 시 `detached`
  - `tests/route-overlay.test.ts`(신규): `pendingOps ⊕ server routes` 리듀서 — 재조회가 와도 대기 중 변경 유지, 실패 롤백, 합치기
  - `tests/caldav-client.test.ts`(추가): `MKCALENDAR`·`PROPPATCH`·`MOVE` 요청 형식, `OPTIONS` 헤더 파싱
- **시뮬레이션**: `tests/sync-fidelity-simulations.test.ts`에 AC-6·AC-7·AC-8 시나리오 추가
- **PoC**: P-9~P-12(사용자 터미널)
- **화면**: 개발 서버에서 데스크톱 1440·태블릿 820·모바일 375(`aside-qa`), 드래그·탭 이동·Esc 취소
- **운영 확인**: 부록 B 읽기 전용 SQL을 R3 전후로 실행

---

## 10. 단계 · 순서 · 롤백

| 단계 | 범위 | 선행 조건 | 운영 승인 |
|---|---|---|---|
| A. P0 핫픽스 | R1·R2·R6·R7·R8 | 없음 | 코드 배포만 |
| B. 기존 데이터 복구 | R3 | A 배포 + 부록 B 실행 | **운영 DB 변경 → 사용자 승인** |
| C. 이동 정합성 | R4·R5 | P-11 결과(없으면 `PUT+DELETE` 경로로 먼저) | 코드 배포만 |
| D. 드래그 UX·성능 | R9~R12 | A | 코드 배포만 |
| E. 레이아웃 | R13~R16 | D(포털·트레이 드롭 대상) | 코드 배포만 |
| F. 캘린더 생성 | R17 → R18 또는 R19, R20 | P-9·P-10(사용자 터미널) | GO면 기능 플래그 `CALENTASK_NAVER_CREATE_CALENDAR=beta` |

- 기능 플래그: `CALENTASK_NAVER_CREATE_CALENDAR = off | beta | on`(기본 off).
- 롤백: R1 승격은 `sync_history.metadata.prevRole`로 되돌린다. R4는 이동 판정이 실패하면 기존 동작(삭제 확정)으로 돌아가지 않고 **보류**(삭제하지 않음)한다 — 안전한 쪽으로만 실패.
- Additive 마이그레이션만 쓰고, 기존 컬럼·RPC는 그대로 둔다.

---

## 11. 위험 · 결정 필요

| ID | 내용 | 제안 기본값 |
|---|---|---|
| D-1 | R1로 `ignore` → `write` 승격 시 그 네이버 캘린더에 **원래 있던 일정**(사용자가 네이버에서 직접 넣은 것)도 Calentask로 들어온다 | 연결의 `importPolicy`(기본 "오늘 이후")를 따르고, 승격 순간 "이 캘린더의 기존 일정 M건도 Calentask로 가져옵니다" 안내. 양방향 원칙에 맞음 |
| D-2 | 하이브리드에서 Calentask가 만든 그룹을 Google·Naver에 동시에 만들지 | 기본 둘 다 체크(P-10 GO일 때만) |
| D-3 | 네이버 앱에서 `ignore` 캘린더로 옮긴 일정의 기본 처리 | 로컬 유지 + `detached` + 선택지(자동 삭제 금지) |
| 위험 | 네이버 서버의 미문서 동작(UID 중복·`MOVE`·`MKCALENDAR`) | 전부 PoC로 판정 후 기능 플래그 뒤에서 켬 |
| 위험 | 폴링 크론 부재(F-4)로 네이버 → Calentask 반영이 늦음 | 외부 크론 설정 여부 확인 후, 없으면 별도 과제로 분리 |

---

## 12. 구현 기록

### 12.1 A단계 (2026-12-02)

| 요구 | 구현 | 위치 |
|---|---|---|
| R1 | 라우트 저장 시 **새로 배정·변경된 라우트**의 대상 캘린더만 `write` + `full_resync_required`로 승격(이전 역할은 이력 `metadata.prevRole`). 방향·우선순위 등 다른 설정 저장은 예전 라우트를 켜지 않는다(켜면 기존 일정은 안 옮겨진 채 R2 안내만 사라지므로). 드롭 이동은 승격 **전에** 이동 대상을 계산하고, 대상이 꺼져 있던 캘린더면 그 캘린더에 예전부터 배정된 다른 카테고리 일정까지 함께 옮긴다. 미리보기는 승격을 가정해 건수를 센다. 설정 저장 실패를 더 이상 무시하지 않는다. | `hubCore.ts` `planRouteTargetPromotions`·`diffNewRouteAssignments`, `syncIntegrations.ts` `promoteRouteTargetCalendars`·`updateConnectionSettingsV2Action`·`applyRouteMigrationAction`, `worker.ts` `previewRouteMigrationForConnection` |
| R2 | 푸시 때 비활성 대상 때문에 건너뛴 라우트를 실행당 캘린더별 1건씩 `sync_history`(`ERROR`/`SKIPPED`, `metadata.kind='route_target_inactive'`)에 남긴다. 그룹 카드에 "동기화 꺼짐"/"배정하면 켜짐" 배지, 카테고리가 걸린 꺼진 캘린더에는 [켜고 일정 옮기기](`activateRouteTargetCalendarAction`: 승격 + 그 캘린더로 가야 할 기존 일정 이동). | `hubCore.ts` `findInactiveRouteTarget`, `worker.ts`, `syncIntegrations.ts`, `AdvancedSyncSettingsModal.tsx` |
| R6 | 네이버 쓰기 가능 캘린더의 수신 토글: 켜기 = `write`, 끄기 = `ignore`, 예전 `import`는 "읽기 전용 수신 · 눌러서 양방향" 배지 후 `write`로. 카테고리가 배정된 캘린더는 끌 수 없다. Google은 기존 동작 유지. | `AdvancedSyncSettingsModal.tsx` |
| R7 | 허브 조회가 요청 단위 `getClaims` 인증을 쓰고 인증 실패는 예외(401)로 올린다(React Query가 직전 상태 유지). 모달은 상태를 모르면 "불러오는 중", 첫 조회 실패면 [다시 시도], 재조회 실패면 얇은 안내만 띄운다. `RequestAuthUser`에 `appMetadata` 추가(구글 로그인 판정). | `auth.ts`, `syncIntegrations.ts`, `AdvancedSyncSettingsModal.tsx` |
| R8 | 이동 시 진행 모달 자동 팝업 제거(잡이면 토스트 [진행 보기]). 10건 이하는 Google·Naver 모두 Outbox 적재 후 응답 뒤 실행(서버 액션이 원격 왕복을 기다리지 않음). | `syncIntegrations.ts` `enqueueRouteMove`, `AdvancedSyncSettingsModal.tsx` |

- 시험: `tests/sync-routing.test.ts` 9건 신규, 동기화 관련 4파일 30건 통과. 타입 검사는 이번 변경과 무관한 기존 오류(로컬에 `@tanstack/react-virtual` 미설치) 외 0건.
- 미실행: 브라우저 수동 확인, 실제 네이버 계정 왕복(사용자 확인 필요).
- 사용자 조치: 기존에 저장된 라우트는 고급 설정 → 그룹 및 라우팅의 "동기화 꺼짐" 카드에서 [켜고 일정 옮기기]를 누르면 바로잡힌다(B단계 일괄 복구 전 수동 경로).

### 12.2 C단계 (2026-12-02)

**구현 중 추가로 확인한 결함**: F-1은 `ignore` 캘린더로 옮길 때만이 아니었다. 네이버 앱에서 **동기화 중인 캘린더끼리** 옮겨도, 새 위치의 일정은 "같은 UID가 이미 연결됨(`already_linked_uid`)"으로 중복 처리되어 버려지고 원래 위치의 404가 삭제로 확정되어 로컬 삭제 + Google 삭제 전파가 일어났다(`merge.ts` `matchRemoteSeries` 2단계).

| 요구 | 구현 | 위치 |
|---|---|---|
| R4-a 같은 실행 안의 이동 | 이번 pull에서 삭제 증거가 난 원격 ID 집합을 매칭에 넘기고, UID가 같은 일정의 기존 링크가 그 집합에 있으면 "중복"이 아니라 **이동(matched)**으로 처리한다. 링크는 새 위치로 갱신되고 삭제 후보에서 빠진다. | `merge.ts` `matchRemoteSeries`, `hubCore.ts` `buildSyncApplyPlan` |
| R4-b 카테고리 따라가기 | 이동이면 새 캘린더 라우트에 맞춰 카테고리를 다시 정한다(다른 캘린더로 보내는 카테고리 제외, 새 캘린더 라우트 카테고리 추가, 라우트 없는 카테고리 유지, 후보가 여럿이면 제목 단서 → 우선순위 순). 카테고리가 바뀌면 트리거가 Google 쪽으로도 1-hop 이동을 적재한다. 이력에 `remote_calendar_move`. | `hubCore.ts` `categoriesAfterRemoteMove` |
| R4-c 부분 pull 승격 | 일부 캘린더만 읽은 실행에서 삭제 후보가 나오면 연결 전체 pull로 올린 뒤 판정한다. | `hubCore.ts` |
| R4-d 꺼진 캘린더로 이동 | 삭제 후보가 있을 때만, `ignore` 캘린더들을 `REPORT calendar-query`(UID·`X-CALENTASK-ID` 부분 조회, 거부 시 전체 `calendar-data`로 1회 재시도)로 찾는다. 찾으면 로컬을 지우지 않고 링크를 새 위치로 옮긴 뒤 `detached`(연동 정지) + 이력 `remote_moved_out_of_scope`. | `adapter.ts` `locateUids`, `worker.ts` `probeRelocatedDeletes` |
| R4-e 조회 실패 | 일시 오류로 일부 캘린더를 확인하지 못하면 그 삭제는 확정하지 않고, 해당 캘린더 커서도 올리지 않아 다음 실행에서 같은 404로 다시 판정한다. | `hubCore.ts`(`deferDeleteRemoteIds`) |
| R5 이동 보상 | 이동 후 원래 위치 `DELETE`가 실패(또는 예외)하면 링크 `component_hashes.__pending_cleanup`에 원래 주소를 남긴다. 다음 push 시작 때와 매 실행 push 단계 시작 때(최대 10건) 정리하며, 그 주소에 **같은 일정(UID 또는 `X-CALENTASK-ID` 일치)**이 있을 때만 지우고 현재 위치·다른 일정은 건드리지 않는다. pull은 이 표식을 지우지 않는다. | `adapter.ts` `cleanupStaleCopy`, `worker.ts` `sweepPendingCleanups`, `hubCore.ts` |

- 시험: `tests/sync-remote-move.test.ts` 12건 신규(같은 실행 이동, 부분 pull 승격, 꺼진 캘린더 이동, 조회 실패 보류, 진짜 삭제 회귀, 정리 표식 보존·폐기, 카테고리 재배정 4건, UID·태그 추출). 동기화·CalDAV 시험 9파일 59건 통과.
- 남은 한계
  - 네이버가 이동 시 UID와 `X-CALENTASK-ID`를 모두 바꾸는 서버라면 이동을 찾지 못한다 → P-11로 확인.
  - `detached`된 일정이 있는 꺼진 캘린더를 나중에 켜면 링크는 자동으로 다시 붙지만, 그 캘린더로 오는 라우트가 없으면 다음 로컬 수정 때 원래 라우트 캘린더로 옮겨진다(라우트를 함께 지정하면 유지).
  - 정리 표식은 링크당 1개라, 같은 일정의 이동 정리가 연속 두 번 실패하면 앞선 사본 주소는 잊힌다(드묾).
- 미실행: 실제 네이버 계정 왕복(P-11), 운영 데이터 확인.

### 12.3 D단계 (2026-12-02)

| 요구 | 구현 | 위치 |
|---|---|---|
| R9 낙관적 업데이트 | 드롭 즉시 `settings.groupMapping`·`routes`·캘린더 활성 표시를 바꾸고, 칩에 저장 중 스피너를 띄운다. 드래그 중·저장 대기 중·마지막 저장 직후 재조회가 끝날 때까지는 서버 상태가 화면을 덮어쓰지 않는다(판단은 ref, 재실행 신호는 상태). 저장 대기 중에는 진행 중인 재조회를 취소하고, 마지막 저장이 끝난 뒤 한 번만 다시 불러온다. 실패하면 그 카테고리만 원래 자리로 되돌리고 토스트 [다시 시도]. | `AdvancedSyncSettingsModal.tsx` `beginPendingSave`·`endPendingSave`·`commitRouteChangeV2` |
| R10 서버 1회 왕복 | `applyRouteChangeV2Action`: 대상 검증(쓰기 가능·VEVENT) → routes 저장 → 새 배정 대상 활성화(R1) → 옮길 기존 일정 건수 계산을 한 번에. 라우트 관련 액션은 `getRequestAuthUser`(getClaims)로 인증하고 `revalidatePath('/')`를 뺐다(화면은 React Query가 관리). | `syncIntegrations.ts` |
| R11 비차단 안내 | 드롭 뒤 기존 일정이 남아 있으면 모달 위 확인창 대신 대상 카드 안에 "기존 일정 N건이 아직 다른 캘린더에 있습니다 [지금 옮기기] [새 일정부터]"를 띄운다. [지금 옮기기]는 그 캘린더로 배정된 모든 카테고리 일정을 옮긴다(`activateRouteTargetCalendarAction`). 건수는 같은 캘린더로 배정된 다른 카테고리의 남은 일정까지 함께 센다. | 모달, `worker.ts` `previewRouteMigrationForConnection` |
| R12 드래그 안정성 | 충돌 판정을 `pointerWithin` → `rectIntersection` → 마지막으로 머문 대상 순으로 보강(카드 사이 빈틈에서 놓아도 튕기지 않음). 대상 컨테이너를 못 찾거나 취소(`Esc`)하면 드래그 전 상태로 명시 복원. `DragOverlay`를 `document.body` 포털로 옮김. | 모달 |

- v1(구 Google 연결)은 기존 확인창 흐름을 그대로 쓴다.
- 연속 드래그는 순서대로 저장한다(합치기는 적용하지 않음. 각 저장이 전체 routes를 보내므로 최종 상태는 같다).
- 시험: 동기화 시험 5파일 42건 통과, 타입 검사·린트 새 오류 0건. 화면 동작(드래그·포털·안내 막대)은 로그인과 실제 연결이 필요해 **브라우저 확인 미실행**.

### 12.4 E단계 (2026-12-02)

| 요구 | 구현 |
|---|---|
| R13 데스크톱(≥1024px) | 그룹 탭에서 모달을 `max-w-6xl`로 넓히고 모든 탭 높이를 `88dvh`로 고정. 드래그 영역(`DndContext`)을 그룹 탭 전체로 올려 `[본문 | 오른쪽 트레이 18rem]` 2열로 배치. 트레이는 스크롤해도 붙어 있으며 검색, `미배정`/`전체` 보기 전환, 미배정 드롭 영역(놓으면 배정 해제), 전체 보기의 배정 카테고리 목록(이동 선택)을 담는다. 카드 목록 끝의 미배정 그룹은 없앴다. |
| R14 태블릿(640~1023px) | 트레이 대신 카드 위에 붙는 미배정 알약 줄(드롭 영역 겸용, 많으면 줄 안에서 스크롤). |
| R15 모바일(<640px) | 모달을 전체 화면 시트로(안전 영역 여백 포함), 탭 메뉴를 가로 세그먼트로. 칩의 셀렉트 대신 [이동] 버튼 → 하단 시트에서 44px 행으로 캘린더를 고르면 바로 저장. 길게 눌러 끌기는 보조로 유지. |
| R16 접근성 | 배정 저장·되돌림 결과를 `aria-live`로 알리고, 칩마다 키보드로 쓸 수 있는 이동 수단(데스크톱 셀렉트·모바일 버튼)을 둔다. |

- 드롭 영역 `cal_unassigned`는 화면 너비에 따라 트레이 또는 알약 줄 하나만 그린다(같은 ID가 둘이면 드래그 판정이 깨짐).
- 캘린더 카드는 트레이와 나란히 두면 폭이 좁아져 1열을 유지했다(PRD 초안의 2열은 적용하지 않음).
- 미배정 목록에서는 비공개(바쁨) 버튼을 숨겼다(라우트가 없는 카테고리에는 적용되지 않음).
- 검사: 타입 검사·린트 오류 0건. 화면 확인은 이 폴더에 `.env`가 없어 개발 서버를 띄울 수 없어 **미실행**.

### 12.5 F단계 준비 — 실측 스크립트 (2026-12-02)

`scripts/poc-naver-caldav.mjs`에 P-9~P-12를 추가했다. 기존 안전 규칙(숨김 입력, 마스킹, 익명 요약 JSON, `finally` 원복)을 그대로 따른다. 사용자 일정의 제목·메모는 요청하지 않는다. 지우는 대상은 이 실행이 만든 `calentask-poc-…` 주소, 또는 UID·`X-CALENTASK-ID`가 일치하는 테스트 일정뿐이다.

| 명령 | 하는 일 | 사람 확인 |
|---|---|---|
| `node scripts/poc-naver-caldav.mjs --read-only` | P-9(OPTIONS·권한)·P-12(색 형식·순서) 읽기 전용 | 없음 |
| `node scripts/poc-naver-caldav.mjs --probe-mkcalendar` | P-10: 테스트 캘린더 생성 → 확인 → 이름·색 변경 → 일정 1건 → 캘린더 삭제 | 4회(앱·웹 표시, 이름 변경, 일정 표시, 삭제 반영) |
| `node scripts/poc-naver-caldav.mjs --probe-move` | P-11 ① 서버 이동(MOVE 또는 같은 UID PUT + DELETE) ② 앱 이동 관찰 | ① 1회 ② 앱에서 직접 옮기기 1회 |

**결과 판정**

- `probeCreateCapability.verdictCreateCalendarLikely`는 사전 신호일 뿐이다. 최종 판정은 `probeMkcalendar.verdict`로 한다.
  - `GO`: 앱·웹 표시, 이름 변경, 삭제가 모두 확인됨 → 5.3 유령 방지 프로토콜로 R18 구현.
  - `CONDITIONAL(…)`: 생성은 되지만 일부가 안 됨 → 되는 범위만 연다.
  - `NO-GO`: 생성 불가 → R19 안내 흐름 + R20 자동 감지.
- `probeMove.serverMove`
  - `moveSupported=true`면 R5의 `MOVE` 우선 경로를 구현한다.
  - `fallbackPutUidConflict=true`면 지금의 `PUT + DELETE` 이동이 실패하는 서버다 → 이동 순서를 바꾼다(DELETE 후 PUT, 실패 시 복구).
  - `uidPropFilterSupported`는 R4 조회 방식을 정하는 근거다.
- `probeMove.appMove`
  - `aSyncReportsOldHrefGone`·`uidPreserved`·`tagPreserved`가 C단계 이동 판정의 전제다.
  - 셋이 모두 거짓이면 C단계 판정을 보강해야 한다.
- 실행 중에는 Calentask 화면을 닫아 둔다. 테스트 일정이 Calentask로 잠깐 들어왔다가 지워질 수 있다.
- 결과는 `POC SUMMARY` JSON만 `docs/CALDAV_HYBRID_SYNC_DECISIONS.md` 4절에 붙인다.

**실측 결과 (2026-12-02)**: P-9·P-10·P-12 완료, P-11 대기.
- 캘린더 생성은 **NO-GO**다. `MKCALENDAR` 406, 확장 `MKCOL` 404이고, 홈 `Allow`는 조회 메서드뿐이다.
- 그래서 F단계는 R19(네이버에서 만들고 돌아오기 안내) + R20(새 캘린더 자동 감지·배정 제안)으로 확정한다. 근거는 `docs/CALDAV_HYBRID_SYNC_DECISIONS.md` 4.4절에 있다.
- 실측 중 PoC 해석기가 CDATA로 온 캘린더 이름을 지우는 결함을 찾아 고쳤다. P-11 안내 문구에 실제 이름을 보여 주기 위해서다.
- P-11(이동): GO. 앱 이동 시 원래 주소 404·`sync-collection` 사라짐 보고, 새 캘린더에서 같은 파일 이름·UID·태그 보존. 리소스 `MOVE` 201. 근거는 결정 문서 4.5절에 있다.

### 12.6 F단계 (2026-12-02)

| 요구 | 구현 | 위치 |
|---|---|---|
| R5 보강 — `MOVE` 우선 | Calentask가 일정을 다른 캘린더로 옮길 때 먼저 리소스 `MOVE`(`Overwrite: F`, 파일 이름 유지)를 시도한다. 성공하면 옮겨진 원본을 다시 읽어 바뀐 필드만 덮어쓰고, 원본 삭제는 하지 않는다. 원본 없음·도착지 충돌·미지원·오류면 기존 경로(새 주소 PUT → 원본 DELETE, 실패 시 정리 표식)로 간다. | `caldav/adapter.ts`, `caldav/client.ts` |
| R20 자동 감지 | 네이버 연결은 쓰기 직후 킥이 아닌 모든 동기화 실행에서 캘린더 목록을 다시 읽는다. 새 캘린더는 `ignore`로 등록하고(배정하면 R1로 켜짐), 사라진 캘린더는 `removed_at`만 기록한다(일정·라우트는 지우지 않음). 다시 나타나면 복원한다. 이름·색·쓰기 권한 변경도 반영한다. 원격 목록이 비어 오면 일시 오류로 보고 제거하지 않는다. 추가·제거는 동기화 기록(`calendar_detected`·`calendar_removed`)에 남긴다. [캘린더 목록 새로고침]도 같은 규칙을 쓴다. | `hubCore.ts` `planCalendarRegistrySync`, `hub.ts` `syncConnectionCalendarRegistry`, `worker.ts`, `syncIntegrations.ts` |
| R19 안내 | 네이버 그룹 탭에 "새 캘린더 그룹은 네이버 캘린더에서 만들어 주세요" 3단계 안내, [네이버 캘린더 열기]·[캘린더 목록 새로고침] 단추, 새로 감지된 캘린더 수를 보여 준다. 최근 7일 안에 감지됐고 아직 꺼져 있는 캘린더 카드에는 "새로 감지됨" 배지를 단다(기준 시각은 서버에서 계산). 새로고침 결과를 "새 캘린더 N개 찾음 / 사라진 캘린더 N개 뺌"으로 알린다. | `AdvancedSyncSettingsModal.tsx` |

- 시험: `tests/sync-calendar-registry.test.ts` 5건 신규(새 캘린더 등록, 제거·복원, 빈 목록 보호, 이름·색·권한 변경, 주소 인코딩·끝 슬래시). 동기화·CalDAV 시험 8파일 54건 통과. 타입 검사·린트 새 오류 0건.
- `MOVE` 경로는 실제 서버 응답(201)을 근거로 했다. 앱의 실제 이동 동작은 배포 후 카테고리 배정 변경으로 확인한다(**미실행**).
- PoC 스크립트: 캘린더 이름을 정상(200) 응답 블록에서만 읽도록 고쳤다. 앱 이동 단계에서는 도착 캘린더에 표시 일정을 함께 만들고, 실제 날짜를 보여 준다.

### 12.7 B단계 런북 (2026-12-02) — 운영 실행은 사람이 직접

`scripts/runbook-phase-b-route-target-recovery.sql`

| 단계 | 내용 |
|---|---|
| 0단계 (읽기 전용) | 켜야 할 라우트 대상 캘린더, 이동 예약 대상 일정 수, 미러 게이트 대기 연결 |
| 1단계 (한 묶음) | 쓰기 가능한 라우트 대상 캘린더를 `write` + `full_resync_required`로 켜고, 원래 역할·행 ID를 `sync_history`(`source=phase_b_runbook`)에 남긴 뒤, 그 캘린더로 배정된 기존 일정을 `sync_enqueue_outbox_items(…, force=false)`로 예약 |
| 2단계 | 사용자가 [지금 동기화](먼저 읽고 나서 옮김) |
| 3단계 (읽기 전용) | 남은 꺼진 대상, 예약 처리 상태, 복구 기록, 이동 결과 |
| 되돌리기 (주석) | 기록의 원래 역할로 복원(기본 쓰기 캘린더는 제외), 되돌린 기록 남김 |

- 기본 대상은 Naver 연결뿐이다. Google 포함·특정 사용자 한정은 1단계 매개변수로 바꾼다.
- 예약에서 빼는 것: 삭제된 일정, 반복 예외, 할 일, 연동이 멈춘 링크, 읽기 전용 링크. 쓸 수 없는 캘린더는 켜지 않는다(3-1에 남으면 사용자 재배정 안내).
- 검사(로컬 임시 PG 17, 운영과 같은 열·제약과 실제 RPC 본문으로 흉내 낸 스키마):
  - 전체 실행: 꺼진 쓰기 가능 캘린더만 켜지고, 일정 1건만 예약됐다(삭제·연동 정지·쓰기 불가 대상은 제외).
  - 1단계 재실행: 변경 0건(멱등).
  - 되돌리기: 해당 캘린더만 원래 역할로 돌아갔다.
  - 운영 DB 실행: 아래 "운영 실행 결과" 참고.

**운영 실행 결과 (2026-12-02, 사용자 승인 후 Aside로 Supabase SQL Editor에서 실행)**

| 단계 | 결과 |
|---|---|
| 0단계 | 네이버 연결 1개. 꺼진 라우트 대상 5개(`개인용무`·`동아리`·`복무`·`업무`·`학사일정`, 모두 `ignore`·쓰기 가능·배정 카테고리 합계 11개), 예약 대상 249건, 미러 게이트 대기 0 |
| 1단계 | 5개 `write` 승격, 복구 기록 5건, 예약 249건 커밋 확인. Supabase의 "RLS 없는 테이블 생성" 경고는 `on commit drop` 임시 테이블에 대한 오탐이라 원문 그대로 실행(Run without RLS) |
| 2단계 | 네이버 [지금 동기화] 작업 250건: 동기화 220 · 변경 없음 30 · 실패 0 |
| 3단계 | 남은 꺼진 대상 0, 대기·실패 예약 0, 이동 정리 표식 0, 1시간 내 오류 이력 0. 캘린더별 링크: 복무 127, 동아리 57, 개인용무 39, 네이버 예약 26, 업무 22, 학사일정 4, 내 캘린더 2 |

- 실행 중 발견: 작업 시작 응답에 `provider`가 없어 진행 창 첫 화면이 "Google 캘린더 동기화 진행 중"으로 보였다(실시간 갱신 후 정정). 시작 응답에 연결의 `provider`를 붙여 고쳤다(`api/calendar/sync/job`).

### 12.8 남은 한계 보완 · Google 양방향 점검 (2026-12-02)

**보완 1 — UID·태그가 모두 바뀐 이동**
- 같은 실행 안: 삭제 후보를 내용 지문(제목+시작 시각, `fingerprintKey`)으로 색인한다. UID·태그로 안 맞는 새 일정이 지문으로 **정확히 한 후보**와 맞으면 이동으로 처리한다(링크 갱신, 카테고리 재배정). 여럿과 맞으면 확정하지 않는다. 새 일정은 새로 들여오고, 사라진 후보들은 삭제하지 않고 그 자리에서 연동만 멈춘다(`remote_missing_ambiguous`).
- 꺼진 캘린더 조회(`locateEvents`): 대상마다 UID → 태그 → 지문 순으로 찾는다.
  - 네이버: UID·태그 부분 조회 후, 남은 대상만 시작 시각 앞뒤 하루를 전체 조회해 지문 비교.
  - Google: `iCalUID` → `privateExtendedProperty calentask_id`. 이동해도 ID가 유지되므로 지문은 쓰지 않는다.
  - 결과: 유일하게 찾으면 이동(연동 정지), 여럿이면 보류(삭제 안 함), 조회 미완료·실행당 20건 초과면 삭제를 미룬다.

**보완 2 — 꺼진 캘린더로 간 일정의 재연결**
- 연동을 자동으로 멈출 때 링크에 표식 `component_hashes.__moved_out_of_scope`(원래 캘린더)를 남긴다.
- 그 일정이 동기화 중인 캘린더에서 다시 보이면 **자동으로 다시 연결**하고, 카테고리를 그 캘린더 라우트에 맞춘다(`remote_reattached`). 다시 보이는 경로는 셋이다.
  - 그 캘린더를 켜서 같은 주소로 보임
  - 앱에서 동기화 중인 캘린더로 다시 옮겨 같은 UID로 보임
  - 내용 지문으로 보임
- 카테고리를 맞추지 않으면 다음 push가 원래 캘린더로 되돌리므로, 재연결 때는 같은 캘린더여도 항상 맞춘다.

**함께 고친 결함 — 사용자 연동 분리 무시**
- 일정 상세의 "연동 분리"(`detached`)를 pull이 매번 `synced`로 되돌렸다. 이제 사용자가 분리한 링크는 원격 변경·원격 삭제 모두 반영하지 않는다. 자동 정지 링크(표식 있음)만 재연결 대상이다.

**Google 양방향 점검표**

| 영역 | Google | Naver | 이번 조치 |
|---|---|---|---|
| 원격 변경 받기 | 웹훅 + `syncToken`(실시간) | 폴링(포커스·새로고침·잡) | — |
| Calentask 변경 보내기 | `events.patch`/`insert` | `PUT`(원본 ICS 패치) | — |
| Calentask가 캘린더 옮기기 | `events.move` | `MOVE` 우선 | — |
| 원격 앱에서 켜진 캘린더끼리 이동 | 같은 이벤트 ID + 원래 쪽 취소 표시로 이동 판정 | UID·태그·지문 | — |
| 원격 앱에서 꺼진 캘린더로 이동 | **삭제로 처리되던 결함** | 조회 | `iCalUID`·태그 조회 추가 |
| 라우트 배정 시 캘린더 켜기 | 공통(R1) | 공통 | Google은 켜는 즉시 웹훅 채널 생성 |
| 원격에서 만든 캘린더 감지 | **없었음**(새로고침 버튼만) | 동기화마다 | 웹훅·쓰기 직후 킥을 뺀 실행에서 감지 |
| Calentask에서 캘린더 만들기 | 가능 | 불가(서버 거부) | — |
| 수신 토글 | 켜면 **읽기 전용 수신** | 양방향 | 쓰기 가능하면 양방향으로 통일 |
| 시스템 일정(생일·부재중) | pull에서 제외 | 해당 없음 | — |

- 시험: `tests/sync-remote-move.test.ts`에 7건 추가(19건). 동기화·CalDAV 시험 10파일 71건 통과. 타입 검사·린트 새 오류 0건.
- 어댑터의 실제 원격 조회(네이버 2단계 지문 조회, Google `iCalUID`·태그 조회)와 웹훅 채널 생성은 배포 후 실제 계정에서만 확인할 수 있다(**미실행**).

---

## 부록 A. 증거 파일 색인

| 파일 | 줄 | 내용 |
|---|---|---|
| `src/app/api/calendar/connections/naver/route.ts` | 152-160, 181-184 | 능력 하드코딩, 기본 캘린더만 `write` |
| `src/app/actions/syncIntegrations.ts` | 152-159 | 인증 실패 → `null` |
| 〃 | 616-651, 676 | 설정 저장·역할 변경·`revalidatePath` |
| 〃 | 744 | 새로고침 시 새 캘린더 `ignore` |
| 〃 | 846-870 | 네이버는 항상 백그라운드 잡 |
| `src/lib/sync/hubCore.ts` | 66-98 | 목적지 계산(쓰기 캘린더만 인정) |
| 〃 | 237-257, 729-764 | 삭제 후보 수집·확정 |
| `src/lib/sync/worker.ts` | 372, 429 | 미러 게이트 대기 시 푸시 중단 |
| 〃 | 624-704 | 목적지·변경 없음 스킵 |
| 〃 | 1081-1087 | 연속 실패 10회 → `paused` |
| 〃 | 1443-1570 | 이동 미리보기 |
| `src/lib/caldav/adapter.ts` | 203, 216 | `ignore` 미조회, `import` = 읽기 전용 |
| 〃 | 464-481, 552-555, 619-630 | 컬렉션 이동 `PUT` + 원본 `DELETE`(실패 시 로그만) |
| `src/components/calendar/AdvancedSyncSettingsModal.tsx` | 271-275, 1360-1381 | 연결 판정·"연결되지 않았습니다" 화면 |
| 〃 | 293-297 | 드래그 센서 |
| 〃 | 299-510 | 서버→로컬 3단 effect |
| 〃 | 657-676 | 수신 토글(`import`/`ignore`) |
| 〃 | 838-1013 | 드롭 커밋·롤백 |
| 〃 | 1048-1050 | 진행 패널 자동 열기 |
| 〃 | 1221, 2067, 2072, 2130, 2156 | 모달 폭·충돌 판정·1열 격자·미배정 위치·오버레이 |
| `src/components/calendar/SyncProgressModal.tsx` | 147 | `z-[100]` 전체 화면 |
| `src/components/calendar/CalendarClient.tsx` | 351-352 | Realtime 링크 변경 → 연결 상태 재조회 |
| `src/lib/supabase/auth.ts` | 13-40 | `getClaims` 요청 단위 인증 헬퍼 |
| `vercel.json` | 전체 | 크론은 `renew-watch` 1개 |

## 부록 B. 읽기 전용 진단 SQL (데이터 변경 없음)

```sql
-- B-1: 네이버 라우트가 가리키는데 동기화 대상이 아닌 캘린더 (버그 1 직접 증거)
select cc.user_id,
       c.remote_key,
       c.sync_role,
       c.is_writable,
       c.is_default_write,
       c.removed_at,
       count(r) as route_count
from public.calendar_connections cc
join public.calendar_calendars c on c.connection_id = cc.id
join lateral jsonb_array_elements(coalesce(cc.settings->'routes', '[]'::jsonb)) r
  on r->>'calendarKey' = c.remote_key
where cc.provider = 'naver_caldav'
group by 1, 2, 3, 4, 5, 6
having c.sync_role <> 'write' or c.removed_at is not null;

-- B-2: 미러 게이트 대기로 네이버 푸시가 멈춘 연결
select id, user_id, settings->'mirrorGate'->>'status' as mirror_gate
from public.calendar_connections
where provider = 'naver_caldav'
  and settings->'mirrorGate'->>'status' = 'pending';

-- B-3: 최근 7일 네이버 연결에서 원격 삭제로 로컬이 지워진 건수 (F-1 영향 추정)
select connection_id, count(*) as deleted_by_remote
from public.sync_history
where provider = 'naver_caldav'
  and action = 'DELETED'
  and created_at > now() - interval '7 days'
group by 1;
```
