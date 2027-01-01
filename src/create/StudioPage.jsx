// A full-screen composer: the picture on a stage, its details beside it (below it on a phone).
import React from 'react';
import { X } from 'lucide-react';

export default function StudioPage({ label, title, closeLabel, busy = false, wide, onClose, stage, children, z = 'z-[60]' }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={label} data-studio-page="" className={`cp-fade-in absolute inset-0 ${z} flex flex-col bg-cp-bg text-cp-ink`}>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-cp-line px-4 pb-2.5" style={{ paddingTop: 'max(calc(0.75rem + var(--cp-safe-top)), 12px)' }}>
        <h2 className="m-0 min-w-0 truncate text-lg font-bold">{title}</h2>
        <button type="button" aria-label={closeLabel} disabled={busy} onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-cp-ink disabled:opacity-40 cp-hit"><X size={19} /></button>
      </header>
      <div className={wide ? 'grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto'}>
        <div data-studio-stage="" className={wide ? 'flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto bg-black/30 p-6' : 'flex min-w-0 flex-col gap-3 p-4 pb-0'}>{stage}</div>
        <div data-studio-inspector="" className={wide ? 'native-scrollbar-hidden min-h-0 min-w-0 space-y-4 overflow-y-auto border-l border-cp-line p-6' : 'min-w-0 space-y-4 p-4'} style={{ paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>{children}</div>
      </div>
    </div>
  );
}
