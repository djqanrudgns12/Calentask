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

- **상태**: **미실측** (스크립트 및 Aside 보안 설정 페이지 준비 완료, 사용자 실측 대기 중)
- **판정**: 미정 (`GO` / `NO-GO`는 `POC SUMMARY` 확인 후 결정)
- **요약 JSON**: _(실측 완료 후 비밀·개인정보 없는 `POC SUMMARY` 블록만 이 섹션에 기록한 뒤 세부 로직 보완 계획을 수립한다.)_
