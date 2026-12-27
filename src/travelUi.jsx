// Small shared UI pieces for trips, the journey tracker and travel profiles.
// Colours follow the Caspian dark theme tokens defined in index.css.
import React, { useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Ban, BedDouble, Car, Mountain, Plus, Search, Star, Utensils, X } from 'lucide-react';
import { mergeClasses, ui } from './travelTheme';
import { useSheetDrag } from './useSheetDrag';
import { useWideLayout } from './desktop/wide';
import { SheetAside } from './components/sheetAside';
import { TRIP_TYPE_CATALOG, TRIP_TYPE_LENGTH, TRIP_TYPE_MAX, cleanTripType, costSplitOf } from './tripUtils';

export const VerifiedBadge = ({ verified, size = 14, className = '' }) => (verified ? (
  <BadgeCheck size={size} className={`shrink-0 text-cp-link ${className}`} aria-label="Verified" role="img" />
) : null);

export const TripCodeBadge = ({ code, className = '' }) => (
  <span className={mergeClasses('inline-flex shrink-0 items-center rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums tracking-wide text-cp-sub', className)}>
    {code}
  </span>
);

export const TravellerAvatar = ({ profile, size = 'h-10 w-10', className = '' }) => {
  const [failed, setFailed] = useState('');
  const src = profile?.avatar_url;
  const initial = (profile?.username || profile?.full_name || 'C').slice(0, 1).toUpperCase();
  return (
    <span className={mergeClasses('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-xs font-bold text-cp-ink', `${size} ${className}`)}>
      {src && failed !== src
        ? <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={() => setFailed(src)} />
        : initial}
    </span>
  );
};

export const StatusPill = ({ children, tone = 'neutral' }) => {
  // Monochrome by default: colour only for a state that needs it (verified, live, a problem).
  const tones = {
    neutral: 'bg-white/[0.06] text-cp-sub',
    soft: 'bg-white/[0.06] text-cp-ink-2',
    accent: 'bg-white/[0.08] text-cp-ink',
    good: 'bg-emerald-500/10 text-emerald-300',
    bad: 'bg-rose-500/10 text-rose-300'
  };
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${tones[tone] || tones.neutral}`}>{children}</span>;
};

const COST_SPLIT_ICONS = { cab: Car, stay: BedDouble, trek: Mountain, food: Utensils };
export const CostSplitIcon = ({ splitKey, size = 11 }) => {
  const Icon = COST_SPLIT_ICONS[splitKey];
  return Icon ? <Icon size={size} aria-hidden className="shrink-0" /> : null;
};

// What the host shares with companions: "Cab split", "Stay split", …
export const CostSplitTags = ({ trip }) => costSplitOf(trip).map((option) => (
  <StatusPill key={option.key} tone="soft"><CostSplitIcon splitKey={option.key} size={10} />{option.label} split</StatusPill>
));

export const ChipToggleGroup = ({ options, value = [], onChange, max = 20, label }) => (
  <div role="group" aria-label={label} className="flex flex-wrap gap-x-2 gap-y-2.5">
    {options.map((option) => {
      const selected = value.includes(option);
      const disabled = !selected && value.length >= max;
      return (
        <button
          key={option}
          type="button"
          aria-pressed={selected}
          disabled={disabled}
          onClick={() => onChange(selected ? value.filter((item) => item !== option) : [...value, option])}
          className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition duration-150 active:scale-95 disabled:opacity-40 ${selected
            ? 'border-[#2563EB] bg-[#2563EB] text-white'
            : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'} cp-hit`}
        >
          {option}
        </button>
      );
    })}
  </div>
);

const sameText = (first, second) => first.toLowerCase() === second.toLowerCase();

/**
 * Trip types with a search bar (Travel preferences, Edit profile). Typing filters the pills; a
 * style that isn't in the list gets an Add pill (or Enter) so travellers can add their own, up
 * to `max`. Their own styles come first and stay visible while picked.
 */
export function TripTypePicker({ value = [], onChange, max = TRIP_TYPE_MAX, label = 'Trip types', options = TRIP_TYPE_CATALOG }) {
  const [query, setQuery] = useState('');
  const own = value.filter((item) => !options.some((option) => sameText(option, item)));
  const all = [...own, ...options];
  const term = query.trim().toLowerCase();
  const shown = term ? all.filter((option) => option.toLowerCase().includes(term)) : all;
  const draft = cleanTripType(query);
  const existing = draft ? all.find((option) => sameText(option, draft)) : '';
  const full = value.length >= max;
  const canAdd = draft.length >= 2 && !existing;

  const toggle = (option) => {
    const selected = value.includes(option);
    if (!selected && full) return;
    onChange(selected ? value.filter((item) => item !== option) : [...value, option]);
  };
  // Enter or the Add pill: a style already in the list is picked, a new one is added.
  const add = () => {
    if (existing) {
      if (!value.includes(existing)) toggle(existing);
      setQuery('');
      return;
    }
    if (!canAdd || full) return;
    onChange([...value, draft]);
    setQuery('');
  };

  return (
    <div className="space-y-3" data-trip-type-picker="">
      <div className="relative">
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cp-faint" />
        <input
          type="text"
          value={query}
          maxLength={TRIP_TYPE_LENGTH + 10}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          placeholder="Search or add custom trip style"
          aria-label="Search or add custom trip style"
          className={`${ui.input} pl-10 ${query ? 'pr-11' : ''}`}
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] cp-hit">
            <X size={15} />
          </button>
        )}
      </div>
      <p className="m-0 flex items-baseline justify-between gap-3 text-[11px] text-cp-faint" aria-live="polite">
        <span>{full ? `You’ve picked ${max}. Remove one to add another.` : `Pick up to ${max}, or add your own.`}</span>
        <span data-trip-type-count="" className="shrink-0 tabular-nums">{value.length}/{max}</span>
      </p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-x-2 gap-y-2.5">
        {canAdd && (
          <button
            type="button"
            data-add-trip-type=""
            disabled={full}
            onClick={add}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-dashed border-[#2563EB]/60 bg-[#2563EB]/10 px-3.5 py-2 text-xs font-semibold text-cp-link-soft transition duration-150 active:scale-95 disabled:opacity-40 cp-hit"
          >
            <Plus size={13} strokeWidth={2.6} aria-hidden className="shrink-0" />
            <span className="truncate">Add “{draft}”</span>
          </button>
        )}
        {shown.map((option) => {
          const selected = value.includes(option);
          const mine = own.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={selected}
              aria-label={mine ? `${option} (your own). Tap to remove` : undefined}
              disabled={!selected && full}
              onClick={() => toggle(option)}
              className={`inline-flex max-w-full items-center gap-1 rounded-full border px-3.5 py-2 text-xs font-semibold transition duration-150 active:scale-95 disabled:opacity-40 ${selected
                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'} cp-hit`}
            >
              <span className="truncate">{option}</span>
              {mine && <X size={12} aria-hidden className="-mr-1 shrink-0 opacity-80" />}
            </button>
          );
        })}
      </div>
      {term && !shown.length && !canAdd && <p className="m-0 text-xs text-cp-sub">No trip styles match “{query.trim()}”.</p>}
    </div>
  );
}

// Free-form list of places ("Manali", "Goa", …) with add/remove chips.
export const PlacesInput = ({ value = [], onChange, max = 60, placeholder = 'Add a place you have visited' }) => {
  const [draft, setDraft] = useState('');
  const add = () => {
    const place = draft.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!place) return;
    if (!value.some((item) => item.toLowerCase() === place.toLowerCase()) && value.length < max) onChange([...value, place]);
    setDraft('');
  };
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          value={draft}
          maxLength={40}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className={ui.input}
        />
        <button type="button" onClick={add} disabled={!draft.trim() || value.length >= max} aria-label="Add place" className={`${ui.secondary} h-11 w-11 shrink-0`}>
          <Plus size={18} />
        </button>
      </div>
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((place) => (
            <span key={place} className="inline-flex max-w-full items-center gap-1 rounded-full border border-white/[0.08] bg-cp-input py-1 pl-3 pr-1.5 text-xs text-cp-ink">
              <span className="truncate">{place}</span>
              <button type="button" aria-label={`Remove ${place}`} onClick={() => onChange(value.filter((item) => item !== place))} className="shrink-0 rounded-full p-0.5 text-cp-sub transition hover:bg-white/10 hover:text-cp-ink">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

// Pill tags for interests and visited places. `limit` collapses long lists into "+N more".
export const TagList = ({ items = [], tone = 'neutral', icon: Icon = null, label = '', limit = Infinity }) => {
  if (!items.length) return null;
  const shown = items.slice(0, limit);
  const hidden = items.length - shown.length;
  const pill = `inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${tone === 'accent'
    ? 'bg-white/[0.08] text-cp-ink'
    : 'bg-white/[0.05] text-cp-ink-2'}`;
  return (
    <ul aria-label={label || undefined} className="flex flex-wrap gap-1.5">
      {shown.map((item) => (
        <li key={item} className={pill}>
          {Icon && <Icon size={11} aria-hidden className="shrink-0 opacity-70" />}
          <span className="truncate">{item}</span>
        </li>
      ))}
      {hidden > 0 && <li className="inline-flex items-center rounded-full px-2 py-1 text-xs font-medium tabular-nums text-cp-sub">+{hidden} more</li>}
    </ul>
  );
};

export const RatingSummary = ({ stats, className = '' }) => {
  if (!stats) return null;
  const rating = stats.ratings_count > 0 ? Number(stats.average_rating).toFixed(1) : null;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] tabular-nums text-cp-sub ${className}`}>
      {rating && <><Star size={11} className="fill-cp-link text-cp-link" /><span className="font-semibold text-cp-ink">{rating}</span><span aria-hidden>·</span></>}
      {stats.completed_trips || 0} trip{stats.completed_trips === 1 ? '' : 's'} done
    </span>
  );
};

export const StarInput = ({ value = 0, onChange, disabled = false, label }) => (
  <div role="radiogroup" aria-label={label} className="flex gap-1">
    {[1, 2, 3, 4, 5].map((score) => (
      <button
        key={score}
        type="button"
        role="radio"
        aria-checked={value === score}
        aria-label={`${score} star${score === 1 ? '' : 's'}`}
        disabled={disabled}
        onClick={() => onChange(score)}
        className="p-0.5 transition active:scale-90 disabled:opacity-60"
      >
        <Star size={22} className={score <= value ? 'fill-cp-link text-cp-link' : 'text-[#3A3A3A]'} />
      </button>
    ))}
  </div>
);

// "Block @name?" body, shared by profiles and chats. `unblockFrom` says where to undo it.
export const BlockConfirm = ({ busy = false, onCancel, onConfirm, unblockFrom = 'this profile or Settings and privacy → Mute and block' }) => (
  <div className="space-y-4 pb-2 pt-1">
    <p className="text-sm leading-relaxed text-cp-ink-3">
      They won't be able to see your profile, posts, Reels or trips, and you won't see theirs. They aren't told you blocked them. You can unblock any time from {unblockFrom}.
    </p>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={busy} onClick={onCancel} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
      <button type="button" disabled={busy} onClick={onConfirm} className={`${ui.danger} h-11 text-sm`}><Ban size={16} aria-hidden />{busy ? 'Blocking…' : 'Block'}</button>
    </div>
  </div>
);

/** The grab bar at the top of every sheet. */
export const SheetHandle = ({ className = '' }) => <div aria-hidden className={mergeClasses('mx-auto h-[5px] w-9 shrink-0 rounded-full bg-white/25', className)} />;

// Bottom sheet used across the app. Closes on backdrop tap unless busy, or when dragged down by its
// handle or header. It always stays inside the phone frame: the backdrop is never wider than the
// frame (430px at most), the panel is at most 82% of the screen tall, and only the body scrolls, so
// the header and footer stay put.
export const Sheet = ({ title, onClose, busy = false, children, footer = null, labelledBy, wide = false, full = false }) => {
  const panelRef = useRef(null);
  // On a laptop, wide and full sheets take the whole window: wide with its map on the right, full
  // with one centred column. Neither drags closed there; Back and Close do that.
  const desktop = useWideLayout();
  const isWide = desktop && wide;
  const isFull = desktop && (wide || full);
  const handleProps = useSheetDrag(panelRef, { onClose, disabled: busy || isFull });
  const [aside, setAside] = useState(null);
  return (
    <div data-cp-sheet="" className="cp-fade-in fixed inset-0 z-[85] mx-auto box-border flex w-full max-w-[min(100vw,430px)] items-end justify-center overflow-hidden bg-black/60" onClick={() => !busy && onClose()}>
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : title}
        aria-labelledby={labelledBy}
        onClick={(event) => event.stopPropagation()}
        data-cp-wide={isWide ? '' : undefined}
        data-cp-full={isFull ? '' : undefined}
        className="cp-sheet-up box-border flex max-h-[min(82dvh,82%)] w-full min-w-0 max-w-full flex-col overflow-hidden rounded-t-[22px] bg-cp-card text-cp-ink shadow-[0_-1px_0_var(--cp-line),0_-12px_32px_rgba(0,0,0,0.35)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div data-sheet-grab="" {...handleProps} className="shrink-0 touch-none select-none">
          <div className="pb-1 pt-2"><SheetHandle /></div>
          <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-1.5">
            {isFull && (
              <button type="button" data-sheet-back="" disabled={busy} onClick={onClose} className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.07] pl-3 pr-4 text-[13px] font-semibold text-cp-ink hover:bg-white/10 disabled:opacity-40">
                <ArrowLeft size={16} aria-hidden />{wide ? 'Back to Trips' : 'Back'}
              </button>
            )}
            <h2 id={labelledBy} className="m-0 line-clamp-2 min-w-0 flex-1 break-words text-[17px] font-bold leading-snug tracking-[-0.02em]">{title}</h2>
            <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-cp-sub transition hover:bg-white/10 hover:text-cp-ink active:scale-90 disabled:opacity-40 cp-hit"><X size={17} /></button>
          </header>
        </div>
        <SheetAside.Provider value={{ wide: isWide, node: isWide ? aside : null }}>
          <div className={isWide ? 'cp-wide-body' : 'contents'}>
            <div data-sheet-body="" className="native-scrollbar-hidden min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-3">{children}</div>
            {isWide && <div ref={setAside} data-sheet-aside="" className="cp-wide-aside" />}
          </div>
        </SheetAside.Provider>
        {footer && <div data-sheet-footer="" className="shrink-0 border-t border-cp-line px-5 pt-3">{footer}</div>}
      </section>
    </div>
  );
};

// ---------- Loading skeletons (replace "Loading…" text) ----------

export const Skeleton = ({ className = '', style }) => <span aria-hidden className={mergeClasses('cp-skeleton block rounded-lg', className)} style={style} />;

/** Announces loading once to screen readers; the shimmer shapes stay hidden from them. */
export const SkeletonGroup = ({ label = 'Loading', className = '', children }) => (
  <div role="status" aria-live="polite" aria-busy="true" className={className}>
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

/** An Explore trip: the full-bleed cover with its title over it, then the host row. */
export const TripCardSkeleton = () => (
  <div className="border-b border-cp-line pb-4">
    <Skeleton className="aspect-[16/10] w-full rounded-none" />
    <div className="flex items-center gap-3 px-4 pt-3">
      <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-2.5 w-1/2" />
      </div>
      <Skeleton className="h-9 w-28 rounded-full" />
    </div>
  </div>
);

export const ListRowSkeleton = ({ rows = 4, avatar = true, size = 'h-11 w-11' }) => (
  <div>
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-3 px-4 py-2.5">
        {avatar && <Skeleton className={`${size} shrink-0 rounded-full`} />}
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-3/4" />
        </div>
        <Skeleton className="h-2.5 w-8 shrink-0" />
      </div>
    ))}
  </div>
);

/** A Home post: author row, the full-bleed 4:5 photo, the action bar and two caption lines. */
export const PostSkeleton = () => (
  <div className="border-b border-cp-line pb-4">
    <div className="flex items-center gap-2.5 px-3 py-2.5">
      <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-2.5 w-16" />
      </div>
    </div>
    <Skeleton className="aspect-[4/5] w-full rounded-none" />
    <div className="flex items-center gap-4 px-3 pt-3">
      {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-6 w-6 rounded-full" />)}
      <Skeleton className="ml-auto h-6 w-6 rounded-full" />
    </div>
    <div className="space-y-2 px-3 pt-3">
      <Skeleton className="h-3 w-3/4" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  </div>
);

export const GridSkeleton = ({ tiles = 9 }) => (
  <div className="grid grid-cols-3 gap-px">
    {Array.from({ length: tiles }, (_, index) => <Skeleton key={index} className="aspect-square rounded-none" />)}
  </div>
);

export const ProfileSkeleton = () => (
  <div className="pt-4">
    <div className="flex items-center gap-4 px-4">
      <Skeleton className="h-[84px] w-[84px] shrink-0 rounded-full" />
      <div className="grid flex-1 grid-cols-4 gap-2">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex flex-col items-center gap-1.5">
            <Skeleton className="h-4 w-7" />
            <Skeleton className="h-2.5 w-11" />
          </div>
        ))}
      </div>
    </div>
    <div className="mt-4 space-y-2 px-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-2/3" />
    </div>
    <div className="mt-4 flex gap-2 px-4">
      <Skeleton className="h-9 flex-1 rounded-full" />
      <Skeleton className="h-9 flex-1 rounded-full" />
      <Skeleton className="h-9 flex-1 rounded-full" />
    </div>
    <div className="mt-5 border-t border-cp-line"><GridSkeleton tiles={6} /></div>
  </div>
);

// ---------- Empty states ----------

/** A quiet icon, a short title, at most one line under it and at most one primary action. */
export const EmptyState = ({ icon: Icon, title, description = '', actionLabel = '', onAction = null, className = '' }) => (
  <div className={mergeClasses('flex flex-col items-center px-8 py-12 text-center', className)}>
    {Icon && <Icon size={30} strokeWidth={1.5} aria-hidden className="text-cp-faint" />}
    <p className="mt-3 text-[17px] font-semibold tracking-[-0.01em] text-cp-ink">{title}</p>
    {description && <p className="mt-1 max-w-[270px] text-sm leading-snug text-cp-sub">{description}</p>}
    {actionLabel && typeof onAction === 'function' && (
      <button type="button" onClick={onAction} className={mergeClasses(ui.primary, 'mt-5 h-10 rounded-full px-5 text-sm')}>{actionLabel}</button>
    )}
  </div>
);
