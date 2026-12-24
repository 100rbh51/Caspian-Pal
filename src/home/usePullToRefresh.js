import { useEffect, useRef, useState } from 'react';

// Pull down at the top of a scrolling list to refresh it (touch screens). The list follows the
// finger at half speed; letting go past the threshold calls onRefresh. Sideways swipes (photo
// carousels) and pulls that start below the top are left alone.
export const PULL_THRESHOLD = 64;
const PULL_MAX = 96;
const PULL_START = 8;

export function usePullToRefresh(ref, { onRefresh, enabled = true }) {
  const [distance, setDistance] = useState(0);
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  });

  useEffect(() => {
    const node = ref.current;
    if (!node || !enabled) return undefined;
    let startY = null;
    let startX = 0;
    let pulling = false;
    let current = 0;
    const show = (value) => {
      current = value;
      setDistance(value);
    };
    const handleStart = (event) => {
      if (event.touches.length !== 1 || node.scrollTop > 0) {
        startY = null;
        return;
      }
      startY = event.touches[0].clientY;
      startX = event.touches[0].clientX;
      pulling = false;
    };
    const handleMove = (event) => {
      if (startY === null) return;
      const dy = event.touches[0].clientY - startY;
      const dx = event.touches[0].clientX - startX;
      if (!pulling) {
        if (dy < 0 || Math.abs(dx) > Math.abs(dy) || node.scrollTop > 0) {
          startY = null;
          return;
        }
        if (dy < PULL_START) return;
        pulling = true;
      }
      if (event.cancelable) event.preventDefault();
      show(Math.max(0, Math.min(PULL_MAX, (dy - PULL_START) * 0.5)));
    };
    const handleEnd = () => {
      if (startY === null && !pulling) return;
      const release = pulling && current >= PULL_THRESHOLD;
      startY = null;
      pulling = false;
      show(0);
      if (release) onRefreshRef.current?.();
    };
    node.addEventListener('touchstart', handleStart, { passive: true });
    node.addEventListener('touchmove', handleMove, { passive: false });
    node.addEventListener('touchend', handleEnd);
    node.addEventListener('touchcancel', handleEnd);
    return () => {
      node.removeEventListener('touchstart', handleStart);
      node.removeEventListener('touchmove', handleMove);
      node.removeEventListener('touchend', handleEnd);
      node.removeEventListener('touchcancel', handleEnd);
      setDistance(0);
    };
  }, [enabled, ref]);

  return distance;
}
