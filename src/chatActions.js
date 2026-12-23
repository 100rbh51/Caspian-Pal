// Shared by every chat screen (direct messages, groups and communities): the reaction choices, the
// long press that opens a message's actions, and a short label for media messages.
import { useCallback, useEffect, useRef } from 'react';

export const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍'];
// The "+" in the reaction bar opens these as well.
export const MORE_REACTIONS = [
  '🙏', '👏', '🥳', '😍', '🤩', '😎', '🤔', '😅',
  '🙌', '💯', '✨', '🤝', '👀', '🥲', '😴', '😡',
  '✈️', '🏔️', '🏖️', '🎒', '📍', '🚗', '☕', '🍕'
];
export const ALL_REACTIONS = new Set([...REACTIONS, ...MORE_REACTIONS]);
// Holding a message this long opens its actions; moving the finger further than this cancels.
export const LONG_PRESS_MS = 420;
export const LONG_PRESS_SLOP_PX = 8;

// What a message is, in a word, when there is no text to show (reply bars, pins, previews).
export const mediaLabel = (message) => {
  if (!message) return '';
  if (message.message_type === 'poll') return 'Poll';
  if (message.message_type === 'location') return 'Location';
  if (message.message_type === 'trip') return 'Trip';
  if (message.message_type === 'file' || message.media_type === 'file') return 'Document';
  if (message.media_type === 'audio') return 'Voice note';
  if (message.media_type === 'video') return 'Video';
  if (message.media_type === 'image') return 'Photo';
  if (message.shared_post_id) return 'Shared a post';
  return '';
};

/** Copies text; resolves to whether it worked. */
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older WebViews: copy through a hidden text field.
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch { copied = false; }
    field.remove();
    return copied;
  }
}

/**
 * Holding an element for LONG_PRESS_MS (touch, pen or the main mouse button) calls `onLongPress`;
 * moving away first cancels. Returns `handlers` for the element (the click that ends a long press is
 * swallowed, so it does not also open a photo or vote in a poll), `cancel`, and `longPressedRef`.
 */
export function useLongPress(onLongPress, enabled = true) {
  const pressRef = useRef(null);
  const longPressedRef = useRef(false);
  const callbackRef = useRef(onLongPress);
  useEffect(() => { callbackRef.current = onLongPress; });
  useEffect(() => () => window.clearTimeout(pressRef.current?.timer), []);

  const cancel = useCallback(() => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  }, []);
  const onPointerDown = (event) => {
    longPressedRef.current = false;
    cancel();
    if (!enabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    pressRef.current = {
      x: event.clientX,
      y: event.clientY,
      timer: window.setTimeout(() => {
        pressRef.current = null;
        longPressedRef.current = true;
        callbackRef.current?.();
      }, LONG_PRESS_MS)
    };
  };
  const onPointerMove = (event) => {
    const press = pressRef.current;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > LONG_PRESS_SLOP_PX) cancel();
  };
  const onClickCapture = (event) => {
    if (!longPressedRef.current) return;
    longPressedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp: cancel, onPointerCancel: cancel, onPointerLeave: cancel, onClickCapture },
    cancel,
    longPressedRef
  };
}
