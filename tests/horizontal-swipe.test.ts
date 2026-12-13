import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_SWIPE_THRESHOLDS,
  HorizontalSwipeTracker,
  SWIPE_BLOCK_SELECTOR,
  isSwipeBlocked,
  requiredSwipeDistance,
  type SwipeElementLike,
} from '@/lib/horizontalSwipe'

const WIDTH = 390 // iPhone 세로 폭
type Step = [x: number, y: number, t: number]

/** 실제 터치 순서(start → move… → end)를 그대로 흘려 넣는다. */
function gesture(
  steps: Step[],
  opts: { blocked?: boolean; touchCount?: number; preventedAt?: number; startSelection?: string; endSelection?: string } = {},
) {
  const tracker = new HorizontalSwipeTracker()
  const [first, ...rest] = steps
  tracker.start({
    id: 1, x: first[0], y: first[1], t: first[2],
    touchCount: opts.touchCount ?? 1, viewportWidth: WIDTH,
    blocked: opts.blocked ?? false, selectionText: opts.startSelection,
  })
  const last = rest.pop() ?? first
  rest.forEach(([x, y, t], i) => tracker.move({ id: 1, x, y, t, touchCount: 1, defaultPrevented: opts.preventedAt === i }))
  return tracker.end({ id: 1, x: last[0], y: last[1], t: last[2], viewportWidth: WIDTH, selectionText: opts.endSelection })
}

test('빠르고 수평인 의도적 스와이프는 넘긴다', () => {
  assert.equal(gesture([[300, 400, 0], [280, 402, 30], [220, 405, 90], [160, 410, 180]]), 'left')
  assert.equal(gesture([[90, 400, 0], [110, 398, 30], [180, 396, 90], [240, 392, 200]]), 'right')
})

test('버튼을 옆으로 살짝 끄는 동작(이전 기준 50px 초과)은 넘기지 않는다', () => {
  assert.ok(requiredSwipeDistance(WIDTH) > 60)
  assert.equal(gesture([[200, 400, 0], [180, 400, 40], [140, 401, 120]]), null)
})

test('대각선으로 흐른 스크롤(|dx|가 |dy|보다 조금 큼)은 넘기지 않는다', () => {
  assert.equal(gesture([[300, 500, 0], [288, 490, 40], [240, 450, 120], [200, 420, 200]]), null)
})

test('세로로 시작한 스크롤은 이후 옆으로 크게 흘러도 넘기지 않는다', () => {
  assert.equal(gesture([[300, 500, 0], [298, 485, 30], [200, 470, 120], [120, 465, 220]]), null)
})

test('천천히 오래 끄는 동작은 넘기지 않는다', () => {
  assert.equal(gesture([[320, 400, 0], [300, 400, 200], [200, 402, 700], [100, 404, 1200]]), null)
})

test('막힌 요소에서 시작했거나 화면 끝에서 시작한 동작은 추적하지 않는다', () => {
  assert.equal(gesture([[300, 400, 0], [250, 400, 60], [150, 400, 150]], { blocked: true }), null)
  assert.equal(gesture([[10, 400, 0], [60, 400, 60], [200, 400, 150]]), null)
  assert.equal(gesture([[WIDTH - 8, 400, 0], [WIDTH - 60, 400, 60], [150, 400, 150]]), null)
})

test('두 손가락 동작과 안쪽 컴포넌트가 가로챈 동작은 넘기지 않는다', () => {
  assert.equal(gesture([[300, 400, 0], [250, 400, 60], [150, 400, 150]], { touchCount: 2 }), null)
  assert.equal(gesture([[300, 400, 0], [280, 400, 30], [200, 400, 90], [150, 400, 150]], { preventedAt: 1 }), null)
})

test('글자를 새로 끌어 선택한 동작은 넘기지 않고, 원래 있던 선택은 방해하지 않는다', () => {
  const swipe: Step[] = [[300, 400, 0], [280, 400, 30], [150, 400, 150]]
  assert.equal(gesture(swipe, { endSelection: '선택한 글' }), null)
  assert.equal(gesture(swipe, { startSelection: '이전 선택', endSelection: '이전 선택' }), 'left')
})

test('끝난 동작의 상태는 다음 동작에 남지 않는다(touchend 누락·취소 뒤 탭)', () => {
  const tracker = new HorizontalSwipeTracker()
  tracker.start({ id: 1, x: 300, y: 400, t: 0, touchCount: 1, viewportWidth: WIDTH, blocked: false })
  tracker.move({ id: 1, x: 200, y: 400, t: 80, touchCount: 1 })
  tracker.cancel() // touchcancel
  assert.equal(tracker.end({ id: 1, x: 150, y: 400, t: 120, viewportWidth: WIDTH }), null)

  // touchend를 못 받은 채 새 손가락이 막힌 요소에서 시작하면 이전 상태를 버린다.
  tracker.start({ id: 2, x: 300, y: 400, t: 1000, touchCount: 1, viewportWidth: WIDTH, blocked: false })
  tracker.move({ id: 2, x: 150, y: 400, t: 1080, touchCount: 1 })
  tracker.start({ id: 3, x: 200, y: 300, t: 2000, touchCount: 1, viewportWidth: WIDTH, blocked: true })
  assert.equal(tracker.end({ id: 3, x: 201, y: 300, t: 2050, viewportWidth: WIDTH }), null)
  assert.equal(tracker.end({ id: 2, x: 100, y: 400, t: 2060, viewportWidth: WIDTH }), null)
})

test('기본 기준값은 화면 폭의 22% 또는 72px 중 큰 값이다', () => {
  assert.equal(requiredSwipeDistance(300), DEFAULT_SWIPE_THRESHOLDS.minDistance)
  assert.equal(requiredSwipeDistance(500), 110)
})

// --- 시작 요소 판정 ---

interface FakeEl extends SwipeElementLike { blocked: boolean; overflowX: string }
function el(parent: FakeEl | null, init: Partial<Pick<FakeEl, 'blocked' | 'overflowX' | 'scrollWidth' | 'clientWidth'>> = {}): FakeEl {
  return {
    parentElement: parent,
    blocked: init.blocked ?? false,
    overflowX: init.overflowX ?? 'visible',
    scrollWidth: init.scrollWidth ?? 100,
    clientWidth: init.clientWidth ?? 100,
    matches(selector: string) {
      assert.equal(selector, SWIPE_BLOCK_SELECTOR)
      return this.blocked
    },
  }
}
const overflow = (e: SwipeElementLike) => (e as FakeEl).overflowX

test('세그먼트 탭·드래그 대상 등 막는 요소 안에서 시작하면 막는다', () => {
  const container = el(null)
  const tablist = el(container, { blocked: true })
  const tabLabel = el(el(tablist))
  assert.equal(isSwipeBlocked(tabLabel, container, overflow), true)
  assert.equal(isSwipeBlocked(el(el(container)), container, overflow), false)
})

test('실제로 가로 스크롤되는 조상 안에서 시작하면 막고, 넘치지 않거나 숨김이면 막지 않는다', () => {
  const container = el(null)
  const scroller = el(container, { overflowX: 'auto', scrollWidth: 800, clientWidth: 390 })
  assert.equal(isSwipeBlocked(el(scroller), container, overflow), true)
  const notOverflowing = el(container, { overflowX: 'auto', scrollWidth: 390, clientWidth: 390 })
  assert.equal(isSwipeBlocked(el(notOverflowing), container, overflow), false)
  const hidden = el(container, { overflowX: 'hidden', scrollWidth: 800, clientWidth: 390 })
  assert.equal(isSwipeBlocked(el(hidden), container, overflow), false)
})

test('안쪽 스와이프 영역은 자기 안에서는 동작하고, 바깥 화면 넘기기는 막는다', () => {
  const outer = el(null)
  const innerSwipeArea = el(outer, { blocked: true }) // data-no-swipe
  const card = el(innerSwipeArea)
  assert.equal(isSwipeBlocked(card, innerSwipeArea, overflow), false)
  assert.equal(isSwipeBlocked(card, outer, overflow), true)
})

test('컨테이너에 닿지 않는 대상(떨어져 나간 요소·포털)은 막는다', () => {
  const container = el(null)
  assert.equal(isSwipeBlocked(el(el(null)), container, overflow), true)
  assert.equal(isSwipeBlocked(null, container, overflow), true)
})
