# 슉쇽 (ShookShok) 통계 운영·개발 안내

## 화면과 접근

- 데이터 센터 → `Tidy 통계` 바로 아래 **슉쇽 통계** (`viewMode: 'shookshok_stats'`). PC·모바일 사이드바·명령 팔레트 동일.
- 직접 주소: `/shookshok-stats`. 비로그인은 `/login`으로 이동하고, 서버(`src/lib/posthog-stats/auth.ts`의 `requireShookshokStatsUser`)가 매 요청마다 허용 UUID(`SHOOKSHOK_STATS_ALLOWED_USER_IDS` → `STATS_ALLOWED_USER_IDS` → `TIDY_STATS_ALLOWED_USER_IDS`) 및 `public.users.username === 'rudgnswh12'` 이중 검증으로 차단한다.
- 필터: 기간(`오늘 · 7일 · 30일 · 90일`), 앱 버전, 배포 채널(`win-store`, `win-nsis`, `win-portable`, `mac-app`), OS(`windows`, `macos`), Arch(`x86_64`, `aarch64`), 수집 환경(`production`, `test`).
- 5개 탭: `전체 요약` · `도구 심층` · `온보딩·UX·설정` · `배포·업데이트·채널` · `수집·오류·품질`.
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
npx tsx --test tests/tidy-stats.test.ts tests/shookshok-stats.test.ts tests/shookshok-stats-auth.test.ts

# 타입 검사 및 Next.js 프로덕션 빌드
npx tsc --noEmit
npm run build

# 실서버 환경변수 연결 시 6쿼리 · 5대 불변식 · 부분 격리 0건 검증
npx tsx scripts/verify-shookshok-stats.ts
```
