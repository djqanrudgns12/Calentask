import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'

interface OutboxRow {
  id: number
  connectionId: string
  activityId: string
  op: 'UPSERT' | 'DELETE'
  force: boolean
  jobId: string | null
  status: 'PENDING' | 'RUNNING' | 'FAILED' | 'SKIPPED'
  lockedBy: string | null
  lockedAtMs: number | null
  availableAtMs: number
  remoteSnapshot: Record<string, unknown> | null
}

/**
 * 20261202010000 / 20261202030000 SQL Outbox·Lease·Orphan Recovery 상태 머신 참조 모델
 */
class InMemoryOutboxStore {
  nextId = 1
  rows: OutboxRow[] = []
  conn = { id: 'conn-1', lockOwner: null as string | null, generation: 1, rerunRequested: false }

  enqueueFromTrigger(params: {
    activityId: string
    op: 'UPSERT' | 'DELETE'
    force?: boolean
    jobId?: string | null
    remoteSnapshot?: Record<string, unknown> | null
    nowMs: number
  }) {
    const existing = this.rows.find(
      (r) => r.connectionId === this.conn.id && r.activityId === params.activityId
    )
    if (!existing) {
      this.rows.push({
        id: this.nextId++,
        connectionId: this.conn.id,
        activityId: params.activityId,
        op: params.op,
        force: Boolean(params.force),
        jobId: params.jobId ?? null,
        status: 'PENDING',
        lockedBy: null,
        lockedAtMs: null,
        availableAtMs: params.nowMs + 1500, // 1500ms coalescing
        remoteSnapshot: params.remoteSnapshot ?? null,
      })
      return
    }
    existing.op = params.op
    existing.status = 'PENDING'
    existing.lockedBy = null
    existing.lockedAtMs = null
    existing.force = existing.force || Boolean(params.force)
    existing.jobId = params.jobId ?? existing.jobId
    existing.remoteSnapshot = params.remoteSnapshot ?? existing.remoteSnapshot
    existing.availableAtMs = Math.min(existing.availableAtMs, params.nowMs + 1500)
  }

  acquireLease(owner: string): number | null {
    if (this.conn.lockOwner && this.conn.lockOwner !== owner) {
      this.conn.rerunRequested = true
      return null
    }
    this.conn.lockOwner = owner
    this.conn.generation += 1
    this.recoverOrphans(owner, true)
    return this.conn.generation
  }

  recoverOrphans(owner: string, includeOwnStale: boolean, nowMs = Date.now()) {
    const orphans = this.rows.filter(
      (r) =>
        r.connectionId === this.conn.id &&
        r.status === 'RUNNING' &&
        (r.lockedBy !== owner || (includeOwnStale && (r.lockedAtMs ?? 0) < nowMs - 120_000))
    )
    for (const orphan of orphans) {
      const pending = this.rows.find(
        (p) =>
          p.id !== orphan.id &&
          p.connectionId === this.conn.id &&
          p.activityId === orphan.activityId &&
          p.status === 'PENDING'
      )
      if (pending) {
        pending.jobId = orphan.jobId ?? pending.jobId
        pending.force = pending.force || orphan.force
        pending.remoteSnapshot = orphan.remoteSnapshot ?? pending.remoteSnapshot
        pending.availableAtMs = Math.min(pending.availableAtMs, nowMs)
        this.rows = this.rows.filter((x) => x.id !== orphan.id)
      } else {
        orphan.status = 'PENDING'
        orphan.lockedBy = null
        orphan.lockedAtMs = null
        orphan.availableAtMs = nowMs
      }
    }
  }

  claim(owner: string, gen: number, ignoreCoalesce: boolean, nowMs: number): OutboxRow[] {
    if (this.conn.lockOwner !== owner || this.conn.generation !== gen) {
      throw new Error('FENCED')
    }
    this.recoverOrphans(owner, false, nowMs)
    const eligible = this.rows.filter(
      (r) =>
        r.connectionId === this.conn.id &&
        r.status === 'PENDING' &&
        (ignoreCoalesce || r.availableAtMs <= nowMs)
    )
    for (const r of eligible) {
      r.status = 'RUNNING'
      r.lockedBy = owner
      r.lockedAtMs = nowMs
    }
    return eligible
  }
}

test('Outbox coalescing(1500ms), p_ignore_coalesce, ON CONFLICT job_id/force 보존, 고아 회수·병합, fencing을 검증한다', () => {
  const store = new InMemoryOutboxStore()
  const t0 = 1_700_000_000_000

  // 1) jobId+force로 적재 후 일반 업데이트가 덮어씌워져도 job_id/force가 유지된다
  store.enqueueFromTrigger({ activityId: 'act-1', op: 'UPSERT', force: true, jobId: 'job-99', nowMs: t0 })
  store.enqueueFromTrigger({ activityId: 'act-1', op: 'UPSERT', force: false, jobId: null, nowMs: t0 + 100 })
  assert.equal(store.rows[0].jobId, 'job-99')
  assert.equal(store.rows[0].force, true)

  const gen1 = store.acquireLease('worker-1')!
  // 2) 1500ms 이전에는 p_ignore_coalesce=false면 claim 되지 않고, true면 즉시 claim
  assert.equal(store.claim('worker-1', gen1, false, t0 + 500).length, 0)
  const claimed = store.claim('worker-1', gen1, true, t0 + 500)
  assert.equal(claimed.length, 1)
  assert.equal(claimed[0].status, 'RUNNING')

  // 3) worker-1 크래시 상태 가정: 동일 활동에 새 PENDING 행이 함께 있을 때 worker-2가 고아 회수 시 병합
  store.rows.push({
    id: store.nextId++,
    connectionId: store.conn.id,
    activityId: 'act-1',
    op: 'UPSERT',
    force: false,
    jobId: null,
    status: 'PENDING',
    lockedBy: null,
    lockedAtMs: null,
    availableAtMs: t0 + 2000,
    remoteSnapshot: null,
  })
  store.conn.lockOwner = null // 만료/크래시 해제 가정
  const gen2 = store.acquireLease('worker-2')!

  // 구 세대 worker-1의 claim 시도는 FENCED
  assert.throws(() => store.claim('worker-1', gen1, true, t0 + 3000), /FENCED/)

  // 병합되어 1행만 남고 job_id='job-99', force=true 보존
  assert.equal(store.rows.length, 1)
  assert.equal(store.rows[0].jobId, 'job-99')
  assert.equal(store.rows[0].force, true)

  const recovered = store.claim('worker-2', gen2, false, t0 + 3000)
  assert.equal(recovered.length, 1)
})

test('SQL 마이그레이션 및 worker.ts 소스 계약을 검증한다', () => {
  const expandSql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261202010000_hybrid_sync_expand.sql'),
    'utf8'
  )
  const p2Sql = fs.readFileSync(
    path.join(process.cwd(), 'supabase/migrations/20261202030000_hybrid_sync_p2_rpcs_and_b5.sql'),
    'utf8'
  )
  const workerTs = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/sync/worker.ts'),
    'utf8'
  )

  // SQL 계약: 1500ms coalescing, job_id/force 보존, read_only/mirrorGate 팬아웃 차단, 고아 회수, FENCED, 부분 인덱스 RPC
  assert.match(expandSql, /1500 milliseconds/)
  assert.match(expandSql, /job_id\s*=\s*coalesce\(excluded\.job_id/i)
  assert.match(expandSql, /calentask\.sync_origin_read_only/)
  assert.match(expandSql, /if v_origin_read_only and not coalesce/i)
  assert.match(expandSql, /mirrorGate/i)
  assert.match(p2Sql, /calentask_recover_orphans/)
  assert.match(p2Sql, /p_ignore_coalesce boolean default false/)
  assert.match(p2Sql, /raise exception 'FENCED'/)
  assert.match(p2Sql, /sync_enqueue_outbox_items/)
  assert.match(p2Sql, /unique_violation/)

  // Worker write-kick push 우선 및 mirrorGate/auth FAILED 전이 계약
  assert.match(workerTs, /if \(reason === 'write'\)/)
  assert.match(workerTs, /doPush\(true\)/)
  assert.match(workerTs, /p_ignore_coalesce:\s*ignoreCoalesce|sync_claim_outbox/)
  assert.match(workerTs, /mirrorGatePending/)
  assert.match(workerTs, /status:\s*'FAILED'/)
})
