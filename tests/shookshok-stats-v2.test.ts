import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hogqlIntOrNull } from '../src/lib/shookshok-stats/hogql';
import {
  AUDIENCE_LIMIT,
  OPTIONAL_SECTIONS,
  assembleShookshokStats,
  parseShookshokInput,
  periodBounds,
} from '../src/lib/shookshok-stats/model';
import { buildShookshokQueries } from '../src/lib/shookshok-stats/queries';

const META = {
  queriedAt: '2027-03-30T05:00:00.000Z',
  calculatedAt: '2027-03-30T05:00:00.000Z',
  ageMs: 0,
  cached: false,
  stale: false,
  revalidating: false,
} as const;

const DAY_MS = 86400_000;
const dayIndex = (ymd: string) => Math.floor(Date.parse(`${ymd}T00:00:00Z`) / DAY_MS);
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const mondayOf = (ymd: string) => addDays(ymd, -((new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7));
const ZERO = BigInt(0);
const ONE = BigInt(1);
const popcount = (bits: bigint, width: number) => {
  let x = bits & ((ONE << BigInt(width)) - ONE);
  let c = 0;
  while (x > ZERO) {
    c += Number(x & ONE);
    x >>= ONE;
  }
  return c;
};

function createRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type SimEvent = {
  deviceId: string;
  event: 'app_active' | 'app_alive';
  date: string;
  isV2: boolean;
  prevGap: number | null;
  origin: string | null;
  activeDays7: number | null;
  activeDays28: number | null;
  historyDays: number | null;
  ageMilestone: number | null;
};

function simulateDevices({
  deviceCount,
  days,
  startDate,
  seed,
  includeLegacy = false,
  includeClockSkew = false,
}: {
  deviceCount: number;
  days: number;
  startDate: string;
  seed: number;
  includeLegacy?: boolean;
  includeClockSkew?: boolean;
}): SimEvent[] {
  const rng = createRng(seed);
  const events: SimEvent[] = [];
  const milestones = new Set([1, 2, 3, 7, 14, 30, 60, 90]);

  for (let i = 0; i < deviceCount; i++) {
    const firstOffset = Math.floor(rng() * 80);
    const upgradeOffset = includeLegacy && i % 4 === 0 ? days + 1 : firstOffset;
    const resetOffset = i % 9 === 4 ? Math.min(days - 5, firstOffset + 35) : -1;
    const baseMode = i % 7 === 0 ? 'upgrade' : 'fresh';
    const actProb = 0.25 + rng() * 0.55;
    const aliveProb = Math.min(0.95, actProb + 0.25);

    let activeState = { start: null as number | null, last: null as number | null, bits: ZERO, install: null as number | null, origin: baseMode };
    let aliveState = { start: null as number | null, last: null as number | null, bits: ZERO, install: null as number | null, origin: baseMode };
    let logicalId = `dev-${i}-0`;

    for (let d = firstOffset; d < days; d++) {
      const ymd = addDays(startDate, d);
      const t = dayIndex(ymd);

      if (resetOffset === d) {
        activeState = { start: null, last: null, bits: ZERO, install: null, origin: 'reset' };
        aliveState = { start: null, last: null, bits: ZERO, install: null, origin: 'reset' };
        logicalId = `dev-${i}-1`;
      }

      const isV2 = d >= upgradeOffset;
      const didAlive = rng() < aliveProb;
      const didActive = didAlive && rng() < actProb / aliveProb;

      if (didAlive) {
        if (!isV2) {
          events.push({
            deviceId: `legacy-${i}`,
            event: 'app_alive',
            date: ymd,
            isV2: false,
            prevGap: null,
            origin: null,
            activeDays7: null,
            activeDays28: null,
            historyDays: null,
            ageMilestone: null,
          });
        } else {
          let gap: number;
          let origin: string | null = null;
          if (aliveState.last === null) {
            gap = 0;
            origin = aliveState.origin === 'fresh' && d > upgradeOffset ? 'upgrade' : aliveState.origin;
            aliveState.start = t;
            aliveState.last = t;
            aliveState.bits = ONE;
            if (origin === 'fresh') aliveState.install = t;
          } else {
            const diff = t - aliveState.last;
            if (diff >= 1) {
              gap = diff >= 91 ? 91 : diff;
              aliveState.bits = diff >= 128 ? ONE : (aliveState.bits << BigInt(diff)) | ONE;
              aliveState.last = t;
            } else {
              gap = -1;
            }
          }
          const hDays = aliveState.start === null ? 1 : Math.min(28, t - aliveState.start + 1);
          events.push({
            deviceId: logicalId,
            event: 'app_alive',
            date: ymd,
            isV2: true,
            prevGap: gap,
            origin,
            activeDays7: null,
            activeDays28: popcount(aliveState.bits, 28),
            historyDays: hDays,
            ageMilestone: null,
          });
        }
      }

      if (didActive) {
        if (!isV2) {
          events.push({
            deviceId: `legacy-${i}`,
            event: 'app_active',
            date: ymd,
            isV2: false,
            prevGap: null,
            origin: null,
            activeDays7: null,
            activeDays28: null,
            historyDays: null,
            ageMilestone: null,
          });
        } else {
          let gap: number;
          let origin: string | null = null;
          if (activeState.last === null) {
            gap = 0;
            origin = activeState.origin === 'fresh' && d > upgradeOffset ? 'upgrade' : activeState.origin;
            activeState.start = t;
            activeState.last = t;
            activeState.bits = ONE;
            if (origin === 'fresh') activeState.install = t;
          } else {
            const diff = t - activeState.last;
            if (diff >= 1) {
              gap = diff >= 91 ? 91 : diff;
              activeState.bits = diff >= 128 ? ONE : (activeState.bits << BigInt(diff)) | ONE;
              activeState.last = t;
            } else {
              gap = -1;
            }
          }
          const hDays = activeState.start === null ? 1 : Math.min(28, t - activeState.start + 1);
          const age = activeState.install !== null ? t - activeState.install : -1;
          events.push({
            deviceId: logicalId,
            event: 'app_active',
            date: ymd,
            isV2: true,
            prevGap: gap,
            origin,
            activeDays7: popcount(activeState.bits, 7),
            activeDays28: popcount(activeState.bits, 28),
            historyDays: hDays,
            ageMilestone: activeState.install !== null && milestones.has(age) ? age : 0,
          });
        }
      }
    }

    if (includeClockSkew && i === 0) {
      events.push({
        deviceId: logicalId,
        event: 'app_active',
        date: addDays(startDate, days - 3),
        isV2: true,
        prevGap: -1,
        origin: null,
        activeDays7: 1,
        activeDays28: 1,
        historyDays: 10,
        ageMilestone: 0,
      });
    }
  }
  return events;
}

function buildMockAudienceRows(events: SimEvent[], period: 1 | 7 | 30 | 90 | 'all', through: string): unknown[][] {
  const fromYmd = period === 'all' ? '2026-12-01' : addDays(through, -(period - 1));
  const weekStart = mondayOf(through);
  const monthStart = `${through.slice(0, 8)}01`;
  const r28Start = addDays(through, -27);
  const r7Start = addDays(through, -6);

  const countWindowUnique = (evName: 'app_active' | 'app_alive', S: string, E: string) =>
    events.filter(
      e =>
        e.event === evName &&
        e.prevGap !== null &&
        e.prevGap >= 0 &&
        e.date >= S &&
        e.date <= E &&
        (e.prevGap === 0 || e.prevGap > dayIndex(e.date) - dayIndex(S)),
    ).length;

  const actInPeriod = events.filter(e => e.event === 'app_active' && e.date >= fromYmd && e.date <= through);
  const actV2InPeriod = actInPeriod.filter(e => e.isV2);
  const actPeriodUnique =
    period === 'all'
      ? actV2InPeriod.filter(e => e.prevGap === 0).length
      : countWindowUnique('app_active', fromYmd, through);

  const calWeekAct = events.filter(e => e.event === 'app_active' && e.date >= weekStart && e.date <= through);
  const calMonthAct = events.filter(e => e.event === 'app_active' && e.date >= monthStart && e.date <= through);
  const r28Act = events.filter(e => e.event === 'app_active' && e.date >= r28Start && e.date <= through);
  const todayAct = events.filter(e => e.event === 'app_active' && e.date === through);

  const aliveInPeriod = events.filter(e => e.event === 'app_alive' && e.date >= fromYmd && e.date <= through);
  const aliveV2 = aliveInPeriod.filter(e => e.isV2);
  const alivePeriodUnique =
    period === 'all'
      ? aliveV2.filter(e => e.prevGap === 0).length
      : countWindowUnique('app_alive', fromYmd, through);

  const rows: unknown[][] = [
    [
      'act_sum',
      '',
      actInPeriod.length,
      [
        actV2InPeriod.length,
        actPeriodUnique,
        actV2InPeriod.filter(e => e.prevGap === 0 && e.origin === 'fresh').length,
        actV2InPeriod.filter(e => e.prevGap === 0 && e.origin === 'upgrade').length,
        actV2InPeriod.filter(e => e.prevGap === 0 && e.origin === 'reset').length,
        actV2InPeriod.filter(e => e.prevGap === -1).length,
        countWindowUnique('app_active', weekStart, through),
        calWeekAct.length,
        calWeekAct.filter(e => e.isV2).length,
        countWindowUnique('app_active', monthStart, through),
        calMonthAct.length,
        calMonthAct.filter(e => e.isV2).length,
        countWindowUnique('app_active', r28Start, through),
        r28Act.length,
        r28Act.filter(e => e.isV2).length,
        todayAct.filter(e => e.prevGap !== null && e.prevGap >= 0).length,
        todayAct.length,
        countWindowUnique('app_active', r7Start, through),
      ].join(','),
    ],
    [
      'alive_sum',
      '',
      aliveInPeriod.length,
      [
        aliveV2.length,
        alivePeriodUnique,
        aliveV2.filter(e => e.prevGap === 0 && e.origin === 'fresh').length,
        aliveV2.filter(e => e.prevGap === 0 && e.origin === 'upgrade').length,
        aliveV2.filter(e => e.prevGap === 0 && e.origin === 'reset').length,
        countWindowUnique('app_alive', weekStart, through),
        countWindowUnique('app_alive', monthStart, through),
        countWindowUnique('app_alive', r28Start, through),
        events.filter(e => e.event === 'app_alive' && e.date === through && e.prevGap !== null && e.prevGap >= 0).length,
      ].join(','),
    ],
  ];

  const retMap = new Map<string, number>();
  for (const e of actV2InPeriod) {
    if (e.prevGap === null || e.prevGap < 0) continue;
    const key =
      e.prevGap === 0
        ? e.origin === 'fresh' || e.origin === 'upgrade' || e.origin === 'reset'
          ? e.origin
          : 'reset'
        : e.prevGap === 1
          ? 'consecutive'
          : e.prevGap <= 7
            ? 'weekly'
            : e.prevGap <= 30
              ? 'monthly'
              : e.prevGap <= 90
                ? 'dormant'
                : 'long_dormant';
    retMap.set(key, (retMap.get(key) ?? 0) + 1);
  }
  for (const [k, v] of retMap) rows.push(['ret_gap', k, v, '']);

  const dnPairs = [1, 2, 3, 7, 14, 30].map(n => {
    const cohortEnd = addDays(through, -n);
    const retStart = addDays(fromYmd, n);
    if (fromYmd > cohortEnd) return `${n}:0:0`;
    const cohort = events.filter(
      e => e.event === 'app_active' && e.prevGap === 0 && e.origin === 'fresh' && e.date >= fromYmd && e.date <= cohortEnd,
    ).length;
    const retained = events.filter(
      e => e.event === 'app_active' && e.ageMilestone === n && e.date >= retStart && e.date <= through,
    ).length;
    return `${n}:${cohort}:${retained}`;
  });
  rows.push(['dn_ret', '', 0, dnPairs.join('|')]);

  const l7 = new Map<number, number>();
  const l28 = new Map<number, number>();
  let mature = 0;
  let warming = 0;
  for (const e of actV2InPeriod) {
    if (e.historyDays === 28) {
      mature += 1;
      if (e.activeDays7) l7.set(e.activeDays7, (l7.get(e.activeDays7) ?? 0) + 1);
      if (e.activeDays28) l28.set(e.activeDays28, (l28.get(e.activeDays28) ?? 0) + 1);
    } else if (e.historyDays !== null && e.historyDays < 28) {
      warming += 1;
    }
  }
  for (const [k, v] of l7) rows.push(['l7', String(k), v, '']);
  for (const [k, v] of l28) rows.push(['l28', String(k), v, '']);
  rows.push(['l_meta', '', mature, String(warming)]);

  return rows;
}

function baseFixture() {
  return {
    summary: [[5, 16, 8, 2, 80, 22, 14, 2, 160, '2027-03-30T04:55:00Z', 12, 10, 11]],
    daily: [['2027-03-30', 5, 25, 7, 4, 1, 50, 12]],
    breakdown: [['ver', '2.1.0', 80, 16]],
    hourly: [[9, 4, 25, 6]],
    workflowDetails: [],
    uxAndRelease: [],
    site: [['sum', '', 4, 3, '1,1,0,0']],
  };
}

test('모의기 검증: 기기 60대 × 120일 사건에서 창별·달력·전체·설치 기반 고유 수가 실제와 정확히 일치한다', () => {
  const startDate = '2026-12-01';
  const through = '2027-03-30';
  const now = new Date('2027-03-30T05:00:00Z');
  const events = simulateDevices({ deviceCount: 60, days: 120, startDate, seed: 20261210, includeClockSkew: true });

  const actualUnique = (evName: 'app_active' | 'app_alive', S: string, E: string) =>
    new Set(
      events
        .filter(e => e.event === evName && e.isV2 && e.prevGap !== -1 && e.date >= S && e.date <= E)
        .map(e => e.deviceId),
    ).size;

  for (const period of [7, 30, 90, 'all'] as const) {
    const input = parseShookshokInput({ days: period });
    const bounds = periodBounds(period, now);
    const audienceRows = buildMockAudienceRows(events, period, through);
    const data = assembleShookshokStats(input, bounds, { ...baseFixture(), audience: audienceRows }, META);

    assert.ok(data.audience);
    assert.equal(data.audience.hasV2Data, true);
    assert.equal(data.audience.coverage.partial, false);
    assert.equal(data.audience.coverage.pct, 100);

    const S = period === 'all' ? '2026-12-01' : addDays(through, -(period - 1));
    assert.equal(data.audience.uniqueActive, actualUnique('app_active', S, through));
    assert.equal(data.audience.alive.uniqueDevices, actualUnique('app_alive', S, through));
    assert.equal(data.audience.calendarWeek.uniqueActive, actualUnique('app_active', mondayOf(through), through));
    assert.equal(data.audience.calendarMonth.uniqueActive, actualUnique('app_active', '2027-03-01', through));
    assert.equal(data.audience.stickiness.rolling28Unique, actualUnique('app_active', addDays(through, -27), through));
    assert.equal(data.audience.rolling7Unique, actualUnique('app_active', addDays(through, -6), through));
    assert.equal(data.audience.clockSkewExcluded, 1);

    const d30 = data.audience.retention.find(r => r.day === 30);
    assert.ok(d30);
    if (period === 7 || period === 30) {
      assert.equal(d30.cohortSize, null);
      assert.equal(d30.rate, null);
    } else {
      assert.ok(d30.cohortSize !== null && d30.cohortSize > 0);
    }
    assert.equal(data.audience.frequency.l7.length, 7);
    assert.equal(data.audience.frequency.l28.length, 28);
  }
});

test('부분 덮개율: 옛 판(v1) 사건이 섞이면 부분(옛 판 n%)으로 표시하고 옛 판 몫을 추정해 더하지 않는다', () => {
  const now = new Date('2027-03-30T05:00:00Z');
  const through = '2027-03-30';
  const events = simulateDevices({ deviceCount: 50, days: 120, startDate: '2026-12-01', seed: 42, includeLegacy: true });
  const data = assembleShookshokStats(
    parseShookshokInput({ days: 30 }),
    periodBounds(30, now),
    { ...baseFixture(), audience: buildMockAudienceRows(events, 30, through) },
    META,
  );
  assert.ok(data.audience);
  assert.equal(data.audience.coverage.partial, true);
  assert.ok((data.audience.coverage.legacyPct ?? 0) > 0);
  const S = addDays(through, -29);
  const v2Only = new Set(events.filter(e => e.event === 'app_active' && e.isV2 && e.date >= S && e.date <= through).map(e => e.deviceId)).size;
  assert.equal(data.audience.uniqueActive, v2Only);
});

test('미관측(v1만 존재) 시 null / hasV2Data=false, audience 실패 시 error 격리', () => {
  const bounds = periodBounds(7, new Date('2026-12-08T05:00:00Z'));
  const empty = assembleShookshokStats(
    parseShookshokInput({ days: 7 }),
    bounds,
    {
      ...baseFixture(),
      audience: [
        ['act_sum', '', 40, '0,0,0,0,0,0,0,15,0,0,40,0,0,40,0,0,5,0'],
        ['alive_sum', '', 0, '0,0,0,0,0,0,0,0,0'],
        ['dn_ret', '', 0, '1:0:0|2:0:0|3:0:0|7:0:0|14:0:0|30:0:0'],
        ['l_meta', '', 0, '0'],
      ],
    },
    META,
  );
  assert.ok(empty.audience);
  assert.equal(empty.audience.hasV2Data, false);
  assert.equal(empty.audience.uniqueActive, null);

  const failed = assembleShookshokStats(parseShookshokInput({ days: 7 }), bounds, { ...baseFixture(), audience: null }, META);
  assert.equal(failed.audience, null);
  assert.equal(failed.sections.audience, 'error');
});

test('조회문 계약·캐시 키 v5·업데이트 관측 지표를 검증한다', () => {
  assert.ok((OPTIONAL_SECTIONS as readonly string[]).includes('audience'));
  assert.equal(hogqlIntOrNull('prev_active_gap'), 'toInt64OrNull(toString(properties.prev_active_gap))');

  const now = new Date('2027-03-30T05:00:00Z');
  const q30 = buildShookshokQueries(parseShookshokInput({ days: 30 }), now).queries;
  assert.match(q30.audience, new RegExp(`LIMIT ${AUDIENCE_LIMIT}$`));
  assert.match(q30.audience, /Asia\/Seoul/);
  assert.match(q30.audience, /toInt64OrNull\(toString\(properties\.prev_active_gap\)\)/);
  assert.doesNotMatch(q30.audience, /INTERVAL/);
  assert.doesNotMatch(q30.audience, /LIMIT 90\b/);
  assert.match(q30.uxAndRelease, /'upd_def' AS kind/);
  assert.match(q30.uxAndRelease, /'upd_res' AS kind/);
  assert.match(q30.daily, /app_alive/);

  const qAll = buildShookshokQueries(parseShookshokInput({ days: 'all' }), now).queries;
  assert.doesNotMatch(qAll.audience, /INTERVAL/);
  assert.doesNotMatch(qAll.audience, /LIMIT 90\b/);

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/shookshok-stats/server.ts'), 'utf8');
  assert.match(serverSrc, /shookshok-stats-snapshot-v5/);

  const updData = assembleShookshokStats(
    parseShookshokInput({ days: 7 }),
    periodBounds(7, now),
    {
      ...baseFixture(),
      uxAndRelease: [
        ['upd', 'install_succeeded', 4, 4, 'win-nsis:'],
        ['upd', 'install_launched', 16, 15, 'win-nsis:'],
        ['upd', 'install_verified', 15, 14, 'win-nsis:'],
        ['upd', 'install_failed', 2, 2, 'win-nsis:restart'],
        ['upd', 'prefetch_ready', 22, 20, 'win-nsis:'],
        ['upd', 'store_update_available', 18, 16, 'win-store:'],
        ['upd_def', 'fullscreen', 12, 10, 'win-nsis'],
        ['upd_res', 'lt1m', 7, 6, 'win-nsis'],
      ],
    },
    META,
  );
  assert.equal(updData.updateMetrics.launched, 20);
  assert.equal(updData.updateMetrics.verifiedRate, 75);
  assert.equal(updData.updateMetrics.failedRate, 10);
  assert.equal(updData.updateMetrics.prefetchReady, 22);
  assert.equal(updData.updateMetrics.deferReasons[0]?.reason, 'fullscreen');
  assert.equal(updData.updateMetrics.resumeWaits[0]?.bucket, 'lt1m');
  assert.equal(updData.updateMetrics.storeActions.length, 1);
});
