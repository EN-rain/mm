import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isMobileCameraViewport,
  isMobilePhoneLandscape,
  readIsMobileViewport,
  readIsPhoneLandscape,
  readIsPortraitViewport,
  useIsMobileViewport,
  useIsPhoneLandscape,
  useIsPortraitViewport,
} from './useIsMobileViewport';

function setWindowViewport(width: number, height: number, coarsePointer = false): void {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    writable: true,
    configurable: true,
    value: height,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(pointer: coarse)' ? coarsePointer : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('src/hooks/useIsMobileViewport utilities and hooks', () => {
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    setWindowViewport(1440, 900, false);
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  describe('pure viewport classification helpers', () => {
    it('classifies standard desktop viewports as non-mobile', () => {
      expect(isMobileCameraViewport(1920, 1080)).toBe(false);
      expect(isMobileCameraViewport(1440, 900)).toBe(false);
      expect(isMobileCameraViewport(1280, 720)).toBe(false);
      expect(isMobileCameraViewport(1024, 768)).toBe(false);
      expect(isMobileCameraViewport(800, 600)).toBe(false);
    });

    it('classifies portrait, narrow (<=768px), and short landscape mobile viewports as mobile', () => {
      // Portrait mobile & tablet
      expect(isMobileCameraViewport(390, 844)).toBe(true);
      expect(isMobileCameraViewport(375, 667)).toBe(true);
      expect(isMobileCameraViewport(768, 1024)).toBe(true);

      // Narrow landscape/square <= 768px width
      expect(isMobileCameraViewport(768, 600)).toBe(true);

      // Landscape phones (height <= 500 && width <= 1024)
      expect(isMobileCameraViewport(844, 390)).toBe(true);
      expect(isMobileCameraViewport(932, 430)).toBe(true);
      expect(isMobileCameraViewport(1024, 500)).toBe(true);
    });

    it('returns false for non-positive viewport dimensions', () => {
      expect(isMobileCameraViewport(0, 800)).toBe(false);
      expect(isMobileCameraViewport(800, 0)).toBe(false);
      expect(isMobileCameraViewport(-390, 844)).toBe(false);
      expect(isMobilePhoneLandscape(0, 0, true)).toBe(false);
      expect(isMobilePhoneLandscape(-800, 400, true)).toBe(false);
    });

    it('distinguishes landscape mobile phones from portrait phones and desktop monitors', () => {
      // Short landscape phones (height <= 500 && width <= 1024)
      expect(isMobilePhoneLandscape(844, 390, false)).toBe(true);
      expect(isMobilePhoneLandscape(932, 430, true)).toBe(true);

      // Slightly taller coarse-pointer landscape phone (width <= 960 && height <= 560)
      expect(isMobilePhoneLandscape(920, 540, true)).toBe(true);
      expect(isMobilePhoneLandscape(920, 540, false)).toBe(false);

      // Portrait phones are not landscape
      expect(isMobilePhoneLandscape(390, 844, true)).toBe(false);
      expect(isMobilePhoneLandscape(500, 500, true)).toBe(false);

      // Desktop monitors
      expect(isMobilePhoneLandscape(1440, 900, false)).toBe(false);
      expect(isMobilePhoneLandscape(1280, 720, true)).toBe(false);
    });

    it('reads current window dimensions via readIsMobileViewport, readIsPortraitViewport, and readIsPhoneLandscape', () => {
      setWindowViewport(1440, 900, false);
      expect(readIsMobileViewport()).toBe(false);
      expect(readIsPortraitViewport()).toBe(false);
      expect(readIsPhoneLandscape()).toBe(false);

      setWindowViewport(390, 844, true);
      expect(readIsMobileViewport()).toBe(true);
      expect(readIsPortraitViewport()).toBe(true);
      expect(readIsPhoneLandscape()).toBe(false);

      setWindowViewport(844, 390, true);
      expect(readIsMobileViewport()).toBe(true);
      expect(readIsPortraitViewport()).toBe(false);
      expect(readIsPhoneLandscape()).toBe(true);
    });
  });

  describe('useIsMobileViewport hook', () => {
    it('returns initial mobile state and updates on window resize and orientationchange events', () => {
      setWindowViewport(1280, 800, false);
      const { result, unmount } = renderHook(() => useIsMobileViewport());
      expect(result.current).toBe(false);

      act(() => {
        setWindowViewport(390, 844, true);
        window.dispatchEvent(new Event('resize'));
      });
      expect(result.current).toBe(true);

      act(() => {
        setWindowViewport(1440, 900, false);
        window.dispatchEvent(new Event('orientationchange'));
      });
      expect(result.current).toBe(false);

      unmount();
    });
  });

  describe('useIsPortraitViewport hook', () => {
    it('tracks portrait vs landscape aspect changes across resize and orientationchange', () => {
      setWindowViewport(390, 844, true);
      const { result, unmount } = renderHook(() => useIsPortraitViewport());
      expect(result.current).toBe(true);

      act(() => {
        setWindowViewport(844, 390, true);
        window.dispatchEvent(new Event('orientationchange'));
      });
      expect(result.current).toBe(false);

      act(() => {
        setWindowViewport(768, 1024, true);
        window.dispatchEvent(new Event('resize'));
      });
      expect(result.current).toBe(true);

      unmount();
    });
  });

  describe('useIsPhoneLandscape hook', () => {
    it('detects landscape phone orientation including coarse-pointer devices and cleans up listeners', () => {
      setWindowViewport(390, 844, true);
      const removeSpy = vi.spyOn(window, 'removeEventListener');
      const { result, unmount } = renderHook(() => useIsPhoneLandscape());
      expect(result.current).toBe(false);

      act(() => {
        setWindowViewport(920, 540, true);
        window.dispatchEvent(new Event('orientationchange'));
      });
      expect(result.current).toBe(true);

      act(() => {
        setWindowViewport(1280, 800, false);
        window.dispatchEvent(new Event('resize'));
      });
      expect(result.current).toBe(false);

      unmount();
      expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(removeSpy).toHaveBeenCalledWith('orientationchange', expect.any(Function));
      removeSpy.mockRestore();
    });
  });
});
