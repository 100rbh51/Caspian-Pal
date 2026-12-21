import { useEffect, useState } from 'react';

// The current time for checks made while rendering, such as "is this message still editable" or
// "which day is today". Reading the clock during render is impure, so the time lives in state.
// It only ticks while `enabled` is true, and takes a fresh reading as soon as it is turned on.
export default function useNow(intervalMs = 60_000, enabled = true) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return undefined;
    const tick = () => setNow(Date.now());
    const firstTick = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, intervalMs);
    return () => {
      window.clearTimeout(firstTick);
      window.clearInterval(timer);
    };
  }, [enabled, intervalMs]);

  return now;
}
