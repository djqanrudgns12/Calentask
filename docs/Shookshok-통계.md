# 슉쇽 (ShookShok) 통계 운영·개발 안내

## 화면과 접근

- 데이터 센터 → `Tidy task 통계` 바로 아래 **슉쇽 통계** (`viewMode: 'shookshok_stats'`). PC·모바일 사이드바 동일.
- 직접 주소: `/shookshok-stats`. 비로그인은 `/login`으로 이동하고, 서버(`src/lib/posthog-stats/auth.ts`)가 매 요청마다 `TIDY_STATS_ALLOWED_USER_IDS` 및 `public.users.username === 'rudgnswh12'` 이중 검증으로 차단한다.
- 필터: 기간(`오늘 · 7일 · 30일 · 90일`), 앱 버전, 배포 채널(`win-store`, `win-nsis`, `win-portable`, `mac-app`), OS(`windows`, `macos`), 수집 환경(`production`, `test`).
- 4개 탭: `전체 요약` · `도구별 사용` · `버전·채널 현황` · `수집 점검`.

## Vercel 환경변수 설정

Calentask 프로젝트 → Settings → Environment Variables에 등록한다.

| 이름 | 설명 |
|---|---|
| `SHOOKSHOK_POSTHOG_PROJECT_ID` | **필수** — 슉쇽 PostHog 프로젝트의 숫자 Project ID |
| `POSTHOG_PERSONAL_API_KEY` | 기존 Tidy Task와 공용(Query: Read 권한) — 또는 별도 계정이면 `SHOOKSHOK_POSTHOG_PERSONAL_API_KEY` 등록 |
| `TIDY_STATS_ALLOWED_USER_IDS` | 기존 Tidy Task와 공용(허용 계정 UUID 쉼표 구분) |

Production (및 Preview 필요 시 Preview)에 저장한 뒤 재배포한다. 실제 키 값은 문서·커밋·채팅에 절대 남기지 않는다.

## 지표 계약 — 일일 회전 익명 ID 특성

- 슉쇽 클라이언트는 한국 표준시(KST) 자정마다 회전하는 **일회성 무작위 `distinct_id`**만 사용하며, Cloudflare Worker 프록시(`telemetry.ssamuniverse.com/v1/batch`)에서 클라이언트 IP(`$ip: null`)·GeoIP·자유 텍스트를 모두 제거한다.
- 따라서:
  - **오늘 DAU · 일평균 DAU · 최고 DAU · 일일 추이 · 12대 도구 사용 분 · 채널/OS/버전 분포**는 정확하게 집계된다.
  - 날짜 간 동일 설치본 연결은 불가능하므로 기간 합계는 **활성 설치·일(연인원)** (`sum(daily.dau)`)로 표시하며 다일 누적 고유 설치(MAU)는 산출하지 않는다.
- `tool_active_minute` (`tool_id`)은 12대 도구군(`capture_region`, `capture_quick`, `capture_annotate`, `capture_toast`, `record`, `draw`, `board`, `live_zoom`, `pin`, `topmost`, `timer`, `system_ui`)을 전수 커버한다.
- `toolDetails` 쿼리가 캡처/주석/판서/칠판/실시간 확대/핀/타이머/녹화/업데이트 세부 지표를 별도 집계하여 `breakdown` 1,000행 상한 초과를 방지한다.

## 검증 방법

```bash
# 단위 테스트 (회귀 + 슉쇽 모델/쿼리/공용 엔진)
npx tsx --test tests/tidy-stats.test.ts tests/shookshok-stats.test.ts

# 타입 검사 및 Next.js 프로덕션 빌드
npx tsc --noEmit
npm run build

# 실서버 환경변수 연결 시 4쿼리 · 5대 불변식 · force_cache 라이브 검증
npx tsx scripts/verify-shookshok-stats.ts
```
