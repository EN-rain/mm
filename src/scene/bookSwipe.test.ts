import { describe, expect, it } from 'vitest';
import {
  BookSwipeTracker,
  canStartBookSwipe,
  evaluateBookSwipe,
  type BookSwipeContext,
} from './bookSwipe';

const MOBILE_BOOK_CTX: BookSwipeContext = {
  camMode: 'bookOpen',
  isMobileViewport: true,
  isPhoneBlocking: false,
  isExploreMode: false,
  isOccluded: false,
  bookOpenProgress: 1,
};

describe('src/scene/bookSwipe', () => {
  describe('canStartBookSwipe', () => {
    it('allows touch and pen gestures when mobile bookOpen view is active and open', () => {
      expect(canStartBookSwipe(MOBILE_BOOK_CTX, 'touch')).toBe(true);
      expect(canStartBookSwipe(MOBILE_BOOK_CTX, 'pen')).toBe(true);
      expect(canStartBookSwipe(MOBILE_BOOK_CTX, '')).toBe(true);
    });

    it('blocks desktop mouse drags, non-book modes, and conflicting states', () => {
      expect(canStartBookSwipe(MOBILE_BOOK_CTX, 'mouse')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, isMobileViewport: false }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, camMode: 'default' }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, camMode: 'works' }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, isPhoneBlocking: true }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, isExploreMode: true }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, isOccluded: true }, 'touch')).toBe(false);
      expect(canStartBookSwipe({ ...MOBILE_BOOK_CTX, bookOpenProgress: 0.4 }, 'touch')).toBe(false);
    });
  });

  describe('evaluateBookSwipe', () => {
    it('recognizes horizontal left and right swipes for next and prev page turns', () => {
      expect(
        evaluateBookSwipe(
          { clientX: 280, clientY: 400, timeMs: 1000 },
          { clientX: 210, clientY: 408, timeMs: 1220 },
        ),
      ).toBe('next');

      expect(
        evaluateBookSwipe(
          { clientX: 120, clientY: 400, timeMs: 1000 },
          { clientX: 205, clientY: 392, timeMs: 1240 },
        ),
      ).toBe('prev');
    });

    it('supports quick velocity-assisted horizontal flicks over shorter distances', () => {
      expect(
        evaluateBookSwipe(
          { clientX: 200, clientY: 350, timeMs: 1000 },
          { clientX: 174, clientY: 352, timeMs: 1060 },
        ),
      ).toBe('next');
    });

    it('rejects vertical drags, sluggish drifts, and tiny jitter taps', () => {
      // Mostly vertical drag
      expect(
        evaluateBookSwipe(
          { clientX: 200, clientY: 300, timeMs: 1000 },
          { clientX: 238, clientY: 390, timeMs: 1200 },
        ),
      ).toBeNull();

      // Too slow (> 750ms)
      expect(
        evaluateBookSwipe(
          { clientX: 260, clientY: 300, timeMs: 1000 },
          { clientX: 180, clientY: 302, timeMs: 1900 },
        ),
      ).toBeNull();

      // Small tap
      expect(
        evaluateBookSwipe(
          { clientX: 200, clientY: 300, timeMs: 1000 },
          { clientX: 196, clientY: 301, timeMs: 1090 },
        ),
      ).toBeNull();
    });
  });

  describe('BookSwipeTracker', () => {
    it('flips pages cleanly on single-finger touch swipe and keeps taps working', () => {
      const tracker = new BookSwipeTracker();

      expect(
        tracker.onPointerDown(
          { pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 420, timeMs: 100 },
          MOBILE_BOOK_CTX,
        ),
      ).toBe(true);
      expect(
        tracker.onPointerMove({
          pointerId: 1,
          pointerType: 'touch',
          clientX: 240,
          clientY: 424,
          timeMs: 180,
        }),
      ).toBe(true);
      expect(tracker.isActiveGesture()).toBe(true);

      expect(
        tracker.onPointerUp(
          { pointerId: 1, pointerType: 'touch', clientX: 210, clientY: 426, timeMs: 240 },
          MOBILE_BOOK_CTX,
        ),
      ).toEqual({ kind: 'turn', direction: 'next' });
      expect(tracker.isActiveGesture()).toBe(false);

      // Normal tap still classifies as tap for certificates / tap-to-turn / outside-close
      tracker.onPointerDown(
        { pointerId: 2, pointerType: 'touch', clientX: 190, clientY: 420, timeMs: 400 },
        MOBILE_BOOK_CTX,
      );
      expect(
        tracker.onPointerUp(
          { pointerId: 2, pointerType: 'touch', clientX: 192, clientY: 421, timeMs: 470 },
          MOBILE_BOOK_CTX,
        ),
      ).toEqual({ kind: 'tap' });
    });

    it('cancels swipe cleanly on multi-touch or pointercancel without phantom flips', () => {
      const tracker = new BookSwipeTracker();

      tracker.onPointerDown(
        { pointerId: 10, pointerType: 'touch', clientX: 260, clientY: 400, timeMs: 100 },
        MOBILE_BOOK_CTX,
      );
      // Second finger arrives (pinch / accidental palm)
      tracker.onPointerDown(
        { pointerId: 11, pointerType: 'touch', clientX: 120, clientY: 410, timeMs: 130 },
        MOBILE_BOOK_CTX,
      );

      expect(
        tracker.onPointerUp(
          { pointerId: 10, pointerType: 'touch', clientX: 160, clientY: 400, timeMs: 200 },
          MOBILE_BOOK_CTX,
        ),
      ).toEqual({ kind: 'ignore' });
      tracker.onPointerCancel(11);

      // Next single-finger gesture works normally again
      tracker.onPointerDown(
        { pointerId: 12, pointerType: 'touch', clientX: 120, clientY: 400, timeMs: 300 },
        MOBILE_BOOK_CTX,
      );
      expect(
        tracker.onPointerUp(
          { pointerId: 12, pointerType: 'touch', clientX: 210, clientY: 402, timeMs: 420 },
          MOBILE_BOOK_CTX,
        ),
      ).toEqual({ kind: 'turn', direction: 'prev' });
    });
  });
});
