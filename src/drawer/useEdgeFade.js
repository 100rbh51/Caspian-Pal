// A row of tabs that scrolls sideways on small phones: it fades at an edge only while there is
// more to scroll to that way (.cp-edge-fade), and the chosen tab scrolls clear of the fade.
import { useCallback, useEffect, useRef } from 'react';

const EDGE_FADE = 28;

export default function useEdgeFade(selected) {
  const ref = useRef(null);
  const markEdges = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    const end = row.scrollWidth - row.clientWidth;
    row.toggleAttribute('data-more-start', row.scrollLeft > 1);
    row.toggleAttribute('data-more-end', row.scrollLeft < end - 1);
  }, []);
  useEffect(() => {
    const row = ref.current;
    markEdges();
    if (!row) return undefined;
    row.addEventListener('scroll', markEdges, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(markEdges);
    observer?.observe(row);
    return () => {
      row.removeEventListener('scroll', markEdges);
      observer?.disconnect();
    };
  }, [markEdges]);
  useEffect(() => {
    const row = ref.current;
    const active = row?.querySelector('[aria-selected="true"]');
    if (!row || !active) return;
    const left = active.offsetLeft - row.offsetLeft;
    const right = left + active.offsetWidth;
    if (left - EDGE_FADE < row.scrollLeft) row.scrollTo({ left: Math.max(0, left - EDGE_FADE), behavior: 'smooth' });
    else if (right + EDGE_FADE > row.scrollLeft + row.clientWidth) row.scrollTo({ left: right - row.clientWidth + EDGE_FADE, behavior: 'smooth' });
  }, [selected]);
  return ref;
}
