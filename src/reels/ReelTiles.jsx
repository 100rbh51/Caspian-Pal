import React from 'react';
import { ArrowLeft, Images, Play, Search, X } from 'lucide-react';
import { compactCount } from './reelsApi';

/** A member's round photo, or their first letter. */
export const Avatar = ({ person, className = 'h-8 w-8 text-xs' }) => (
  <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 font-bold text-white ${className}`}>
    {person?.avatar_url
      ? <img decoding="async" src={person.avatar_url} alt="" className="h-full w-full object-cover" />
      : (person?.username || 'M').slice(0, 1).toUpperCase()}
  </span>
);

/** A reel's still: its cover, else its first photo, else the first frame of the video. */
export function ReelPoster({ reel, className = '' }) {
  const poster = reel.posterSrc || reel.thumbnail_url || '';
  if (poster) return <img decoding="async" src={poster} alt="" loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  if (reel.isVideo && reel.videoSrc) {
    return (
      <video
        src={`${reel.videoSrc}#t=${Math.max(Number(reel.trimStart) || 0, 0) + 0.1}`}
        muted
        playsInline
        preload="metadata"
        aria-hidden
        className={`pointer-events-none h-full w-full object-cover ${className}`}
      />
    );
  }
  return <span className={`flex h-full w-full items-center justify-center bg-white/[0.06] text-cp-faint ${className}`}><Play size={18} aria-hidden /></span>;
}

/** A 9:16 tile in a grid of reels, with its views. `corner` is an optional button over the top right. */
export function ReelTile({ reel, onOpen, label, corner = null, footer = null }) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => onOpen(reel)}
        aria-label={label || `Play Reel by ${reel.username || 'a member'}${reel.caption ? `: ${reel.caption.slice(0, 60)}` : ''}`}
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-xl bg-white/[0.06] transition active:scale-[0.98]"
      >
        <ReelPoster reel={reel} />
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-10 bg-black/35" />
        <span className="absolute bottom-1.5 left-2 flex items-center gap-1 text-[11px] font-semibold text-white">
          <Play size={11} className="fill-white" aria-hidden />
          {compactCount(reel.views_count)}
          <span className="sr-only"> views</span>
        </span>
        {!reel.isVideo && <Images size={14} aria-hidden className="absolute left-2 top-2 text-white" />}
      </button>
      {corner}
      {footer}
    </div>
  );
}

/** A full-screen panel inside the Reels tab: a header with Back, then scrolling content. */
export function ReelPanel({ title, onBack, actions = null, children, label }) {
  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label={label || title}
      className="cp-pop-in absolute inset-0 z-[38] flex flex-col bg-cp-bg text-cp-ink"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-2 pb-2" style={{ paddingTop: 'max(calc(0.5rem + var(--cp-safe-top)), 12px)' }}>
        <button type="button" onClick={onBack} aria-label="Back" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-ink transition active:scale-90 active:bg-white/[0.06] cp-hit">
          <ArrowLeft size={21} />
        </button>
        <h2 className="m-0 min-w-0 flex-1 truncate text-lg font-bold tracking-[-0.02em]">{title}</h2>
        {actions}
      </header>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

/** A search box with a clear button. */
export function SearchField({ value, onChange, placeholder, label }) {
  return (
    <label className="relative block">
      <span className="sr-only">{label || placeholder}</span>
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cp-faint" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="cp-input h-10 w-full rounded-full pl-10 pr-10 text-sm"
      />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-cp-faint active:bg-white/[0.06] cp-hit">
          <X size={15} />
        </button>
      )}
    </label>
  );
}

/** A radio card with an icon, a title and a note (who can watch, and similar choices). */
export const Choice = ({ selected, onClick, icon: Icon, title, note, disabled = false }) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    disabled={disabled}
    onClick={onClick}
    className={`flex flex-1 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:opacity-45 ${selected ? 'border-[#2563EB] bg-[#2563EB]/15' : 'border-white/[0.08] bg-white/[0.03]'}`}
  >
    <Icon size={18} className={selected ? 'mt-0.5 text-[#60A5FA]' : 'mt-0.5 text-cp-sub'} aria-hidden />
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-cp-ink">{title}</span>
      <span className="block text-xs text-cp-sub">{note}</span>
    </span>
  </button>
);
