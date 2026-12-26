// The actions of a held message, for direct messages, group chats and communities: a dimmed screen,
// a reaction bar above a copy of the message (only where reactions exist) and a menu below it, placed
// where the message is and kept inside the screen. Rows show only for the actions the chat passes.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Copy, CornerUpLeft, EyeOff, Pencil, Pin, PinOff, Plus, Trash2, X } from 'lucide-react';
import { MORE_REACTIONS, REACTIONS, mediaLabel } from './chatActions';
import { APP_FRAME } from './appFrame';

// The held message's actions: a dimmed screen, a reaction bar above a copy of the message and a
// menu below it, placed where the message is and kept inside the screen.
export default function MessageActionsOverlay({
  message,
  anchor,
  mine,
  myReaction,
  canCopy,
  canEdit,
  canDeleteForEveryone,
  pinned,
  timeLabel,
  bubbleTheme = 'classic',
  senderLabel = '',
  onReact,
  onReply,
  onCopy,
  onEdit,
  onTogglePin,
  onDeleteForYou,
  onDeleteForEveryone,
  onClose
}) {
  // Communities have no reactions, deleting or (for members) pinning: those parts are left out.
  const withReactions = typeof onReact === 'function';
  const withMore = typeof onDeleteForYou === 'function' || canDeleteForEveryone;
  const [view, setView] = useState('main');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmEveryone, setConfirmEveryone] = useState(false);
  const boxRef = useRef(null);
  const columnRef = useRef(null);
  const reactionsRef = useRef(null);
  const previewRef = useRef(null);
  // Whether the press now ending started inside this overlay (see ignoreStrayClick).
  const pressedInsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const textOnly = !message.media_url && !['poll', 'location', 'trip'].includes(message.message_type);

  useEffect(() => { onCloseRef.current = onClose; });

  const place = useCallback(() => {
    const box = boxRef.current;
    const column = columnRef.current;
    if (!box || !column) return;
    const bounds = box.getBoundingClientRect();
    const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
    // Screen pixels per CSS pixel: below 1 in the zoomed desktop preview. Measured distances are
    // turned back into CSS pixels before they become styles.
    const scale = box.offsetWidth ? bounds.width / box.offsetWidth || 1 : 1;
    const css = (value) => value / scale;
    const boxWidth = css(bounds.width);
    const boxHeight = css(bounds.height);
    const margin = 8;
    // A text copy wraps exactly like the message it stands in for.
    if (textOnly && rect && previewRef.current) previewRef.current.style.width = `${Math.min(css(rect.width), boxWidth - margin * 2)}px`;
    const above = (reactionsRef.current?.offsetHeight || 0) + 8;
    const height = column.offsetHeight;
    const wanted = rect ? css(rect.top - bounds.top) - above : (boxHeight - height) / 2;
    column.style.top = `${Math.round(Math.max(margin, Math.min(wanted, boxHeight - height - margin)))}px`;
    if (mine) {
      column.style.left = 'auto';
      column.style.right = `${Math.round(Math.max(margin, rect ? css(bounds.right - rect.right) : margin))}px`;
    } else {
      column.style.right = 'auto';
      column.style.left = `${Math.round(Math.max(margin, rect ? css(rect.left - bounds.left) : margin))}px`;
    }
    column.style.visibility = 'visible';
  }, [anchor, mine, textOnly]);

  useLayoutEffect(() => { place(); }, [place, view, pickerOpen, confirmEveryone]);

  useEffect(() => {
    columnRef.current?.focus({ preventScroll: true });
    const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
    const viewport = window.visualViewport;
    window.addEventListener('resize', place);
    viewport?.addEventListener('resize', place);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', place);
      viewport?.removeEventListener('resize', place);
      document.removeEventListener('keydown', onKey);
    };
  }, [place]);

  // Lifting the finger that opened the menu can fire a click on whatever is now under it (a menu
  // row or the backdrop). Only clicks whose press began inside the overlay count; keyboard
  // clicks (detail 0) always do.
  const ignoreStrayClick = (event) => {
    const pressedInside = pressedInsideRef.current;
    pressedInsideRef.current = false;
    if (event.detail === 0 || pressedInside) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const row = (label, Icon, onSelect, { danger = false } = {}) => (
    <button
      key={label}
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] transition-colors hover:bg-white/[0.06] active:bg-white/10 ${danger ? 'font-semibold text-rose-400' : 'text-zinc-100'}`}
    >
      <span>{label}</span>
      <Icon size={18} strokeWidth={1.9} className={danger ? 'text-rose-400' : 'text-zinc-300'} />
    </button>
  );
  const reactionButton = (emoji, size) => (
    <button
      key={emoji}
      type="button"
      aria-label={`React ${emoji}`}
      aria-pressed={myReaction === emoji}
      onClick={() => onReact(emoji)}
      className={`flex ${size} items-center justify-center rounded-full leading-none transition-transform active:scale-90 ${myReaction === emoji ? 'bg-white/[0.18]' : 'hover:bg-white/10'}`}
    >
      {emoji}
    </button>
  );

  return createPortal(
    <div
      className={`${APP_FRAME} z-[210]`}
      data-bubble-theme={bubbleTheme}
      role="dialog"
      aria-modal="true"
      aria-label="Message actions"
      onContextMenu={(event) => event.preventDefault()}
      onPointerDownCapture={() => { pressedInsideRef.current = true; }}
      onClickCapture={ignoreStrayClick}
    >
      <div data-actions-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/70" onClick={onClose} />
      <div ref={boxRef} className="pointer-events-none absolute inset-x-0" style={{ top: 'var(--cp-safe-top)', bottom: 'var(--cp-safe-bottom)' }}>
        <div
          ref={columnRef}
          tabIndex={-1}
          className={`pointer-events-auto absolute flex max-w-[calc(100%-16px)] flex-col gap-2 outline-none ${mine ? 'items-end' : 'items-start'}`}
          style={{ top: 0, left: 0, visibility: 'hidden' }}
        >
          <div ref={reactionsRef}>
            {!withReactions ? null : pickerOpen ? (
              <div data-reaction-picker="true" className="cp-pop-in w-[296px] max-w-full rounded-3xl border border-white/10 bg-zinc-900 p-2 shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: mine ? 'bottom right' : 'bottom left' }}>
                <div className="mb-1 flex items-center justify-between pl-2">
                  <p className="text-xs font-semibold text-zinc-400">All reactions</p>
                  <button type="button" aria-label="Close all reactions" onClick={() => setPickerOpen(false)} className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><X size={16} /></button>
                </div>
                <div className="grid grid-cols-8 gap-0.5 text-[22px]">
                  {[...REACTIONS, ...MORE_REACTIONS].map((emoji) => reactionButton(emoji, 'h-9 w-full'))}
                </div>
              </div>
            ) : (
              <div data-reaction-bar="true" className="cp-pop-in flex items-center gap-0.5 rounded-full border border-white/10 bg-zinc-900 p-1 text-[24px] shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: mine ? 'bottom right' : 'bottom left' }}>
                {REACTIONS.map((emoji) => reactionButton(emoji, 'h-10 w-10'))}
                <button type="button" aria-label="More reactions" onClick={() => setPickerOpen(true)} className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 text-zinc-200 hover:bg-zinc-700 cp-hit"><Plus size={20} /></button>
              </div>
            )}
          </div>
          <div
            ref={previewRef}
            aria-hidden="true"
            data-message-preview="true"
            className={`pointer-events-none max-h-[36vh] max-w-full overflow-hidden rounded-[20px] px-3 py-2 text-[15px] leading-snug shadow-[0_8px_30px_rgba(0,0,0,0.45)] ${mine ? 'cp-bubble-mine rounded-br-md' : 'rounded-bl-md bg-zinc-800 text-zinc-100'}`}
          >
            {senderLabel && <p className="mb-0.5 text-xs font-semibold opacity-80">{senderLabel}</p>}
            {message.media_type === 'image' && message.media_url && !message.is_view_once && <img decoding="async" src={message.media_url} alt="" draggable={false} className="mb-1 max-h-40 rounded-lg object-cover" />}
            {mediaLabel(message) && message.message_type !== 'poll' && message.media_type !== 'image' && <p className="text-xs font-medium opacity-80">{mediaLabel(message)}</p>}
            {message.body && message.media_type !== 'audio' && <p className="whitespace-pre-wrap break-words">{message.body}</p>}
            <p className={`mt-0.5 text-[9px] ${mine ? 'text-right text-white/65' : 'text-cp-faint'}`}>{new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
          </div>
          {view === 'main' ? (
            <div key="main" role="menu" aria-label="Message options" className="cp-pop-in w-56 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.6)]" style={{ transformOrigin: mine ? 'top right' : 'top left' }}>
              {row('Reply', CornerUpLeft, onReply)}
              {canCopy && row('Copy', Copy, onCopy)}
              {canEdit && row('Edit', Pencil, onEdit)}
              {typeof onTogglePin === 'function' && row(pinned ? 'Unpin' : 'Pin', pinned ? PinOff : Pin, onTogglePin)}
              {withMore && row('More', ChevronRight, () => setView('more'))}
            </div>
          ) : (
            <div key="more" role="menu" aria-label="More options" className="cp-slide-in w-56 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.6)]">
              <div className="flex items-center px-1.5 py-1.5">
                <button type="button" aria-label="Back to message options" onClick={() => { setView('main'); setConfirmEveryone(false); }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10 cp-hit"><ChevronLeft size={18} /></button>
                <p className="flex-1 pr-8 text-center text-xs font-medium text-zinc-400">{timeLabel}</p>
              </div>
              {typeof onDeleteForYou === 'function' && row('Delete for you', EyeOff, onDeleteForYou)}
              {canDeleteForEveryone && row(confirmEveryone ? 'Tap again to confirm' : 'Delete for everyone', Trash2, () => {
                if (confirmEveryone) onDeleteForEveryone();
                else setConfirmEveryone(true);
              }, { danger: true })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
