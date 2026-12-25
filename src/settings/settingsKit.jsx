// The building blocks of every Settings page: flat full-width rows on the page background, like the
// phone's own settings. Rows carry data-setting so search can point at one and light it up.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ExternalLink, RefreshCw, Search, X } from 'lucide-react';
import { TravellerAvatar, VerifiedBadge } from '../travelUi';
import { SETTINGS_BACK_EVENT, personName, useSettings } from './settingsContext';
import { PEOPLE_COLUMNS } from './settingsHooks';

const rowBase = 'flex w-full items-center gap-4 px-4 text-left transition-colors duration-700';
const useHighlight = (id) => {
  const settings = useSettings();
  return Boolean(id) && settings?.highlight === id;
};
const highlightClass = (on) => (on ? 'bg-[#2563EB]/[0.14]' : 'hover:bg-white/[0.03] active:bg-white/[0.06]');

const RowText = ({ label, description, tone }) => (
  <span className="min-w-0 flex-1">
    <span className={`block text-[15px] font-medium leading-snug ${tone === 'danger' ? 'text-cp-danger' : 'text-cp-ink'}`}>{label}</span>
    {description && <span className="mt-0.5 block text-[13px] leading-snug text-cp-sub">{description}</span>}
  </span>
);

/** Intro line under a page header. */
export const Lead = ({ children }) => <p className="px-4 pb-2 pt-1 text-[13px] leading-relaxed text-cp-sub">{children}</p>;

/** A small note between rows. */
export const Note = ({ children, className = '' }) => <p className={`px-4 py-2 text-xs leading-relaxed text-cp-faint ${className}`}>{children}</p>;

export function SettingsSection({ id = '', title, footer, children }) {
  return (
    <section className="pt-3" data-setting={id || undefined}>
      {title && <h2 className="px-4 pb-1 text-[13px] font-bold tracking-[-0.01em] text-cp-ink">{title}</h2>}
      {children}
      {footer && <Note>{footer}</Note>}
    </section>
  );
}

export const Divider = () => <div role="separator" className="my-2 h-px bg-white/[0.08]" />;

/**
 * A row that opens a page, an app screen or a web page. `chevron` marks a row that opens a screen
 * inside the app; a web page (href) shows the external-link mark instead.
 */
const STATUS_TONES = {
  good: 'border-emerald-500/30 bg-emerald-500/10 text-cp-good',
  accent: 'border-[#2563EB]/35 bg-[#2563EB]/10 text-cp-link',
  neutral: 'border-white/[0.1] bg-white/[0.04] text-cp-sub'
};

/** A small status pill at the end of a row: "ID verified", "Private", "Paused". */
export const StatusPill = ({ text, tone = 'neutral' }) => (
  <span data-status-pill={tone} className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 ${STATUS_TONES[tone] || STATUS_TONES.neutral}`}>{text}</span>
);

export function LinkRow({ id = '', icon: Icon = null, label, description = '', value = '', status = null, onClick, href = '', tone = '', disabled = false, chevron = false }) {
  const lit = useHighlight(id);
  const content = (
    <>
      {Icon && <Icon size={21} strokeWidth={1.8} className={`shrink-0 ${tone === 'danger' ? 'text-cp-danger' : 'text-cp-ink'}`} />}
      <RowText label={label} description={description} tone={tone} />
      {status && <StatusPill text={status.text} tone={status.tone} />}
      {value && <span className="max-w-[45%] shrink-0 truncate text-sm text-cp-sub">{value}</span>}
      {href && <ExternalLink size={15} className="shrink-0 text-cp-faint" aria-hidden />}
      {chevron && !href && <ChevronRight size={18} strokeWidth={2} className="shrink-0 text-cp-faint" aria-hidden />}
    </>
  );
  const className = `${rowBase} py-3 disabled:opacity-50 ${highlightClass(lit)}`;
  if (href) {
    return <a href={href} target="_blank" rel="noreferrer" data-setting={id || undefined} className={className}>{content}</a>;
  }
  return <button type="button" data-setting={id || undefined} disabled={disabled} onClick={onClick} className={className}>{content}</button>;
}

export function Switch({ checked }) {
  return (
    <span aria-hidden className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
      <span className={`absolute left-[3px] top-[3px] h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-transform duration-200 ${checked ? 'translate-x-[18px]' : ''}`} />
    </span>
  );
}

export function ToggleRow({ id = '', icon: Icon = null, label, description = '', checked, disabled = false, onChange }) {
  const lit = useHighlight(id);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      data-setting={id || undefined}
      disabled={disabled}
      onClick={onChange}
      className={`${rowBase} py-3 disabled:opacity-50 ${highlightClass(lit)}`}
    >
      {Icon && <Icon size={21} strokeWidth={1.8} className="shrink-0 text-cp-ink" />}
      <RowText label={label} description={description} />
      <Switch checked={Boolean(checked)} />
    </button>
  );
}

/** One choice from a short list. options: [value, label, description?, disabledReason?]. */
export function ChoiceList({ id = '', label, options, value, onChange, disabled = false }) {
  const lit = useHighlight(id);
  return (
    <div role="radiogroup" aria-label={label} data-setting={id || undefined} className={`transition-colors duration-700 ${lit ? 'bg-[#2563EB]/[0.14]' : ''}`}>
      {options.map(([optionValue, optionLabel, optionDescription = '', blocked = '']) => {
        const selected = value === optionValue;
        return (
          <button
            key={optionValue}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled || Boolean(blocked)}
            onClick={() => { if (!selected) onChange(optionValue); }}
            className={`${rowBase} py-3 disabled:opacity-50 hover:bg-white/[0.03] active:bg-white/[0.06]`}
          >
            <RowText label={optionLabel} description={blocked || optionDescription} />
            <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-colors ${selected ? 'border-[#2563EB] bg-[#2563EB]' : 'border-zinc-600'}`}>
              {selected && <Check size={13} strokeWidth={3.2} className="text-white" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A person with one action on the right (Unblock, Unmute, Remove…). */
export function PersonRow({ person, subtitle = '', actionLabel = '', onAction = null, busy = false }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5" data-person={person?.username || person?.id || ''}>
      <TravellerAvatar profile={person} size="h-10 w-10" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink"><span className="truncate">{personName(person)}</span><VerifiedBadge verified={person?.is_verified} size={13} /></span>
        <span className="block truncate text-xs text-cp-sub">{subtitle || (person?.username ? person.username : '')}</span>
      </span>
      {onAction && (
        <button type="button" disabled={busy} onClick={onAction} className="h-8 shrink-0 rounded-full border border-white/[0.16] px-3.5 text-xs font-bold text-cp-ink transition active:scale-95 disabled:opacity-50 cp-hit">
          {busy ? '…' : actionLabel}
        </button>
      )}
    </div>
  );
}

/** A person you can tick on or off (Close Friends, hide story from). */
export function PersonCheckRow({ person, checked, disabled = false, onToggle }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} onClick={onToggle} data-person={person?.username || person?.id || ''} className={`${rowBase} py-2.5 hover:bg-white/[0.03] active:bg-white/[0.06] disabled:opacity-60`}>
      <TravellerAvatar profile={person} size="h-10 w-10" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-cp-ink">{personName(person)}</span>
        {person?.username && <span className="block truncate text-xs text-cp-sub">{person.username}</span>}
      </span>
      <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${checked ? 'border-[#2563EB] bg-[#2563EB]' : 'border-zinc-600'}`}>
        {checked && <Check size={13} strokeWidth={3.2} className="text-white" />}
      </span>
    </button>
  );
}

export function SearchField({ value, onChange, placeholder, label = placeholder, inputRef = null, autoFocus = false }) {
  return (
    <label className="flex h-10 items-center gap-2 rounded-full border border-white/[0.08] bg-cp-input px-3.5 focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/30">
      <Search size={17} className="shrink-0 text-cp-sub" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-cp-ink outline-none placeholder:text-cp-faint [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-cp-sub cp-hit"><X size={13} /></button>
      )}
    </label>
  );
}

/** Loading, missing-table and error states for a page that reads from the server. */
export function LoadState({ state, what, onRetry }) {
  if (state === 'loading') {
    return <div className="space-y-2 px-4 py-3" aria-label={`Loading ${what}`} role="status"><span className="cp-skeleton block h-11 rounded-xl" /><span className="cp-skeleton block h-11 rounded-xl" /></div>;
  }
  if (state === 'missing') return <Note className="py-6 text-center">{`${what[0].toUpperCase()}${what.slice(1)} need the latest database update.`}</Note>;
  if (state === 'error') {
    return (
      <div className="px-4 py-6 text-center text-sm text-cp-sub">
        Could not load {what}.{' '}
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold text-cp-link"><RefreshCw size={13} />Try again</button>
      </div>
    );
  }
  return null;
}

export const Empty = ({ children }) => <p className="px-4 py-6 text-center text-sm text-cp-faint">{children}</p>;

export function Field({ label, hint = '', children }) {
  return (
    <label className="block px-4 py-2">
      <span className="block text-xs font-semibold text-cp-sub">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-1 block text-[11px] text-cp-faint">{hint}</span>}
    </label>
  );
}

const buttonTones = {
  primary: 'bg-[#2563EB] text-white hover:bg-[#3B82F6]',
  secondary: 'border border-white/[0.14] text-cp-ink hover:bg-white/[0.04]',
  danger: 'bg-rose-600 text-white hover:bg-rose-500',
  dangerOutline: 'border border-rose-500/40 text-cp-danger hover:bg-rose-500/[0.06]'
};
export function ActionButton({ tone = 'primary', className = '', children, ...props }) {
  return (
    <button type="button" {...props} className={`flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition duration-150 active:scale-[0.98] disabled:opacity-50 ${buttonTones[tone]} ${className}`}>
      {children}
    </button>
  );
}
export const Actions = ({ children }) => <div className="space-y-2 px-4 py-3">{children}</div>;

/** A status card: icon, title and a line of detail. */
export function StatusCard({ icon: Icon, tone = 'neutral', title, children }) {
  const toneClass = tone === 'good' ? 'border-emerald-500/30 bg-emerald-500/10 [&>svg]:text-cp-good'
    : tone === 'warn' ? 'border-amber-500/30 bg-amber-500/10 [&>svg]:text-amber-500'
      : 'border-white/[0.08] bg-cp-card [&>svg]:text-cp-link';
  return (
    <div className={`mx-4 my-2 flex items-start gap-3 rounded-2xl border p-4 ${toneClass}`}>
      <Icon size={22} className="mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-sm font-bold text-cp-ink">{title}</p>
        {children && <div className="mt-1 text-[13px] leading-relaxed text-cp-sub">{children}</div>}
      </div>
    </div>
  );
}

/** A confirmation over the current page. */
export function ConfirmDialog({ title, children, confirmLabel, tone = 'danger', busy = false, onConfirm, onCancel }) {
  // Escape and the phone's back button cancel it (nothing happens while it is busy).
  const cancelRef = useRef(null);
  useLayoutEffect(() => { cancelRef.current = busy ? null : onCancel; });
  useEffect(() => {
    const onBack = (event) => {
      event.preventDefault();
      cancelRef.current?.();
    };
    window.addEventListener(SETTINGS_BACK_EVENT, onBack);
    return () => window.removeEventListener(SETTINGS_BACK_EVENT, onBack);
  }, []);
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 px-6 cp-fade-in" onClick={busy ? undefined : onCancel}>
      <section role="alertdialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-cp-card p-5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.35)] cp-pop-in">
        <h2 className="text-base font-bold text-cp-ink">{title}</h2>
        {children && <div className="mt-1.5 text-sm leading-relaxed text-cp-sub">{children}</div>}
        <div className="mt-5 space-y-2">
          <ActionButton tone={tone} disabled={busy} onClick={onConfirm}>{busy ? 'One moment…' : confirmLabel}</ActionButton>
          <ActionButton tone="secondary" disabled={busy} onClick={onCancel}>Cancel</ActionButton>
        </div>
      </section>
    </div>
  );
}

/** Search accounts by username to add to a list. */
export function AddPeople({ excludeIds, actionLabel, onAdd, busyId }) {
  const { supabase, userId } = useSettings();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const term = query.trim().replace(/^@/, '');
  useEffect(() => {
    if (term.length < 2) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      void supabase.from('profiles').select(PEOPLE_COLUMNS).neq('id', userId).ilike('username', `%${term}%`).limit(20)
        .then(({ data }) => { if (active) setResults(data || []); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [supabase, term, userId]);
  const visible = term.length < 2 ? [] : results.filter((person) => !excludeIds.includes(person.id));
  return (
    <>
      <div className="px-4 py-2"><SearchField value={query} onChange={setQuery} placeholder="Search by username" /></div>
      {visible.map((person) => <PersonRow key={person.id} person={person} actionLabel={actionLabel} busy={busyId === person.id} onAction={() => onAdd(person)} />)}
    </>
  );
}
