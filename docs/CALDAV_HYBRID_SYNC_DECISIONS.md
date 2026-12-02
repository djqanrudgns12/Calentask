# Calentask ↔ Google ↔ Naver CalDAV 양립 합의 및 안전 지침

> 작성일: 2026-12-01  
> 상태: **합의 완료 · 실측 대기 (PRD 작성 전 단계)**  
> 선행 참고: `docs/SYNC_ARCHITECTURE.md`, `docs/PRD_SYNC_RELIABILITY.md`

---

## 1. 필수 안전 지침 (Non-Negotiable)

1. **기존 데이터 무손실**
   - 운영/개발 Supabase `activities`, `users.google_*`, 기존 Google Calendar 이벤트, 기존 네이버 캘린더 일정, 운영 Vercel·Supabase 설정을 **절대 파괴·초기화·덮어쓰기하지 않는다.**
   - 향후 DB 스키마 변경은 **Additive(추가 전용) 마이그레이션**만 허용하며, 기존 `google_*` 컬럼·워크플로는 하위 호환을 유지한 상태에서 점진 이행한다.
   - PoC 쓰기 테스트(`--write`)는 **고유 테스트 UID(`calentask-poc-<uuid>`) 1건**만 다루며, 성공/실패와 무관하게 `finally` 블록에서 **무조건 `DELETE` 원복**한다.

2. **비밀값 경계**
   - 네이버 ID, 애플리케이션 비밀번호, `.env` 키를 대화·문서·로그·커밋·에이전트 컨텍스트에 절대 노출하지 않는다.
   - 실측 PoC 인증 정보는 사용자 터미널에서 **숨김 입력(raw mode)**으로 받아 메모리에서만 사용한다.
   - 추후 환경변수 Bitwarden 이관 시 Aside 자동 조회·입력을 쓰지 않으며, 사용자 터미널에서 RAM 디스크(`/Volumes/BWImport`)로만 추출해 **기존 `dev` 프로젝트에 개별 등록**한다(Bitwarden 무료 3프로젝트 한도 준수).

3. **컨텍스트 위생**
   - 대용량 WebDAV XML 응답, 원본 `.ics` 덤프, 사용자 개인 일정 제목·메모·일시는 조회·출력·공유하지 않는다.
   - PoC 결과는 기술 지원 여부만 담은 **익명화된 요약 JSON(`POC SUMMARY`)**만 기록·공유한다.

---

## 2. 합의된 아키텍처 방향

- **네이버 Open API 배제 확정**: `POST https://openapi.naver.com/calendar/createSchedule.json` 단일 엔드포인트만 제공되어 일정 조회·삭제·멀티 캘린더 라우팅이 불가능하므로 채택하지 않는다.
- **허브-어댑터 양립 구조**: Calentask(Supabase)를 단일 진실 공급원(SSOT) 허브로 두고, `CalendarSyncAdapter` 4메서드로 Google과 Naver CalDAV를 분리 양립한다.
  - `pushActivity(userId, activity, categories, opts)`
  - `deleteActivity(userId, activityId, linkHint)`
  - `pullChanges(userId)` → `{ changedActivityIds, deletedActivityIds }`
  - `listCalendars(userId)`

### 4대 핵심 불변식 (설계 전제)

| # | 불변식 | 목적 / 구현 원칙 |
|---|---|---|
| 1 | **삼각 루프 차단** | `Google ⇄ Calentask ⇄ Naver CalDAV` 구조에서 Calentask만 중계 허브 역할을 수행하며, 네이버 앱의 Google 직접 연동(미러) 동시 활성화를 차단·안내한다. |
| 2 | **1-hop 교차 전파 & 에코 차단** | `pullChanges` 반영 시 `originProvider`를 기록해 원본 프로바이더는 건너뛰고 타 활성 프로바이더로만 1회 중계하며, 프로바이더별 `content_hash` 일치 시 왕복을 생략한다. |
| 3 | **콘텐츠 시각 & 링크 분리** | `activities.content_updated_at`(사용자 콘텐츠 변경 시만 갱신)을 메타 트리거(`updated_at`)와 분리하고, 프로바이더별 링크·`etag`·`raw_ics`·`sync_status`는 `activity_external_links`로 분리해 부분 실패를 격리·재시도한다. |
| 4 | **외부 속성 보존형 패치** | Google은 `events.patch + If-Match(etag)`, CalDAV는 `raw_ics` 패치 + `PUT If-Match(etag)`로 `location`·`attendees`·`conferenceData` 등 외부 속성 유실과 덮어쓰기를 방지한다. |

---

## 3. 네이버 CalDAV 5분 실측 PoC 판정 기준 (GO / NO-GO)

스크립트: `scripts/poc-naver-caldav.mjs` (`--read-only` 선행 → `--write` 검증)

| 단계 | 검증 항목 | GO 기준 | NO-GO / 조건부 신호 |
|---|---|---|---|
| **1. 탐색 (`PROPFIND`)** | `current-user-principal` → `calendar-home-set` → 멀티 캘린더 목록 | `207 Multi-Status`, `VEVENT` 지원 캘린더 1개 이상 및 쓰기 권한 식별 | 401/403 지속(앱 비번 외 차단) 또는 경로 탐색 전면 실패 |
| **2. 변경 감지** | `CS:getctag` 및/또는 RFC 6578 `REPORT sync-collection` | 둘 중 최소 1개 정상 응답 (`ctag` 또는 `sync-token` 확보) | 둘 다 미지원(매 폴링 전수 스캔 불가피 시 비용 재평가) |
| **3. 읽기 (`REPORT`)** | `calendar-query` (향후 7일 `time-range`, `DAV:getetag`만 조회) | `207` 정상 응답 및 건수 카운트 성공 | `400`/`500`/비표준 응답으로 시간 범위 필터 불가 |
| **4. 쓰기 왕복 (`--write`)** | `PUT If-None-Match: *` → `GET` → 잘못된 ETag `PUT If-Match` → 실제 ETag `PUT If-Match` → `DELETE` 원복 | 생성(201/204), 한글 `SUMMARY`·`TZID=Asia/Seoul`·`X-CALENTASK-ID` 보존, 잘못된 ETag 시 `412`(또는 불일치 감지), 정상 수정 및 `DELETE` 후 404/410 확인 | 생성/삭제 실패, `X-CALENTASK-ID`·타임존 훼손, 삭제 잔존 |
| **5. 안정성** | 연속 요청 중 HTTP 상태 및 지연 | `403`/`429` 차단 0건, 단건 요청 지연 허용 범위 내 | 1회 프로브만으로도 `403 WAF 차단` 또는 `429` 발생 |

---

## 4. 실측 결과 기록

- **상태**: **실측 완료** (2026-12-01, `--write` 모드)
- **판정**: **GO** *(채택 가능 · 아래 네이버 서버 특이점 2건 본 설계 반영 필수)*

### 4.1 확인된 핵심 성과

1. **자동 탐색 성공**: `/` → `/principals/users/<NAVER_ID>/` → `/caldav/<NAVER_ID>/calendar/` (인증 포맷: `shortId`)
2. **멀티 캘린더 및 변경 감지 지원**: 캘린더 3개(이 중 `VEVENT` 쓰기 가능 2개) 식별, `CS:getctag`·`DAV:sync-token`·RFC 6578 `REPORT sync-collection`(207 + 토큰 반환) 모두 지원
3. **쓰기 왕복 100% 성공**: `PUT 201` (`If-None-Match: *`) → `GET 200` (한글 `SUMMARY`, `TZID=Asia/Seoul`, `X-CALENTASK-ID` 모두 보존) → `PUT 200` 수정 → `DELETE 204` → `GET 404` 삭제 확인 완료
4. **성능 및 안정성 우수**: 11회 요청 평균 `152ms` / 최대 `525ms`, `403`·`429` 차단 0건

### 4.2 실측으로 발견한 네이버 서버 특이점 2건 (본 설계 반영 필수)

1. **`GET`/`PUT` 응답 헤더에 `ETag` 미반환 + `If-Match` 불일치 시 `500` 반환** (`getEtagPresent: false`, `staleEtagPutStatus: 500`)
   - `PUT`/`DELETE`에 무작정 `If-Match` 헤더를 붙이면 500 오류 위험이 있다.
   - ETag는 `PROPFIND`/`REPORT`의 `<D:getetag>`에서 수집하되, 충돌 방어는 **`CTag`/`sync-token` 선행 체크 + `content_updated_at`/`content_hash`/`SEQUENCE` 기반 낙관적 병합**으로 처리한다.
2. **초기 동기화 시 `sync-collection` 단독 의존 금지** (`syncCollectionItemCount: 0`)
   - 빈 `sync-token` 요청에서 항목 수 `0`이 관측되었다(빈 캘린더이거나 초기 토큰만 발급하는 서버 구현 가능성).
   - 초기 시드는 반드시 `REPORT calendar-query`(기간 창) + `sync-token`/`ctag` 확보로 수행하고, 증분 단계부터 `sync-collection`을 사용한다.

### 4.3 실측 요약 JSON (`POC SUMMARY`)

<details>
<summary>POC SUMMARY 원본 보기 (2026-12-01 --write)</summary>

```json
{
  "mode": "write",
  "origin": "https://caldav.calendar.naver.com",
  "authFormatAccepted": "shortId",
  "discovery": {
    "principalFound": true,
    "principalEndpointUsed": "/",
    "principalPath": "/principals/users/<NAVER_ID>/",
    "calendarHomeSetFound": true,
    "calendarHomeSetPath": "/caldav/<NAVER_ID>/calendar/",
    "calendarCount": 3,
    "veventCalendarCount": 2,
    "calendars": [
      {
        "alias": "calendar_1",
        "supportsVevent": true,
        "hasPrivilegeSet": true,
        "canWrite": true,
        "hasCtag": true,
        "hasPropfindSyncToken": true
      },
      {
        "alias": "calendar_2",
        "supportsVevent": true,
        "hasPrivilegeSet": true,
        "canWrite": true,
        "hasCtag": true,
        "hasPropfindSyncToken": true
      },
      {
        "alias": "calendar_3",
        "supportsVevent": false,
        "hasPrivilegeSet": true,
        "canWrite": true,
        "hasCtag": true,
        "hasPropfindSyncToken": true
      }
    ]
  },
  "changeDetection": {
    "targetCalendarAlias": "calendar_1",
    "hasCtag": true,
    "propfindSyncTokenPresent": true,
    "syncCollectionStatus": 207,
    "syncCollectionSupported": true,
    "syncCollectionTokenReturned": true,
    "syncCollectionItemCount": 0
  },
  "readQuery": {
    "calendarQueryStatus": 207,
    "calendarQuery7dSupported": true,
    "calendarQuery7dEtagCount": 0
  },
  "writeRoundTrip": {
    "attempted": true,
    "targetCalendarAlias": "calendar_1",
    "createStatus": 201,
    "createdWithIfNoneMatch": true,
    "getStatus": 200,
    "getEtagPresent": false,
    "preservedKoreanSummary": true,
    "preservedAsiaSeoulTz": true,
    "preservedXCalentaskId": true,
    "staleEtagPutStatus": 500,
    "ifMatchRejectsStaleEtag412": false,
    "updateStatus": 200,
    "updateSucceeded": true,
    "etagChangedAfterUpdate": false,
    "deleteStatus": 204,
    "deleteVerifyGetStatus": 404,
    "deletedVerified": true,
    "error": null
  },
  "stability": {
    "requestsCount": 11,
    "avgLatencyMs": 152,
    "maxLatencyMs": 525,
    "httpStatuses": {
      "200": 3,
      "201": 1,
      "204": 1,
      "207": 4,
      "404": 1,
      "500": 1
    },
    "rateLimited429": false,
    "blocked403": false
  },
  "fatalError": null
}
```

</details>

### 4.4 F단계 실측 — 캘린더 생성 가능성 (2026-12-02, `--read-only` · `--probe-mkcalendar`)

- **판정: Calentask 안에서 네이버 캘린더 생성 NO-GO** (`probeMkcalendar.verdict = "NO-GO"`)
  - `MKCALENDAR` → **406**, RFC 5689 확장 `MKCOL` → **404**. 테스트 캘린더는 만들어지지 않았다(정리할 리소스 없음).
  - 캘린더 홈의 `OPTIONS` `Allow`는 `OPTIONS, PROPFIND, REPORT`뿐이고, `DAV` 헤더 토큰은 없다. 홈의 `current-user-privilege-set`에도 권한이 나오지 않는다.
  - 따라서 PRD R18(생성·이름·색·삭제)은 채택하지 않는다. **R19(네이버에서 만들고 돌아오기 안내) + R20(새 캘린더 자동 감지·배정 제안)**으로 간다.
- 캘린더 8개 중 VEVENT 7개, 모두 쓰기 가능·`getctag`·`sync-token`을 지원한다. `sync-collection` 207, 기본 캘린더 항목 252건(내용 미조회).
- P-12: 모든 캘린더의 `calendar-color`가 `#RRGGBB`, `calendar-order`가 있다. 이름(`displayname`)은 CDATA로 온다. 첫 실행에서는 PoC 해석기가 CDATA를 지워 길이 0으로 기록됐고, 해석기는 같은 날 수정했다.
- 안정성: 요청 9건, 평균 77ms, 403·429 0건.

<details>
<summary>POC SUMMARY 발췌 (2026-12-02 --probe-mkcalendar)</summary>

```json
{
  "probeCreateCapability": {
    "optionsStatus": 200,
    "allowMethods": ["OPTIONS", "PROPFIND", "REPORT"],
    "davTokens": [],
    "allowsMkcalendar": false,
    "allowsMkcol": false,
    "allowsProppatch": false,
    "allowsMove": false,
    "homePrivileges": [],
    "verdictCreateCalendarLikely": false
  },
  "probeMkcalendar": {
    "mkcalendarStatus": 406,
    "mkcolStatus": 404,
    "created": false,
    "verdict": "NO-GO"
  }
}
```

</details>

### 4.5 F단계 실측 — 캘린더 간 이동 (2026-12-02, `--probe-move`)

- **판정: GO.** C단계의 이동 판정 전제가 모두 성립하고, 서버 측 `MOVE`도 쓸 수 있다.
- **앱 이동**(사용자가 네이버 웹에서 `업무` → `개인용무`로 이동)
  - 원래 주소 `GET` 404, 원래 캘린더의 `sync-collection`이 그 주소를 사라짐으로 보고(`aSyncReportsOldHrefGone=true`).
  - 새 캘린더에서 **같은 파일 이름**(`hrefKeptSameName=true`)으로, **UID·`X-CALENTASK-ID` 모두 보존**. 사본은 1벌.
- **서버 이동**: 리소스 단위 `MOVE`(Destination, `Overwrite: F`) → **201**. 원래 주소 404, 새 주소 200, UID·태그 보존.
  - 캘린더 홈의 `OPTIONS` `Allow`에는 `MOVE`가 없지만, 리소스에서는 동작한다.
- **UID `prop-filter` 조회**: 두 번 실행한 결과가 달랐다(한 번은 전체 반환, 한 번은 1건만). **신뢰하지 않는다.** 앱의 꺼진 캘린더 조회(`locateUids`)는 이 필터를 쓰지 않고 UID·태그 부분 조회 목록을 쓰므로 현행을 유지한다.
- 테스트 일정·표시 일정 정리 확인(`cleanupVerified=true`), 남은 리소스 없음.
- 같은 실행의 P-12(해석기 수정 후): 캘린더 이름이 정상으로 읽혔다(길이 2~6자, 한글).

<details>
<summary>POC SUMMARY 발췌 (2026-12-02 --probe-move, 두 번째 실행)</summary>

```json
{
  "serverMove": {
    "createStatus": 201,
    "moveStatus": 201,
    "moveSupported": true,
    "oldGetStatus": 404,
    "newGetStatus": 200,
    "uidPreserved": true,
    "tagPreserved": true,
    "uidPropFilterSupported": true,
    "copiesFoundByUidQuery": 1,
    "cleanupVerified": true
  },
  "appMove": {
    "userMoved": true,
    "oldGetStatus": 404,
    "aSyncReportsOldHrefGone": true,
    "bChangedHrefCount": 2,
    "foundInB": true,
    "hrefKeptSameName": true,
    "uidPreserved": true,
    "tagPreserved": true,
    "copiesTotal": 1,
    "cleanupVerified": true
  }
}
```

</details>

