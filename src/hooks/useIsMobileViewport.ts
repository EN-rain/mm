import { useEffect, useState } from 'react';
import { isMobileCameraViewport, isMobilePhoneLandscape } from '../scene/mobileCamera';

function readIsMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return isMobileCameraViewport(window.innerWidth, window.innerHeight);
}

function readIsPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

function readIsPhoneLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  const isCoarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return isMobilePhoneLandscape(window.innerWidth, window.innerHeight, isCoarse);
}

export function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(readIsMobileViewport);

  useEffect(() => {
    const update = () => {
      const next = readIsMobileViewport();
      setIsMobile((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isMobile;
}

export function useIsPortraitViewport(): boolean {
  const [isPortrait, setIsPortrait] = useState<boolean>(readIsPortraitViewport);

  useEffect(() => {
    const update = () => {
      const next = readIsPortraitViewport();
      setIsPortrait((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isPortrait;
}

export function useIsPhoneLandscape(): boolean {
  const [isPhoneLandscape, setIsPhoneLandscape] = useState<boolean>(readIsPhoneLandscape);

  useEffect(() => {
    const update = () => {
      const next = readIsPhoneLandscape();
      setIsPhoneLandscape((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return isPhoneLandscape;
}
