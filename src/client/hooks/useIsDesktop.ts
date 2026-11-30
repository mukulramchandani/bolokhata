import { useEffect, useState } from 'react';

const MIN_DESKTOP_WIDTH_QUERY = '(min-width: 1024px)';
const COARSE_POINTER_QUERY = '(pointer: coarse)';
const ANY_FINE_POINTER_QUERY = '(any-pointer: fine)';

function checkIsDesktop(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  const wideEnough = window.matchMedia(MIN_DESKTOP_WIDTH_QUERY).matches;
  if (!wideEnough) return false;
  const isTouchPrimary = window.matchMedia(COARSE_POINTER_QUERY).matches;
  const hasFinePointer = window.matchMedia(ANY_FINE_POINTER_QUERY).matches;
  return !isTouchPrimary || hasFinePointer;
}

/**
 * Returns true on desktop-sized viewports (excluding touch-only tablets/phones).
 * Keeps mobile and touch-tablet copy and controls unchanged.
 */
export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(checkIsDesktop);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const widthMql = window.matchMedia(MIN_DESKTOP_WIDTH_QUERY);
    const coarseMql = window.matchMedia(COARSE_POINTER_QUERY);
    const fineMql = window.matchMedia(ANY_FINE_POINTER_QUERY);

    const update = () => setIsDesktop(checkIsDesktop());
    update();

    const listeners = [widthMql, coarseMql, fineMql];
    for (const mql of listeners) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', update);
      } else {
        mql.addListener(update);
      }
    }

    return () => {
      for (const mql of listeners) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', update);
        } else {
          mql.removeListener(update);
        }
      }
    };
  }, []);

  return isDesktop;
}
