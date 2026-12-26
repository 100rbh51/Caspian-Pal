import { useRef } from 'react';

// How see-through the scrim's own background is ("rgba(0, 0, 0, 0.6)" or "oklab(0 0 0 / 0.6)").
const backgroundAlpha = (element) => {
  const match = /([\d.]+)\)\s*$/.exec(window.getComputedStyle(element).backgroundColor || '');
  return match ? Number(match[1]) : 0;
};

/**
 * Drag a bottom sheet down by its handle or header to close it, like a native sheet: the panel
 * follows the finger (the scrim fades with it), and on release it either slides away (pulled past
 * a third of its height, or flicked down) or springs back. Spread the result on the handle area.
 * The scrim is `scrimRef` when given (a backdrop beside the panel, faded by opacity), otherwise the
 * panel's parent, whose background alone fades so the panel inside it stays solid.
 * The inline styles are cleared once it settles, so nothing opened inside it is trapped.
 */
export function useSheetDrag(panelRef, { onClose, disabled = false, scrimRef = null } = {}) {
  const drag = useRef(null);
  const fade = (state, ratio) => {
    const { scrim, sibling, alpha } = state;
    if (!scrim) return;
    if (sibling) scrim.style.opacity = String(ratio);
    else if (alpha > 0) scrim.style.backgroundColor = `rgb(0 0 0 / ${(alpha * ratio).toFixed(3)})`;
  };
  const settle = (panel, state, to, done) => {
    const ease = 'cubic-bezier(0.32, 0.72, 0, 1)';
    panel.style.transition = `transform 220ms ${ease}`;
    panel.style.transform = `translate3d(0, ${to}px, 0)`;
    if (state.scrim) {
      state.scrim.style.transition = `opacity 220ms ${ease}, background-color 220ms ${ease}`;
      fade(state, to ? 0 : 1);
    }
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      done?.();
      // Still on screen (spring back, or the parent kept it open): drop the inline styles.
      window.requestAnimationFrame(() => {
        if (!panel.isConnected) return;
        panel.style.transition = '';
        panel.style.transform = '';
        if (state.scrim) {
          state.scrim.style.transition = '';
          state.scrim.style.opacity = '';
          state.scrim.style.backgroundColor = '';
        }
      });
    };
    panel.addEventListener('transitionend', finish, { once: true });
    window.setTimeout(finish, 260);
  };
  const onPointerDown = (event) => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    // Screen pixels per CSS pixel: below 1 in the zoomed desktop preview, so the panel keeps pace
    // with the pointer there too.
    const panel = panelRef.current;
    const scale = panel?.offsetHeight ? panel.getBoundingClientRect().height / panel.offsetHeight || 1 : 1;
    drag.current = { id: event.pointerId, startY: event.clientY, dy: 0, active: false, lastY: event.clientY, lastT: event.timeStamp, vy: 0, scale };
  };
  const onPointerMove = (event) => {
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || state.id !== event.pointerId || !panel) return;
    const dy = (event.clientY - state.startY) / state.scale;
    if (!state.active) {
      if (dy < 6) return;
      state.active = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      panel.style.transition = 'none';
      state.sibling = Boolean(scrimRef?.current);
      state.scrim = scrimRef?.current || panel.parentElement;
      state.alpha = state.scrim && !state.sibling ? backgroundAlpha(state.scrim) : 1;
      if (state.scrim) state.scrim.style.transition = 'none';
    }
    const elapsed = Math.max(1, event.timeStamp - state.lastT);
    state.vy = (event.clientY - state.lastY) / state.scale / elapsed;
    state.lastY = event.clientY;
    state.lastT = event.timeStamp;
    state.dy = Math.max(0, dy);
    panel.style.transform = `translate3d(0, ${state.dy}px, 0)`;
    fade(state, Math.max(0.25, 1 - state.dy / Math.max(panel.offsetHeight, 1)));
  };
  const onPointerEnd = (event) => {
    const state = drag.current;
    drag.current = null;
    const panel = panelRef.current;
    if (!state || state.id !== event.pointerId || !state.active || !panel) return;
    const height = panel.offsetHeight || 1;
    const dismiss = event.type !== 'pointercancel' && (state.dy > Math.min(160, height / 3) || (state.vy > 0.5 && state.dy > 24));
    settle(panel, state, dismiss ? height : 0, dismiss ? onClose : null);
  };
  return { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd };
}
