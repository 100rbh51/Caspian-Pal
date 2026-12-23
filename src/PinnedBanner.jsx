// The pinned-messages bar under a chat's header (direct messages, groups and communities). It shows
// one pin at a time, newest first, with a segment per pin on the left; a tap scrolls to that message
// and highlights it, then the bar moves on to the next pin, so repeated taps walk through all of them.
import { useState } from 'react';
import { Pin } from 'lucide-react';

/** `pins`: `[{ id, snippet }]`, newest first. `onJump(id)` scrolls to the message. */
export default function PinnedBanner({ pins, onJump }) {
  const [cursor, setCursor] = useState(0);
  if (!pins.length) return null;
  const at = Math.min(cursor, pins.length - 1);
  const pin = pins[at];
  const label = pins.length > 1 ? `Pinned message ${at + 1} of ${pins.length}` : 'Pinned message';
  return (
    <button
      type="button"
      data-pinned-banner={pins.length}
      aria-label={`${label}: ${pin.snippet}. Show in chat`}
      onClick={() => {
        onJump(pin.id);
        setCursor((at + 1) % pins.length);
      }}
      className="cp-fade-in flex min-h-[52px] w-full shrink-0 items-center gap-3 border-b border-white/[0.06] bg-cp-card py-2 pl-3 pr-4 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]"
    >
      <span aria-hidden className="flex h-8 w-[3px] shrink-0 flex-col gap-[2px]">
        {pins.map((item, index) => (
          <span key={item.id} className={`min-h-0 flex-1 rounded-full ${index === at ? 'cp-bubble-bar' : 'bg-white/20'}`} />
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span data-pinned-label="" className="cp-bubble-accent block text-[12px] font-semibold leading-tight">{label}</span>
        <span data-pinned-snippet="" className="mt-0.5 block truncate text-[13px] leading-tight text-cp-ink-2">{pin.snippet}</span>
      </span>
      <Pin size={16} strokeWidth={2} aria-hidden className="cp-bubble-accent shrink-0 rotate-45" />
    </button>
  );
}
