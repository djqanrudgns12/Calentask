import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { ALL_NAV_ITEMS } from '../src/config/navigation'
import {
  STATS_OWNER_USERNAME,
  canUserViewStatsWithLookup,
  isAllowedStatsUser,
  resolveStatsAccessWithLookup,
} from '../src/lib/posthog-stats/authCore'

const ROOT = path.resolve(__dirname, '..')

test('Tidy 통계와 슉쇽 통계 메뉴는 모두 adminOnly: true 여야 한다', () => {
  const tidy = ALL_NAV_ITEMS.find((item) => item.id === 'tidy_stats')
  const shookshok = ALL_NAV_ITEMS.find((item) => item.id === 'shookshok_stats')
  assert.ok(tidy, 'tidy_stats 내비 항목 존재')
  assert.ok(shookshok, 'shookshok_stats 내비 항목 존재')
  assert.equal(tidy.adminOnly, true)
  assert.equal(shookshok.adminOnly, true)
})

test('canUserViewStatsWithLookup은 rudgnswh12 본인과 허용 UUID·DB 프로필을 모두 통과할 때만 true다', async () => {
  assert.equal(STATS_OWNER_USERNAME, 'rudgnswh12')
  assert.equal(isAllowedStatsUser('uid-owner', 'uid-owner', 'rudgnswh12'), true)
  assert.equal(isAllowedStatsUser('uid-owner', 'uid-owner', 'other_user'), false)
  assert.equal(isAllowedStatsUser('uid-other', 'uid-owner', 'rudgnswh12'), false)
  assert.equal(isAllowedStatsUser('uid-owner', undefined, 'rudgnswh12'), false)

  const allowed = 'uid-owner, uid-second'

  assert.equal(
    await canUserViewStatsWithLookup(
      { id: 'uid-owner', email: 'rudgnswh12@calentask.com' },
      allowed,
      async () => ({ data: { username: 'rudgnswh12' }, error: null }),
    ),
    true,
  )
  assert.equal(
    await canUserViewStatsWithLookup(
      { id: 'uid-owner', email: 'other@example.com' },
      allowed,
      async () => ({ data: { username: 'other_user' }, error: null }),
    ),
    false,
  )
  assert.equal(
    await canUserViewStatsWithLookup(
      { id: 'uid-owner', email: 'intruder@calentask.com' },
      allowed,
      async () => ({ data: { username: 'rudgnswh12' }, error: null }),
    ),
    false,
  )
  assert.equal(
    await canUserViewStatsWithLookup(
      { id: 'uid-owner', email: 'rudgnswh12@calentask.com' },
      allowed,
      async () => ({ data: null, error: new Error('DB fail') }),
    ),
    false,
  )
  assert.equal(
    await canUserViewStatsWithLookup(
      { id: 'uid-unlisted', email: 'rudgnswh12@calentask.com' },
      allowed,
      async () => ({ data: { username: 'rudgnswh12' }, error: null }),
    ),
    false,
  )
})

test('슉쇽 통계 페이지·API·셸 헤더는 독립 권한 가드 및 중복 새로고침 차단을 유지한다', () => {
  const authSrc = fs.readFileSync(path.join(ROOT, 'src/lib/posthog-stats/auth.ts'), 'utf8')
  const pageSrc = fs.readFileSync(path.join(ROOT, 'src/app/shookshok-stats/page.tsx'), 'utf8')
  const apiSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/shookshok-stats/route.ts'), 'utf8')
  const serverSrc = fs.readFileSync(path.join(ROOT, 'src/lib/shookshok-stats/server.ts'), 'utf8')
  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/calendar/CalendarHeader.tsx'), 'utf8')
  const clientSrc = fs.readFileSync(path.join(ROOT, 'src/components/calendar/CalendarClient.tsx'), 'utf8')
  const dashSrc = fs.readFileSync(path.join(ROOT, 'src/components/shookshok-stats/ShookshokStatsDashboard.tsx'), 'utf8')

  assert.match(authSrc, /canUserViewShookshokStats/)
  assert.match(authSrc, /SHOOKSHOK_STATS_ALLOWED_USER_IDS/)
  assert.match(pageSrc, /requireShookshokStatsUser/)
  assert.match(apiSrc, /requireShookshokStatsUser/)
  assert.match(serverSrc, /requireDedicatedShookshokUser/)
  assert.match(headerSrc, /viewMode !== ['"]shookshok_stats['"]/)
  assert.match(headerSrc, /viewMode !== ['"]tidy_stats['"]/)
  assert.match(clientSrc, /viewMode === ['"]shookshok_stats['"]/)
  assert.match(clientSrc, /canViewShookshokStats/)
  assert.doesNotMatch(dashSrc, /\.\.\/tidy-stats\//)
})

test('resolveStatsAccessWithLookup은 미허용 계정에 DB 조회 0회, 허용 계정은 1회만 조회한다', async () => {
  let lookups = 0
  const lookup = async () => {
    lookups += 1
    return { data: { username: 'rudgnswh12' }, error: null }
  }

  const denied = await resolveStatsAccessWithLookup(
    { id: 'uid-regular', email: 'regular@example.com' },
    'uid-owner',
    'uid-owner',
    lookup,
  )
  assert.deepEqual(denied, { canViewTidyStats: false, canViewShookshokStats: false })
  assert.equal(lookups, 0)

  const both = await resolveStatsAccessWithLookup(
    { id: 'uid-owner', email: 'rudgnswh12@calentask.com' },
    'uid-owner',
    'uid-owner',
    lookup,
  )
  assert.deepEqual(both, { canViewTidyStats: true, canViewShookshokStats: true })
  assert.equal(lookups, 1)

  const shookshokOnly = await resolveStatsAccessWithLookup(
    { id: 'uid-shookshok', email: 'rudgnswh12@calentask.com' },
    'uid-owner',
    'uid-shookshok',
    lookup,
  )
  assert.deepEqual(shookshokOnly, { canViewTidyStats: false, canViewShookshokStats: true })
  assert.equal(lookups, 2)
})
