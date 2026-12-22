// Swipe a chat bubble to the right to reply, in direct messages, group chats and travel communities.
// A deliberate drag to the right with a finger or a pen (past 12px, and clearly more sideways than
// down) slides the bubble along, with resistance after the 48px trigger and never past 64px, while a
// round reply icon behind it (SwipeReplyIcon.jsx) fades and grows in. Crossing the trigger gives a
// light buzz; letting go past it starts the reply. The bubble springs back to its place either way.
//
// The bubble is touch-action: pan-y, so a vertical drag stays a normal scroll (the browser takes it
// and cancels the swipe). Drags that start on a voice note's player, a video's control bar, a form
// field or anything that scrolls sideways are left to that control, and a swipe never also opens the
// photo or votes in the poll under the finger. Mouse drags are left to text selection: on a desktop,
// Reply is in the message's menu or on its hover button.
import { useCallback, useEffect, useRef } from 'react';

export const SWIPE_START_PX = 12;
export const SWIPE_TRIGGER_PX = 48;
export const SWIPE_MAX_PX = 64;
const SIDEWAYS_RATIO = 1.4;
const VIDEO_CONTROLS_PX = 56;
const CLICK_AFTER_SWIPE_MS = 400;
const SPRING = 'transform 320ms cubic-bezier(0.25, 1.35, 0.5, 1)';
const SETTLE = 'transform 140ms ease-out';
const ICON_FADE = 'opacity 160ms ease-out, transform 200ms ease-out';
const OWN_GESTURES = 'audio, input, textarea, select, [contenteditable="true"], [data-no-swipe]';

/**
 * The reply bar takes room above the composer. Call this as a reply starts: a chat read to its end
 * (the newest message was just swiped) stays at its end instead of sliding under the bar.
 */
export function keepEndInView(list) {
  if (!list || list.scrollHeight - list.scrollTop - list.clientHeight > 80) return;
  window.requestAnimationFrame(() => {
    list.scrollTop = list.scrollHeight;
  });
}

// Follows the finger up to the trigger, then lags behind it, and stops at the maximum.
export const swipeOffset = (dx) => (
  dx <= SWIPE_TRIGGER_PX ? Math.max(0, dx) : Math.min(SWIPE_MAX_PX, SWIPE_TRIGGER_PX + (dx - SWIPE_TRIGGER_PX) * 0.4)
);

const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

function buzz() {
  try {
    navigator.vibrate?.(12);
  } catch {
    // No vibration on this device.
  }
}

// True when the drag starts on something that has its own sideways gesture.
function startsOnOwnGesture(event, root) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest(OWN_GESTURES)) return true;
  const video = target.closest('video');
  if (video?.controls && event.clientY > video.getBoundingClientRect().bottom - VIDEO_CONTROLS_PX) return true;
  for (let node = target; node && node !== root; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/**
 * Swipe-to-reply for one message. `onReply` (or null to turn it off) runs when a swipe is let go past
 * the trigger; `onStart` runs when a drag becomes a swipe (to stop a long press). Give the element that
 * moves ref={attachTrack} and {...handlers}, and put <SwipeReplyIcon attach={attachIcon} /> behind it in
 * a non-moving, relatively positioned parent. `cancel()` drops a swipe in progress (a long press won).
 */
export function useSwipeToReply(onReply, { onStart } = {}) {
  const trackRef = useRef(null);
  const iconRef = useRef(null);
  const gestureRef = useRef(null);
  const swipedAtRef = useRef(0);
  const callbacksRef = useRef({ onReply, onStart });
  useEffect(() => {
    callbacksRef.current = { onReply, onStart };
  });
  const enabled = typeof onReply === 'function';

  const attachTrack = useCallback((node) => {
    trackRef.current = node;
  }, []);
  const attachIcon = useCallback((node) => {
    iconRef.current = node;
  }, []);

  const paint = useCallback((offset, animate = false) => {
    const track = trackRef.current;
    const icon = iconRef.current;
    if (track) {
      track.style.transition = animate ? (reducedMotion() ? SETTLE : SPRING) : 'none';
      track.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : '';
    }
    if (icon) {
      const progress = Math.min(1, offset / SWIPE_TRIGGER_PX);
      icon.style.transition = animate ? ICON_FADE : 'none';
      icon.style.opacity = String(progress);
      icon.style.transform = `translateY(-50%) scale(${0.4 + 0.6 * progress})`;
      icon.dataset.armed = String(offset >= SWIPE_TRIGGER_PX);
    }
  }, []);

  // The icon waits at the bubble's left edge, level with the bubble rather than its quote or time.
  const placeIcon = useCallback(() => {
    const track = trackRef.current;
    const icon = iconRef.current;
    const bubble = track?.querySelector('[data-message-bubble]');
    if (!icon || !bubble || bubble.offsetParent !== track) return;
    icon.style.left = `${track.offsetLeft + bubble.offsetLeft + 4}px`;
    icon.style.top = `${track.offsetTop + bubble.offsetTop + bubble.offsetHeight / 2}px`;
  }, []);

  const cancel = useCallback(() => {
    if (gestureRef.current?.swiping) paint(0, true);
    gestureRef.current = null;
  }, [paint]);

  const finish = (event, letGo) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    gestureRef.current = null;
    if (!gesture.swiping) return;
    swipedAtRef.current = Date.now();
    paint(0, true);
    if (letGo && gesture.armed) callbacksRef.current.onReply?.();
  };

  const handlers = {
    onPointerDown: (event) => {
      if (!enabled || event.pointerType === 'mouse' || !event.isPrimary) return;
      if (startsOnOwnGesture(event, trackRef.current)) return;
      gestureRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, swiping: false, armed: false };
    },
    onPointerMove: (event) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.swiping) {
        if (dx > SWIPE_START_PX && Math.abs(dx) > Math.abs(dy) * SIDEWAYS_RATIO) {
          gesture.swiping = true;
          placeIcon();
          try {
            trackRef.current?.setPointerCapture(event.pointerId);
          } catch {
            // The pointer is already gone.
          }
          callbacksRef.current.onStart?.();
        } else {
          // A scroll, or a drag to the left: not a swipe to reply.
          if (Math.abs(dy) > SWIPE_START_PX || dx < -SWIPE_START_PX) gestureRef.current = null;
          return;
        }
      }
      const offset = swipeOffset(dx - SWIPE_START_PX);
      const armed = offset >= SWIPE_TRIGGER_PX;
      if (armed && !gesture.armed) buzz();
      gesture.armed = armed;
      paint(offset);
    },
    onPointerUp: (event) => finish(event, true),
    onPointerCancel: (event) => finish(event, false),
    // Only the track's own capture: taking it over from the touched child also fires this, from the child.
    onLostPointerCapture: (event) => {
      if (event.target === event.currentTarget) finish(event, false);
    },
    // The tap that ends a swipe must not also open a photo or vote in a poll.
    onClickCapture: (event) => {
      if (Date.now() - swipedAtRef.current > CLICK_AFTER_SWIPE_MS) return;
      swipedAtRef.current = 0;
      event.preventDefault();
      event.stopPropagation();
    }
  };

  return { attachTrack, attachIcon, handlers, cancel };
}
