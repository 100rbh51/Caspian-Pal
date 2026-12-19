// Small shared UI pieces for trips, the journey tracker and travel profiles.
// Colours follow the Caspian Pal dark theme tokens defined in index.css.
import React, { useState } from 'react';
import { BadgeCheck, Plus, Star, X } from 'lucide-react';
import { ui } from './travelTheme';

export const VerifiedBadge = ({ verified, size = 14, className = '' }) => (verified ? (
  <BadgeCheck size={size} className={`shrink-0 text-[#F59E0B] ${className}`} aria-label="Verified" role="img" />
) : null);

export const TripCodeBadge = ({ code, className = '' }) => (
  <span className={`inline-flex items-center rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-[#F59E0B] ${className}`}>
    {code}
  </span>
);

export const TravellerAvatar = ({ profile, size = 'h-10 w-10', className = '' }) => {
  const [failed, setFailed] = useState('');
  const src = profile?.avatar_url;
  const initial = (profile?.username || profile?.full_name || 'C').slice(0, 1).toUpperCase();
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#242B38] text-xs font-bold text-[#F3F4F6] ${size} ${className}`}>
      {src && failed !== src
        ? <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" onError={() => setFailed(src)} />
        : initial}
    </span>
  );
};

export const StatusPill = ({ children, tone = 'neutral' }) => {
  const tones = {
    neutral: 'border-[#242B38] bg-[#0B0E14] text-[#9CA3AF]',
    accent: 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]',
    good: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    bad: 'border-rose-500/30 bg-rose-500/10 text-rose-300'
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tones[tone] || tones.neutral}`}>{children}</span>;
};

export const ChipToggleGroup = ({ options, value = [], onChange, max = 20, label }) => (
  <div role="group" aria-label={label} className="flex flex-wrap gap-2">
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
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${selected
            ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0E14]'
            : 'border-[#242B38] bg-[#141821] text-[#F3F4F6] hover:border-[#3A4354]'}`}
        >
          {option}
        </button>
      );
    })}
  </div>
);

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
            <span key={place} className="inline-flex items-center gap-1 rounded-full border border-[#242B38] bg-[#141821] py-1 pl-3 pr-1.5 text-xs text-[#F3F4F6]">
              {place}
              <button type="button" aria-label={`Remove ${place}`} onClick={() => onChange(value.filter((item) => item !== place))} className="rounded-full p-0.5 text-[#9CA3AF] hover:text-[#F3F4F6]">
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export const TagList = ({ items = [], tone = 'neutral' }) => (items.length ? (
  <div className="flex flex-wrap gap-1.5">
    {items.map((item) => (
      <span key={item} className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${tone === 'accent'
        ? 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]'
        : 'border-[#242B38] bg-[#141821] text-[#F3F4F6]'}`}>{item}</span>
    ))}
  </div>
) : null);

export const RatingSummary = ({ stats, className = '' }) => {
  if (!stats) return null;
  const rating = stats.ratings_count > 0 ? Number(stats.average_rating).toFixed(1) : null;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] text-[#9CA3AF] ${className}`}>
      {rating && <><Star size={11} className="fill-[#F59E0B] text-[#F59E0B]" />{rating}<span aria-hidden>·</span></>}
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
        className="p-0.5 disabled:opacity-60"
      >
        <Star size={22} className={score <= value ? 'fill-[#F59E0B] text-[#F59E0B]' : 'text-[#3A4354]'} />
      </button>
    ))}
  </div>
);

// Bottom sheet used by the trip screens. Closes on backdrop tap unless busy.
export const Sheet = ({ title, onClose, busy = false, children, footer = null, labelledBy }) => (
  <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/70 sm:items-center" onClick={() => !busy && onClose()}>
    <section
      role="dialog"
      aria-modal="true"
      aria-label={labelledBy ? undefined : title}
      aria-labelledby={labelledBy}
      onClick={(event) => event.stopPropagation()}
      className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-[#242B38] bg-[#0B0E14] text-[#F3F4F6] sm:rounded-3xl"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-[#242B38]" />
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2 pt-3">
        <h2 id={labelledBy} className="m-0 truncate text-lg font-bold">{title}</h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-full p-1.5 text-[#9CA3AF] hover:text-[#F3F4F6] disabled:opacity-40"><X size={20} /></button>
      </header>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-5 pb-3">{children}</div>
      {footer && <div className="shrink-0 border-t border-[#242B38] px-5 pt-3">{footer}</div>}
    </section>
  </div>
);
