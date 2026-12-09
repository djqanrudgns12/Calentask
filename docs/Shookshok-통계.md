# 슉쇽 (ShookShok) 통계 운영·개발 안내

## 화면과 접근

- 데이터 센터 → `Tidy 통계` 바로 아래 **슉쇽 통계** (`viewMode: 'shookshok_stats'`). PC·모바일 사이드바·명령 팔레트 동일.
- 직접 주소: `/shookshok-stats`. 비로그인은 `/login`으로 이동하고, 서버(`src/lib/posthog-stats/auth.ts`의 `requireShookshokStatsUser`)가 매 요청마다 허용 UUID(`SHOOKSHOK_STATS_ALLOWED_USER_IDS` → `STATS_ALLOWED_USER_IDS` → `TIDY_STATS_ALLOWED_USER_IDS`) 및 `public.users.username === 'rudgnswh12'` 이중 검증으로 차단한다.
- 필터: 기간(`오늘 · 7일 · 30일 · 90일 · 전체`), 앱 버전, 배포 채널(`win-store`, `win-nsis`, `win-portable`, `mac-app`), OS(`windows`, `macos`), Arch(`x86_64`, `aarch64`), 수집 환경(`production`, `test`).
- 6개 탭: `전체 요약` · `도구 심층` · `온보딩·UX·설정` · `배포·업데이트·채널` · `사이트 유입` · `수집·오류·품질`.
  - `오늘(1일)` 선택 시(또는 일별/시간대 토글 시) KST 0~23시 시간대별 사용 패턴 막대 차트를 제공한다.
  - `도구 심층` 탭은 `InspectorSplit`으로 12대 도구 전체를 선택해 퍼널·세부 워크플로를 드릴다운한다.

## Vercel 환경변수 설정

Calentask 프로젝트 → Settings → Environment Variables에 등록한다.

| 이름 | 설명 |
|---|---|
| `SHOOKSHOK_POSTHOG_PROJECT_ID` | **필수** — 슉쇽 PostHog 프로젝트의 숫자 Project ID (`780610`) |
| `SHOOKSHOK_POSTHOG_PERSONAL_API_KEY` | **권장** — 슉쇽 조직 전용 개인 API 키(`Query: Read` 권한). 미설정 시 `POSTHOG_PERSONAL_API_KEY`로 폴백되며 점검 탭에 안내 표시 |
| `SHOOKSHOK_STATS_ALLOWED_USER_IDS` | 선택 — 슉쇽 통계 전용 허용 계정 UUID(쉼표 구분). 미설정 시 `STATS_ALLOWED_USER_IDS` → `TIDY_STATS_ALLOWED_USER_IDS` 순 폴백 |

Production (및 Preview 필요 시 Preview)에 저장한 뒤 재배포한다. 실제 키 값은 문서·커밋·채팅에 절대 남기지 않는다.

## API 견고화 · 6쿼리 부분 격리 · 36종 커버리지

- **타입 안전 HogQL 빌더 (`src/lib/shookshok-stats/hogql.ts`)**: `hogqlStr`, `hogqlBool`, `hogqlNum`, `hogqlSortedArrayCsv`로 PostHog ClickHouse의 `NO_COMMON_TYPE` 400 오류를 구조적으로 방지한다.
- **부분 격리 실행 (`src/lib/posthog-stats/engine.ts`)**:
  - **Tier 1 (Core)**: `summary`, `daily`, `breakdown` (`UNION ALL` 분기별 `LIMIT 100` 독립 상한).
  - **Tier 2 (Optional)**: `hourly`, `workflowDetails`, `uxAndRelease`. Tier 2 실패 시 HTTP 200 + `degraded: true` + `sectionErrors`로 반환하여 핵심 지표 표시를 유지하고 실패 섹션만 단독 재시도할 수 있다.
- **오류 분류 (`src/lib/posthog-stats/transport.ts`)**: HTTP 400은 `POSTHOG_QUERY_INVALID`(`FATAL`, 비재시도)로 분류해 클라이언트 무한 백오프 루프를 차단하고 구조화 진단 로그를 남긴다.
- **레거시 채널 호환**: `screen-ink` 과거 `update_action`이 기록한 `win-exe` 채널과 스모크 테스트 잔여 `win_exe`를 `queries.ts` / `model.ts`에서 안전 처리한다.
- **분산 캐시**: Next.js `unstable_cache`(3분 TTL, tag `shookshok-stats`)와 인스턴스 L1 LRU(`5분 fresh`, `stale-if-error 24시간`)를 병용하며, `mode: 'force'` 시 `revalidateTag(..., { expire: 0 })`로 즉시 무효화한다.

## 안내 사이트(shookshok.link) 유입 — `site` 섹션

- **수집**: screen-ink `site/assets/site-stats.js`가 페이지마다 `site_pageview`(`path`·`referrer_host`·`utm_source`·`utm_medium`·`utm_campaign`·`device`)를, 내려받기 단추를 누르면 `site_download_click`(`path`·`target`·`placement`·`device`)을 보낸다. 쿠키·IP·지속 식별자는 쓰지 않고, 브라우저 탭마다 새로 만드는 임시 ID(`sessionStorage`)를 `distinct_id`로 쓴다. 봇·자동화 브라우저와 DNT·GPC를 켠 브라우저는 보내지 않는다.
- **전달**: 같은 텔레메트리 프록시(`telemetry.ssamuniverse.com/v1/batch`)의 사이트 전용 경로. `Origin: https://shookshok.link`이고 `text/plain`인 요청만 받으며, 이 경로는 `site_*` 이벤트만 통과시키고 값은 문자·숫자·`/_.:+-`(64자 이하)만 받는다. 앱 경로(`application/json`)는 `site_*`를 받지 않는다. `environment`는 항상 `production`이다.
- **앱 지표와 분리**: 앱 쿼리 6개의 공통 조건에 `event NOT IN ('site_pageview', 'site_download_click')`를 넣어 전체 이벤트 수·최근 이벤트·36종 커버리지에 섞이지 않게 한다.
- **`site` 쿼리**(Tier 2, 부분 격리): 환경·기간·KST만 적용하고 앱 필터(버전·채널·OS·Arch)는 적용하지 않는다. 행 종류 `sum`(조회·방문·클릭·클릭한 방문·이전 기간 조회·방문), `day`(KST 일별), `page`, `ref`, `utm`, `dev`, `dl`(설치본), `dlp`(누른 위치). 상한 `SITE_LIMIT = 400`.
- **지표 정의**: 페이지 조회 = `site_pageview` 횟수, 방문 = 임시 ID 고유 수(탭 기준, 날짜를 넘기면 일별 합과 기간 값이 다를 수 있음), 방문→내려받기 클릭 = 클릭한 방문 / 방문. 이벤트가 하나도 없는 날은 `null`(기록 없음), 섹션 실패나 응답 형식 오류는 `site: null` + `sections.site = 'error'`로 두고 0으로 바꾸지 않는다.
- 수집 시작 전 기간은 비어 있는 것이 정상이다. L2 캐시 키는 응답 형태가 바뀌어 `shookshok-stats-snapshot-v3`로 올렸다.

## 전체 기간(`'all'`) — 슉쇽 앱 관리자 탭과 같은 의미 계약

- **값**: 기간 식별자 `'all'`(숫자 0 금지 — 거짓 값이라 기본값 처리에 먹힌다), 표시 이름 `전체`, 단추 순서 `오늘 · 7일 · 30일 · 90일 · 전체`. URL은 `?days=all`, 서버 입력 검증(`PERIODS.includes`)도 `'all'`을 받는다. `0`·`'7'`·`'ALL'`은 거부한다.
- **시작일**: `ALL_TIME_START_KST = '2026-12-01'`(`model.ts` 한 곳, 운영 앱 이벤트의 첫 KST 날짜). 끝은 다른 기간과 같이 오늘(KST) 포함. `periodBounds`가 `dayCount`(시작일~오늘 KST 일수)·`granularity`를 함께 준다.
- **이전 기간 비교 없음**: 조회문의 이전 기간 조건을 `1 = 0`(항상 거짓)으로 두고 이전 기간 범위를 읽지 않는다. 모델은 `comparable: false`, `summary.prevAvgDau = null`, `site.prevPageviews/prevVisits = null`로 돌려 증감 줄을 숨긴다(0·0%로 바꾸지 않는다). 숫자 기간에서 이전 관측이 없을 때의 `0`은 그대로다.
- **추이 단위**: 기간 일수 92일 이하는 일 단위, 초과는 KST ISO 주(월요일 시작) 단위(`toShookshokTrend`·`toShookshokSiteTrend`). 응답의 `daily` 배열은 늘 일 단위라 최고 DAU·관측일·기록 없는 날짜 계산은 그대로다. 주 단위 DAU는 `주 평균 DAU`(주 안 설치·일 ÷ DAU가 관측된 날), 분·세션·실행·오류·사이트 지표는 주 합계, 전부 미관측인 주는 `null`. 첫·마지막 주는 기간 안 날짜만 센다.
- **상한**: 일별 조회문과 사이트 `day` 행의 고정 `LIMIT 90`을 기간 일수(`LIMIT ${dayCount}`)로 바꿨다(30일 조회는 `LIMIT 30`).
- **평균 DAU 분모**: 모든 기간이 같은 정의 — 기간(시작일~오늘 KST) 안에서 DAU가 관측된 날 수(기존 정의 유지).
- **캐시**: SWR 키·L2 `unstable_cache` 인자(`shookshokSnapshotCacheArgs`)에 기간 값이 그대로 들어가 `'all'`과 숫자 기간이 서로 덮지 않는다. 응답 형태가 바뀌어 L2 키를 `shookshok-stats-snapshot-v4`로 올렸다. L1·PostHog 캐시는 조회문 문자열이 키라, 문자열이 같으면 결과도 같다.
- **표기**: 화면 `전체 · 12월 1일 ~ 오늘 · N일`, 내보내기 `조회 기간 2026-12-01 ~ 오늘 (전체 · N일, KST)`, 파일 이름 `…-전체-…`. 내보내기의 시작 날짜를 UTC로 잘라 하루 앞 날짜가 나오던 문제도 KST 날짜로 고쳤다.

## PostHog 프로젝트(`780610`) 전용 대시보드

Tidy Task(`615314`)와 완전히 분리된 `Shookshok` 프로젝트(`780610`, 타임존 `Asia/Seoul`)에 4종 대시보드가 구성되어 있다:

1. `2442582` — ShookShok · 일일 운영 현황 (KST) *(Pinned)*
2. `2442585` — ShookShok · 핵심 도구 & 워크플로 심층
3. `2442588` — ShookShok · 온보딩 · 설정 · UX 인사이트
4. `2442589` — ShookShok · 배포 · 업데이트 · 안정성

메타데이터(36종 이벤트 정의) 및 대시보드 동기화는 `npx tsx scripts/provision-shookshok-posthog.ts`로 멱등 재실행할 수 있다.

## 검증 방법

```bash
# 단위 테스트 (Tidy 회귀 + 슉쇽 6쿼리/36종/부분격리/권한)
npx tsx --test tests/tidy-stats.test.ts tests/shookshok-stats.test.ts tests/shookshok-stats-auth.test.ts tests/shookshok-stats-all-period.test.ts

# 타입 검사 및 Next.js 프로덕션 빌드
npx tsc --noEmit
npm run build

# 실서버 환경변수 연결 시 7쿼리 · 앱 5대 불변식 · 사이트 불변식 · 부분 격리 0건 검증
npx tsx scripts/verify-shookshok-stats.ts
```

### 2026-12-08 사이트 유입 추가 검증 기록

- 단위 시험 31개(Tidy 회귀 포함) 통과, `npx tsc --noEmit`·`npm run build` 통과.
- 로컬에 키를 두지 않고, Aside로 사용자 브라우저의 PostHog SQL 편집기(프로젝트 `780610`)에서 새로 만든 7개 쿼리(30일·production)를 읽기 전용으로 실행해 모두 오류 없이 결과를 받았다(`summary` 1행, `daily` 8행, `breakdown` 31행, `hourly` 22행, `workflowDetails` 97행, `uxAndRelease` 155행, `site` 1행 — 수집 전이라 `sum` 0).
- 운영 반영(12월 8일 낮 12시대 KST): 통계 프록시 `shookshok-telemetry-proxy` 배포(버전 `5b00f763`, 이전 `de7be8f4`, 대시보드 변수 `TELEMETRY_KILL_SWITCH`·비밀 유지) 후 `npm run verify:prod` 통과(사이트 경로 400 확인), screen-ink `site-deploy`로 사이트 배포.
- 실수집 확인: Aside로 shookshok.link를 열어 비컨 1건이 `202`를 받는 것을 보고, PostHog에서 `site_pageview` 5건(`/`×2·`/en/`·`/guides/mac/`·`/404`, `direct`·`desktop`·`production`, IP·GeoIP 값 없음·프로필 `false`)을 확인했다. 이 5건은 배포 검증용 방문이며 12월 8일 수치에 남아 있다.
- 운영 대시보드 `사이트 유입` 탭이 위 5건을 KPI·일별 그래프·페이지·유입 경로·기기 표로 보여 주고, 내려받기·utm은 빈 상태 문구로 표시하는 것을 확인했다(실제 사이트 화면에서 내려받기 단추 분류·위치 판정도 클릭 없이 확인).
