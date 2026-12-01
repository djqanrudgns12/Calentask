# PRD — Calentask ⇄ Google ⇄ Naver CalDAV 하이브리드 동기화 (통합)

> 작성일: 2026-12-01
> 상태: **최종 v2 (Claude Opus 5.5 xhigh 검수·초안 + UI/UX·DDL/스펙 서브에이전트 1:1 교차 보강 완료 · 구현 착수 준비)**
> 입력: `docs/CALDAV_HYBRID_SYNC_DECISIONS.md`(실측 GO·특이점 2건), `docs/SYNC_PRE_PRD_AUDIT.md`(S1~S4·D1~D5·R1~R5·2.D·2.E), `docs/SYNC_ARCHITECTURE.md`, `docs/PRD_SYNC_RELIABILITY.md`, 소스 직접 확인 및 UI/UX·스펙 교차 검증(코드 30+파일·마이그레이션 대조)
> 범위 밖: `agenda_tasks`·`anniversaries`·`academic_events` 외부 동기화, 프로바이더당 다중 계정, 사용자별 타임존
> 검증 상태: 문서 작성만 수행. 시험·마이그레이션·실측은 **미실행**. Next.js 16 로컬 문서(`node_modules/next/dist/docs/`)는 작성 시점에 `node_modules`가 없어 **미확인**(5.7절 착수 조건으로 남김).

---

## 0. 사전 감사 검수 결과 (Part A)

### 0.1 Keep / Cut / Fix 판정 — "이번 1회 설계로 확정"

| 감사안 항목 | 판정 | 확정 내용 |
|---|---|---|
| 허브-어댑터 + 4메서드 | **Fix** | 어댑터는 **I/O + 정규화만** 맡고, 매칭·3-way 병합·DB 쓰기는 **허브 1곳**에서 한다. `pullChanges` 반환형을 "ID 목록"에서 **정규화 레코드**로 바꾼다. 수명주기 메서드 `teardown` 1개를 추가한다(채널 중지·토큰 폐기). |
| `calendar_connections` | Keep | `UNIQUE(user_id, provider)`. 리스·세대(generation)·폴링 쿨다운 컬럼을 흡수한다. |
| `calendar_connection_secrets` | Keep | 앱 레벨 AES-256-GCM, `key_version`, **AAD = connection_id**(행 바꿔치기 방지). base64 `text`로 저장한다(bytea 인코딩 함정 회피). 이관은 lazy dual-read로 한다(일괄 스크립트 불필요). |
| `calendar_calendars` | Keep + 흡수 | 캘린더별 커서(`sync_token`/`ctag`)와 역할(`write`/`import`/`ignore`)을 둔다. **watch 채널 4컬럼을 흡수**한다. |
| `calendar_watch_channels` | **Cut** | 채널은 캘린더당 1개이고 갱신 시 교체되므로 별도 테이블의 이득이 없다 → `calendar_calendars.watch_*`. |
| `calendar_event_links` | **Fix** | **시리즈 루트(또는 단일 일정) 단위 1행**. 자식 예외별 링크 행은 두지 않는다(회차 상태는 `component_hashes`). **`base_snapshot`(마지막 합의 상태)** 을 추가해 3-way 병합의 기준으로 쓴다. |
| `calendar_sync_jobs` | **Fix** | 독립 러너·OFFSET/Keyset 커서를 없앤다. 잡 = **Outbox 일괄 적재 + 카운터**. 활성 잡 `UNIQUE`는 유지한다. |
| `calendar_sync_outbox` | **Fix** | 서버 액션마다 호출하는 대신 **DB 트리거로 적재**해, 쓰기 경로가 어디든 누락되지 않게 한다. 직렬화는 연결 리스가 맡고, `SKIP LOCKED`는 claim RPC 안의 방어 장치로만 둔다. |
| `activity_exdates` | Keep | 종일 반복은 **KST 자정으로 정규화**하고 Realtime에 발행한다. |
| `activities.content_updated_at` | **Fix** | 트리거가 자동 유지한다. 출처를 기록하는 `content_origin_id`(트랜잭션 GUC)를 추가한다. 충돌 판정의 1차 근거는 시각이 아니라 **base 스냅샷**이다. |
| 연결 단위 Fencing Lease | Keep | pull과 push를 **같은 리스 하나로** 직렬화한다. |
| Expand-and-Contract | **Fix** | **Google v2 전환 완료 → Naver 활성화** 순서를 강제한다(0.2 N5). dual-write는 링크 ID 컬럼으로 최소화한다. |
| 외부 무료 크론 | Keep(선택) | Supabase Cron(`pg_cron` + `pg_net`)을 1순위로 검토하고 GitHub Actions를 대안으로 둔다. |
| 카테고리 라우트 정규화 테이블 | **Cut(미도입)** | `calendar_connections.settings.routes` 배열을 쓴다(**배열 순서 = 우선순위**). 카테고리 삭제 시 정리는 서버 액션 1곳에서 한다. |
| 다중 계정·사용자별 타임존 | **Cut** | 비목표로 둔다. Asia/Seoul 고정은 1988년 이후 DST가 없는 +09:00이므로 전개 로직을 단순화할 수 있다(6.3). |
| 6대 버그·S·D·R·2.D·2.E | Keep | 전부 해소한다. 매핑은 4절·6절·7절에 있다. |

**최종 신규 테이블은 핵심 동기화 7테이블 + 서버리스 레이트 리밋 1테이블(`sync_rate_limits`), 총 8테이블**이다(감사안 8개에서 watch 테이블 1개를 `calendar_calendars`에 흡수하고, Vercel 서버리스 환경의 N20 대입 공격 방어용 DB 카운터 테이블을 추가): `calendar_connections`, `calendar_connection_secrets`, `calendar_calendars`, `calendar_event_links`, `calendar_sync_jobs`, `calendar_sync_outbox`, `activity_exdates`, `sync_rate_limits`. 여기에 `activities`(2컬럼)와 `sync_history`(2컬럼)를 추가한다.

### 0.2 사전 감사에서 빠진 빈틈 (추가 발굴)

| # | 빈틈 | 근거 (파일:라인) | 영향 | 반영 |
|---|---|---|---|---|
| N1 | watch 갱신 임계가 **1시간**인데 크론은 **1일 1회**다. 만료 5시간 전에 크론이 돌면 "유효"로 판단해 넘어가고, 최대 약 23시간 동안 웹훅이 오지 않는다. | `google-calendar.ts:1516-1518`, `vercel.json` | 모바일 수정이 하루 가까이 반영되지 않음 | 임계 **≥ 36시간**. 포커스·새로고침 경로에서도 만료 임박 채널을 갱신한다 (4.6) |
| N2 | 감사안의 `pullChanges → {changedActivityIds, deletedActivityIds}`는 어댑터가 DB에 직접 쓰는 계약이다. 그러면 Google과 Naver가 병합 로직을 각자 중복 구현하게 된다. | 감사 1절 | 프로바이더마다 충돌 규칙이 어긋남 | 어댑터는 정규화 레코드만 반환, 병합은 허브 (2.2) |
| N3 | **base(마지막 합의 상태)가 없다.** `content_updated_at` 대 `last_pushed_hash`만으로는 "어느 쪽이 바꿨는가"를 판정할 수 없다. 특히 ETag를 믿을 수 없는 Naver에서 그렇다. | 감사 2.E / 결정 문서 4.2 | 오판 시 덮어쓰기·에코 | 링크별 `base_snapshot` 필드 단위 3-way 병합. `privacyMapping`('바쁨') 원본 보존과 에코 차단을 **같은 장치**로 해결한다 (2.4) |
| N4 | 동기화 호출 누락 경로(2.D.2에 8곳 이상)를 하나씩 고치면 새 경로가 생길 때마다 재발한다. | `calendar.ts` 다수, `niceImport.ts`, `insights.ts` | 영구적 누락 | `activities`·`activity_category_map`·`activity_exdates` 트리거로 Outbox에 적재한다. 감사 목록은 **회귀 시험 목록**으로만 쓴다 (3.4) |
| N5 | **혼합 엔진 단계에서 전파가 끊긴다.** Naver만 v2이고 Google이 레거시면, 레거시는 서버 액션의 직접 호출에만 의존하므로 Naver에서 온 변경이 Google로 가지 않는다. | `calendar.ts:20-28` (`afterGoogleSync`) | Naver→Google 단절 | 로드맵에서 **Google v2 완료 후 Naver** 순서를 강제한다 (9.1) |
| N6 | **초기 연결 정합 정책이 없다.** 네이버 기존 일정을 전량 수입하면 Google로 팬아웃이 폭주하고, Calentask 일정도 전량 네이버에 PUT된다. 기존 미러 사용자에게는 중복이 생긴다. | 감사 4.2 미기재 | 대량 중복·원치 않는 전파 | 연결 마법사에 가져오기·내보내기 범위 선택, 미리보기 건수, UID·지문 사전 매칭을 둔다 (5.4, 8.3) |
| N7 | **Naver ETag 신뢰성이 미확정이다.** `etagChangedAfterUpdate: false`는 "GET에 ETag가 없어 비교할 수 없었다"와 "수정 후에도 ETag가 그대로다"를 구분하지 못한다. | 결정 문서 4.3 JSON | ETag 같음 = 변경 없음으로 판정하면 변경 누락 | **ETag 동일성으로 '변경 없음'을 판정하지 않는다.** 2차 실측 항목에 넣는다 (0.5) |
| N8 | 재시드(`calendar-query`) 결과에 **안 보인다는 이유로 삭제**하면 기간 창 밖 항목이나 일시 오류로 대량 삭제가 난다. | 신규 경로 | 일정 대량 소실 | 삭제는 `sync-collection` 404 항목, Google tombstone, 개별 GET 404/410 **증거가 있을 때만** 한다 (불변식 운영 규칙 R-3) |
| N9 | 외부에서 만든 반복의 **EXDATE/RDATE 줄이 버려진다.** RRULE 한 줄만 남긴 뒤 push 때 `recurrence` 배열을 통째로 덮어써서 **외부에서 지운 회차가 되살아난다.** | `google-calendar.ts:455-462`, `:524-531` | 삭제 회차 부활 | EXDATE는 `activity_exdates`로 파싱한다. 모델링하지 않는 줄은 `preserved_recurrence`에 보존해 재전송한다 (6.4) |
| N10 | 사용자가 Google에서 A→B로 캘린더를 옮겼을 때 **A만 먼저 pull**하면 삭제가 확정된다. B에서 살아 돌아와도 `buildActivityRow`가 `deleted_at`을 풀지 않아 휴지통에 갇힌다(버그 4의 실제 발현 경로). 캘린더 단위 증분 pull(S2)을 도입하면 더 잦아진다. | `google-calendar.ts:2090-2093`, `:2237-2263` | 멀쩡한 일정이 휴지통에 갇힘 | tombstone을 관측하면 **연결 전체 pull로 승격**한 뒤 삭제를 확정한다. "편집이 삭제를 이긴다" 복구 규칙 (2.4) |
| N11 | `THIS_AND_FOLLOWING`을 **첫 회차**에서 실행하면 UNTIL < DTSTART가 되어 발생 0건 마스터가 남는다. | `calendar.ts:735-751, 792-799` | 유령 시리즈 | `ALL_EVENTS`로 승격한다 (6.2) |
| N12 | `THIS_EVENT` 삭제 마커 INSERT가 마스터의 `google_calendar_id`·`google_ical_uid`·`google_synced_at`·`google_content_hash`까지 복사한다. | `calendar.ts:777-787` | 링크 위장·오매칭 | `activity_exdates`로 이관되면서 사라진다 (6.1) |
| N13 | 가짜 링크 `'ACADEMIC_SHEET'`가 쓰이는 **세 번째 위치**가 누락됐다. | `src/app/actions/academicData.ts:397` | 링크 로직 오염 | `calendar_source` 분기로 3곳 모두 정리한다 (4.4) |
| N14 | S1은 테이블 분리만으로 끝나지 않는다. Expand 기간에는 레거시 컬럼이 남아 노출이 계속된다. | `init.sql:78-79`, `profile.ts:11-15` | 토큰 노출 지속 | Phase 0에서 `users`에 **열 단위 GRANT**를 걸어 즉시 차단한다(데이터 무변경) (4.2) |
| N15 | 사용 시간대가 Asia/Seoul 고정(DST 없음)이라는 점을 활용하지 않았다. | `expandActivities.ts:33` | 불필요한 타임존 라이브러리 도입 위험 | "+9시간 부동 시각" 전개로 해결한다. UNTIL도 함께 이동해야 한다 (6.3) |
| N16 | 레거시 링크를 컷오버할 때 base가 없다. | 신규 | 첫 v2 실행에서 오판 | **같은 시계** 비교(구글 `updated` 대 저장된 `google_synced_at`)로 1회 판정한다 (2.4) |
| N17 | 배치 러너(OFFSET 커서)와 단건 `after()`가 **별개 엔진**이다. | `exportJob.ts:340-388`, `calendar.ts:20-28` | 재시도·정렬·취소 규칙 이원화 | 배치도 Outbox 일괄 적재로 통일한다 (7.3) |
| N18 | **로그인 신원과 동기화 연결이 뒤섞여 있다.** ① Google로 로그인하면 `provider_refresh_token`이 동기화 토큰을 **덮어써서**, 다른 계정의 토큰으로 바뀔 수 있다. ② 동기화를 해제하면 로그인 신원까지 `unlinkIdentity`된다. | `auth/callback/route.ts:35-38`, `google-unlink/route.ts:19-21` | 교차 계정 오염, 로그인 수단 상실 | v2 연결은 전용 OAuth로만 만든다. 로그인 콜백은 동기화 토큰을 쓰지 않는다. 해제는 로그인 신원을 건드리지 않는다 (4.3) |
| N19 | 삼각 게이트의 **순서**가 틀렸다. "미러 해제 확인 → 연결" 순서면 시드가 끝날 때까지 네이버가 비는 공백이 생긴다. 현재 Google→Naver 미러는 단방향이라 병행 시 위험은 루프가 아니라 **중복 표시**다. | `SYNC_ARCHITECTURE.md` 0절, 감사 4.2-3 | 미러 사용자의 공백 구간 | **시드 완료 → 미러 해제 확인** 순서로 바꾼다. 미러 캘린더 **수입**만 강하게 차단한다 (2.6) |
| N20 | Naver 연결 테스트 엔드포인트가 **남의 계정을 대입 공격하는 프록시**로 악용될 수 있다. | 신규 | 서비스 IP 차단·법적 위험 | 로그인 사용자 전용, 사용자·IP별 레이트 리밋(5회/10분) (5.2) |
| N21 | Google·Naver 정규화가 서로 다르면 A→B→A **진동(ping-pong)** 이 생길 수 있다. | 신규 | 무한 왕복 | 정규화 투영 규칙(2.3)과 **진동 차단기**(활동당 10분 내 원격 반영 5회 초과 시 동결) (2.6) |

### 0.3 과설계 단순화 결정

- C1 `calendar_watch_channels` 테이블 → `calendar_calendars.watch_*` 컬럼.
- C2 잡 전용 러너(Keyset/스냅샷 커서) → Outbox 일괄 적재(적재 시점의 ID 집합이 곧 스냅샷).
- C3 `FOR UPDATE SKIP LOCKED`를 핵심 동시성 장치로 쓰지 않는다 → **연결 리스 1개가 유일한 보장**이고, SKIP LOCKED는 claim RPC의 방어 코드로만 둔다.
- C4 자식 예외별 링크 행 → 시리즈 루트 1행 + `component_hashes`.
- C5 Google 회차 처리: 마스터 `recurrence` 재작성 대신 **instance 단위 patch/delete**. 마스터 `updated`가 불필요하게 바뀌는 것도 줄어든다.
- C6 충돌 전략 3종(`LATEST_WINS`/`CALENTASK_WINS`/`GOOGLE_WINS`)은 유지하되, **같은 필드를 양쪽이 바꾼 경우에만** 적용한다. `CALENTASK_WINS`는 더 이상 수입을 막지 않는다.
- C7 타임존 라이브러리와 rrule `tzid` 미도입(고정 +09:00).
- C8 비밀값 일괄 이관 스크립트 미작성 → v2가 처음 읽을 때 암호화 저장(lazy). Contract 전에 "비밀 미이관 연결 0건" 쿼리로 확인한다.
- C9 레거시 `google_sync_token` 커서 백필 생략 → v2 컷오버 때 캘린더별 **전체 재동기화 1회**(멱등, 삭제 판정 없음).

### 0.4 5대 판단 질문 답변

1. **데이터 모델**: 핵심 동기화 7테이블 + 서버리스 레이트 리밋 1테이블(`sync_rate_limits`), 총 8테이블로 충분하다. 링크는 루트 단위, 회차는 `activity_exdates`와 활성 override(UNIQUE)로 표현한다. 모든 RLS는 `(select auth.uid())` 래핑에 `user_id` 선두 인덱스를 쓴다. 비밀 테이블과 레이트 리밋 테이블은 정책 0개에 FORCE RLS를 건다. 동기화 RPC(`sync_*`)와 트리거 내부 적재 헬퍼(`calentask_enqueue_sync` 등)는 `private` 스키마에 두거나 `PUBLIC`/`anon`/`authenticated`에서 EXECUTE를 회수해 PostgREST 노출을 차단한다(3.3).
2. **시리즈 루트 동기화와 반복 편집**: 편집은 트랜잭션 RPC 4종으로 원자화한다. 전송 단위는 Google의 경우 마스터 + instance, CalDAV의 경우 단일 `.ics`다. **EXDATE가 override를 이긴다**(같은 시각에 공존 금지). 엣지 케이스 표는 6.2.
3. **3자 전파·루프**: 구조적 보장은 두 가지다. ① push는 `activities` 콘텐츠를 절대 쓰지 않는다. ② pull은 투영이 base와 다를 때만 쓴다. 여기에 출처 GUC 기반 1-hop 적재, 진동 차단기, 미러 캘린더 수입 차단을 더한다. Naver 500은 `If-Match`를 쓰지 않고 **ctag 선행 확인 + 3-way**로 회피한다.
4. **무료 인프라**: 웹훅(Google), 포커스 쿨다운 90초, 수동 새로고침, 쓰기 직후 drain, 일 1회 크론, 선택적 외부 크론의 6경로로 운영한다. 모든 경로가 같은 리스로 합쳐지므로 경합이 없다. 실행 예산은 `maxDuration`의 약 75~80%인 소프트 데드라인이다(7.4).
5. **이행·롤백**: P0(보안·손실 핫픽스) → P1(Expand, 동작 변화 0) → P2(Google v2, 연결별 플래그) → P3(Naver 베타) → P4(UI 완성) → P5(Contract, 30일 안정 + 사용자 승인). 각 단계 롤백은 9.3.

### 0.5 2차 실측 필요 항목 (P3 착수 전, 기존 PoC 스크립트 확장 · `--write`는 고유 UID 1건 + `finally` DELETE 원칙 유지)

| # | 확인할 것 | 설계 분기 |
|---|---|---|
| P-1 | 수정 전후 `PROPFIND`·`REPORT`의 `getetag`가 바뀌는가 | 바뀌면 `capabilities.etag_reliable = true`로 두고 multiget을 줄인다. 안 바뀌면 sync-collection 소속만으로 변경을 판정하고 본문 해시를 비교한다 |
| P-2 | 일정이 있는 캘린더에서 빈 토큰 `sync-collection`이 항목을 돌려주는가, 수정한 항목이 증분에 나타나는가 | 증분 신뢰 여부 판단. 안 나타나면 ctag가 바뀔 때 기간 창 multiget으로 강등한다 |
| P-3 | 네이버 앱에 Google 계정을 추가하면 그 캘린더가 CalDAV 컬렉션으로 노출되는가, 노출된다면 어떤 식별 표지(`displayname`, 권한, href 패턴)가 있는가 | 미러 캘린더 자동 탐지와 수입 차단 |
| P-4 | `VALARM`·`LOCATION`·`ATTENDEE`·`X-*`가 PUT→GET 왕복에서 보존되는가 | 알림을 투영에 포함할지, 외부 속성 보존 범위 |
| P-5 | 반복 `.ics`(RRULE + EXDATE + RECURRENCE-ID override 1개)의 PUT과 왕복 보존 + **과거(1년 이전) 시작한 반복 마스터가 `calendar-query` `time-range` 필터에 포함되는가** | 번들 계약 검증 + 과거 시작 반복 마스터가 `time-range`에서 누락되면 시드 필터에서 `time-range`를 빼거나 반복 별도 조회 경로 분기 |
| P-6 | `If-Match`에 **올바른** ETag를 줬을 때 PUT 결과 | 조건부 쓰기 기능을 켤지 결정(기본은 끔) |
| P-7 | `REPORT calendar-multiget`으로 href 1~2건 요청 시 `207` + `<C:calendar-data>`가 정상 반환되는가 | 시드·증분 일괄 조회(5.4) 동작 확인. 미지원 시 단건 `GET`(동시성 3) 폴백으로 분기 |
| P-8 | `PROPFIND Depth:1`에서 `displayname`·`calendar-color` 속성 지원 여부(존재 여부만 boolean 기록, 이름 원문 미출력) | 온보딩 마법사 캘린더 이름·색상 표시 fallback 판단 |

---

## 1. 목표 · 비목표 · 불변식 · 원칙

### 1.1 목표

| # | 목표 | 성공 기준 |
|---|---|---|
| G1 | Calentask(SSOT)를 허브로 Google과 Naver CalDAV를 **동시에 양방향**으로 동기화한다 | 세 곳 어디서 만들거나 고치거나 지워도 나머지 두 곳에 1-hop으로 반영된다 |
| G2 | 데이터를 잃지 않는다 | 자동 경로의 원격 삭제 0건(사용자 삭제 제외), 마이그레이션 전후 `activities` 행 수와 콘텐츠 해시 동일 |
| G3 | 루프와 에코가 없다 | push 후 같은 활동의 재push(에코) 0건, 진동 차단기 발동 0건(시범 7일) |
| G4 | 외부 속성을 보존한다 | Calentask에서 제목만 바꿔도 원격의 장소·참석자·회의 링크·알림·`X-*`가 남는다 |
| G5 | 반복 일정이 정확하다 | R1~R5와 N9·N11 회귀 시험 통과, KST 기준 BYDAY 오차 0 |
| G6 | 비밀값을 격리한다 | 브라우저 응답에 토큰·앱 비밀번호 0바이트, 비밀 테이블은 `authenticated`에 정책 0개 |
| G7 | 무료 인프라로 운영한다 | Vercel Hobby + Supabase 무료 범위 안에서 동작. Naver 변경은 앱 포커스 후 90초 이내 반영 |
| G8 | 상태가 보인다 | 일정별·프로바이더별 상태 배지, 마지막 동기화, 오류, 재전송 버튼 |

### 1.2 비목표

- 네이버 Open API(`createSchedule.json`) 사용(채택 배제 확정).
- 프로바이더당 다중 계정, iCloud 등 다른 CalDAV(어댑터 구조는 허용하지만 이번 범위가 아님).
- `agenda_tasks`·`anniversaries`(음력)·`academic_events` 외부 동기화. `type = 'TASK'` 동기화.
- 사용자별 타임존. 시간대는 `Asia/Seoul` 고정이다.
- 실시간(초 단위) Naver 반영. Naver는 푸시가 없어 폴링으로만 감지한다.

### 1.3 4대 불변식 (구현 정의)

| # | 불변식 | 구현 정의 (위반 시 버그) |
|---|---|---|
| I1 | **삼각 루프 차단** | 외부 캘린더 사이의 중계는 Calentask만 한다. 네이버 앱의 Google 미러 캘린더는 **수입 대상에서 기본 제외**(`sync_role='ignore'`)한다. 수입하더라도 `ical_uid` 교차 매칭으로 기존 활동에 귀속시킨다. |
| I2 | **1-hop 교차 전파와 에코 차단** | (a) pull이 `activities`를 쓸 때는 트랜잭션 GUC `calentask.sync_origin = <connection_id>`를 건다. Outbox 트리거는 **출처 연결을 뺀** 활성 연결에만 적재한다. (b) **push는 `activities`의 콘텐츠 컬럼을 절대 쓰지 않는다**(링크만 갱신). (c) pull은 원격 투영이 `base_snapshot`과 다를 때만 쓴다. 이 세 가지로 에코와 2-hop이 구조적으로 막힌다. |
| I3 | **콘텐츠 시각과 링크 분리** | `content_updated_at`·`content_origin_id`는 콘텐츠 컬럼이 실제로 바뀔 때만 트리거가 갱신한다. 프로바이더별 `etag`·`raw_payload`·`base_snapshot`·`sync_state`는 `calendar_event_links`에만 둔다(Realtime 미발행). 부분 실패는 링크 행 단위로 격리하고 재시도한다. |
| I4 | **외부 속성 보존형 패치** | Google은 `events.patch` + `If-Match(etag)`, instance 단위 회차 조작. CalDAV는 `raw_payload`를 `ICAL.parse` → 변경 필드만 패치 → `SEQUENCE++` → PUT. Naver는 `If-Match`를 쓰지 않는다(5.3). |

운영 규칙(불변식 보조):
- **R-1 없음 ≠ 삭제**: 삭제는 증거(tombstone, sync-collection 404, 개별 GET 404/410)가 있을 때만 한다.
- **R-2 편집이 삭제를 이긴다**: 한쪽의 삭제와 다른 쪽의 편집이 겹치면 편집을 살린다.
- **R-3 지웠다 다시 만들지 않는다**: 갱신은 언제나 제자리에서 한다. 자동 경로에서 원격 일정을 지운 뒤 새로 만들지 않는다(`PRD_SYNC_RELIABILITY.md` 7절 계승).
- **R-4 스킵에는 탈출구**: 해시·base 스킵이 있으면 FORCE(강제 재전송)도 반드시 둔다.
- **R-5 모름과 비었음 구분**: `undefined`와 `[]`, `NULL`(미확정)과 값을 구분한다. 레거시 `google_calendar_id IS NULL`을 추측으로 채우지 않는다.

### 1.4 비파괴 원칙

- 스키마 변경은 **Additive만** 허용한다(`CREATE ... IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `DO $$` 멱등 제약). 권한·정책 교체(DROP/CREATE POLICY, GRANT/REVOKE)는 데이터를 바꾸지 않으므로 허용한다.
- **기존 `activities` 행을 백필 목적으로 UPDATE하지 않는다.** 백필은 `INSERT INTO 신규테이블 ... SELECT FROM activities`로만 한다.
- 레거시 컬럼(`users.google_*`, `activities.google_*`, `google_sync_jobs`)은 P5 Contract 전까지 **읽기 호환을 유지**한다. P2~P4에는 **ID성 컬럼만 dual-write**한다(롤백용).
- Contract 단계(레거시 값 NULL 처리, 컬럼 제거)는 **백업 + 사용자 승인** 뒤 별도로 실행한다.
- PoC 쓰기 규칙(고유 UID 1건, `finally` DELETE)은 2차 실측에도 그대로 적용한다.

### 1.5 비밀값 경계 · 환경변수 단일 계약

- Google refresh token, Naver 앱 비밀번호, 웹훅 토큰 원문, 암호화 키는 **브라우저·로그·`sync_history`·PostHog·커밋·문서**에 내지 않는다.
- `account_display` 규칙: Google은 표시용 이메일 허용(사용자 본인 RLS 범위), Naver 아이디는 UI·DB 표시 모두 **마스킹(`ab***`)**만 저장·노출한다. 클라이언트는 `has_credentials: boolean`과 마스킹/허용 표시, 상태만 받는다.
- 암호화 키는 환경변수 `CALENDAR_SECRET_KEY_V1`(32바이트 base64, `NEXT_PUBLIC_` 금지)을 정식 명칭으로 고정한다(사전 감사안의 `CALDAV_CREDENTIAL_KEY`/`SYNC_SECRET_KEY` 별칭은 사용하지 않는다). P0의 OAuth state 쿠키 HMAC 서명에는 `CALENDAR_SECRET_KEY_V1`에서 HKDF로 파생한 키를 쓰고, P2/P3의 `calendar_connection_secrets` AES-256-GCM에는 같은 원키(+ 회전용 `CALENDAR_SECRET_KEY_VERSION`, 기본 `1`)를 쓴다. 원본은 Bitwarden `dev`/`prod`에 **사람이** 등록하며 에이전트는 값을 만들거나 읽지 않는다.
- Naver ID가 들어간 href(`/caldav/<ID>/...`)는 본인 RLS 범위의 DB에만 저장한다. 로그·`sync_history`·진단에는 `redactHref()` 별칭만 남긴다.
- 연결 테스트로 받은 앱 비밀번호는 요청 메모리에서만 쓰고, 저장이 확정됐을 때만 암호화해 기록한다.

| 환경변수 | 도입 시점 | 용도 · 규칙 |
|---|---|---|
| `CALENDAR_SECRET_KEY_V1` (32B base64) | **P0 배포 전 필수** | P0 OAuth state 쿠키 HMAC 서명(HKDF 파생) + P2/P3 `calendar_connection_secrets` AES-256-GCM |
| `CALENDAR_SECRET_KEY_VERSION` (정수 문자열) | 선택(기본 `1`) | 키 회전 시 신규 암호화 버전 지정 |
| `NEXT_PUBLIC_SITE_URL` (+ 선택 `SITE_URL` 우선 오버라이드) | **P0 배포 전 필수** | OAuth `redirect_uri`·리다이렉트 origin의 유일 출처(`Host`·`x-forwarded-host` 전면 제거). 허용 origin 화이트리스트(운영 URL, 개발 시 `http://localhost:3000`) |
| `CRON_SECRET` | 기존 유지(P0/P3) | `/api/cron/renew-watch`, `/api/cron/sync-poll` Bearer 인증 |
| `CALENTASK_SYNC_V2` (`off`/`on`) | **P2 배포 전** | v2 허브·워커 전역 킬스위치 |
| `CALENTASK_NAVER_CALDAV` (`off`/`beta`/`on`) | **P3 배포 전** | Naver CalDAV 기능 게이트 |
| `CALENTASK_NAVER_BETA_USER_IDS` (쉼표 구분 UUID) | P3 베타 | `CALENTASK_NAVER_CALDAV=beta`일 때 허용할 사용자 UUID 목록 |
| `SYNC_JOB_SOFT_DEADLINE_MS` | 선택(기본 `240000`) | Fluid Compute 미활성 환경(`45000`) 대응 소프트 데드라인 조정 |

---

## 2. 허브-어댑터 아키텍처

### 2.1 구성

```
            ┌──────────── Calentask 허브 (SSOT: Supabase activities) ────────────┐
 쓰기 경로  │ 서버 액션·RPC·대량 가져오기 ──▶ activities / category_map / exdates │
 (경로 무관)│        │ BEFORE 트리거: content_updated_at, content_origin_id        │
            │        │ AFTER  트리거: calendar_sync_outbox 적재 (출처 연결 제외)    │
            │        ▼                                                           │
            │  워커 runConnectionSync(conn)  ── 연결 리스(fencing) ──           │
            │   ① pull: adapter.pullChanges → 허브 매칭·3-way 병합 → RPC 적용    │
            │   ② push: outbox claim → 시리즈 번들 → adapter.pushActivity        │
            └───────────────┬───────────────────────────────┬───────────────────┘
                 GoogleAdapter (googleapis)        NaverCalDavAdapter (fetch + ical.js)
                 웹훅 + syncToken                  폴링 + ctag/sync-token
```

킥 소스는 서버 액션 `after()`, Google 웹훅, 포커스·새로고침(`/api/calendar/sync/kick`), 일 1회 Vercel 크론, 선택적 외부 크론이다. 모두 같은 `runConnectionSync`로 들어가고, 리스를 얻지 못하면 `rerun_requested`만 세우고 끝난다.

### 2.2 `CalendarSyncAdapter` 계약

```ts
// src/lib/sync/types.ts  (import 'server-only')
export type ProviderId = 'google' | 'naver_caldav'

export interface SyncContext {
  userId: string
  connection: ConnectionRow            // settings, capabilities, generation
  credentials: DecryptedCredentials    // 서버 메모리에만 존재
  fence: { owner: string; generation: number }
  deadlineAt: number                   // 소프트 데드라인(epoch ms)
  log: SyncLogger                      // 제목·메모·href 원문 비기록
}

export interface CalendarSyncAdapter {
  readonly provider: ProviderId
  /** 원격 캘린더 목록(정규화된 실제 ID·쓰기 권한·VEVENT 지원·미러 의심 표지) */
  listCalendars(ctx: SyncContext): Promise<RemoteCalendar[]>
  /** 캘린더별 변경분을 정규화 레코드로 반환. DB를 쓰지 않는다. */
  pullChanges(ctx: SyncContext, calendars: CalendarCursorState[]): Promise<PullBatch>
  /** 시리즈 번들(마스터 + override + exdates)을 목적지 캘린더에 제자리 반영 */
  pushActivity(ctx: SyncContext, series: LocalSeries, target: PushTarget,
               link: LinkState | null, opts: { force: boolean }): Promise<PushResult>
  /** 원격 삭제. 이미 없으면(404/410) 성공으로 본다. */
  deleteActivity(ctx: SyncContext, link: LinkSnapshot): Promise<DeleteResult>
  /** 수명주기: 연결 해제·계정 삭제 시 채널 중지·토큰 폐기 */
  teardown(ctx: SyncContext): Promise<void>
}

export type RemoteChange =
  | { kind: 'upsert'; calendarKey: string; series: CanonicalSeries }
  | { kind: 'delete'; calendarKey: string; remoteEventId: string;
      evidence: 'tombstone' | 'sync-collection-404' | 'get-404' }

export interface PullBatch {
  calendars: Array<{ calendarKey: string; changes: RemoteChange[];
                     nextCursor: { syncToken?: string; ctag?: string };
                     complete: boolean;          // false = 데드라인으로 중단, 커서 미전진
                     fullResync: boolean }>
  tombstoneSeen: boolean                         // true면 허브가 연결 전체 pull로 승격(N10)
}

export type PushError =
  | { type: 'transient'; retryAfterMs?: number }        // 429·5xx·Naver 500(재시도 상한 내)
  | { type: 'stale'; }                                   // Google 412 / Naver ctag 변경 → pull 후 재시도
  | { type: 'permanent'; reason: 'read_only' | 'event_type' | 'invalid' }  // SKIPPED
  | { type: 'auth' }                                     // 401·invalid_grant → needs_reauth
```

**능력 표 (`capabilities`)**

| 능력 | Google | Naver CalDAV (실측 근거) |
|---|---|---|
| 변경 알림 | 웹훅(watch 채널) | 없음 → 폴링 |
| 증분 커서 | `syncToken`(410이면 재시드) | `sync-token` + `sync-collection`(207 확인), `getctag` |
| 조건부 쓰기 | `If-Match` → 412 | **사용 안 함**(불일치 시 500 관측) |
| 쓰기 응답 ETag | 있음(`etag`, `updated`) | **없음**(`getEtagPresent:false`) → 필요하면 PROPFIND depth 0 |
| 외부 속성 보존 | `events.patch` | `raw_payload` AST 패치 |
| 반복 예외 | 별도 instance(`events.instances`) | 같은 `.ics` 안의 `RECURRENCE-ID` VEVENT |
| 색상 | `colorId` | 캘린더 색만 사용(이벤트 `COLOR` 미사용) |
| 알림 | `reminders.overrides` | P-4 실측 전까지 투영 제외 |

### 2.3 정규화 모델과 투영(projection)

`CanonicalSeries = { uid, remoteEventId, etag?, remoteUpdatedAt?, readOnly, master: CanonicalComponent, overrides: Record<OccKey, CanonicalComponent | 'cancelled'>, exdates: OccKey[], preservedRecurrence: string[], raw? }`

**투영 P(x)**: 3-way 비교와 해시에 쓰는 정규형이다. 두 프로바이더와 로컬에 똑같이 적용한다.

| 필드 | 정규화 규칙 |
|---|---|
| `title` | NFC, 양끝 공백 제거, 누락은 `''`(표시용 '제목 없음'은 저장하지 않음) |
| `description` | CRLF→LF, 뒤쪽 공백 제거 |
| 시각 | 시간 일정: UTC ISO 초 단위. 종일: KST 날짜 `[startDate, endDateExclusive)` |
| `rrule` | 파싱 후 고정 순서로 재직렬화(FREQ, INTERVAL, COUNT, UNTIL, BY*, WKST). UNTIL은 시간 일정이면 `...Z`, 종일이면 `YYYYMMDD` |
| `exdates` | `OccKey` 정렬 집합. `OccKey`는 시간 일정이면 원래 시작의 UTC ISO, 종일이면 `YYYY-MM-DD`(KST) |
| `overrides` | `OccKey` → 컴포넌트 투영 또는 `'cancelled'` |
| `reminders` | 분 단위 정렬 목록. `capabilities.reminders`가 참일 때만 포함 |
| 제외 | 색상, visibility, `extendedProperties`, `calentask_resend` nonce, 장소·참석자(모델 밖이라 원격 보존) |
| **마스킹** | 연결의 route가 `private`인 카테고리면 로컬 투영의 `title='바쁨'`, `description=''`. `sync_apply_remote`는 전체 덮어쓰기가 아니라 **투영에서 변경된 필드만 패치**한다. 원격이 마스킹 값 그대로면 "변경 없음"이 되어 **로컬 원본이 보존된다**(2.D privacyMapping 해소). `B = NULL` 컷오버에서도 `isPrivate && R.title === '바쁨' && R.description === ''`이면 `title`/`memo`를 덮지 않는다. 원격에서 `'바쁨'`을 다른 텍스트로 직접 고쳐도 `private` 매핑에서는 시간·반복 변경만 채택하고 로컬 원본을 보존하며 다음 push에 재마스킹한다(`sync_history` 안내). |

### 2.4 허브 병합 알고리즘

**매칭 순서** (원격 시리즈 → 로컬 활동):
1. 링크 `(connection_id, remote_event_id)` — **Google 공유/구독 초대 사본 방어**: 동일 `remote_event_id`가 같은 연결의 **다른** `remote_calendar_key`에서 관측될 때, 출발 캘린더 tombstone이 동반되면 이동(`events.move` 경로)으로 처리하고, 둘 다 활성이면 쓰기/`is_origin` 링크를 우선 유지한 채 사본은 `duplicate` 진단만 남기고 덮어쓰지 않는다.
2. **`ical_uid` 교차 매칭**: 사용자의 모든 연결 링크에서 같은 `ical_uid`. 찾은 활동에 이 연결의 링크가 이미 있으면 원격 중복으로 보고 `duplicate` 진단만 남긴다(수입하지 않음).
3. 태그: Google `extendedProperties.private.calentask_id`, CalDAV `X-CALENTASK-ID`, Google ID 역변환(`fromGoogleEventId`) — 소유자 일치를 확인한다.
4. 지문(제목 + 시작시각): **이 연결의 링크가 없는** 활성 활동 중 유일하게 맞을 때만.
5. 없으면 신규 수입(가져오기 정책 범위 안일 때). 카테고리는 route의 역매핑으로 정한다(1:1이면 즉시, N:1이면 이름 포함 여부, 판단이 안 서면 분류 대기).

**필드 단위 3-way 병합** — B=`base_snapshot`, L=P(로컬), R=P(원격):

| 조건 | 결과 |
|---|---|
| L = R | 쓰지 않음, `base := R` |
| L = B, R ≠ B | 원격 채택(`activities` 쓰기, 출처 = 이 연결) |
| L ≠ B, R = B | 로컬 유지 → 이 연결로 push(이미 적재돼 있지 않으면 허브가 적재) |
| L ≠ B, R ≠ B, L ≠ R | **충돌** → 연결의 `conflictStrategy`: `LATEST_WINS`는 **`coalesce(content_updated_at, updated_at)`** 대 `remote_updated_at`(필드 단위, 기존 행 `content_updated_at = NULL` 폴백), `CALENTASK_WINS`는 L, `GOOGLE_WINS`(=`REMOTE_WINS`)는 R. `sync_history`에 `CONFLICT` 기록 |
| B = NULL (레거시 컷오버·UID/지문 신규 귀속) | Google: `R.updated > link.legacy_synced_at`(같은 구글 시계)이면 원격 채택, 아니면 로컬 push. Naver 신규 귀속: L ≠ R이면 `LATEST_WINS`(`coalesce(content_updated_at, updated_at)` 기준) |

병합 결과 M이 R과 다르면 `base := R`로 두고 이 연결에도 push를 적재한다. `sync_apply_remote` 트랜잭션에는 `calentask.sync_origin = <이 연결>`이 걸려 있으므로, `calentask_enqueue_sync`를 그대로 부르면 자기 자신이 제외된다. 따라서 이 push-back 적재는 `sync_origin` 필터를 우회하는 **직접 `INSERT INTO public.calendar_sync_outbox ... ON CONFLICT ...`** 경로로 명시 적재한다. M이 R과 같으면 `base := R`.

**삭제·복구 표** (R-1·R-2):

| 로컬 | 원격 | 처리 |
|---|---|---|
| 활성, L = B | 삭제 증거 | 로컬 soft-delete(출처 = 이 연결) → 다른 연결로 DELETE 1-hop |
| 활성, L ≠ B | 삭제 증거 | **편집 우선**: 로컬 유지, 원격 재생성(같은 ID/href), `CONFLICT` 기록 |
| 휴지통, 원격 삭제 대기 | 활성, R = B | 로컬 유지, 대기 중인 DELETE를 진행 |
| 휴지통 | 활성, R ≠ B (원격 편집) | **복구**: `deleted_at = NULL` + R 반영(N10·버그 4 해소) |
| 행 없음(영구 삭제) | 활성 | Outbox DELETE 스냅샷으로 원격 삭제. 스냅샷이 없는 레거시면 신규 수입(현행과 같음, 진단 표시) |

tombstone(`PullBatch.tombstoneSeen`)이 보이면 같은 실행 안에서 **연결의 모든 쓰기·수입 캘린더를 pull**한 뒤에 삭제를 확정한다(`events.move` 안전장치 계승).

### 2.5 1-hop 교차 전파 (`originProvider`)

- 출처는 `activities.content_origin_id`(NULL = 로컬 사용자)이고, 트랜잭션 GUC `calentask.sync_origin`에서 트리거가 채운다. pull 적용 RPC만 GUC를 건다(3.5).
- Outbox 적재 대상 = `engine_version = 2`이고 `direction ≠ IMPORT_ONLY`인 연결 중 **출처가 아닌 연결**.
- **읽기 전용 구독 팬아웃 차단**: `read_only = true` 또는 `sync_role = 'import'`인 캘린더에서 수입된 일정은 기본으로 타 프로바이더에 1-hop 전파하지 않는다(`settings.propagateImportedReadOnly`, 기본값 `false` — 공휴일·구독 일정이 다른 계정의 개인 캘린더로 쏟아지는 사고 방지).
- push는 `activities` 콘텐츠를 쓰지 않으므로 B로 push해도 트리거가 다시 돌지 않는다. B의 에코가 pull로 돌아와도 L = R이라 쓰지 않는다. 2-hop이 생길 경로가 없다.
- Google 에코 빠른 경로: 원격 `etag`가 `link.etag`와 같으면 정규화 없이 건너뛴다.

### 2.6 삼각 루프 차단

1. **구조**: I2(a)(b)(c).
2. **수입 차단**: `listCalendars`가 미러 의심 캘린더(쓰기 불가, P-3 실측 표지)를 `sync_role='ignore'`로 내린다. 사용자가 수입을 켜려면 경고 확인을 거쳐야 한다.
3. **게이트(순서 수정, N19)**: Google과 Naver를 함께 쓰면 연결 마법사가 "**시드 완료 → 네이버 앱에서 Google 구독 해제 → 확인 체크**" 순서로 안내한다. 확인 전까지 "중복 표시 가능" 칩을 상시 띄운다(`settings.mirrorGate.status`).
4. **진동 차단기(N21)**: 한 활동에 10분 안에 원격 반영이 5회를 넘으면 해당 링크들을 `conflict`로 동결하고 팬아웃을 멈춘다. 이력에 경고를 남기고 UI에서 "확인 필요"로 표시한다.

### 2.7 `ical_uid` · href 규칙

- Google에서 온 일정을 Naver로 보낼 때는 **Google iCalUID를 그대로 UID로 쓴다**(미러 사본과 같은 UID가 되어 교차 매칭된다).
- Calentask에서 만든 일정은 Google 링크에 `ical_uid`가 있으면 그것을 쓰고, 없으면 `calentask-<activity_id>@calentask`를 쓴다. 프로바이더마다 UID가 달라도 태그(`calentask_id`/`X-CALENTASK-ID`)와 링크별 `ical_uid` 인덱스로 같은 활동에 귀속된다.
- Naver 리소스 경로: Calentask에서 만든 일정은 `<collection>/<activity_id>.ics`, 외부에서 온 일정은 원래 href를 쓴다. 모든 CalDAV href는 저장·비교 전 **`canonicalizeCalDavHref()`**(pathname 추출 + percent-encoding 정규화)를 반드시 통과시킨다.

---

## 3. DB 스키마 (Additive) · RLS · 백필

### 3.1 변경 목록

| 대상 | 변경 | Realtime |
|---|---|---|
| `calendar_connections` | 신규 | 아니오 |
| `calendar_connection_secrets` | 신규(정책 0개 + FORCE RLS) | 아니오 |
| `calendar_calendars` | 신규(watch 흡수) | 아니오 |
| `calendar_event_links` | 신규 | **아니오**(메타 폭풍 차단) |
| `calendar_sync_jobs` | 신규 | 예(진행률) |
| `calendar_sync_outbox` | 신규 | 아니오 |
| `activity_exdates` | 신규 | 예(다른 기기 즉시 반영) |
| `sync_rate_limits` | 신규(서버리스 N20 레이트 리밋, 정책 0개 + FORCE RLS) | 아니오 |
| `activities` | `content_updated_at timestamptz`, `content_origin_id uuid` 추가(기본값 없음 → 테이블 재작성·일괄 갱신 없음) | 기존 유지 |
| `sync_history` | `connection_id uuid`, `provider text default 'google'` 추가 | 기존 유지 |

### 3.2 DDL 핵심 (`supabase/migrations/20261202010000_hybrid_sync_expand.sql` 제안)

```sql
-- 1) 연결
create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google','naver_caldav')),
  status text not null default 'active' check (status in ('active','paused','needs_reauth')),
  engine_version smallint not null default 1 check (engine_version in (1,2)),
  account_ref_hash text,               -- sha256(provider 계정 식별자): 계정 교체 감지
  account_display text,                -- Google: 이메일 허용 / Naver: 마스킹('ab***')
  settings jsonb not null default '{}'::jsonb,      -- direction, conflictStrategy, routes[], importPolicy, exportPolicy, mirrorGate, propagateImportedReadOnly
  capabilities jsonb not null default '{}'::jsonb,  -- etag_reliable, reminders, ...
  lock_owner uuid,
  lock_expires_at timestamptz,
  rerun_requested boolean not null default false,
  generation bigint not null default 0,
  next_poll_at timestamptz not null default now(),
  last_pull_at timestamptz, last_push_at timestamptz,
  last_error text, consecutive_failures int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_connections_user_provider_key unique (user_id, provider)
);

-- 2) 비밀(서버 전용)
create table if not exists public.calendar_connection_secrets (
  connection_id uuid primary key references public.calendar_connections(id) on delete cascade,
  key_version smallint not null,
  iv_b64 text not null,          -- 12바이트
  tag_b64 text not null,         -- 16바이트
  ciphertext_b64 text not null,  -- JSON {refresh_token} | {username, password}
  updated_at timestamptz not null default now()
);

-- 3) 원격 캘린더(+watch)
create table if not exists public.calendar_calendars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  remote_key text not null,      -- Google: 정규화된 실제 calendarId('primary' 저장 금지) / CalDAV: canonicalizeCalDavHref() 적용된 collection href
  display_name text, color text,
  is_writable boolean not null default false,
  supports_vevent boolean not null default true,
  is_primary boolean not null default false,
  mirror_suspect boolean not null default false,
  sync_role text not null default 'ignore' check (sync_role in ('write','import','ignore')),
  is_default_write boolean not null default false,
  sync_token text, ctag text,
  full_resync_required boolean not null default true,
  last_synced_at timestamptz, removed_at timestamptz,
  watch_channel_id text, watch_resource_id text, watch_token_hash text, watch_expires_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint calendar_calendars_conn_remote_key unique (connection_id, remote_key),
  constraint calendar_calendars_write_requires_writable check (sync_role <> 'write' or is_writable),
  constraint calendar_calendars_default_requires_write check (not is_default_write or sync_role = 'write')
);
create unique index if not exists calendar_calendars_one_default_write
  on public.calendar_calendars (connection_id) where is_default_write;
create unique index if not exists calendar_calendars_watch_channel
  on public.calendar_calendars (watch_channel_id) where watch_channel_id is not null;
create index if not exists calendar_calendars_user on public.calendar_calendars (user_id);

-- 4) 이벤트 링크(시리즈 루트 단위)
create table if not exists public.calendar_event_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,
  remote_calendar_key text,             -- NULL = 위치 미확정(추측 금지)
  remote_event_id text not null,        -- Google event id / CalDAV canonical href
  ical_uid text,
  etag text, remote_updated_at timestamptz,
  base_snapshot jsonb, base_hash text,  -- NULL = 컷오버 전 레거시
  component_hashes jsonb not null default '{}'::jsonb,  -- {[OccKey]: {hash, googleInstanceId?}}
  raw_payload text,                     -- CalDAV 원본 .ics (최초 PUT 시에도 생성 .ics 저장)
  preserved_recurrence text[] not null default '{}',
  is_origin boolean not null default false,
  read_only boolean not null default false,
  sync_state text not null default 'synced'
    check (sync_state in ('synced','pending','error','conflict','remote_deleted','detached')),
  last_error text, last_error_at timestamptz,
  remote_apply_count int not null default 0, remote_apply_window_at timestamptz,  -- 진동 차단기
  legacy_synced_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists calendar_event_links_conn_activity on public.calendar_event_links (connection_id, activity_id);
create unique index if not exists calendar_event_links_conn_remote   on public.calendar_event_links (connection_id, remote_event_id);
create index if not exists calendar_event_links_user_activity on public.calendar_event_links (user_id, activity_id);
create index if not exists calendar_event_links_user_uid on public.calendar_event_links (user_id, ical_uid) where ical_uid is not null;
create index if not exists calendar_event_links_attention on public.calendar_event_links (connection_id, sync_state) where sync_state <> 'synced';

-- 5) 잡
create table if not exists public.calendar_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  kind text not null check (kind in ('SEED_PULL','SEED_PUSH','FULL','FORCE','RETRY')),
  status text not null default 'RUNNING' check (status in ('RUNNING','PAUSED','SUCCEEDED','FAILED','CANCELLED')),
  total int not null default 0, processed int not null default 0, synced int not null default 0,
  skipped int not null default 0, failed int not null default 0, not_bumped int not null default 0,
  failed_items jsonb not null default '[]'::jsonb, recent_log jsonb not null default '[]'::jsonb,
  error_message text, heartbeat_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), finished_at timestamptz
);
create unique index if not exists calendar_sync_jobs_one_active
  on public.calendar_sync_jobs (connection_id) where status in ('RUNNING','PAUSED');
create index if not exists calendar_sync_jobs_user_created on public.calendar_sync_jobs (user_id, created_at desc);

-- 6) Outbox (DONE 행은 즉시 삭제, 이력은 sync_history)
create table if not exists public.calendar_sync_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  connection_id uuid not null references public.calendar_connections(id) on delete cascade,
  activity_id uuid not null,            -- 시리즈 루트. FK 없음(영구 삭제 후에도 원격 삭제 수행)
  op text not null check (op in ('UPSERT','DELETE')),   -- 힌트. 워커는 현재 DB 상태로 판정
  force boolean not null default false,
  job_id uuid references public.calendar_sync_jobs(id) on delete set null,
  origin_connection_id uuid,
  remote_snapshot jsonb,                -- {remote_calendar_key, remote_event_id, ical_uid}
  status text not null default 'PENDING' check (status in ('PENDING','RUNNING','FAILED','SKIPPED','CANCELLED')),
  attempts int not null default 0, available_at timestamptz not null default now(),
  locked_by uuid, locked_at timestamptz, last_error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists calendar_sync_outbox_pending_key
  on public.calendar_sync_outbox (connection_id, activity_id) where status = 'PENDING';
create index if not exists calendar_sync_outbox_ready
  on public.calendar_sync_outbox (connection_id, available_at) where status = 'PENDING';
create index if not exists calendar_sync_outbox_user on public.calendar_sync_outbox (user_id);

-- 7) 회차 제외(EXDATE) — updated_at 컬럼 없음
create table if not exists public.activity_exdates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  activity_id uuid not null references public.activities(id) on delete cascade,  -- 반복 마스터
  original_start_time timestamptz not null,   -- 종일은 KST 자정으로 정규화
  source text not null default 'local' check (source in ('local','google','naver_caldav','legacy_backfill')),
  created_at timestamptz not null default now(),
  constraint activity_exdates_master_occurrence unique (activity_id, original_start_time)
);
create index if not exists activity_exdates_user_master on public.activity_exdates (user_id, activity_id);

-- 8) 서버리스 레이트 리밋 카운터 (N20: Naver 연결 테스트 대입 공격 프록시 방어, 서버 전용)
create table if not exists public.sync_rate_limits (
  bucket_key text primary key,          -- 예: 'naver_test:u:<uid>' | 'naver_test:ip:<sha256>'
  window_start timestamptz not null default now(),
  hit_count int not null default 1
);

-- 9) 기존 테이블 Additive
alter table public.activities
  add column if not exists content_updated_at timestamptz,
  add column if not exists content_origin_id uuid;
alter table public.sync_history
  add column if not exists connection_id uuid,
  add column if not exists provider text default 'google' check (provider in ('google','naver_caldav'));
create index if not exists idx_sync_history_connection on public.sync_history (connection_id) where connection_id is not null;

-- 10) Realtime 발행 (멱등 DO $$ + REPLICA IDENTITY FULL)
alter table public.calendar_sync_jobs replica identity full;
alter table public.activity_exdates replica identity full;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='calendar_sync_jobs') then
      alter publication supabase_realtime add table public.calendar_sync_jobs;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='activity_exdates') then
      alter publication supabase_realtime add table public.activity_exdates;
    end if;
  end if;
end $$;
```

- `updated_at` 트리거는 기존 `public.handle_updated_at()`을 **`updated_at` 컬럼이 있는 6개 신규 테이블**(`calendar_connections`, `calendar_connection_secrets`, `calendar_calendars`, `calendar_event_links`, `calendar_sync_jobs`, `calendar_sync_outbox`)에만 붙인다(`activity_exdates`와 `sync_rate_limits`에는 `updated_at`이 없으므로 부착 금지).
- `sync_history.calendar_id`는 기존 스키마상 `NOT NULL`이므로 연결 단위 이력 기록 시 `'ALL'` 또는 `'unknown'`을 넣고, Naver collection href는 반드시 `redactHref()`를 거쳐 저장한다(1.5 준수).

### 3.3 RLS · 권한

```sql
-- 공통 패턴: 사용자 본인 조회만 허용, 쓰기는 service_role(서버) 전용
alter table public.calendar_connections enable row level security;
drop policy if exists calendar_connections_select_own on public.calendar_connections;
create policy calendar_connections_select_own on public.calendar_connections
  for select to authenticated using ((select auth.uid()) = user_id);
-- calendar_calendars / calendar_event_links / calendar_sync_jobs / calendar_sync_outbox 동일(select own)

-- 비밀 · 레이트 리밋: 정책 0개 + FORCE + PUBLIC 포함 권한 전량 회수
alter table public.calendar_connection_secrets enable row level security;
alter table public.calendar_connection_secrets force row level security;
revoke all on public.calendar_connection_secrets from public, anon, authenticated;

alter table public.sync_rate_limits enable row level security;
alter table public.sync_rate_limits force row level security;
revoke all on public.sync_rate_limits from public, anon, authenticated;

-- 회차 제외: 사용자 RPC가 RLS 아래에서 쓰므로 소유 확인 포함
alter table public.activity_exdates enable row level security;
drop policy if exists activity_exdates_own on public.activity_exdates;
create policy activity_exdates_own on public.activity_exdates for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.activities a where a.id = activity_id and a.user_id = (select auth.uid())));
```

- **동기화 RPC**(`sync_*`)는 `revoke execute ... from public, anon, authenticated; grant execute ... to service_role`. Supabase는 `public` 스키마의 모든 비-트리거 함수를 PostgREST `/rpc/<fn>`로 노출하므로 이 회수가 **필수**다.
- **트리거 내부 헬퍼 함수**(`calentask_enqueue_sync(p_user, p_root, p_op)` 등): 비-트리거 `SECURITY DEFINER` 일반 함수이므로 PostgREST에 노출되지 않도록 **비노출 `private` 스키마에 생성하거나 `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` 적용**을 강제한다(누락 시 타인 Outbox에 `DELETE`를 주입하는 치명적 취약점이 된다).
- **사용자 RPC**(`recurrence_*`, `reset_all_activities`)는 `SECURITY INVOKER`로 만들어 RLS를 그대로 받고, `authenticated`에 EXECUTE를 준다.
- **search_path 통일**: 모든 신규 트리거 함수·내부 헬퍼·RPC에 **`set search_path = ''`**를 지정하고 내부 모든 테이블·함수를 `public.`으로 완전 수식한다.
- 사용자가 라우팅 등 설정을 바꿀 때는 서버 액션이 세션을 확인한 뒤 admin 클라이언트로 쓴다(연결 테이블에는 UPDATE 정책이 없다).

### 3.4 트리거 (경로 무관 적재 · N4)

```sql
create or replace function public.calentask_activity_content_changed(o public.activities, n public.activities)
returns boolean language sql immutable set search_path = '' as $$
  select (o.title, o.memo, o.start_time, o.end_time, o.is_all_day, o.recurrence_rule, o.reminders,
          o.deleted_at, o.type, o.parent_activity_id, o.original_start_time)
     is distinct from
         (n.title, n.memo, n.start_time, n.end_time, n.is_all_day, n.recurrence_rule, n.reminders,
          n.deleted_at, n.type, n.parent_activity_id, n.original_start_time) $$;
-- hex_color는 2.3 투영 제외 대상이므로 포함하지 않는다(색상 변경이 LATEST_WINS·Outbox를 오염시키지 않게 차단)

-- BEFORE INSERT/UPDATE: 콘텐츠가 바뀔 때만 시각·출처 갱신 (메타만 바꾸는 레거시 dual-write는 무영향)
create or replace function public.calentask_activities_content_clock() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.content_updated_at := now();
    new.content_origin_id := nullif(current_setting('calentask.sync_origin', true), '')::uuid;
  elsif public.calentask_activity_content_changed(old, new) then
    new.content_updated_at := now();
    new.content_origin_id := nullif(current_setting('calentask.sync_origin', true), '')::uuid;
  end if;
  return new;
end $$;
drop trigger if exists calentask_content_clock on public.activities;
create trigger calentask_content_clock before insert or update on public.activities
  for each row execute function public.calentask_activities_content_clock();
```

적재 함수 `private.calentask_enqueue_sync(p_user, p_root, p_op)` (또는 `public.` 생성 시 `REVOKE ALL ... FROM PUBLIC, anon, authenticated`) 규칙(`SECURITY DEFINER`, `SET search_path = ''`):
- GUC `calentask.outbox_suppress = 'on'`이면 아무것도 하지 않는다(로컬 전용 초기화 RPC만 사용).
- 대상: `engine_version = 2`, `direction ≠ IMPORT_ONLY`, `id IS DISTINCT FROM sync_origin`인 연결.
- **읽기 전용 구독 팬아웃 제외(2.5)**: 출처(`sync_origin`)가 있는 반입 변경 중 해당 원천 링크의 `read_only = true`이거나 원천 캘린더 `sync_role = 'import'`인 활동은 `settings.propagateImportedReadOnly = true`가 아니면 타 연결 Outbox에 적재하지 않는다.
- `UPSERT`: 루트가 없거나 `deleted_at IS NOT NULL`이면 건너뛴다(삭제 우선, 캐스케이드 순서 문제 제거). **`coalesce(type, 'EVENT') <> 'EVENT'`**(`TASK` 포함)도 건너뛴다(`EVENT→TASK` 전환은 `DELETE`로 적재).
- `DELETE`: 이 연결의 링크가 있고 `sync_state`가 `remote_deleted`·`detached`가 아닐 때만 적재하고, 링크 좌표를 `remote_snapshot`에 담는다.
- **2-step 쓰기 레이스 방지 + `ON CONFLICT` 보존 계약**: 서버 액션(`createActivity`·`updateActivity`·`processNiceImport`·템플릿 생성 등)은 `activities`와 `activity_category_map`을 별도 트랜잭션으로 쓴다. 트리거 적재 시 `available_at = now() + interval '1500 milliseconds'`(짧은 coalescing 창)를 부여해 카테고리 매핑 전에 다른 워커(웹훅/크론)가 미분류 상태로 먼저 집어 가는 레이스를 막고, 액션 완료 직후 `after()` 킥에서는 `sync_claim_outbox(p_ignore_coalesce => true)`로 즉시 소비한다. `ON CONFLICT (connection_id, activity_id) WHERE status = 'PENDING' DO UPDATE`는 다음과 같이 기존 잡 메타를 보존한다:
  - `op = excluded.op`, `origin_connection_id = excluded.origin_connection_id`
  - `job_id = coalesce(excluded.job_id, calendar_sync_outbox.job_id)`(트리거 적재 시 배치 잡 `job_id` 보존, 잡 적재 시 `job_id` 부여)
  - `force = (calendar_sync_outbox.force OR excluded.force)`
  - `remote_snapshot = coalesce(excluded.remote_snapshot, calendar_sync_outbox.remote_snapshot)`
  - `available_at = least(calendar_sync_outbox.available_at, excluded.available_at)`

트리거 배치(`activities`는 **루트 `parent_activity_id IS NULL`과 자식 `IS NOT NULL`을 엄격 분리**, `IF tg_op = 'INSERT' ... ELSIF ...` 명시 분기):

| 트리거 | 시점 | 적재 |
|---|---|---|
| `activities` AFTER INSERT/UPDATE (루트 `parent_activity_id IS NULL`) | 행 | `INSERT`: `deleted_at IS NULL AND coalesce(type,'EVENT')='EVENT'` → `UPSERT` / `UPDATE`: `(OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) OR (coalesce(OLD.type,'EVENT')='EVENT' AND NEW.type='TASK')` → `DELETE`, 이미 삭제된 행 갱신 무시, 그 외 `NEW.deleted_at IS NULL AND coalesce(NEW.type,'EVENT')='EVENT'` → `UPSERT`(복구·`TASK→EVENT` 포함) |
| `activities` **BEFORE DELETE** (루트 `parent_activity_id IS NULL`) | 행 | `DELETE` + 링크 스냅샷(FK 캐스케이드로 링크가 지워지기 **전에** 확보) |
| `activities` AFTER INSERT/UPDATE/DELETE (**자식 `parent_activity_id IS NOT NULL`**) | 행 | **항상 루트(`parent_activity_id`)에 대한 `UPSERT`만 적재**(자식 override의 soft-delete/하드 삭제/레거시 마커 삽입 시 절대 루트 `DELETE`를 적재하지 않는다. 루트 영구 삭제 CASCADE 시에는 `calentask_enqueue_sync`의 루트 부재 가드로 자동 무시) |
| `activity_category_map` AFTER INSERT/DELETE | 행 | 활동의 루트(`coalesce(parent_activity_id, id)`)를 `UPSERT`(라우팅 재계산, `assignCategoryToPendingActivity` 누락 해소) |
| `activity_exdates` AFTER INSERT/DELETE | 행 | 마스터(`activity_id`)를 `UPSERT` |

P1에는 `engine_version = 2` 연결이 0개이므로 트리거가 **적재하는 행이 0건**이다(동작 변화 0). 비상시에는 `alter table ... disable trigger <이름>`으로 끈다(데이터 무변경).

### 3.5 RPC 목록 (전부 `SET search_path = ''` + `public.` 완전 수식)

**PgBouncer + 트랜잭션 GUC 절대 규칙**: `sync_apply_remote`·`reset_all_activities`는 **단일 RPC 트랜잭션 내부에서만** `set_config(..., true)`(`is_local = true`)를 호출한다. `set_config(..., false)`(세션 레벨) 사용 및 HTTP 요청 간 분리 호출은 금지한다.

| RPC | 호출자 | 핵심 동작 |
|---|---|---|
| `sync_acquire_lease(conn, owner, ttl_s) → generation \| null` | 워커 | `lock_owner IS NULL OR lock_expires_at < now()`일 때만 획득(실패 시 `rerun_requested = true`). **획득 직후 크래시 고아 `status='RUNNING' AND (locked_by IS DISTINCT FROM owner OR locked_at < now() - interval '2 minutes')` 회수**: 동일 `(connection_id, activity_id)`에 `PENDING`이 있으면 `job_id`/`force`/`remote_snapshot`을 `PENDING`에 병합 후 고아 삭제, 없으면 `PENDING` 복귀 |
| `sync_renew_lease(conn, owner, ttl_s) → bool` | 워커(30초마다) | `lock_owner = owner`일 때만 연장 |
| `sync_release_lease(conn, owner) → rerun bool` | 워커 | `WHERE lock_owner = owner` CAS 해제(남의 리스를 풀지 않음) |
| `sync_apply_remote(conn, owner, gen, ops jsonb)` | 허브 | ① 연결 행 `FOR UPDATE`로 펜스 확인(불일치면 `FENCED` 예외) ② `set_config('calentask.sync_origin', conn, true)` ③ 활동(변경 필드만 패치)·override(종일 KST 자정 정규화)·exdate·카테고리 매핑·링크를 원자 적용 ④ 병합 결과 `M ≠ R` push-back은 `sync_origin` 필터를 우회해 `calendar_sync_outbox`에 직접 적재 |
| `sync_record_push(conn, owner, gen, results jsonb)` | 워커 | 펜스 확인 → 링크 갱신, dual-write 시 `IS DISTINCT FROM` 가드로 변경 시에만 레거시 `activities.google_*` 갱신, Outbox 행 삭제(DONE) 또는 상태 변경, 잡 카운터 증가(`WHERE status <> 'CANCELLED'`) 및 `NOT EXISTS (PENDING/RUNNING for job_id)` 시 `SUCCEEDED` 마감 |
| `sync_commit_cursors(conn, owner, gen, cursors jsonb)` | 워커 | 펜스 확인 → **성공(`complete = true`)한 캘린더 행만** `sync_token`·`ctag` 갱신(2.E-3) |
| `sync_claim_outbox(conn, owner, gen, n, p_ignore_coalesce bool default false) → rows` | 워커 | 크래시 고아 `RUNNING` 방어 회수 → `UPDATE ... WHERE id IN (SELECT ... WHERE status='PENDING' AND (p_ignore_coalesce OR available_at <= now()) ORDER BY id FOR UPDATE SKIP LOCKED LIMIT n) RETURNING` |
| `sync_enqueue_job(conn, kind, force) → job_id` | 서버 액션 | 활성 잡 UNIQUE 위반이면 기존 잡 반환. 루트(`parent_activity_id IS NULL AND coalesce(type,'EVENT')='EVENT' AND deleted_at IS NULL`, `SEED_PUSH`는 내보내기 정책 범위) 일괄 적재 후 실제 `job_id = J.id` 행 수로 `total` 확정 |
| `sync_reset_connection(conn) → generation` | 해제·초기화 | `generation + 1`, 리스 해제, 커서·Outbox·활성 잡 취소 → 실행 중 워커의 이후 커밋이 전부 거부됨 |
| `sync_check_rate_limit(bucket_key, window_s, max_hits) → {allowed, retry_after_s}` | 서버 라우트(`service_role`) | `sync_rate_limits`에서 슬라이딩/고정 창 카운터 원자 검사·갱신(`naver/test` 5회/10분 N20) |
| `recurrence_edit_occurrence(master, occ, patch, category_ids)` | 사용자 | 마스터 `FOR UPDATE` → 종일이면 `occ` KST 자정 정규화 → override upsert(`recurrence_rule = NULL` 강제), 같은 회차 `activity_exdates` **및 레거시 삭제 자식 마커(`deleted_at IS NOT NULL`) 동시 삭제(또는 승격 재활용)** |
| `recurrence_delete_occurrence(master, occ)` | 사용자 | 종일 `occ` KST 자정 정규화 → exdate 삽입, 같은 회차 활성 override soft-delete |
| `recurrence_split_series(master, occ, old_rrule, new_master jsonb, category_ids)` | 사용자 | 기존 마스터 RRULE 교체, 새 마스터 삽입. 형태(시각·요일·RRULE 패턴) 불변 시 `occ` 이후 override·exdate·레거시 삭제 마커를 새 마스터로 이관; 형태 변경 시 이후 override soft-delete 및 exdate·레거시 마커 정리 |
| `recurrence_delete_following(master, occ, old_rrule)` | 사용자 | 기존 마스터 RRULE 교체, `occ` 이후 override soft-delete, `occ` 이후 exdate 및 레거시 삭제 마커 정리 |
| `reset_all_activities(mode)` | 사용자 | 서버 액션이 `sync_reset_connection` → `teardown` → RPC 순서 조율. `local_and_disconnect`: suppress GUC + 활동·업로드 이력 삭제 / `remote_too`: 연결 링크 기준 원격 `DELETE` 잡(`calendar_sync_jobs`) 생성 + 활동 삭제(D2) |

RRULE 문자열 계산(COUNT 제거, UNTIL 형식)은 TS에서 하고 RPC에는 결과만 넘긴다(6.3).

### 3.6 무손실 백필 (`20261202020000_hybrid_sync_backfill.sql` 제안) — INSERT … SELECT만

```sql
-- B1. 레거시 Google 사용자 → 연결 행 (engine_version=1: 트리거 적재 대상 아님, 토큰 만료 계정도 포함)
insert into public.calendar_connections (user_id, provider, status, engine_version, account_display, settings)
select u.id, 'google',
       case when u.google_refresh_token is not null then 'active' else 'needs_reauth' end,
       1, u.google_email,
       jsonb_build_object(
         'legacy_settings', coalesce(u.google_sync_settings, '{}'::jsonb),
         'legacy_write_calendar_id', u.google_sync_calendar_id,
         'legacy_write_calendar_name', u.google_sync_calendar_name
       )
from public.users u
where u.google_refresh_token is not null or u.is_google_linked = true
on conflict (user_id, provider) do nothing;

-- B2. 링크(루트만, 원격 ID 중복은 활성·최신 1건만. 레거시 'primary'는 v2 첫 컷오버 때 실제 primaryId로 정규화)
insert into public.calendar_event_links
  (user_id, connection_id, activity_id, remote_calendar_key, remote_event_id, ical_uid,
   legacy_synced_at, is_origin, sync_state)
select distinct on (c.id, a.google_event_id)
  a.user_id, c.id, a.id, a.google_calendar_id, a.google_event_id, a.google_ical_uid,
  a.google_synced_at,
  a.google_event_id <> replace(a.id::text, '-', ''),            -- Google 발 여부
  case when a.deleted_at is not null then 'remote_deleted' else 'synced' end
from public.activities a
join public.calendar_connections c on c.user_id = a.user_id and c.provider = 'google'
where a.google_event_id is not null
  and a.google_event_id <> 'ACADEMIC_SHEET'
  and a.parent_activity_id is null
  and coalesce(a.type, 'EVENT') = 'EVENT'
order by c.id, a.google_event_id, (a.deleted_at is null) desc, a.google_synced_at desc nulls last, a.id
on conflict do nothing;

-- B3. EXDATE(삭제된 자식 = 회차 제외). 종일은 KST 자정 정규화(버그 5의 9시간 오차 흡수)
insert into public.activity_exdates (user_id, activity_id, original_start_time, source)
select ch.user_id, ch.parent_activity_id,
       case when m.is_all_day
            then (((ch.original_start_time at time zone 'Asia/Seoul')::date)::timestamp at time zone 'Asia/Seoul')
            else ch.original_start_time end,
       'legacy_backfill'
from public.activities ch
join public.activities m on m.id = ch.parent_activity_id
where ch.parent_activity_id is not null
  and ch.deleted_at is not null
  and ch.original_start_time is not null
on conflict (activity_id, original_start_time) do nothing;
```

**진단 쿼리(읽기 전용, 적용 전후 실행·결과 보관)**:
- D-1 `activities` 행 수와 `md5(string_agg(콘텐츠 컬럼, ...))`: 전후가 같아야 한다.
- D-2 활성 override 중복: 일반 `(parent_activity_id, original_start_time)` 중복 + **종일 마스터는 `(original_start_time at time zone 'Asia/Seoul')::date` 기준 논리 중복**(버그 5 잔재)까지 함께 점검한다.
- D-3 같은 `(user_id, google_event_id)`를 가진 루트 중복 건수(B2에서 탈락한 건 = 진단 목록).
- D-4 `activity_category_map`의 타인 카테고리 참조 건수(S4 영향 범위).
- D-5 EXDATE 마커 수 대 `activity_exdates` 수.
- D-6 활성 override와 exdate가 같은 회차에 공존하는 건수(R2 잔재 → "EXDATE 우선"으로 표시).

**B5. 활성 override UNIQUE (P2 마이그레이션, 편집 RPC와 같은 배포)**:

```sql
do $$ begin
  if not exists (
    select 1 from public.activities
    where parent_activity_id is not null and deleted_at is null and original_start_time is not null
    group by parent_activity_id, original_start_time having count(*) > 1) then
    create unique index if not exists activities_active_override_unique
      on public.activities (parent_activity_id, original_start_time)
      where parent_activity_id is not null and deleted_at is null and original_start_time is not null;
  else
    raise notice '활성 회차 예외 중복이 있어 UNIQUE 인덱스를 보류함. 진단 D-2 검토 후 사용자 승인 하에 정리';
  end if;
end $$;
```

중복이 있으면 정리(최신 1건만 남기고 나머지 soft-delete)는 **데이터 변경**이므로 사용자 승인을 받은 뒤 별도로 실행한다.

### 3.7 Expand-and-Contract 매트릭스

| 레거시 | P1 Expand | P2~P4 이행 | P5 Contract(승인 후) |
|---|---|---|---|
| `users.google_refresh_token` | 유지 | v2는 secrets 우선 읽기, 없으면 레거시를 읽고 암호화 저장(lazy). 새 OAuth는 양쪽에 쓰기 | "비밀 미이관 0건" 확인 → 백업 → NULL 처리 → 이후 컬럼 제거(별도 승인) |
| `users.google_sync_settings`·`google_sync_calendar_*` | B1이 `legacy_settings`·`legacy_write_calendar_*`로 복사 | v2 첫 실행 때 `routes`·캘린더 역할(`is_default_write`)로 변환(멱등). 레거시는 읽기 전용 | 컬럼 정리 |
| `users.google_channels`·`google_channel_*` | 유지 | v2 컷오버 때 모든 캘린더 재watch(토큰 해시). 웹훅은 v2 조회 실패 시 v1 경로로 대체 | 정리 |
| `users.google_sync_token`·`sync_lock_*` | 유지 | v2는 사용하지 않음(C9) | 정리 |
| `activities.google_event_id`·`google_calendar_id`·`google_ical_uid` | B2가 링크로 복사 | v2가 생성·이동 때만 **dual-write**(`IS DISTINCT FROM` 가드로 실제 값 변경 시에만 기록, 롤백용) | dual-write 중단, 화면 읽기를 링크로 전환 완료 후 정리 |
| `activities.google_synced_at`·`google_content_hash` | `legacy_synced_at`으로 복사 | v2는 쓰지 않음 | 정리 |
| 삭제된 자식 행(EXDATE 마커) | B3이 복사 | 화면 전개는 **합집합**(exdates ∪ 삭제 자식)으로 읽음. 반복 RPC는 exdate와 함께 **정제된 레거시 마커**(필요 컬럼만, 링크 컬럼 복사 금지 — N12)를 dual-write(롤백용). 복원·분할 시 레거시 마커도 동시 정리·이관 | dual-write 중단 → 마커 행 정리(승인) |
| `google_sync_jobs` | 동결(읽기 전용 이력) | v2 잡은 `calendar_sync_jobs` | 보존 또는 정리 |

---

## 4. 기존 Google 엔진 결함 수정 · 보안 강화

### 4.1 6대 버그

| # | 결함 | 해소 |
|---|---|---|
| 1 | `updated_at` 트리거 오염으로 `LATEST_WINS`가 모바일 수정을 되덮음(`google-calendar.ts:2113-2119`) | 1차 판정을 base 3-way로 바꾼다. 시각은 같은 필드 충돌에만 쓰고, 기준은 `content_updated_at`(콘텐츠 변경 시에만 갱신) |
| 2 | `events.update`(PUT)로 외부 속성 증발(`:764`) | `events.patch` + `If-Match`. `extendedProperties.private`는 우리 키만 병합 |
| 3 | `primary` 별칭과 `writableCalendarIds` 불일치(`:405-418`) | `calendar_calendars.remote_key`에 **정규화된 실제 ID만** 저장한다. 쓰기 집합은 `sync_role='write'` 행 |
| 4 | `applyDelta`가 `deleted_at`·해시를 반영하지 않음(`:2237-2263`) | 2.4 삭제·복구 표. 해시·base는 링크에 저장 |
| 5 | 종일 반복 예외 9시간 오차와 `google_calendar_id` 누락(`:2432-2434`) | `OccKey`(종일 = KST 날짜) 단일 함수. 예외는 루트 링크로 귀속하므로 자식 행에 캘린더 ID가 필요 없다 |
| 6 | `renew-watch` 1일 1회 제약, `CRON_SECRET` 의존, `assignCategory` 누락 | 임계 36시간(N1), 활성 Google 연결 전체를 만료 임박 순으로 청크 처리. `CRON_SECRET`는 유지(외부 크론 공용). 카테고리 배정은 map 트리거로 자동 적재 |

### 4.2 보안 S1~S4

- **S1 (P0 즉시)**: 데이터를 바꾸지 않는 열 단위 권한으로 막는다.
  ```sql
  do $$ declare sel text; upd text; deny text[] := array[
      'google_refresh_token','google_sync_token','google_channels','google_channel_id',
      'google_resource_id','google_channel_expiration','sync_lock_at','sync_rerun_requested'];
  begin
    select string_agg(quote_ident(column_name), ', ') into sel from information_schema.columns
     where table_schema='public' and table_name='users' and column_name <> all (deny);
    select string_agg(quote_ident(column_name), ', ') into upd from information_schema.columns
     where table_schema='public' and table_name='users'
       and column_name <> all (deny || array['id','is_google_linked','google_email','google_name','google_avatar_url','created_at']);
    execute 'revoke select, update on public.users from public, anon, authenticated';
    execute format('grant select (%s) on public.users to authenticated', sel);
    execute format('grant update (%s) on public.users to authenticated', upd);
  end $$;
  ```
  **무중단 배포 순서 강제**: `profile.ts:13`이 `select('*')`를 쓰므로 **반드시 P0 코드를 먼저 배포한 뒤 P0 SQL GRANT + `NOTIFY pgrst, 'reload schema';`를 실행**해야 `42501 permission denied` 장애가 나지 않는다.
  함께 고칠 코드: `getUserProfile()`(`profile.ts:11-15`)의 `select('*')`를 명시 컬럼으로 바꾸고 `adminClient`로 `hasGoogleToken: boolean`과 **`hasGoogleChannel: boolean`**을 계산해 반환한다. `GoogleSyncTab.tsx:47`(`google_refresh_token`)과 **`:68`(`google_channel_id`)** 모두 이 파생 필드로 교체한다. (`users` 20+곳 전수 점검 결과 그 밖의 클라이언트 쿼리는 모두 허용 열임.) 앞으로 `users`에 열을 추가하면 GRANT도 명시해야 한다(체크리스트).
- **S2**: 4.6.
- **S3**: 4.7.
- **S4 (P0)**:
  ```sql
  drop policy if exists "Users can manage own activity tags." on public.activity_category_map;
  create policy "Users can manage own activity tags." on public.activity_category_map for all to authenticated
    using (exists (select 1 from public.activities a where a.id = activity_id and a.user_id = (select auth.uid()))
       and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid())))
    with check (exists (select 1 from public.activities a where a.id = activity_id and a.user_id = (select auth.uid()))
       and exists (select 1 from public.categories c where c.id = category_id and c.user_id = (select auth.uid())));
  ```
  기존 위반 행은 지우지 않는다. 보이지 않게만 되며, 진단 D-4로 확인한다.

### 4.3 파괴·해제 경로 D1~D5 (+N18)

| # | 처리 |
|---|---|
| D1 | **P0**: `getDeletedActivities`·`emptyTrash`에 `parent_activity_id IS NULL` 조건을 즉시 적용해 EXDATE 마커 노출·오삭제(`TrashView` 30일 자동 만료 정리 포함)를 차단하고, **`emptyTrash` 삭제 전에 `google_event_id` 힌트를 수집해 `deleteActivityFromGoogle` 확인 사살**을 수행한다. v2: 영구 삭제는 BEFORE DELETE 트리거가 원격 삭제 확인(스냅샷)을 적재 |
| D2 | `reset_all_activities(mode)` 두 갈래만 제공한다. ① "Calentask에서만 지우고 외부 연동 해제"(권장 기본, 재수입 부활 없음) ② "연결된 외부 일정도 삭제". "지우되 동기화 유지"는 재수입을 부르므로 제공하지 않는다. 서버 액션이 `sync_reset_connection` → `teardown` → `reset_all_activities` + `upload_history` 삭제를 조율하며, `mode='remote_too'` 대량 삭제는 `calendar_sync_jobs`로 연결해 60초 한도를 넘겨도 이어 처리한다 |
| D3 | 해제 순서: `sync_reset_connection`(세대 증가) → `teardown`(Google은 `channels.stop` 후 `revokeToken`) → 연결 행 삭제(캘린더·링크·Outbox·잡·비밀 캐스케이드). P2~P4 dual-write 기간에는 `google-unlink` 시 `users.google_*`·`activities.google_*` 레거시 컬럼도 함께 초기화해 v1 롤백 오염을 막는다. `sync_history`는 `connection_id` 스냅샷으로 남긴다. OAuth 콜백에서 `account_ref_hash`가 바뀌면 기존 연결을 해제한 뒤 새로 시드한다 |
| D4 | 계정 삭제(`delete-account/route.ts`) 순서 강제: ① 모든 연결 `sync_reset_connection` → ② `teardown` → ③ **`DELETE FROM public.calendar_connections WHERE user_id = $1`** → ④ `admin.deleteUser` (동시 CASCADE 중 `activities BEFORE DELETE` 트리거와 Outbox의 FK 충돌 차단) |
| D5 | `invalid_grant`·401은 `status='needs_reauth'`로만 표시한다(토큰·설정 일괄 삭제 금지, `calendar.ts:895-902` 대체). 단건 연결 끊기는 링크를 `detached`로 남겨 재연결을 막는다(삭제하면 다음 pull에 태그로 다시 붙는다) |
| N18 | 로그인 콜백(`auth/callback`)은 v2부터 동기화 토큰을 쓰지 않는다. P0에서는 **기존 값이 없을 때만** 쓰도록 바꾼다. 동기화 해제는 `unlinkIdentity`를 호출하지 않는다. 로그인 신원 해제는 프로필의 별도 기능으로 둔다 |

### 4.4 누락 경로 2.D

- **트리거 적재 + `after()` 킥 통일**: `restoreActivity`·`assignCategoryToPendingActivity`·`deleteCategory`·`processNiceImport`·`deleteUploadHistoryWithActivities`·`createActivityFromTemplate`·`updateActivityTemplate` 및 반복 RPC 액션은 DB 트리거가 Outbox에 적재한다(3.4). 단 DB 트리거만으로는 워커가 즉시 깨어나지 않으므로 위 **모든 쓰기 서버 액션 끝에 `after(() => kickUserConnections(userId, 'write'))`를 부착**하고 `revalidatePath`와 admin 조회를 통일한다.
- **`updateCategory`는 동기화 비대상**: 색상은 투영 제외(2.3)이고 `categories`에는 트리거가 없으므로 `updateCategory`는 외부 동기화를 일으키지 않음을 명시한다.
- **`deleteCategory` 순서**: `categories` DELETE(→ `activity_category_map` CASCADE 트리거 발화) **직전에** `calendar_connections.settings.routes`에서 삭제된 `categoryId`를 먼저 제거한다.
- `privacyMapping` 원본 유실은 투영 마스킹과 필드 단위 패치(2.3)로 해소한다.
- 읽기 전용 구독 캘린더: `calendar_calendars.is_writable = false` 또는 `link.read_only`면 push·드롭 대상에서 원천 제외하고, 타 프로바이더 1-hop 팬아웃도 기본 차단하며(2.5), UI에 잠금 배지를 단다.
- `CALENTASK_WINS`가 수입을 막는 문제(`:1781`): P0에서 조기 리턴을 제거하고 `applyDelta:2113`의 기존 매칭 행에만 로컬 우선(`pushBackIds.push`) 분기를 둔다(v2에서는 C6 표대로 해소).
- `pushBackToGoogle` 25건 절단(`:1903`): v2에서는 Outbox가 전량 처리한다. P0에서는 25건씩 반복한다.
- `getSyncedActivitiesTreeAction`의 `categories.color`를 `hex_color`로 고친다(P0).
- `getPendingActivities`: `parent_activity_id IS NULL AND coalesce(type, 'EVENT') = 'EVENT'`로 거르고, v2부터는 "링크의 `is_origin = true`이면서 카테고리 없음"(Google과 Naver 통합) 조건으로 바꾼다.
- 동기화 대상 경계: `coalesce(activities.type, 'EVENT') = 'EVENT'`만. `'ACADEMIC_SHEET'` 가짜 링크 3곳(`calendar.ts:391`, `calendarMonth.ts:94/106`, **`academicData.ts:397`**)은 `calendar_source === 'academic'` 분기로 바꾼다.

### 4.5 Google 어댑터 전송 규칙

1. 목적지 = route 배열에서 **첫 번째로 매칭되는** 카테고리의 캘린더(배열 순서 = 사용자 우선순위). 매칭이 없고 현재 위치가 쓰기 캘린더면 그 자리를 유지하고, 아니면 기본 쓰기 캘린더(RC-3·RC-5 계승). 레거시 `remote_calendar_key = 'primary'` 링크는 v2 첫 컷오버에서 실제 `primaryCalendarId`로 정규화한다.
2. 링크가 없으면 `events.insert`(id = `toGoogleEventId(activity.id)`, 409 tombstone이면 `patch status=confirmed`로 부활). 링크가 있으면 위치가 다를 때 `events.move`(쓰기 캘린더끼리만, 이동 시 회차 인스턴스 ID 캐시 무효화) → `events.patch` + `If-Match: link.etag`.
3. 412: `events.get`으로 원격을 읽어 허브 병합 → 1회 재시도. 다시 실패하면 Outbox `available_at`을 미루고 `attempts + 1`.
4. 회차: `events.instances`에서 `timeMin`/`timeMax`는 이미 다른 날짜로 이동된 예외(override)를 놓치므로 Google 공식 **`originalStart`** 파라미터(`showDeleted = true`, 종일은 `YYYY-MM-DD`, 시간은 RFC3339)로 조회한다. 조회한 `googleInstanceId`는 `component_hashes[OccKey]`에 `{ hash, googleInstanceId }`로 캐시해 2회차 수정부터는 즉시 `events.patch({ eventId: googleInstanceId })`한다. exdate는 instance `delete`, 복원된 회차는 instance `patch status=confirmed`로 처리하며, `component_hashes`가 같으면 생략한다. 마스터 → instance 순서로 처리한다(R5① 정렬 역전 해소).
5. `recurrence` 배열 = 우리 RRULE + `preserved_recurrence`(RDATE 등). **v2 Google push에서는 마스터 `recurrence` 배열에 `EXDATE`를 쓰지 않고 instance `delete`로 통일**한다(외부 유입 `EXDATE`는 `activity_exdates`로 파싱됐으므로 복원 시 마스터 `recurrence`에서도 해당 `EXDATE`를 제거한다).
6. FORCE: `calentask_resend` nonce를 찍는다(투영 제외). `not_bumped` 집계를 유지한다(`PRD_SYNC_RELIABILITY` R1-a 계승).
7. `eventType ≠ default` 수입 차단과 `Event type cannot be changed` 영구 오류의 SKIPPED 처리를 유지한다.
8. 중복 정리(`reconcileGoogleDuplicates`)는 v2에서 **읽기 전용 진단**만 제공한다. 삭제는 위험 구역의 수동 버튼으로만, 상한 20을 유지한다.

### 4.6 웹훅 · watch 채널 (S2, N1)

- 등록: 캘린더 행마다 `channelId = sync-<uuid>`, `token = base64url(32바이트 난수)`. DB에는 `sha256(token)`만 저장하고 `resource_id`·`expires_at`도 기록한다.
- 수신 검증: `x-goog-channel-id`로 캘린더 행과 연결 상태를 함께 조회 → **`calendar_connections.engine_version = 2 AND status = 'active'`** 검증(`paused`/`needs_reauth`면 200 `ignored`) → `timingSafeEqual(sha256(x-goog-channel-token), watch_token_hash)` → `x-goog-resource-id` 일치 → 만료 전인지 확인. 하나라도 어긋나면 200 `ignored`(재시도 중지).
- `x-goog-resource-state`: `sync`면 200. `not_exists`면 캘린더 `removed_at` 기록, 채널 정리, 해당 route를 "대상 없음"으로 표시. `exists`면 **해당 캘린더만** 증분 pull을 킥한다(tombstone이 보이면 연결 전체로 승격).
- 갱신: 만료 36시간 안쪽이면 새 채널을 먼저 등록한 뒤 기존 채널 `channels.stop`. 일 1회 크론 + 포커스 킥 + 수동 새로고침에서 수행한다.
- 레거시 호환: v2 조회에서 못 찾고 `engine_version = 1` 연결이면 기존 경로로 처리한다(P5에서 제거).

### 4.7 OAuth state / Host (S3)

- 시작: 32바이트 nonce → 쿠키(`const cookieName = isProd ? '__Host-cal_oauth' : 'cal_oauth'`, `HttpOnly`, `secure: isProd`, `SameSite=Lax`, `Path=/`, 10분)에 `{nonce, userId, provider}`를 `CALENDAR_SECRET_KEY_V1` HKDF 파생 키로 HMAC 서명해 저장한다(로컬 `http://localhost:3000` Safari 호환). `state = nonce`.
- 콜백: 쿠키 서명 검증 → `state === nonce` → 세션 사용자 = 쿠키 `userId` → 쿠키 즉시 삭제 → 코드 교환.
- `redirect_uri`와 리다이렉트 origin은 서버 환경변수 `SITE_URL ?? NEXT_PUBLIC_SITE_URL`(허용 목록: 운영 URL, `http://localhost:3000`)에서만 만든다. `Host`·`x-forwarded-host` 헤더는 쓰지 않는다(`google/sync/route.ts:14-19`, `google/callback/route.ts:12-14`, `auth/callback/route.ts`의 리다이렉트).
- 성공 리다이렉트는 `/?panel=integrations&result=google_linked`로 하고, `CalendarClient`가 처리한 뒤 쿼리를 제거한다(8.1).

---

## 5. Naver CalDAV 구현 스펙

### 5.1 모듈

```
src/lib/caldav/            (모든 파일 첫 줄 import 'server-only')
  client.ts      fetch 기반 WebDAV(PROPFIND·REPORT·PUT·DELETE), Basic 인증, 타임아웃 10초, 동시성 3
  xml.ts         multistatus 파싱(fast-xml-parser 등 경량 파서), 네임스페이스 정규화
  discovery.ts   principal → calendar-home-set → 컬렉션 목록
  ics.ts         ical.js 래퍼: parse·patch·build·투영
  adapter.ts     NaverCalDavAdapter (CalendarSyncAdapter 구현)
src/lib/sync/              hub.ts, merge.ts, projection.ts, worker.ts, secrets.ts, google/adapter.ts
```

- 라우트 핸들러는 `export const runtime = 'nodejs'`. 기존 `scripts/poc-naver-caldav.mjs`를 요청 형식의 참고 구현으로 삼는다.
- `tsdav` 같은 범용 클라이언트는 쓰지 않는다. 쓰는 요청은 6종뿐이라 직접 구현하는 편이 의존성과 번들이 작다.

### 5.2 연결 · 탐색 (`POST /api/calendar/connections/naver/test`)

- 로그인 사용자 전용, **DB 기반 레이트 리밋**(`sync_rate_limits` + `sync_check_rate_limit` RPC, 사용자·IP당 10분에 5회, N20 — Vercel 서버리스 멀티 인스턴스에서도 정확히 동작하도록 인메모리 Map 대신 DB 카운터 사용). 입력은 아이디(shortId)와 앱 비밀번호.
- `PROPFIND /`(`current-user-principal`) → principal `PROPFIND`(`calendar-home-set`) → home `PROPFIND Depth:1`(`displayname`, `resourcetype`, `supported-calendar-component-set`, `current-user-privilege-set`, `CS:getctag`, `DAV:sync-token`, `calendar-color`). collection href는 모두 `canonicalizeCalDavHref()`로 정규화한다.
- 응답: 캘린더 목록(별칭 이름, VEVENT 지원, 쓰기 가능, 미러 의심) + 가져오기·내보내기 미리보기 건수(기간 창 `calendar-query` 건수만, 본문 미전송). 비밀번호를 저장하지 않으며 응답에도 넣지 않는다.
- 저장(`POST /api/calendar/connections/naver`): 연결·비밀(암호화)·캘린더 행 생성 → `SEED_PULL`·`SEED_PUSH` 잡 생성. 다시 받은 자격 증명으로 탐색을 재검증한 뒤에 저장한다.

### 5.3 특이점 ① — 쓰기 응답 ETag 없음 + `If-Match` 불일치 500

- **`If-Match`를 보내지 않는다**(`capabilities.conditional_write = false`가 기본이며, P-6 결과로만 바꾼다).
- 생성: `PUT <collection>/<name>.ics` + `If-None-Match: *` → 201/204. 성공 직후 **내가 생성해 보낸 `.ics` 문자열(또는 1회 `GET` 결과)을 `raw_payload`에 바로 저장**해 다음 수정 시 `SEQUENCE++` 기점을 확보한다. 412(이미 존재)면 GET으로 읽어 허브 병합 후 갱신 경로로 간다.
- 갱신 전 **신선도 확인**: 컬렉션 `PROPFIND Depth:0 getctag`가 `calendar_calendars.ctag`와 다르면 같은 리스 안에서 그 캘린더의 증분 pull을 먼저 하고 병합한 뒤 PUT한다. **PUT이 끝난 직후 `getctag`를 맹목적으로 읽어 덮어쓰지 않는다**(PUT 도중 네이버 앱에서 다른 일정 B가 함께 수정됐을 때 `sync-token` 커서 전진 없이 `ctag`만 새 값으로 올리면 다음 폴링이 `ctag` 동일로 즉시 종료해 일정 B가 영구 누락된다):
  - **기본(옵션 A, 단순·무누락)**: PUT 후 `ctag`를 갱신하지 않고, 다음 폴링의 `sync-collection` 1회에서 내가 방금 PUT한 href를 `base_snapshot` 비교로 에코 0건 스킵한다.
  - **최적화(옵션 B, 선택)**: PUT 배치 끝에서 `REPORT sync-collection(previous_sync_token)`을 1회 호출해 반환된 href가 전부 방금 PUT한 href의 부분집합일 때만 새 `sync_token`과 `ctag`를 함께 커밋한다(다른 href가 섞여 있으면 즉시 pull 처리).
- 잔여 위험: ctag 확인과 PUT 사이(약 150ms)에 다른 기기가 고친 내용은 다음 pull에서 3-way로 수습한다. 같은 필드면 충돌 정책을 적용하고 이력을 남긴다. 개인 캘린더 규모에서는 허용 가능한 위험으로 보고 문서화한다.
- ETag는 PROPFIND·REPORT의 `getetag`에서만 모은다. 같다는 이유로 변경 없음을 판정하지 않는다(N7). 변경 판단은 sync-collection 소속과 본문 투영 비교로 한다.
- 500 처리: 지수 백오프로 최대 3회 → 그래도 같은 리소스에서 나면 해당 링크만 `error`(루프 금지). 연결 전체에서 500이 연속 10회면 `paused` + 배너.

### 5.4 특이점 ② — 초기 시드 후 증분 전환

1. **토큰 메모리 선확보(`complete = true` 후 DB 커밋)**: `PROPFIND Depth:0 DAV:sync-token`과 `getctag`를 먼저 읽어 **워커 메모리에만 보관**한다(DB에 먼저 커밋하면 시드 도중 타임아웃·재개 시 증분으로 넘어가 데이터 누락). 시드 스캔 중 발생한 변경은 다음 증분에서 잡히며 중복 적용은 멱등이다.
2. **시드**: `REPORT calendar-query`(VEVENT `time-range`: 과거 1년 ~ 미래 2년, Google 창과 동일 — 단 P-5 확장 실측에서 과거 시작 반복 마스터가 누락되면 반복 별도 조회 또는 필터 조정) + `getetag` + `calendar-data`. 응답이 크면 href만 받고 `calendar-multiget`을 50건씩 나눈다(P-7 미지원 시 단건 GET 동시성 3 폴백). **`complete = true`로 시드가 완료된 캘린더에 한해 1단계에서 확보한 `sync_token`·`ctag`를 `sync_commit_cursors`로 DB 저장**한다.
3. **초기 정합 정책(N6)**: 가져오기 범위(`전체 창` / `오늘 이후`(기본) / `안 함`), 내보내기 범위(`전체 창` / `오늘 이후`(기본) / `안 함`). 시드 매칭은 2.4 순서 + 지문으로 기존 사본을 링크해 중복 생성을 막는다.
4. **증분**: `REPORT sync-collection`(`sync-level 1`, `getetag`) → 200 항목은 multiget(또는 GET 폴백), 404 항목은 삭제 증거. 새 토큰은 `sync_commit_cursors`(성공 캘린더만)로 저장한다.
5. **토큰 무효**(403/409 `valid-sync-token`): `full_resync_required = true` → 재시드. **안 보이는 항목을 삭제하지 않는다**(R-1). 링크는 있는데 재시드에 없는 항목만 개별 GET으로 404를 확인한 뒤 삭제한다.
6. 매 폴링은 ctag 확인 1회(캘린더당 1요청)로 시작하고, 같으면 즉시 끝낸다.

### 5.5 `ical.js` `raw_payload` 패치 규칙

- 외부 발 일정이든 Calentask 발 일정이든 **마지막 pull(또는 최초 PUT)의 원본**을 `ICAL.parse` → 변경 필드만 교체한다: `SUMMARY`, `DESCRIPTION`, `DTSTART`/`DTEND`(`TZID=Asia/Seoul` 또는 `VALUE=DATE`), `RRULE`, `EXDATE`, override `VEVENT` 추가·삭제·수정. 그다음 `SEQUENCE + 1`, `DTSTAMP`·`LAST-MODIFIED` 갱신, `X-CALENTASK-ID` 보장 → `toString()`.
- 보존 대상: `ATTENDEE`, `ORGANIZER`, `LOCATION`, `VALARM`(P-4 결과에 따라), `VTIMEZONE`, `X-*`, 모르는 속성 전부.
- 새로 만드는 일정: `VCALENDAR`(`PRODID:-//Calentask//KO`, `VERSION:2.0`) + `VTIMEZONE Asia/Seoul`(고정 +0900, 표준시 1개) + `VEVENT`.
- 번들 불변식: 같은 `UID`, override는 `RECURRENCE-ID`의 값 형식이 마스터 `DTSTART`와 같아야 한다(DATE / DATE-TIME + TZID). **같은 회차에 `EXDATE`와 활성 `RECURRENCE-ID` VEVENT를 함께 두지 않는다.** 겹치면 EXDATE를 남기고 override를 뺀 뒤 이력에 경고를 남긴다.
- 파서가 실패하는 원본은 그 링크만 `error`로 두고, 덮어쓰지 않는다(원본을 잃지 않음).

### 5.6 오류 분류

| 응답 | 분류 | 처리 |
|---|---|---|
| 401 | auth | 연결 `needs_reauth`, 배너 "앱 비밀번호 재설정", Outbox는 보존 |
| 403 | 리소스 쓰기 권한이 없으면 permanent, WAF 의심이면 transient | 리소스 단위 SKIPPED / 연결 백오프 |
| 404/410 | 삭제 증거(GET·DELETE) | DELETE면 성공 처리 |
| 412 | 생성 충돌 | 갱신 경로로 전환 |
| 429/503/500 | transient | 백오프(최대 3회), `Retry-After` 준수 |
| 207 안의 개별 오류 | 항목 단위 | 해당 항목만 실패 |

### 5.7 Next.js 16 번들링 (Next.js 16.2.6 문서 확인 완료)

- `node_modules/next/dist/docs/` 확인 결과: `serverExternalPackages: ['ical.js']`는 Route Handler·Server Components 번들에서 `ical.js`를 제외해 Node 런타임 네이티브 모듈 로딩을 사용하며, `after` (`next/server`)는 Server Functions·Route Handlers에서 응답 이후 라우트의 `maxDuration` 한도까지 실행된다. `runtime = 'nodejs'` 및 `maxDuration`은 Route Segment Config 표준 옵션으로 지원된다(`dynamic = 'force-dynamic'`은 `cacheComponents` 미활성 환경에서 유효).
- 경계 강제: `ical.js`와 `fast-xml-parser`는 서버 컴포넌트·라우트(`import 'server-only'`) 및 순수 `*Core` 테스트 경로에서만 import하고, `next.config.ts`에 `serverExternalPackages: ['ical.js']`를 적용한다. 클라이언트 번들에 들어가지 않았는지는 `next build` 산출물(`.next/static/chunks/`)로 검증한다.
- 화면 전개(`expandActivities`)는 클라이언트에서도 돌므로 `rrule`만 쓴다(`ical.js` 금지).

---

## 6. 반복 일정 — 시리즈 루트 동기화

### 6.1 데이터 표현

- 마스터: `activities`(`recurrence_rule` NOT NULL, `parent_activity_id` NULL).
- 회차 수정(override): `activities`(`parent_activity_id = 마스터`, `original_start_time = OccKey`[종일 KST 자정 정규화], **`recurrence_rule = NULL` 강제**). 활성 override는 회차당 1개(B5 UNIQUE).
- 회차 삭제: `activity_exdates`. 레거시 삭제 자식 행은 P5 전까지 합집합으로 읽는다.
- 링크: 마스터 1행. 회차 상태는 `component_hashes[OccKey]`.
- 자식은 언제나 **마스터를 부모로** 가리킨다(자식의 자식 없음). 모든 편집 RPC는 `coalesce(parent_activity_id, id)`로 마스터를 먼저 찾는다(R3① 해소).

### 6.2 편집 계약

| 범위 | 수정 | 삭제 |
|---|---|---|
| `THIS_EVENT` | `recurrence_edit_occurrence`: 기존 override가 있으면 갱신, 없으면 생성(중복 INSERT 금지, R1). 같은 회차의 `activity_exdates` **및 레거시 삭제 자식 마커(`deleted_at IS NOT NULL`, 종일은 KST 날짜 기준)를 함께 삭제 또는 승격 재활용**(복원 회차 영구 숨김 방지) | `recurrence_delete_occurrence`: exdate 삽입 + 활성 override soft-delete(R2 상호 배타) |
| `THIS_AND_FOLLOWING` | `recurrence_split_series`: 마스터 RRULE을 회차 직전까지로 자르고(COUNT 제거, 6.3) 새 마스터를 만든다. 시작 시각·요일·RRULE 패턴이 그대로면 이후 override·exdate·레거시 삭제 마커를 새 마스터로 **이관**한다(R3④). **일정 형태가 함께 바뀌면** 이후 override를 soft-delete하고 exdate·레거시 마커를 정리(사전 경고). 첫 발생이면 `ALL_EVENTS`로 승격(N11) | `recurrence_delete_following`: 자르기 + 이후 override soft-delete + 이후 exdate·레거시 삭제 마커 정리. 첫 발생이면 `ALL_EVENTS` 삭제 |
| `ALL_EVENTS` | 제목·메모·카테고리만 바뀌면 예외를 유지한다. **일정 형태(DTSTART·RRULE)가 바뀌면** 더는 유효하지 않은 override를 soft-delete하고 exdate·레거시 마커를 정리한다. 사전에 "개별 수정 N건이 초기화됩니다"를 경고한다 | 마스터 soft-delete. 자식은 "고아 숨김" 규칙(6.6)으로 화면에서 사라지고, 원격은 시리즈 전체 삭제(Google 마스터 delete / CalDAV 리소스 DELETE) |

전송은 언제나 **루트 단위**다. 자식을 고쳐도 트리거가 루트로 적재하고, 어댑터는 번들 전체를 보고 필요한 호출만 한다.

### 6.3 RRULE 규칙 (`src/lib/sync/rrule.ts` 공용)

- `truncateBefore(rrule, occ, isAllDay)`: `COUNT`가 있으면 제거하고 `UNTIL`로 바꾼다(COUNT와 UNTIL 공존 금지, R3②). 종일이면 `UNTIL=YYYYMMDD`(KST 전날), 시간 일정이면 `UNTIL=<occ − 1초 UTC>Z`(R3③).
- `rrule` v2.8.1 직렬화 보정: `new RRule({ until }).toString()`은 항상 `UNTIL=YYYYMMDDTHHMMSSZ`를 출력하므로, 종일 일정 직렬화 시 `UNTIL=YYYYMMDD` 형식으로 후처리하고, 역파싱·전개 시에는 KST 해당 일 끝(`YYYYMMDDT235959Z` 가짜 UTC)으로 변환한다.
- 새 마스터에 남은 횟수가 있으면 `COUNT = 원래 COUNT − 앞쪽 발생 수`.
- **KST 전개(N15)**: `DTSTART`·`UNTIL`뿐 아니라 **`rule.between(rangeStart, rangeEnd, true)`에 넘기는 `rangeStart`·`rangeEnd`도 똑같이 +9시간 이동**해 가짜 UTC로 전개한 뒤 결과를 −9시간으로 되돌린다(`rangeStart`/`rangeEnd`를 안 옮기면 매월 1일 00:00~08:59 KST 및 말일 15:00~23:59 KST 회차가 누락된다). `BYDAY`·`BYMONTHDAY`가 KST 날짜 기준으로 맞는다(R5⑤).
- 복합 RRULE(`BYSETPOS`, 다중 `BYDAY` 등)은 문자열을 보존한다. UI가 표현할 수 없는 규칙이면 사용자가 직접 변경할 때만 "고급 반복 — 이 화면에서 편집하면 단순화됩니다" 경고를 띄운다(R5⑥).
- 전개 인스턴스 ID는 `${masterId}_${epochMs}`다. 마스터 ID는 `id.split('_')[0]`으로만 파싱한다(`slice(0,5).join('-')` 제거).

### 6.4 Google 매핑

- 수입: 마스터의 `recurrence`에서 RRULE 1줄 → `recurrence_rule`, EXDATE 줄 → `activity_exdates`(source=`google`), 그 밖의 줄 → `preserved_recurrence`(N9). 취소된 instance → exdate, 수정된 instance → override(부모 카테고리 상속, 2.D).
- 전송: 4.5-4·5.

### 6.5 CalDAV 번들

- 수입: 같은 UID 안에서 `RECURRENCE-ID`가 없는 VEVENT를 마스터로, 있는 VEVENT를 override(`STATUS:CANCELLED`면 exdate)로, `EXDATE`를 exdate로 읽는다. RDATE는 `preserved_recurrence`. **외부에서 `RECURRENCE-ID;RANGE=THISANDFUTURE`가 유입되면** 분할 지원 전까지 `raw_payload` 원본을 보존하고 해당 링크를 `sync_state = 'conflict'`(편집 보호)로 표시해 덮어쓰기 손상을 막는다.
- 전송: 5.5 번들 불변식에 따라 단일 PUT.

### 6.6 `expandActivities` 수정

1. `DTSTART`·`UNTIL`·`rangeStart`·`rangeEnd` 모두 +9h KST 부동 전개(6.3).
2. 제외 집합 = `activity_exdates` ∪ 삭제된 자식(P5 전 합집합). 종일 마스터는 `occurrence.getTime()` 밀리초 직접 비교 대신 **KST `OccKey`(`YYYY-MM-DD`)**로 예외·EXDATE를 매칭한다(버그 5 UTC/KST 9시간 오차 잔재 방어). **EXDATE가 override를 이긴다.**
3. 같은 회차에 활성 override가 여럿이면 `coalesce(content_updated_at, updated_at)`이 최신인 것 하나만 선택한다(B5 전 과도기).
4. **고아 자식 숨김**: 부모가 조회 집합에 없는(삭제됐거나 반복이 해제된) 자식은 단독 일정으로 그리지 않는다(`expandActivities.ts:60-64` 대체, R4).
5. 월간 쿼리(`calendarMonth.ts`)와 `getActivities`에 `activity_exdates` 조회를 추가한다.

---

## 7. 동시성 제어 · Vercel Hobby 무료 운영

### 7.1 연결 리스 (Fencing)

- 획득·연장·해제는 3.5 RPC를 쓴다. TTL 90초, 30초마다 연장, 해제는 소유자 CAS.
- **pull·push 모두** 이 리스 안에서 돈다(연결당 동시 실행 1개). 커서·링크·활동 반영은 전부 `(owner, generation)` 펜스를 확인하는 RPC로만 커밋한다.
- 해제·재설정·계정 교체는 `generation + 1` → 이미 돌고 있는 워커의 커밋은 `FENCED`로 거부되고 결과는 버려진다(2.E-1).
- 레거시 `users.sync_lock_at`의 "finally에서 무조건 null"(`google-calendar.ts:1752-1755`)은 v1 전용으로 남겨 두고 P5에서 제거한다.

### 7.2 Outbox

- 적재는 트리거(3.4), 소비는 `sync_claim_outbox`. 연결당 리스가 있으므로 claim 경합은 원칙적으로 없고 SKIP LOCKED는 방어용이다.
- **크래시 고아 `RUNNING` 회수**: `sync_acquire_lease` 성공 직후와 `sync_claim_outbox` 선두에서 `status = 'RUNNING' AND (locked_by IS DISTINCT FROM owner OR locked_at < now() - interval '2 minutes')`인 고아 행을 회수한다(같은 활동 `PENDING` 행이 이미 있으면 `job_id`/`force`/`remote_snapshot` 병합 후 고아 삭제, 없으면 `PENDING` 복귀 — 타임아웃/OOM으로 인한 영구 교착 방지).
- 재시도: transient는 `available_at = now() + min(2^attempts × 15초, 30분) + 지터`, 최대 8회 → `FAILED`(UI의 "실패 N건 다시 시도"). permanent는 `SKIPPED`(재시도 없음, 이유 기록). auth는 연결 `needs_reauth`(Outbox 보존).
- 워커는 `op`를 믿지 않고 **현재 DB 상태**로 판정한다. 루트가 있고 삭제되지 않았으면 UPSERT, 없거나 삭제됐으면 DELETE(스냅샷 사용).
- 성공하면 행을 삭제한다(무한 증가 방지). 연결당 대기 행은 (연결, 루트) UNIQUE라서 활동 수를 넘지 않는다.

### 7.3 잡 (배치)

- `sync_enqueue_job(conn, kind)`: 활성 잡 UNIQUE 위반이면 기존 잡을 반환한다(TOCTOU 제거). 루트 ID를 Outbox에 **일괄 적재**해 `job_id`를 붙인다(`total` = 실제 `job_id`가 부여된 행 수). 적재 시점의 집합이 스냅샷이므로 OFFSET 밀림이 없다.
- 진행률·완료 전이: 워커가 `sync_record_push`에서 카운터를 증가시킨다(최대 2초 또는 10건마다 반영해 Realtime 부하를 줄임). 해당 `job_id`의 `PENDING`/`RUNNING` Outbox 행이 0건(`NOT EXISTS`)이면 잡을 `SUCCEEDED`(`finished_at = now()`)로 마감하고, 데드라인 중단 시 잔여 `PENDING`이 있으면 `PAUSED`로 전환한다. 취소는 `status='CANCELLED'` + 해당 `job_id`의 대기 Outbox를 `CANCELLED`. 반영은 언제나 `WHERE status <> 'CANCELLED'`.
- 종류: `SEED_PULL`(초기 가져오기), `SEED_PUSH`(초기 내보내기, 정책 범위), `FULL`(변경분), `FORCE`(강제 재전송: Google nonce, Naver 무조건 PUT), `RETRY`(실패 항목).

### 7.4 워커 흐름 · 시간 예산

```
runConnectionSync(connId, reason)
  gen = sync_acquire_lease(connId, owner, 90) ; 없으면 return (rerun 표시됨)
  try:
    repeat (최대 3회, rerun_requested 동안):
      // reason === 'write'는 push 우선 수행(Google 전체 캘린더 pull 선행 금지; Naver는 PUT 대상 캘린더 ctag만 확인; rerun_requested·412·ctag 불일치 시에만 pull)
      if direction != EXPORT_ONLY and (reason != 'write' or rerun_requested):
        pull (ctag/토큰 → 정규화 → 허브 병합 → sync_apply_remote → sync_commit_cursors)
      if direction != IMPORT_ONLY:
        push (claim(ignoreCoalesce = reason == 'write') 20건씩 → 번들 → adapter → sync_record_push)
      데드라인 근접 시 중단 → 남은 Outbox 유지, 잡은 PAUSED
      30초마다 sync_renew_lease
  finally: sync_release_lease(connId, owner)
```

- 소프트 데드라인은 `maxDuration`의 약 75~80%다. 웹훅·킥·폴 라우트는 `maxDuration = 60`(데드라인 45초), 잡 라우트는 `300`(데드라인 `SYNC_JOB_SOFT_DEADLINE_MS` 기본 240초, 현행 `exportJob.ts:28` 유지). **`maxDuration = 300`은 Vercel Hobby에서 Fluid Compute 활성화가 전제**이므로 배포 체크리스트에서 활성화 여부를 반드시 확인한다(미활성 시 `SYNC_JOB_SOFT_DEADLINE_MS=45000` 폴백).
- `after()` 안에서 실행한다(응답 후 계속). 대량 시드는 진행 모달이 활성 잡에 `POST /api/calendar/sync/job { connectionId, action: 'resume' }`을 5초 간격으로 보내 이어 받는다(현행 PAUSED 이어 받기 패턴 계승).

### 7.5 킥 소스 · 폴링 전략

| 경로 | 주기·조건 | 동작 |
|---|---|---|
| 서버 액션 쓰기 후 | 즉시(`after`) | 사용자의 v2 연결마다 `runConnectionSync('write')`(push 우선, `p_ignore_coalesce=true`; Google 전체 pull 생략, Naver는 대상 캘린더 `getctag` 경량 확인만) |
| Google 웹훅 | 이벤트 | 해당 캘린더 증분 pull + push |
| 앱 포커스·복귀 | **쿨다운 90초** | `POST /api/calendar/sync/kick {reason:'focus'}` → `UPDATE calendar_connections SET next_poll_at = now() + 90초 WHERE next_poll_at <= now() RETURNING`으로 원자 획득한 연결만 실행. 클라이언트는 진행 중 요청이 있으면 다시 보내지 않는다 |
| 수동 새로고침 | 쿨다운 무시, 10초 디바운스 | 같은 엔드포인트 `reason:'refresh'`. `changedCount > 0`이면 토스트 1줄 |
| Vercel 크론 | 1일 1회(현행 `0 3 * * *`) | 45초 예산 내 기아 방지 순위 처리: ① **`watch_expires_at ASC NULLS FIRST` 순 Google 채널 갱신(36시간 임계) 전원 우선** → ② 남은 예산으로 `last_pull_at ASC NULLS FIRST` 연결별 안전망 pull → ③ 만료/완료 Outbox·레이트 리밋 행 정리 |
| 외부 무료 크론(선택) | 15~30분 | `GET /api/cron/sync-poll`(`Authorization: Bearer CRON_SECRET`). `next_poll_at`이 지난 연결을 오래된 순으로 동시성 3, 45초 안에서 처리 |

- 외부 크론 1순위는 **Supabase Cron(`pg_cron` + `pg_net`)** 으로 같은 엔드포인트를 호출하는 방식이다(외부 서비스 추가 없음). 대안은 GitHub Actions schedule이다. 비공개 저장소의 무료 분 한도를 고려하면 30분 주기를 권장한다. 둘 다 크론 비밀값 등록이 필요하므로 **사람이 설정**한다.
- 화면 반영: pull이 `activities`·`activity_exdates`를 바꾸면 기존 Realtime 구독이 자동 반영한다. 링크 상태는 팝오버를 열 때 조회한다.
- Vercel Hobby의 정확한 한도(Fluid Compute, 함수 최대 실행 시간, 크론 정밀도, 월 호출 수)는 착수 시 공식 문서 원문으로 다시 확인한다. 설계는 "크론 1일 1회, 정밀도 보장 없음, 함수 300초(Fluid 미활성 시 60초) 이하"만 가정한다.

### 7.6 Realtime 폭풍 차단

- v2는 `activities`를 **콘텐츠가 실제로 바뀔 때만** 쓴다. 링크·Outbox는 비발행이다.
- 남는 메타 갱신은 dual-write(`IS DISTINCT FROM` 가드로 ID가 실제로 바뀔 때만 기록)뿐이며 P5에서 사라진다.
- 발행 누락 테이블(`academic_events`, `activity_templates` 등)은 별도 점검 항목으로 두고, 이번 범위에서는 `activity_exdates`·`calendar_sync_jobs`만 추가한다.

---

## 8. UI/UX 변경 요구사항

### 8.1 진입·프로필 일원화·전역 알림 바
- 사이드바(`CalendarClient.tsx:497-507`), `MobileSidebar.tsx:313-320`(`isCalendarMenuOpen` 배열 업데이트 포함), 헤더(`CalendarHeader.tsx:385-410`)의 "구글 캘린더"를 **"외부 캘린더 연동"** 하나로 바꾼다(헤더 타이틀 `"외부 캘린더 연동 센터"`).
- `useCalendarStore.ts`: `ViewMode`에 `'integrations'`를 도입하고 `persist.merge`에서 기존 로컬 스토리지의 `'google_sync'`를 `'integrations'`로 자동 마이그레이션한다.
- OAuth 결과 쿼리(`?panel=integrations&result=google_linked|error=...`)는 Next.js App Router 프리렌더링 오류 방지를 위해 `<Suspense>` 내부 전용 컴포넌트(`IntegrationQuerySync`) 또는 `useEffect`의 `window.location.search` 파싱으로 처리한다. 과도기 구 콜백(`?tab=profile&success=google_linked`, `?tab=profile&error=...`)도 함께 수용한 뒤 허브를 열고 토스트를 띄우며 `router.replace('/', { scroll: false })`로 쿼리를 제거한다.
- `SettingsModal.tsx:76` → `ProfileTab.tsx`에 `onNavigateIntegrations={() => { onOpenChange(false); setViewMode('integrations') }}` 콜백을 전달한다. `ProfileTab.tsx:324-423`의 `linkIdentity` 섹션은 **[외부 캘린더 연동 요약 카드 (Google/Naver 상태 배지 + 연동 센터로 이동)]**와 별도 하위 항목 **[로그인 계정 연결(Google 로그인)]**(N18, `identity_already_linked` 에러는 로그인 신원용으로 유지)으로 분리한다.
- **모바일 전역 경고 바(`CalendarHeader.tsx:520` 보완)**: `CalendarHeader` 우측 슬롯이 `hidden md:flex`라 모바일에서 경고 칩이 숨겨지므로, 헤더 하단에 **모바일·데스크톱 공용 슬림 상태 배너**를 신설한다(`needs_reauth` 401 우선 → `mirrorGate === 'pending'` "중복 표시 가능" 칩). 동시에 데스크톱 사이드바, `MobileSidebar`, `BottomNavigation.tsx`의 `더보기` 아이콘 우상단에 주황/빨간 상태 dot을 표시한다.
- **네이티브 팝업 퇴출**: `GoogleSyncTab`, `AdvancedSyncSettingsModal`, `SyncHistoryTab`의 `alert`/`confirm`/`prompt`는 모두 iOS PWA 호환 `Dialog` + `sonner` 토스트로 교체한다.

### 8.2 허브 2카드 · 기존 Google 사용자 무중단 전환
- **무중단 전환 원칙**: 기존 Google 단독 사용자가 업그레이드 후 첫 진입 시 **Google 카드가 최상단(1번)에 `연결됨(Active)` 상태**로 기존 캘린더·라우팅을 그대로 표시한다(재인증·재설정 요구 없음). Naver CalDAV 카드는 2번에 `선택 사항 · 미연동` 상태로 두고 *"기존 Google 경유 위젯을 그대로 유지할 수 있으며, 네이버 직접 양방향 동기화가 필요할 때만 연결하세요"* 안내를 둔다. `engine_version 1 → 2` 컷오버 중(C9 최초 1회 재동기화)에는 `"동기화 엔진 업그레이드 확인 중(일정 삭제·중복 없음)"` 인라인 상태만 표시한다.
- **허브 2카드 구성(`GoogleSyncTab.tsx` → `CalendarIntegrationsHub.tsx` 권장)**: `grid-cols-1 md:grid-cols-2` 세로/2열 스택(`:419` `whitespace-nowrap` 제거). 각 카드에 상태(연결됨 / 재인증 필요 / 일시중지 / 오류), 계정 표시(Google 이메일 / Naver 마스킹 `ab***`), 마지막 동기화, **대기 N·실패 N**, `[지금 동기화]` `[고급 설정]` `[연결 해제 ▾]`(원격 일정 유지 / 함께 삭제)를 둔다.
- **`isGooglePrimary` 동기화 해제 허용(`GoogleSyncTab.tsx:240`)**: N18 원칙에 따라 Google 로그인 가입자도 캘린더 동기화 해제 버튼을 노출하고, 확인 다이얼로그에 *"Google 로그인은 유지되며 캘린더 동기화만 중단됩니다"*를 명시한다.
- **`useSyncJobStore`**: 단일 `job`/`notifiedJobId`/`isSubmitting` 슬롯을 연결별 구조(`jobsByConnection: Record<string, CalendarSyncJob>`, `activeConnectionId`, `notifiedJobIds: Set<string>`, `submittingByConnection: Record<string, boolean>`, `hasAnyInFlightJob` 셀렉터, 연결 해제 시 `clearConnectionJob`)로 확장한다.

### 8.3 Naver 온보딩 마법사 · 에러 카피 · 경량 비밀번호 재설정
1. **안내**: 2단계 인증 → 애플리케이션 비밀번호 발급(메뉴 경로 문구는 구현 시 네이버 도움말 원문으로 확인) 3단계 인라인 가이드.
2. **입력·검증**:
   - 아이디: 앞뒤 공백 trim, `@naver.com` 붙여 입력 시 자동 제거 + 힌트(*"@naver.com 없이 아이디만 입력합니다"*), 소문자 정규화, 영문/숫자/`_`/`-` 4~20자 검증.
   - 앱 비밀번호: `type="password"`, `autoComplete="new-password"`, `data-1p-ignore`, 붙여넣기 허용(공백·하이픈 자동 제거), **평문 재노출 금지**(저장 전후 마스킹 유지, 저장 전송 후 클라이언트 state 즉시 초기화) → `[연결 테스트]`.
   - Step 4→5 저장 재검증 실패(5.2) 시 Step 3·4에서 고른 캘린더/범위 선택값을 **유지한 채** Step 2로 복귀해 비밀번호만 재입력하게 한다.
3. **캘린더 선택**: 이름, 쓰기 가능, VEVENT 지원, **미러 의심 경고**, 기본 쓰기 캘린더 라디오, 가져오기 토글.
   - **VEVENT 지원 0개**: *"연동할 수 있는 네이버 일정 캘린더를 찾지 못했습니다. 네이버 캘린더(calendar.naver.com)에 한 번 접속해 기본 캘린더를 만든 뒤 [다시 불러오기]를 눌러 주세요."* + 다음 단계 비활성화.
   - **쓰기 가능(`is_writable`) 0개**: 기본 쓰기 라디오 비활성화 + *"쓰기 가능한 캘린더가 없어 '가져오기 전용'으로 연결됩니다."* 자동 전환 안내.
4. **초기 정합(N6)**: 가져오기·내보내기 범위 + 미리보기 건수("네이버 일정 37건 가져옴 / Calentask 일정 112건 내보냄 / 같은 일정으로 보이는 9건은 연결만 함"). 미리보기 건수 조회가 타임아웃/실패해도 진행을 막지 않고 *"일정 건수 미리보기를 불러오지 못했습니다. 동기화는 바로 시작할 수 있습니다."* + `[건수 다시 확인]`을 제공한다.
5. **시작**: 연결별 진행 모달 → 완료 후 Google이 활성이면 게이트 단계(8.4)로 자동 진입.
- **에러 코드별 사용자 카피 표**:

| 상황 / HTTP 코드 | 사용자 표시 카피 | UI 후속 동작 |
|---|---|---|
| `401` 인증 실패 | "네이버 아이디 또는 애플리케이션 비밀번호가 올바르지 않습니다. 네이버 일반 비밀번호가 아니라 **2단계 인증 → 애플리케이션 비밀번호**에서 발급한 비밀번호를 입력해 주세요." | 비밀번호 칸 포커스 + 발급 가이드 자동 펼침 |
| `403` 권한/차단 | "네이버 CalDAV 접근이 거부되었습니다. 네이버 계정의 2단계 인증 활성화 및 외부 앱 접근 허용 상태를 확인해 주세요." | 안내 링크 + 재시도 |
| `429` 내부 리밋(5회/10분, N20) | "연결 테스트 요청이 너무 많습니다. **N분 M초** 후 다시 시도해 주세요." | 카운트다운 동안 버튼 비활성화 |
| `429` 네이버 서버 제한 | "네이버 서버에서 일시적으로 요청을 제한했습니다. 1~2분 후 다시 시도해 주세요." | 30초 쿨다운 후 활성화 |
| `504` / 10초 타임아웃 | "네이버 캘린더 서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요." | 입력값 유지, 즉시 재시도 |
| `500`/`502`/`503` 서버 오류 | "네이버 캘린더 서버가 일시적으로 불안정합니다. 몇 분 뒤 다시 시도해 주세요." | 입력값 유지, 재시도 |
| 오프라인(`!navigator.onLine`) | "인터넷 연결이 끊어져 있습니다. 네트워크를 확인한 뒤 다시 시도해 주세요." | `online` 시 경고 자동 해제 |
| 네트워크/프록시 오류 | "Calentask 서버와 통신하지 못했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요." | 재시도 |

- **앱 비밀번호 재설정 경량 모달**: 저장 후 비밀번호는 되보여 주지 않으며, 카드 또는 401 배너의 `[앱 비밀번호 재설정]`을 누르면 5단계 마법사가 아닌 **단일 모달**(기존 마스킹 아이디 + 새 앱 비밀번호 + `[검증 및 저장]`)을 연다. *"기존 캘린더 선택·카테고리 매핑·대기 중인 동기화 N건은 모두 보존되며, 앱 비밀번호만 안전하게 교체됩니다."* 안심 문구를 표시하고, 아이디를 변경해 `account_ref_hash`가 달라진 경우(D3) *"다른 네이버 계정으로 변경하면 기존 네이버 연동 설정과 링크가 초기화되고 새로 동기화됩니다."* 확인 모달로 분기한다. 성공 즉시 `status='active'`로 바꾸고 401 배너 해제 및 대기 Outbox를 drain한다.

### 8.4 삼각 루프 게이트 양방향 · 미니 가이드 · 중복 복구 · `WidgetGuideModal`
- **양방향 게이트 진입(N19)**:
  - **경로 A (Google 활성 → Naver 추가)**: Naver 마법사 시드 잡 완료 직후 **"중복 방지 확인"** 모달 자동 진입.
  - **경로 B (Naver 활성 → Google 추가)**: Google OAuth 완료(`?panel=integrations&result=google_linked`) 후 최초 Google 시드 잡 완료 직후 동일한 **"중복 방지 확인"** 모달 자동 진입.
  - 확인 전까지 `mirrorGate.status = 'pending'`을 유지하고 허브 카드 및 헤더 슬림 배너에 `"중복 표시 가능 · 확인 필요"` 칩을 상시 노출(탭 시 게이트 모달 재오픈).
- **네이버 앱 Google 구독 해제 미니 가이드(3탭)**: `[iOS 앱]` / `[Android 앱]`(`네이버 캘린더 앱 → ☰ 메뉴 → ⚙️ 설정 → 외부 캘린더(캘린더 계정) → 연결된 Google 계정 → 연동 해제` *(최신 메뉴명은 구현 시 실기 확인)*), `[PC 웹]`(`calendar.naver.com → 좌측 캘린더 목록 하단 ⚙️ 설정 → 외부 캘린더 관리 → Google 구독 해제`) 안내 + `□ 네이버 캘린더에서 Google 구독을 해제했거나 원래 연결하지 않았습니다` 체크박스 → `[확인 완료]` / `[나중에 확인]`.
- **`[네이버에 일정이 두 개씩 보이나요?]` 중복 복구 시트**: 허브 및 고급 설정 Danger 탭에 배치한다. ① **표시 중복(가장 흔함)**: 데이터 삭제 없이 네이버 앱 Google 구독 해제 가이드 연결 ② **실제 데이터 중복**: Google(`[중복 사본 진단]` 읽기 전용 미리보기 → 수동 삭제 상한 20) / Naver·교차 중복(2.4 매칭 2단계 `duplicate` 진단 목록 노출).
- **`WidgetGuideModal.tsx:15-147` 데이터 주도 리팩터**:
  - `GoogleSyncTab.tsx:163-169` 차단 조건을 `!isGoogleLinked` → `!hasAnyActiveConnection`으로 완화한다(Naver 단독 사용자 진입 허용).
  - `syncMode: 'google_only' | 'naver_direct' | 'both'` prop을 추가하고, `renderMockup()`(`:1091-1106`)의 `currentStep < 3` / `currentStep - 3` 하드코딩을 제거해 각 step 객체가 `mockup: { kind: 'setup' | 'warning' | 'ios' | 'android' | 'desktop'; step: number }`를 갖도록 바꾼다(`syncMode`/`type` 변경 시 `currentStep = 0` 리셋).
  - `naver_direct`: Google 계정 추가 단계 제거(총 6단계), iOS 마지막 단계(`:59`) 문구를 `"구글 연동 캘린더"` → `"Calentask와 연동한 네이버 캘린더"`로 변경.
  - `both`: Google 계정 추가 단계 대신 **"주의: 네이버 앱에 Google 계정을 추가하지 마세요(이미 추가했다면 해제)"** 경고 단계/콜아웃을 둔다.

### 8.5 `AdvancedSyncSettingsModal` 프로바이더 스위처 · `routes` 우선순위 · Naver 이동
- **스위처 & 저장 레이스 방지**: 모달 헤더 하단에 `[Google] [Naver CalDAV]` 스위처를 둔다(미연결 탭은 `"미연결"` 배지 + `[허브에서 연결하기]`). `isSaving || isMigrating || isChangingDefault || isClearing || isReconciling` 중에는 스위처 전환을 잠그고, 프로바이더 변경 시 `requestSeqRef`로 지연 응답 덮어쓰기를 차단한다.
- **모바일 저장·실패 배지(`:383, 388`)**: `hidden sm:flex`를 해제해 모바일에서도 아이콘+짧은 텍스트를 노출하고, 누락된 `saveMessage === '저장 실패'` 빨간 배지 + `[재시도]`를 추가한다.
- **Core 탭**:
  - 충돌 전략 3종(`LATEST_WINS` / `CALENTASK_WINS` / `REMOTE_WINS`) 모두 노출(`:434-437`). `CALENTASK_WINS` 설명을 *"같은 일정을 양쪽에서 동시에 고쳤을 때만 Calentask 내용을 유지합니다(외부 새 일정 수입은 유지)"*로 수정한다(C6).
  - 수신 범위(`:440-508`): `calendar_calendars.sync_role` 토글 리스트로 통합. `mirror_suspect === true` 캘린더는 기본 `ignore` + 활성화 시 중복 경고 확인.
- **Group 탭 — `routes` 우선순위 & `privacyMapping`**:
  - **우선순위 UI 해소(`:234-253`)**: 캘린더 카드 자체 상하 드래그 + 카드 내 카테고리 순서를 `settings.routes` 배열로 직렬화해 각 카테고리에 `#1, #2, ...` 전역 우선순위 배지를 표시하고(같은 캘린더 내 `arrayMove` 시에도 즉시 저장), 상단에 접이식 **"다중 카테고리 우선순위(위쪽 우선)"** 보조 정렬 리스트(모바일 화살표/드래그)를 함께 둔다.
  - **`privacyMapping`("바쁨")**: 자물쇠 버튼(`:885-887`)에 `공개` / `🔒 바쁨으로 숨김` 라벨·툴팁과 36~44px 터치 타깃을 적용하고, 상단에 *"비공개('바쁨') 설정은 현재 선택한 프로바이더에만 적용됩니다"*를 명시한다.
  - **capability 분기 & 드롭 타깃**: `is_writable === false` 구독 캘린더는 Group 탭 드롭 타깃에서 제외한다. Naver(`canCreateCalendar: false`, `canEditCalendarMeta: false`)에서는 `[새 캘린더 그룹 생성]`과 톱니바퀴 메타 편집을 숨기고 `[캘린더 목록 새로고침]` + *"새 캘린더 추가·이름·색상 변경은 네이버 캘린더에서 진행한 뒤 새로고침하세요"* 안내를 둔다.
  - **Google 톱니바퀴(`:830`) & 하단 바(`:693`)**: 수동 위치 `div`를 Shadcn `<Popover>`(collision-aware)로 교체해 잘림을 없애고, `:693`의 `whitespace-nowrap`을 제거해 줄바꿈을 허용한다.
  - **그룹 이동 `migrationPrompt` 보강(`:255-267, 713-734`)**: `oldCalendarId` 계산 시 `primary` 대신 실제 **`is_default_write`** 캘린더를 쓰고 캘린더 → `unassigned` 이동도 포함한다. 드롭 직후 `previewRouteMigration`으로 *"기존 일정 **N건**이 `[A]` → `[B]` 캘린더로 이동합니다"*를 보여 주며(N=0이면 스킵), `[네, 기존 N건도 이동]` / `[아니오, 새 일정부터 적용]` / **`[취소(원래 위치로)]`**(`localGroups` 롤백) 3선택지를 둔다. **Naver 이동은 Outbox/잡 경유(`PUT 새 컬렉션 → 성공 확인 → DELETE 기존 컬렉션`)**로 실행하며 10건 초과 시 백그라운드 잡으로 핸드오프한다.
- **문구 분기**: 네이버-구글 미러 전제 문구(`:466, 529-544, 590-594, 677`)를 `syncMode`에 맞게 분기한다.

### 8.6 `EventDetailPopover` 진단·스켈레톤 · 전 뷰 읽기 전용 잠금
- **요약 객체(`calendar_is_summary === true`) 편집 보호(P0 포함)**: 월간 뷰(`CalendarClient.tsx:201-208`, `calendarMonth.ts:94`)에서 요약으로 열릴 때 동기화 섹션은 `"미연동"` 대신 스켈레톤을 보여 주고, 메모/첨부 유실을 막기 위해 **상세 로드 완료 전 `[편집]` 버튼을 비활성화(또는 클릭 시 상세 로드 await 후 열기)**한다. 로드 실패 시 무한 스켈레톤 대신 `"상세·동기화 정보를 불러오지 못했습니다 [다시 시도]"` 폴백을 둔다.
- **2줄 컴팩트 진단 & 모바일 오버플로우 해소**: `EventDetailPopover.tsx:88` 카드에 `max-h-[85dvh] flex flex-col`, 본문(`:127`)에 `flex-1 min-h-0 overflow-y-auto`를 적용해 헤더·푸터를 고정한다. `type === 'TASK'` 또는 연동 0개일 때는 경고 대신 1줄 축약/생략한다. 각 연결 행(최대 2개)은 `[G/N 아이콘 + 캘린더명(truncate) + 상태 배지(동기화됨/대기/오류/확인 필요/읽기 전용/분리됨) + ↻ 재전송 + ⋮(이 일정 연동 끊기/다시 연결)]` + 2줄 `[마지막 동기화 / 오류 요약]`으로 구성한다.
- **단건 `재전송` 낙관적 갱신**: `google_event_id`가 있으면 버튼을 숨기는 동작(`:157-188`)과 클릭 시 `closeEventDetail()`(`:66`)을 제거한다. `rootId = event.parent_activity_id || event.id.split('_')[0]`로 호출하고, 팝오버를 유지한 채 해당 프로바이더 행만 독립 스피너 + `대기 중` 배지로 전환했다가 완료 시 `['activitySyncLinks', rootId]`, `['activities']`, `['calendar-month']`를 함께 무효화한다(`useSyncJob.ts:76`, `queryDependencies.ts:8`).
- **읽기 전용(`read_only`) 잠금 UX 일관 적용**: `EventDetailPopover`, `AddEventDialog`, `DeleteConfirmDialog`에 `🔒 읽기 전용` 배지와 *"읽기 전용 외부 캘린더 일정입니다. 수정·삭제는 Calentask에만 반영되며 원격 변경 시 덮어쓰일 수 있습니다."* 경고를 둔다. `CalendarEventSummary.isReadOnly`를 `MonthlyView`(모바일 1줄 셀은 `w-2.5 h-2.5 shrink-0` 아이콘), `WeeklyView`, `ListView`, `SemesterView`에 표시하고, 드래그 이동 시 `"읽기 전용 외부 일정은 Calentask에서만 이동됩니다"` 토스트를 띄운다.

### 8.7 `SyncHistoryTab` · `SyncProgressModal` · `SyncStatusPill` FAB 충돌 해소
- **`SyncHistoryTab.tsx`**:
  - **이중 스크롤 해소**: `AdvancedSyncSettingsModal.tsx:411`에서 `activeTab === 'history'`일 때 본문 래퍼를 `overflow-hidden p-0 flex flex-col`로 바꾸고, `SyncHistoryTab.tsx:246`의 `h-[700px] md:h-[600px]`를 `flex-1 min-h-0 h-full`로 교체해 내부 리스트 1곳만 스크롤되게 한다(상세 드로어 `:552`는 `h-full`/`fixed`로 잘림 방지).
  - **Realtime 폭주 제거**: `:103-110`의 `activities` 무디바운스 구독을 제거하고 `sync_history` 500ms 디바운스 구독만 유지한다.
  - **필터·실제 상태·링크 일괄 액션**: 프로바이더 필터(`ALL`/`GOOGLE`/`NAVER_CALDAV`) + 상태 필터(`전체`/`정상`/`오류·충돌`/`대기`/`분리됨`), 무조건 `SYNCED` 하드코딩(`:406-411, 574-577`) 제거, 선택 키를 `${connectionId}:${activityId}`로 바꿔 하단 플로팅 바(safe-area 여백)에서 `[다시 보내기]`/`[연동만 해제]`/`[원격에서 삭제]`를 지원한다(`read_only` 링크는 삭제 대상에서 자동 제외 안내).
- **`SyncProgressModal.tsx`**: 동시 실행 잡(Google+Naver) 시 상단에 프로바이더 전환 탭(`[Google 72%] [Naver 34%]`)을 두고 `kind`별 동적 타이틀, 4칸(`동기화` / `변경 없음` / `건너뜀(SKIPPED)` / `실패` — `task_skipped` 대체), `not_bumped > 0` 주황 경고 카드, `PAUSED` 자동 이어하기 카운트다운 + `[지금 이어하기]` 버튼을 표시한다.
- **`SyncStatusPill` ↔ `+` FAB 좌표·z-index 정밀 해소**:
  - 2개 잡이 동시 진행 중이면 **단일 합산 Pill**(`"캘린더 2곳 동기화 중 · N%"`)로 묶는다.
  - `CalendarClient.tsx:797` `+` FAB: `bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-10 right-5 md:right-10 z-50`.
  - `SyncStatusPill`(`SyncProgressModal.tsx:313`): **`z-[55]`**(FAB `z-50` 위, `DaySummarySheet z-[60]`·`EventDetailPopover z-[70]` 아래), 모바일 캘린더 뷰 `bottom-[calc(9.5rem+env(safe-area-inset-bottom))] right-4`, 모바일 비캘린더 뷰 `bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4`, 데스크톱 캘린더 뷰 `md:bottom-10 md:right-28`, 데스크톱 비캘린더 뷰 `md:bottom-8 md:right-8`.

### 8.8 반복 편집·주간 DnD·분류 대기·휴지통·초기화(D2)·포커스 풀·Realtime
- **`AddEventDialog.tsx` (`:154-163, 274, 294-310, 346-365, 402-435`)**:
  - 합성 ID 파싱 `split('_').slice(0, 5).join('-')` → **`split('_')[0]`**(P0).
  - 다중일 종일 일정 잘림 버그 수정: `isAllDay`일 때도 `endDate`를 보존·편집 허용(`T23:59:59`).
  - 단순 4종 외 외부 복합 RRULE(`INTERVAL`, `BYDAY`, `BYSETPOS`, `COUNT`, `UNTIL` 등)은 `KEEP_ORIGINAL`로 초기화해 반복 드롭다운 1번 항목(`기존 반복 규칙 유지 (요약)`)으로 기본 선택하고, 사용자가 직접 단순 규칙/해제로 바꿀 때만 주황색 단순화 경고를 노출한다.
  - 범위 안내: 첫 회차 `THIS_AND_FOLLOWING` → `"첫 번째 회차이므로 '모든 일정' 수정으로 적용됩니다"`(N11), `ALL_EVENTS`·분할에서 형태 변경 시 `"개별 수정/삭제된 회차 N건이 초기화됩니다"`, `THIS_AND_FOLLOWING` 형태 불변 시 `"이후 개별 수정·삭제 기록도 새 반복 일정으로 함께 옮겨집니다"`. 반복 mutation 후 `['activities']`, `['calendar-month']`, `['deleted_activities']`를 모두 무효화한다.
- **`DeleteConfirmDialog.tsx` (`:44-46, 84-103`)**: `split('_')[0]` 수정(P0), 범위별 안내(`THIS_EVENT`: 휴지통 미보관 EXDATE + 원격 해당 회차 삭제 / `THIS_AND_FOLLOWING`: 이후 예외 삭제·첫 회차 승격 / `ALL_EVENTS`: 전체 휴지통 + 원격 삭제) + `read_only` 경고, 삭제 후 `['activities']`·`['calendar-month']`·`['deleted_activities']` 무효화.
- **`WeeklyViewWithDnd.tsx` + `useEventDragDrop.ts:99`**: 반복 일정 드롭 시 `MonthlyView.tsx:436-472`와 공용 범위 선택 다이얼로그를 띄우고 `moveCalendarEvent`를 호출하며, 일반/Undo 모두 `['activities']` + `['calendar-month']`를 무효화한다.
- **`PendingClassification.tsx`**: Google(`G` + 캘린더명) / Naver(`N` + 캘린더명) 출처 배지 + `read_only` 배지, 홈 대시보드 레이아웃 보호용 `max-h-[420px]`, 상단 일괄 배정 토글, 배정 완료 토스트(*"카테고리가 배정되었습니다. 연동된 캘린더에 반영됩니다"*).
- **`TrashView.tsx:33` + `useDataHub.ts:262-269`**: P0 D1으로 30일 자동 만료 정리 시 EXDATE 마커 오삭제 원천 차단. 반복 마스터 배지, 영구 삭제/비우기 시 *"연동된 외부 캘린더(Google/Naver)에서도 함께 삭제됩니다"* 명시, 복구 시 `['pendingActivities']` 무효화 + 토스트.
- **`ClearAllDataDialog.tsx` (D2 UI)**: 활성 연결 1개 이상이면 Step 1에 2갈래 라디오(① **"Calentask에서만 삭제 + 외부 연동 해제(권장)"** `local_and_disconnect` 기본 ② **"연결된 외부 캘린더(Google/Naver) 일정도 함께 삭제"** `remote_too` + Step 2 확인 문구)를 두고, 완료 시 `activities`, `calendar-month`, `pendingActivities`, `deleted_activities`, `syncConnections`, 잡 스토어를 전체 초기화한다.
- **포커스 풀 & `RefreshButton.tsx` & `CommandPalette.tsx`**:
  - `CalendarClient.tsx:308-325`의 `visibilitychange` + `window.focus` 이중 발사를 `inFlightRef` + 클라이언트 90초 쿨다운으로 디듀프하고, 오프라인/0개 연결 시 스킵, `online` 복구 시 1.5초 디바운스 후 1회 킥한다. `reason: 'focus'`는 **완전 무음**(성공/무변경/쿨다운/일시 오류 토스트 금지, `needs_reauth` 전이 시만 헤더 배너 갱신). `QueryProvider.tsx:16`의 `refetchOnWindowFocus: false`, `refetchOnReconnect: true`는 유지하고 `:307`의 오해 유발 주석을 정정한다.
  - `RefreshButton.tsx:27-46`: 10초 디바운스로 `/api/calendar/sync/kick { reason: 'refresh' }` 병렬 호출(모바일 `CalendarHeader.tsx:591`도 `viewMode !== 'tidy_stats'` 통일), `changedCount > 0`일 때만 1줄 토스트.
  - `CommandPalette.tsx:37-58`: `외부 캘린더 연동`, `지금 외부 캘린더 동기화`, `휴지통` 빠른 탐색 항목 추가.
- **Realtime · `queryDependencies.ts`**:
  - `CalendarClient.tsx:240-284` `db_realtime` 구독에 **`activity_exdates` 리스너**(타 기기 회차 삭제 즉시 반영 → `['activities']`, `['calendar-month']` 무효화)와 `activity_category_map` → `['pendingActivities']` 무효화를 추가한다.
  - `queryDependencies.ts:8`: `dependentQueryRoots('activities')`에 `'calendar-month'`·`'pendingActivities'`를 포함하고(단방향 DAG), 신규 키 `['syncConnections']`, `['activitySyncLinks']`, `['syncHistory']`를 등록한다.

### 8.9 변경·신규 파일 매니페스트 (구현 착수용)

| 영역 | 대상 파일 | 핵심 변경 / 신규 역할 |
|---|---|---|
| 패키지·설정 | `package.json`, `next.config.ts` | `ical.js`, `fast-xml-parser` 의존성 추가(`server-only` 기적용), `serverExternalPackages: ['ical.js']` |
| DB·타입 | `supabase/migrations/20261202010000_hybrid_sync_expand.sql`, `...020000_hybrid_sync_backfill.sql`, `..._p2_rpc_and_b5.sql`, `src/types/supabase.ts` | 8신규 테이블 + `activities`/`sync_history` 확장 + RLS/트리거/`sync_*`·`recurrence_*`·`reset_all_activities` RPC + B1~B3·B5 + TS 타입 재생성 |
| 동기화 허브·어댑터 | `src/lib/sync/{types,secrets,projection,merge,hub,worker,rrule,oauthState}.ts`, `src/lib/sync/google/adapter.ts`, `src/lib/caldav/{client,xml,discovery,ics,adapter}.ts` | `CalendarSyncAdapter` 계약, HKDF+AES-256-GCM, 투영·3-way·1-hop·리스 워커, Google v2 어댑터(`originalStart`), Naver CalDAV 클라이언트·`canonicalizeCalDavHref`·`ical.js` 패치 (`import 'server-only'`) |
| API 라우트 | `src/app/api/calendar/sync/kick/route.ts` *(신규)*, `connections/naver/{test,route}.ts` *(신규)*, `cron/sync-poll/route.ts` *(신규)*, `api/calendar/google/{sync,callback}/route.ts`, `api/webhooks/google/route.ts`, `api/cron/renew-watch/route.ts`, `api/auth/{callback,delete-account,google-unlink}/route.ts`, `api/calendar/sync/job/route.ts` | 포커스/새로고침 킥, Naver 테스트(DB 레이트 리밋)·저장·비밀 재설정, 외부 폴 크론, S3 쿠키·고정 origin, 웹훅 v2 상태 검증, D3/D4/N18 해제·탈퇴 순서, 연결별 잡 resume |
| 서버 액션·전개 | `src/app/actions/profile.ts`, `calendar.ts`, `calendarMonth.ts`, `academicData.ts`, `niceImport.ts`, `insights.ts`, `src/lib/expandActivities.ts`, `src/lib/calendarMonth.ts`, `src/types/calendarMonth.ts` | S1 명시 컬럼+`hasGoogleToken`/`hasGoogleChannel`, D1 P0+확인 사살, `deleteCategory` routes 선제거, `after()` 킥, `'ACADEMIC_SHEET'` 3곳 제거, `activity_exdates` 조회·합집합 전개(+9h 범위 이동·KST `OccKey`), `isReadOnly` 메타 |
| 허브·모달 UI | `GoogleSyncTab.tsx`(→`CalendarIntegrationsHub.tsx`), `AdvancedSyncSettingsModal.tsx`, `SyncHistoryTab.tsx`, `SyncProgressModal.tsx`, `WidgetGuideModal.tsx`, `EventDetailPopover.tsx`, `AddEventDialog.tsx`, `DeleteConfirmDialog.tsx` | 2카드 허브·Naver 5단계·재설정 모달·양방향 게이트·중복 시트, 스위처·`routes` 우선순위·Naver 이동·Popover, 단일 스크롤·링크 일괄, 멀티탭·Pill `z-[55]`, 3분기 데이터 주도 목업, 요약 잠금·2줄 진단, `split('_')[0]`·`KEEP_ORIGINAL`·다중일 종일 |
| 내비·뷰·훅·스토어 | `CalendarClient.tsx`, `CalendarHeader.tsx`, `MobileSidebar.tsx`, `BottomNavigation.tsx`, `CommandPalette.tsx`, `RefreshButton.tsx`, `MonthlyView.tsx`, `WeeklyViewWithDnd.tsx`, `PendingClassification.tsx`, `TrashView.tsx`, `ProfileTab.tsx`, `SettingsModal.tsx`, `ClearAllDataDialog.tsx`, `useSyncJob.ts`, `useCalendarQueries.ts`, `useEventDragDrop.ts`, `useDataHub.ts`, `useSyncJobStore.ts`, `useCalendarStore.ts`, `queryDependencies.ts`, `QueryProvider.tsx` | 슬림 경고 바·dot, `IntegrationQuerySync`, 포커스 풀, FAB safe-area, `activity_exdates` Realtime, 주간 반복 DnD, D2 2갈래 초기화, 연결별 잡/뷰 마이그레이션, DAG 무효화 |

---

## 9. 구현 로드맵 · 무중단 배포 런북 · 롤백 · 수용 기준

### 9.1 단계

| 단계 | 내용 | 종료 조건 |
|---|---|---|
| **P0 핫픽스** (스키마 추가 없음, 권한·정책·코드) | S1 열 GRANT + `getUserProfile` 명시 컬럼 + `hasGoogleToken`/`hasGoogleChannel`(`GoogleSyncTab.tsx:47,68`) / S4 정책 / D1 휴지통 필터 + `emptyTrash` Google 삭제 확인 사살 + 30일 자동 정리 안전성 / N1 갱신 임계 36시간 / S3 state 쿠키(로컬 호환)·고정 origin / N18 로그인 콜백 무덮어쓰기 / 2.D 즉시분(`hex_color`, 25건 반복, `CALENTASK_WINS`, 분류 대기 필터, `assignCategory` 동기화·revalidate) / 운영 버그 2건(`AddEventDialog`·`DeleteConfirmDialog` `split('_')[0]`, `CalendarClient` 요약 로드 전 `[편집]` 잠금) | 회귀 시험 통과, 프로필·고급 설정·휴지통 수동 확인, 브라우저 응답에 토큰 필드 없음, P0 코드 선배포 후 SQL GRANT 무오류 |
| **P1 Expand** | 핵심 7테이블 + `sync_rate_limits`(총 8테이블)·컬럼·RLS·트리거(v2 게이트)·RPC·백필 B1~B3·진단 D-1~D6 | 마이그레이션 **2회 적용 무오류**(멱등), D-1 전후 동일, 트리거 적재 0행, 레거시 동작 변화 없음 |
| **P2 Google v2** | 허브·병합·투영·워커·Google 어댑터(`originalStart`)·웹훅 v2(토큰 해시 재watch)·반복 RPC + B5·`expandActivities` 수정(+9h 범위·KST `OccKey`)·exdates 합집합 읽기·ID dual-write + **필수 동반 UI**(`useSyncJobStore`/`useSyncJob` 연결별 구독, `ClearAllDataDialog` D2 2갈래, `AddEventDialog` 복합 RRULE·다중일 종일·경고, `DeleteConfirmDialog`, `WeeklyViewWithDnd` 반복 드롭, `CalendarClient` `activity_exdates` Realtime·OAuth 쿼리). 연결별 `engine_version` 전환: 소유자 계정 7일 → 전체 | 9.4 지표 7일 충족, v1↔v2 왕복 롤백 리허설 1회 |
| **P3 Naver 베타** | P3-0 2차 실측(P-1~P-8, 0.5) → CalDAV 클라이언트·어댑터·폴링·초기 정합 + **필수 동반 UI**(허브 2카드·무중단 전환, Naver 5단계 마법사·에러 카피 표·경량 재설정 모달, 삼각 게이트 양방향·중복 시트, `AdvancedSyncSettingsModal` 스위처·`routes` 우선순위·Naver 이동 잡, 포커스 풀·`RefreshButton`, `PendingClassification` 출처 배지). **모든 Google 연결이 v2일 때만** 활성화(N5) | 9.5 수동 시나리오 통과, 진동 차단기 0회, 401·500 처리 확인 |
| **P4 UI 완성** | 8절 마감 UI(`WidgetGuideModal` 3분기 데이터 주도 리팩터, `SyncHistoryTab` 단일 스크롤·필터·링크 일괄, `EventDetailPopover` 2줄 모바일/스켈레톤/`detached` 복구, `SyncStatusPill` `z-[55]`/FAB 회피 좌표, `ProfileTab` 일원화, `CommandPalette`). P2·P3와 병행 가능 | 375px 모바일(iOS PWA)·데스크톱 화면 검수 |
| **P5 Contract** (30일 안정 + 사용자 승인) | dual-write 중단, 레거시 읽기·v1 경로 제거, `users.google_refresh_token` NULL(백업 후), 레거시 잡 러너 제거, 컬럼 제거는 별도 승인 | 백업 확인, "비밀 미이관 0건", "v1 연결 0건", 롤백 불가 고지 |

### 9.1.1 Phase별 무중단 배포 순서 (Zero-Downtime Deploy Runbook)

1. **P0 배포**: ① Vercel/Bitwarden에 `CALENDAR_SECRET_KEY_V1`·`NEXT_PUBLIC_SITE_URL` 등록 확인 → ② **P0 코드 먼저 배포**(`profile.ts` 명시 컬럼·파생 불리언, S3·D1·N1·N18·2.D·`split('_')[0]`·요약 편집 잠금) → ③ 프로덕션 헬스 확인 → ④ **P0 SQL 적용**(S1 열 GRANT + S4 정책 + `NOTIFY pgrst, 'reload schema';`). *(순서가 바뀌면 구 코드 `select('*')`가 `42501` 장애를 일으킨다.)*
2. **P1 배포**: ① 진단 D-1~D6 실행·스냅샷 보관 → ② Expand DDL 적용 → ③ Backfill(B1~B3) 적용 → ④ D-1 행 수·콘텐츠 해시 동일 + 마이그레이션 2회 재적용 멱등 확인(앱 코드 무변경).
3. **P2 배포**: ① `node_modules/next/dist/docs/` 확인(5.7) + Vercel Hobby **Fluid Compute** 활성화 확인(`maxDuration=300` 전제) + 진단 D-2 확인(중복 0건이면 B5 포함, 중복 있으면 승인 후 정리) → ② `CALENTASK_SYNC_V2=off` 상태에서 P2 SQL(B5 + `sync_*`/`recurrence_*` RPC + Realtime 발행) 적용 → ③ P2 코드 배포(`CALENTASK_SYNC_V2=on`, 전 연결 `engine_version=1`) → ④ 소유자 1계정 `engine_version=2` 전환 + 7일 관측 + v1↔v2 롤백 리허설 → ⑤ 전체 전환.
4. **P3 배포**: ① 2차 실측(P-1~P-8) 완료 → ② 모든 Google 연결 `engine_version=2` 검증(N5) → ③ `CALENTASK_NAVER_CALDAV=beta` + `CALENTASK_NAVER_BETA_USER_IDS` 설정 → ④ P3 코드 배포 → ⑤ 14일 관측 후 `on`.
5. **P5 배포**: 백업 → "비밀 미이관 0건" & "v1 연결 0건" 확인 → 사용자 승인 → dual-write·v1 코드 제거 배포 → 레거시 정리 SQL.

### 9.2 기능 플래그

- 서버 환경변수 `CALENTASK_SYNC_V2`(`off`/`on`)와 `CALENTASK_NAVER_CALDAV`(`off`/`beta`/`on`) + 베타 허용 사용자 목록 `CALENTASK_NAVER_BETA_USER_IDS`(환경변수 상세 계약은 1.5절 표 참조).
- 연결별 `engine_version`(1/2)와 `status`(`paused` = 비상 정지). 플래그가 `off`면 v2 워커가 즉시 반환하고 웹훅은 v1 경로로 간다.

### 9.3 롤백

| 단계 | 롤백 방법 | 데이터 영향 |
|---|---|---|
| P0 | 권한: `grant select, update on public.users to authenticated`로 원복. 코드는 되돌리기 커밋 | 없음 |
| P1 | 트리거 `disable`(적재 0이라 사실상 무영향). 신규 테이블은 남겨 둔다(드롭 불필요) | 없음 |
| P2 | 연결 `engine_version = 1` → v1이 dual-write된 `google_event_id`로 이어서 동작. v2 채널은 크론·지금 동기화가 v1 형식으로 재watch | v2 기간의 회차 삭제는 레거시 마커도 dual-write됐으므로(3.7) v1의 EXDATE 계산(`google-calendar.ts:862-874`)이 그대로 반영. 별도 역변환 스크립트 불필요 |
| P3 | Naver 연결 `paused` 또는 해제(원격 일정 유지). 플래그 `off` | Calentask 데이터 무변경 |
| P5 | 되돌릴 수 없음 → 백업에서 복원 | 사전 승인 필수 |

### 9.4 자동 검증 (`npx tsx --test tests/<파일>.test.ts`, 저장소의 `node:test` 관례)

| 파일 | 검증 |
|---|---|
| `tests/sync-projection.test.ts` | 투영 정규화(RRULE 순서, CRLF, 종일 KST 날짜, 마스킹·원본 보존), 같은 내용은 Google·CalDAV·로컬 투영이 같은 해시 |
| `tests/sync-merge.test.ts` | 3-way 표의 모든 칸, `coalesce(content_updated_at, updated_at)` 폴백, 삭제·복구 표, 레거시 컷오버 규칙, Google 공유 초대 중복 사본 방어, 진동 차단기 |
| `tests/sync-fanout.test.ts` | 가짜 어댑터 2개 + 메모리 허브: 출처 제외 적재, 읽기 전용(`read_only`/`import`) 팬아웃 차단, 에코 무변경, 2-hop 0, 삼각(미러 UID) 귀속 |
| `tests/sync-outbox-worker.test.ts` | 크래시 `RUNNING` 고아 회수(동일 활동 `PENDING` 병합 포함), `ON CONFLICT` 시 `job_id`/`force` 보존, 2-step(`activities`+`category_map`) 1500ms coalescing 지연·`p_ignore_coalesce` 즉시 소비, `write` 킥 push 우선 동작 |
| `tests/sync-recurrence.test.ts` | R1~R5·N9·N11: override 갱신(중복 없음), exdate와 override 상호 배타, `recurrence_edit_occurrence` 시 레거시 삭제 마커 동시 정리, COUNT→UNTIL, 종일 `UNTIL=YYYYMMDD` 직렬화·역파싱, 분할 이관 + `THIS_AND_FOLLOWING` 형태 변경 시 override 초기화, KST `BYDAY` + 월초/월말 `rangeStart`/`rangeEnd` 00:00~09:00 경계, 종일 `OccKey` 매칭, Google `events.instances(originalStart)`로 이미 이동된 예외 재수정, `RANGE=THISANDFUTURE` 방어, 고아 숨김 |
| `tests/caldav-ics.test.ts` | ical.js 패치가 `ATTENDEE`·`LOCATION`·`VALARM`·`X-*`·`VTIMEZONE`을 보존, 최초 PUT `raw_payload` 저장 및 `SEQUENCE++`, 번들 불변식, `canonicalizeCalDavHref()` 정규화(익명 픽스처) |
| `tests/caldav-client.test.ts` | multistatus 파싱(PROPFIND·sync-collection 200/404·multiget), ctag 맹목 덮어쓰기 방지(옵션 A/B), 시드 완료 전 토큰 DB 미커밋, 오류 분류표 |
| `tests/sync-secrets.test.ts` | AES-256-GCM 왕복, HKDF 파생, AAD(connection_id) 불일치 시 실패, `key_version` 선택 |
| `tests/sync-oauth-state.test.ts` | 서명 쿠키 검증(prod/local 쿠키명 분기), state 불일치·만료·사용자 불일치 거부, origin 허용 목록 |

- DB(로컬 또는 스테이징 Supabase):
  1. 마이그레이션 **2회 반복 적용** 무오류(멱등), 진단 D-1~D6(`activities` 행 수·콘텐츠 해시 전후 동일 + `on_activities_updated` 0회).
  2. RLS·권한: `authenticated`로 `calendar_connection_secrets`·`sync_rate_limits` 조회 0행/거부, `users.google_refresh_token` 선택 시 권한 오류(단 `profile.ts` `getUserProfile()` 정상), `sync_*` RPC 및 **`calentask_enqueue_sync` 직접 RPC 호출 거부**.
  3. `delete-account` 시 연결 선삭제 후 CASCADE 무오류(Outbox FK 충돌 0건).
- 저장소 대표 검사(커밋 직전 1회): `npx tsc --noEmit`, `npm run lint`, `npm run build`. 무거운 검사는 `resource-guard`로 실행한다.

### 9.5 수동 검증 (스테이징 Google 계정 + 2차 실측과 같은 안전 규칙의 Naver 테스트 캘린더)

1. Calentask 생성 → Google 즉시, Naver는 다음 킥 안에 같은 캘린더에 1건씩.
2. Naver 앱에서 제목 수정 → 포커스 후 90초 이내 Calentask와 Google 반영, 에코 재push 없음(이력 확인).
3. Google에서 장소·참석자 추가 → Calentask에서 제목 수정 → Google 장소·참석자 보존. Naver도 같은 방식으로 보존 확인.
4. 반복: `THIS_EVENT` 수정 2회(행 1개), 회차 삭제 → 세 곳에서 해당 회차만 사라짐. `THIS_AND_FOLLOWING` 분할 → 이후 예외 이관. 첫 회차 분할 → 전체 편집으로 처리.
5. Google UI에서 캘린더 이동 → 휴지통에 갇히지 않음(N10).
6. 비공개 카테고리 일정을 Google에서 시각만 수정 → Calentask 제목·메모 원본 유지.
7. 앱 비밀번호 폐기 → 401 배너, 경량 재설정 후 기존 매핑 유지한 채 대기 Outbox 전량 처리.
8. 연결 해제(원격 유지) → 웹훅·폴링 중단, 재연결 시 중복 0(지문·UID 귀속).
9. 미러 병행(Google → Naver 추가): 시드 완료 → 중복 칩 → 미러 해제 확인 → 칩 해제. 공백 구간 없음.
10. 대량: 가져오기 500건 규모에서 잡 PAUSED → 이어하기 → 실패 0, Realtime 끊김 없음.
11. **모바일(375px, iOS PWA)**: `SyncStatusPill` ↔ `+` FAB 비충돌, `EventDetailPopover` 2연결 스크롤·푸터 잘림 없음(요약 로드 전 `[편집]` 잠금 확인), `SyncHistoryTab` 단일 스크롤, 헤더 슬림 경고 바 노출.
12. **역방향 양방향 게이트(Naver 먼저 → Google 나중 추가)**: Google OAuth 완료 및 시드 후 삼각 루프 게이트 정상 발동 및 해제 확인.
13. **복합 RRULE 무손실 편집**: 외부 복합 RRULE(예: 격주 월·수)을 `AddEventDialog`에서 제목만 수정 후 저장 → 복합 RRULE 무손실 유지(`KEEP_ORIGINAL`).
14. **읽기 전용 구독 일정 잠금**: 구독 캘린더 일정 편집·드래그 시 잠금 안내 표시, 원격 push 0건 및 타 프로바이더 1-hop 전파 0건 확인.

**수용 지표 (P2 7일, P3 베타 14일)**: 자동 경로 원격 삭제 0, 에코 재push 0, 진동 차단기 0, Outbox `FAILED` 0(영구 오류는 `SKIPPED`로 분류), v2 연결의 `activities` 메타 전용 UPDATE 0(dual-write 제외), 휴지통에 노출된 회차 마커 0, 브라우저 응답의 비밀값 0.

### 9.6 사용자 결정이 필요한 항목

| 항목 | 권장 기본값 |
|---|---|
| D2 "모든 일정 삭제" 기본 동작 | "Calentask에서만 삭제 + 외부 연동 해제" |
| 초기 정합 기본 범위 | 가져오기·내보내기 모두 "오늘 이후" |
| 외부 크론 사용 여부·방식 | Supabase Cron 30분(비밀값은 사람이 등록) |
| `CALENDAR_SECRET_KEY_V1`·`CRON_SECRET` 등 비밀 등록 | Bitwarden `dev`/`prod`에 사람이 등록 (**`CALENDAR_SECRET_KEY_V1`은 P0 배포 전 필요**) |
| B5 중복 override가 있을 때의 정리 | 진단 결과를 보고 승인 |
| P5 Contract 시점 | 30일 안정 후 백업과 함께 승인 |

---

## 부록 A. 감사 항목 → PRD 반영 위치

| 감사 | 반영 |
|---|---|
| 6대 버그 | 4.1 |
| S1 / S2 / S3 / S4 | 4.2·P0 / 4.6 / 4.7 / 4.2·P0 |
| D1 / D2 / D3 / D4 / D5 | 4.3 (D1은 P0) |
| R1 / R2 / R3 / R4 / R5 | 6.2·6.3·6.6, B5 |
| 2.D-1 (privacy, 읽기 전용, CALENTASK_WINS, 25건, color) | 2.3, 4.4 |
| 2.D-2 (누락 서버 액션) | 3.4 트리거, 4.4 |
| 2.D-3 (대상 경계, ACADEMIC_SHEET) | 4.4 (N13 포함) |
| 2.E-1 리스 / 2.E-2 잡·Outbox / 2.E-3 커서 / 2.E-4 Realtime·크론 | 7.1 / 7.2·7.3 / 3.5 `sync_commit_cursors` / 7.5·7.6 |
| 3절 ical.js·암호화·Postgres·백필 4원칙 | 5.5, 1.5·3.2, 3.3, 3.6·3.7 |
| 4절 UI/UX | 8절 |
| 5절 판단 질문 | 0.4 |
