/**
 * 모바일 가로 스와이프 판정기.
 *
 * 이전 구현(react-swipeable, delta 50px, |dx| > |dy|)은 다음 동작을 모두 "화면 넘기기"로 받아들였다.
 * - 세그먼트 탭(TabsList)·가로 스크롤 영역·버튼 위에서 손가락을 옆으로 조금 끄는 동작
 * - 세로 스크롤을 하다가 대각선(45° 이내)으로 흘러간 손가락
 * - 천천히 오래 끌어 내용을 살펴보는 동작
 * - 안쪽 컴포넌트가 자기 몫으로 처리한 스와이프(급식 날짜 넘기기, 드래그 앤 드롭)
 *
 * 여기서는 손가락이 처음 움직인 축으로 의도를 고정하고(축 잠금), 충분히 길고 수평이며 빠른
 * 동작만 스와이프로 인정한다. 시작 지점이 다른 제스처를 가진 요소이면 처음부터 추적하지 않는다.
 */

export type SwipeDirection = 'left' | 'right'

export interface SwipeThresholds {
  /** 이만큼 움직이면 처음 움직인 축으로 의도를 고정한다(px). */
  axisLockDistance: number
  /** 축 잠금 시 |dx| ≥ |dy| × 이 값이어야 가로로 본다. 아니면 세로(스크롤)로 고정한다. */
  axisLockRatio: number
  /** 최소 가로 이동 거리(px). */
  minDistance: number
  /** 화면 폭 대비 최소 가로 이동 비율. minDistance와 둘 중 큰 값을 쓴다. */
  minDistanceRatio: number
  /** 끝났을 때 |dx| ≥ |dy| × 이 값이어야 한다(2 → 약 26.5° 이내). */
  directionRatio: number
  /** 손가락을 댄 뒤 이 시간 안에 떼야 한다(ms). 천천히 끄는 동작은 넘기기가 아니다. */
  maxDurationMs: number
  /** 화면 좌우 끝 이 폭 안에서 시작한 동작은 OS 뒤로 가기 제스처와 겹치므로 무시한다(px). */
  edgeGuard: number
}

export const DEFAULT_SWIPE_THRESHOLDS: SwipeThresholds = {
  axisLockDistance: 10,
  axisLockRatio: 1.2,
  minDistance: 72,
  minDistanceRatio: 0.22,
  directionRatio: 2,
  maxDurationMs: 700,
  edgeGuard: 24,
}

/**
 * 시작 지점이 이 선택자에 걸리는 요소(또는 그 안)이면 화면 넘기기를 추적하지 않는다.
 * - 세그먼트/탭 목록, 슬라이더, 입력 요소, 편집기
 * - dnd-kit 드래그 대상(aria-roledescription)
 * - 스스로 가로 제스처를 처리하는 영역(data-no-swipe, .no-swipe, touch-action 클래스)
 * - 대화상자·메뉴 안
 */
export const SWIPE_BLOCK_SELECTOR = [
  '[data-no-swipe]:not([data-no-swipe="false"])',
  '.no-swipe',
  '.touch-pan-x',
  '.touch-none',
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="tablist"]',
  '[role="tab"]',
  '[role="slider"]',
  '[role="scrollbar"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[draggable="true"]',
  '[aria-roledescription="draggable"]',
  '[aria-roledescription="sortable"]',
].join(', ')

/** 판정에 필요한 만큼만 추린 요소 모양. 시험에서 가짜 요소를 넣을 수 있게 한다. */
export interface SwipeElementLike {
  matches(selector: string): boolean
  parentElement: SwipeElementLike | null
  scrollWidth: number
  clientWidth: number
}

export type OverflowXReader = (element: SwipeElementLike) => string

const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay'])

/** 실제로 가로로 스크롤되는 요소인지(내용이 넘치고 overflow-x가 스크롤 가능). */
export function isHorizontallyScrollable(element: SwipeElementLike, readOverflowX: OverflowXReader): boolean {
  if (element.scrollWidth <= element.clientWidth + 1) return false
  return SCROLLABLE_OVERFLOW.has(readOverflowX(element))
}

/**
 * target에서 container 직전까지 올라가며 화면 넘기기를 막는 요소가 있는지 본다.
 * container 자신은 검사하지 않는다(안쪽 스와이프 영역이 자기 컨테이너에 data-no-swipe를 달아도
 * 그 영역의 스와이프는 동작해야 하기 때문).
 * container에 닿지 못한 대상(포털 안, 이미 DOM에서 떨어진 요소)도 막는다.
 */
export function isSwipeBlocked(
  target: SwipeElementLike | null,
  container: SwipeElementLike,
  readOverflowX: OverflowXReader,
): boolean {
  let node = target
  while (node && node !== container) {
    if (node.matches(SWIPE_BLOCK_SELECTOR)) return true
    if (isHorizontallyScrollable(node, readOverflowX)) return true
    node = node.parentElement
  }
  return node !== container
}

export function requiredSwipeDistance(viewportWidth: number, t: SwipeThresholds = DEFAULT_SWIPE_THRESHOLDS): number {
  return Math.max(t.minDistance, viewportWidth * t.minDistanceRatio)
}

export function isEdgeStart(x: number, viewportWidth: number, t: SwipeThresholds = DEFAULT_SWIPE_THRESHOLDS): boolean {
  return x < t.edgeGuard || x > viewportWidth - t.edgeGuard
}

export interface SwipeStartInput {
  id: number
  x: number
  y: number
  t: number
  touchCount: number
  viewportWidth: number
  /** 시작 지점이 막는 요소 안이거나, 대화상자가 열려 있는 등 추적하면 안 되는 상황. */
  blocked: boolean
  /** 시작 시점에 이미 선택된 글자(이후 새로 생긴 선택만 문제 삼는다). */
  selectionText?: string
}

export interface SwipeMoveInput {
  id: number
  x: number
  y: number
  t: number
  touchCount: number
  /** 안쪽 컴포넌트가 touchmove를 preventDefault 했으면 그쪽 제스처다. */
  defaultPrevented?: boolean
}

export interface SwipeEndInput {
  id: number
  x: number
  y: number
  t: number
  viewportWidth: number
  selectionText?: string
}

type Axis = 'pending' | 'x' | 'y'

interface GestureState {
  id: number
  startX: number
  startY: number
  startT: number
  axis: Axis
  cancelled: boolean
  selectionText: string
}

/**
 * 한 손가락 가로 스와이프 상태 기계. DOM과 분리돼 있어 시험에서 실제 이벤트 순서를 그대로 흘려 넣을 수 있다.
 */
export class HorizontalSwipeTracker {
  private state: GestureState | null = null

  constructor(private readonly thresholds: SwipeThresholds = DEFAULT_SWIPE_THRESHOLDS) {}

  get isTracking(): boolean {
    return this.state !== null && !this.state.cancelled
  }

  start(input: SwipeStartInput): void {
    // 두 번째 손가락이 닿으면(핀치 등) 진행 중인 동작까지 버린다.
    if (input.touchCount !== 1) {
      this.state = null
      return
    }
    if (input.blocked || isEdgeStart(input.x, input.viewportWidth, this.thresholds)) {
      this.state = null
      return
    }
    this.state = {
      id: input.id,
      startX: input.x,
      startY: input.y,
      startT: input.t,
      axis: 'pending',
      cancelled: false,
      selectionText: input.selectionText ?? '',
    }
  }

  move(input: SwipeMoveInput): void {
    const s = this.state
    if (!s || s.cancelled || input.id !== s.id) return
    if (input.touchCount !== 1 || input.defaultPrevented) {
      s.cancelled = true
      return
    }
    if (s.axis !== 'pending') return
    const absX = Math.abs(input.x - s.startX)
    const absY = Math.abs(input.y - s.startY)
    if (Math.max(absX, absY) < this.thresholds.axisLockDistance) return
    s.axis = absX >= absY * this.thresholds.axisLockRatio ? 'x' : 'y'
    // 세로로 시작한 동작은 스크롤이다. 이후 옆으로 흘러도 넘기기로 보지 않는다.
    if (s.axis === 'y') s.cancelled = true
  }

  cancel(): void {
    this.state = null
  }

  end(input: SwipeEndInput): SwipeDirection | null {
    const s = this.state
    if (!s || input.id !== s.id) return null
    this.state = null
    if (s.cancelled) return null

    const dx = input.x - s.startX
    const dy = input.y - s.startY
    const absX = Math.abs(dx)
    const absY = Math.abs(dy)
    const t = this.thresholds

    // touchmove 없이 끝난 빠른 동작도 같은 축 잠금 규칙으로 본다.
    let axis = s.axis
    if (axis === 'pending' && Math.max(absX, absY) >= t.axisLockDistance) {
      axis = absX >= absY * t.axisLockRatio ? 'x' : 'y'
    }
    if (axis !== 'x') return null
    if (input.t - s.startT > t.maxDurationMs) return null
    if (absX < requiredSwipeDistance(input.viewportWidth, t)) return null
    if (absX < absY * t.directionRatio) return null
    // 글자를 끌어 선택하는 중이었다면 넘기지 않는다.
    const selection = input.selectionText ?? ''
    if (selection && selection !== s.selectionText) return null

    return dx < 0 ? 'left' : 'right'
  }
}
