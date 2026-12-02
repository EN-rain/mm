export type BookSwipeDirection = 'next' | 'prev';

export interface BookSwipeContext {
  camMode: 'default' | 'bookOpen' | 'works' | 'explore';
  isMobileViewport: boolean;
  isPhoneBlocking: boolean;
  isExploreMode: boolean;
  isOccluded: boolean;
  bookOpenProgress: number;
}

export interface BookSwipePointerSample {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  timeMs: number;
}

export type BookSwipeUpOutcome =
  | { kind: 'turn'; direction: BookSwipeDirection }
  | { kind: 'cancelled_drag' }
  | { kind: 'tap' }
  | { kind: 'ignore' };

export const BOOK_SWIPE_MIN_DISTANCE_PX = 32;
export const BOOK_SWIPE_FLICK_MIN_DISTANCE_PX = 22;
export const BOOK_SWIPE_FLICK_MIN_VELOCITY_PX_PER_MS = 0.25;
export const BOOK_SWIPE_MAX_DURATION_MS = 750;
export const BOOK_SWIPE_DIRECTION_RATIO = 1.25;
export const BOOK_SWIPE_MIN_OPEN_PROGRESS = 0.75;

export function canStartBookSwipe(ctx: BookSwipeContext, pointerType: string): boolean {
  if (!ctx.isMobileViewport) return false;
  if (ctx.camMode !== 'bookOpen') return false;
  if (ctx.isPhoneBlocking || ctx.isExploreMode || ctx.isOccluded) return false;
  if (ctx.bookOpenProgress < BOOK_SWIPE_MIN_OPEN_PROGRESS) return false;
  return pointerType !== 'mouse';
}

export function evaluateBookSwipe(
  start: Pick<BookSwipePointerSample, 'clientX' | 'clientY' | 'timeMs'>,
  end: Pick<BookSwipePointerSample, 'clientX' | 'clientY' | 'timeMs'>,
): BookSwipeDirection | null {
  const dx = end.clientX - start.clientX;
  const dy = end.clientY - start.clientY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const elapsedMs = Math.max(1, end.timeMs - start.timeMs);

  if (elapsedMs > BOOK_SWIPE_MAX_DURATION_MS) return null;
  if (absDx < absDy * BOOK_SWIPE_DIRECTION_RATIO) return null;

  const velocityPxPerMs = absDx / elapsedMs;
  const isDistanceSwipe = absDx >= BOOK_SWIPE_MIN_DISTANCE_PX;
  const isQuickFlick =
    absDx >= BOOK_SWIPE_FLICK_MIN_DISTANCE_PX &&
    velocityPxPerMs >= BOOK_SWIPE_FLICK_MIN_VELOCITY_PX_PER_MS;

  if (!isDistanceSwipe && !isQuickFlick) return null;

  // Swipe left (dx < 0) turns forward to next page; swipe right (dx > 0) returns to previous page
  return dx < 0 ? 'next' : 'prev';
}

export class BookSwipeTracker {
  private readonly activePointers = new Set<number>();
  private tracked: BookSwipePointerSample | null = null;
  private multiTouchInvalidated = false;
  private maxMoveDist = 0;

  onPointerDown(sample: BookSwipePointerSample, ctx: BookSwipeContext): boolean {
    this.activePointers.add(sample.pointerId);

    if (this.activePointers.size > 1) {
      // Multi-touch (e.g. pinch zoom or second finger) cancels active single-finger swipe
      this.multiTouchInvalidated = true;
      this.tracked = null;
      return false;
    }

    if (!canStartBookSwipe(ctx, sample.pointerType)) {
      this.tracked = null;
      this.multiTouchInvalidated = false;
      this.maxMoveDist = 0;
      return false;
    }

    this.tracked = { ...sample };
    this.multiTouchInvalidated = false;
    this.maxMoveDist = 0;
    return true;
  }

  onPointerMove(sample: BookSwipePointerSample): boolean {
    if (!this.tracked || this.tracked.pointerId !== sample.pointerId || this.multiTouchInvalidated) {
      return false;
    }
    const dist = Math.hypot(sample.clientX - this.tracked.clientX, sample.clientY - this.tracked.clientY);
    if (dist > this.maxMoveDist) {
      this.maxMoveDist = dist;
    }
    return this.maxMoveDist >= 8;
  }

  isActiveGesture(): boolean {
    return this.tracked !== null && !this.multiTouchInvalidated;
  }

  onPointerUp(sample: BookSwipePointerSample, ctx: BookSwipeContext): BookSwipeUpOutcome {
    const hadMultiTouch = this.multiTouchInvalidated;
    const tracked = this.tracked;
    const wasTrackedPointer = tracked !== null && tracked.pointerId === sample.pointerId;

    this.activePointers.delete(sample.pointerId);
    if (wasTrackedPointer) {
      this.tracked = null;
    }
    if (this.activePointers.size === 0) {
      this.multiTouchInvalidated = false;
    }

    if (hadMultiTouch || !wasTrackedPointer || !tracked) {
      return hadMultiTouch ? { kind: 'ignore' } : { kind: 'tap' };
    }

    if (!canStartBookSwipe(ctx, sample.pointerType)) {
      return { kind: 'ignore' };
    }

    const direction = evaluateBookSwipe(tracked, sample);
    if (direction) {
      return { kind: 'turn', direction };
    }

    const endDist = Math.hypot(sample.clientX - tracked.clientX, sample.clientY - tracked.clientY);
    if (Math.max(endDist, this.maxMoveDist) >= 6) {
      return { kind: 'cancelled_drag' };
    }

    return { kind: 'tap' };
  }

  onPointerCancel(pointerId: number): void {
    this.activePointers.delete(pointerId);
    if (this.tracked?.pointerId === pointerId) {
      this.tracked = null;
    }
    if (this.activePointers.size === 0) {
      this.multiTouchInvalidated = false;
      this.maxMoveDist = 0;
    }
  }

  reset(): void {
    this.activePointers.clear();
    this.tracked = null;
    this.multiTouchInvalidated = false;
    this.maxMoveDist = 0;
  }
}
