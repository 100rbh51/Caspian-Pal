import React, { useEffect, useRef } from 'react';
import { Users, X } from 'lucide-react';

const SHOW_MS = 5000;
const SWIPE_DISMISS_PX = 24;

/**
 * The in-app alert for a new message: avatar, who sent it and a preview. Tapping it opens the chat;
 * swiping it up or the close button puts it away, and it leaves by itself after a few seconds.
 */
export default function LiveBanner({ alert, onOpen, onDismiss }) {
  const startYRef = useRef(null);
  const swipedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => { onDismissRef.current = onDismiss; });

  // A newer message restarts the clock.
  useEffect(() => {
    if (!alert) return undefined;
    const timer = window.setTimeout(() => onDismissRef.current?.(), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [alert]);

  if (!alert) return null;
  const initial = (alert.kind === 'dm' ? alert.title : alert.body).trim().replace(/^@/, '').slice(0, 1).toUpperCase() || 'C';
  const label = alert.kind === 'activity'
    ? `${alert.title}: ${alert.body}. Open`
    : `${alert.isRequest ? 'Message request from' : 'New message from'} ${alert.title}: ${alert.body}. Open chat`;

  return (
    <div
      className="pointer-events-none absolute left-3 right-3 z-[190]"
      style={{ top: 'max(0.75rem, calc(env(safe-area-inset-top, 0px) + 0.5rem), calc(var(--safe-area-inset-top, 0px) + 0.5rem))' }}
      aria-live="polite"
    >
      <div key={alert.id} data-testid="live-banner" className="cp-drop-in pointer-events-auto flex items-center rounded-2xl border border-white/[0.09] bg-cp-card/95 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)] backdrop-blur-md">
        <button
          type="button"
          aria-label={label}
          onPointerDown={(event) => {
            startYRef.current = event.clientY;
            swipedRef.current = false;
          }}
          onPointerMove={(event) => {
            if (startYRef.current !== null && startYRef.current - event.clientY > SWIPE_DISMISS_PX) {
              startYRef.current = null;
              swipedRef.current = true;
              onDismiss();
            }
          }}
          onPointerUp={() => { startYRef.current = null; }}
          onClick={() => {
            if (swipedRef.current) return;
            onOpen(alert);
          }}
          className="flex min-w-0 flex-1 touch-none items-center gap-3 py-2.5 pl-3 pr-1 text-left active:opacity-80"
        >
          <span className="relative shrink-0">
            <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full bg-[#1F2937] text-sm font-semibold text-white">
              {alert.avatarUrl
                ? <img src={alert.avatarUrl} alt="" decoding="async" className="h-full w-full object-cover" />
                : initial}
            </span>
            {alert.kind !== 'dm' && (
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#2563EB] text-white ring-2 ring-cp-card">
                <Users size={11} strokeWidth={2.4} />
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate text-[14px] font-semibold text-white">{alert.title}</span>
              <span className="shrink-0 text-[11px] text-cp-faint">{alert.tag || 'now'}</span>
            </span>
            <span className="line-clamp-2 break-words text-[13px] leading-snug text-[#C9CED6]">{alert.body}</span>
          </span>
        </button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onDismiss}
          className="mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-faint hover:bg-white/[0.06] hover:text-white cp-hit"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
