import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { APP_FRAME } from '../appFrame';
import { useNativeBackLayer } from '../backStack';
import { isWideNow } from '../desktop/wide';
import { todayIST } from '../tripUtils';

// The app's own calendar, in place of the browser's date field: a bottom sheet on a phone and a
// popover beside the field on a laptop or desktop. Dates are 'YYYY-MM-DD' strings throughout.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

const pad = (number) => String(number).padStart(2, '0');
const isoOf = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;
const partsOf = (iso) => {
  const [year, month, day] = String(iso).split('-').map(Number);
  return { year, month: month - 1, day };
};
const addDays = (iso, days) => {
  const { year, month, day } = partsOf(iso);
  const date = new Date(Date.UTC(year, month, day + days));
  return isoOf(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};
const weekdayOf = (iso) => {
  const { year, month, day } = partsOf(iso);
  return new Date(Date.UTC(year, month, day)).getUTCDay();
};

/** 2027-01-15 → "15 Jan 2027". */
const displayDate = (iso) => {
  if (!iso) return '';
  const { year, month, day } = partsOf(iso);
  return `${day} ${MONTHS[month].slice(0, 3)} ${year}`;
};

const stop = (event) => event.stopPropagation();

function CalendarPanel({ title, anchor, onClose, value, from, to, min, max, onPick, chips, startInYears }) {
  const today = todayIST();
  const low = min || `${partsOf(today).year - 100}-01-01`;
  const high = max || `${partsOf(today).year + 5}-12-31`;
  const clampDate = (iso) => (iso < low ? low : iso > high ? high : iso);
  const [shown, setShown] = useState(() => {
    const { year, month } = partsOf(clampDate(value || from || today));
    return { year, month };
  });
  const [mode, setMode] = useState(startInYears && !value ? 'years' : 'days');
  const panelRef = useRef(null);
  const listRef = useRef(null);
  const [wide] = useState(isWideNow);
  const [place, setPlace] = useState(null);

  useNativeBackLayer(true, onClose);
  // Focus goes in once the panel can take it: a popover is hidden until it has been placed.
  const ready = !wide || Boolean(place);
  useEffect(() => { if (ready) panelRef.current?.focus({ preventScroll: true }); }, [ready]);
  // The year list opens at the chosen year.
  useLayoutEffect(() => {
    const list = listRef.current;
    const chosen = list?.querySelector('[aria-pressed="true"]');
    if (chosen) list.scrollTop = chosen.offsetTop - list.offsetTop - list.clientHeight / 2 + chosen.offsetHeight / 2;
  }, [mode]);
  // On a laptop the panel sits under its field, or above it when there is no room below.
  useLayoutEffect(() => {
    if (!wide || !anchor) return undefined;
    const position = () => {
      const field = anchor.getBoundingClientRect();
      const height = panelRef.current?.offsetHeight || 420;
      const width = 340;
      const below = field.bottom + 8;
      const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, Math.min(field.top - height - 8, window.innerHeight - height - 8));
      setPlace({ top, left: Math.max(8, Math.min(field.left, window.innerWidth - width - 8)) });
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [anchor, mode, shown, wide]);

  const lowParts = partsOf(low);
  const highParts = partsOf(high);
  const monthIndex = (year, month) => year * 12 + month;
  const current = monthIndex(shown.year, shown.month);
  const goTo = (index) => {
    const bounded = Math.min(Math.max(index, monthIndex(lowParts.year, lowParts.month)), monthIndex(highParts.year, highParts.month));
    setShown({ year: Math.floor(bounded / 12), month: bounded % 12 });
  };
  // Years with a past limit (a date of birth) read newest first; upcoming trips oldest first.
  const years = Array.from({ length: highParts.year - lowParts.year + 1 }, (_, index) => lowParts.year + index);
  if (high <= today) years.reverse();

  const firstColumn = (weekdayOf(isoOf(shown.year, shown.month, 1)) + 6) % 7;
  const length = new Date(Date.UTC(shown.year, shown.month + 1, 0)).getUTCDate();
  const head = 'flex h-9 items-center rounded-full px-3 text-[14px] font-semibold transition';
  const arrow = 'flex h-9 w-9 items-center justify-center rounded-full text-cp-ink hover:bg-white/[0.08] disabled:opacity-30';
  const cell = (selected) => `h-10 rounded-xl text-[13px] font-semibold transition disabled:opacity-30 ${selected ? 'bg-[#2563EB] text-white' : 'text-cp-ink hover:bg-white/[0.08]'}`;

  return createPortal(
    <div
      className={`${APP_FRAME} z-[220] flex items-end justify-center ${wide ? '' : 'cp-fade-in bg-black/60'} text-cp-ink`}
      style={{ fontFamily: 'var(--cp-font)' }}
      onClick={(event) => { stop(event); if (event.target === event.currentTarget) onClose(); }}
      onPointerDown={stop}
      onPointerUp={stop}
      onTouchStart={stop}
      onKeyDown={(event) => { stop(event); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-calendar=""
        className={`box-border flex flex-col gap-2 border border-cp-line bg-cp-card p-3 outline-none ${wide
          ? 'fixed w-[340px] rounded-2xl shadow-2xl'
          : 'cp-sheet-up max-h-[92%] w-full overflow-y-auto rounded-t-[20px] pb-[calc(0.75rem+var(--cp-safe-bottom))]'}`}
        style={wide ? { ...(place || { top: 0, left: 0, visibility: 'hidden' }), margin: 0, width: 340 } : undefined}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 min-w-0 truncate pl-1 text-[13px] font-semibold text-cp-sub">{title}</p>
          <button type="button" aria-label="Close calendar" onClick={onClose} className={arrow}><X size={17} /></button>
        </div>
        <div className="flex items-center justify-between gap-1">
          <div className="flex gap-1">
            <button type="button" data-calendar-month="" aria-expanded={mode === 'months'} aria-label={`Month: ${MONTHS[shown.month]}`} onClick={() => setMode(mode === 'months' ? 'days' : 'months')} className={`${head} ${mode === 'months' ? 'bg-cp-ink text-cp-bg' : 'bg-white/[0.06]'}`}>{MONTHS[shown.month]}</button>
            <button type="button" data-calendar-year="" aria-expanded={mode === 'years'} aria-label={`Year: ${shown.year}`} onClick={() => setMode(mode === 'years' ? 'days' : 'years')} className={`${head} tabular-nums ${mode === 'years' ? 'bg-cp-ink text-cp-bg' : 'bg-white/[0.06]'}`}>{shown.year}</button>
          </div>
          {mode === 'days' && (
            <div className="flex">
              <button type="button" aria-label="Previous month" disabled={current <= monthIndex(lowParts.year, lowParts.month)} onClick={() => goTo(current - 1)} className={arrow}><ChevronLeft size={18} /></button>
              <button type="button" aria-label="Next month" disabled={current >= monthIndex(highParts.year, highParts.month)} onClick={() => goTo(current + 1)} className={arrow}><ChevronRight size={18} /></button>
            </div>
          )}
        </div>

        {mode === 'years' && (
          <div ref={listRef} role="group" aria-label="Choose a year" className="grid h-[264px] grid-cols-4 content-start gap-1 overflow-y-auto overscroll-contain">
            {years.map((year) => (
              <button key={year} type="button" data-year={year} aria-pressed={year === shown.year} onClick={() => { goTo(monthIndex(year, shown.month)); setMode('months'); }} className={`${cell(year === shown.year)} tabular-nums`}>{year}</button>
            ))}
          </div>
        )}
        {mode === 'months' && (
          <div role="group" aria-label="Choose a month" className="grid h-[264px] grid-cols-3 content-start gap-1">
            {MONTHS.map((name, month) => (
              <button
                key={name}
                type="button"
                data-month={month + 1}
                aria-pressed={month === shown.month}
                disabled={monthIndex(shown.year, month) < monthIndex(lowParts.year, lowParts.month) || monthIndex(shown.year, month) > monthIndex(highParts.year, highParts.month)}
                onClick={() => { goTo(monthIndex(shown.year, month)); setMode('days'); }}
                className={`${cell(month === shown.month)} h-14`}
              >
                {name.slice(0, 3)}
              </button>
            ))}
          </div>
        )}
        {mode === 'days' && (
          <div className="min-h-[264px]">
            <div aria-hidden className="grid grid-cols-7 text-center text-[11px] font-semibold text-cp-faint">
              {WEEKDAYS.map((day) => <span key={day} className="py-1">{day}</span>)}
            </div>
            <div role="group" aria-label={`${MONTHS[shown.month]} ${shown.year}`} className="grid grid-cols-7 gap-y-0.5">
              {Array.from({ length }, (_, index) => {
                const iso = isoOf(shown.year, shown.month, index + 1);
                const end = iso === value || iso === from || iso === to;
                const between = from && to && iso > from && iso < to;
                const band = from && to && from !== to && (between || iso === from || iso === to);
                return (
                  <div key={iso} style={index === 0 ? { gridColumnStart: firstColumn + 1 } : undefined} className={`flex justify-center ${band ? `bg-[#2563EB]/20 ${iso === from ? 'rounded-l-full' : ''} ${iso === to ? 'rounded-r-full' : ''}` : ''}`}>
                    <button
                      type="button"
                      data-day={iso}
                      aria-label={displayDate(iso)}
                      aria-pressed={end}
                      aria-current={iso === today ? 'date' : undefined}
                      disabled={iso < low || iso > high}
                      onClick={() => onPick(iso)}
                      className={`h-10 w-10 rounded-full text-[13px] tabular-nums transition disabled:opacity-25 ${end ? 'bg-[#2563EB] font-bold text-white' : `text-cp-ink hover:bg-white/[0.1] ${iso === today ? 'font-bold ring-1 ring-inset ring-[#2563EB]' : ''}`}`}
                    >
                      {index + 1}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {chips}
      </div>
    </div>,
    document.body
  );
}

const trigger = (className, filled) => `flex min-w-0 items-center gap-2 text-left tabular-nums disabled:opacity-50 ${className} ${filled ? '' : 'text-cp-faint'}`;

/** One date: a birthday, or a stop on a route. */
export default function CaspianDatePicker({ value = '', onChange, onBlur, min, max, label, placeholder = 'Choose date', disabled = false, className = '', startInYears = false, ...rest }) {
  const [anchor, setAnchor] = useState(null);
  const close = () => {
    anchor?.focus({ preventScroll: true });
    setAnchor(null);
    onBlur?.();
  };
  return (
    <>
      <button type="button" {...rest} disabled={disabled} aria-haspopup="dialog" aria-expanded={Boolean(anchor)} aria-label={`${label}: ${displayDate(value) || 'not set'}`} onClick={(event) => { event.preventDefault(); setAnchor(event.currentTarget); }} className={trigger(className, value)}>
        <CalendarDays size={15} aria-hidden className="shrink-0 text-cp-sub" />
        <span className="truncate">{displayDate(value) || placeholder}</span>
      </button>
      {anchor && (
        <CalendarPanel
          title={label}
          anchor={anchor}
          value={value}
          min={min}
          max={max}
          startInYears={startInYears}
          onClose={close}
          onPick={(iso) => { onChange(iso); close(); }}
        />
      )}
    </>
  );
}

/** Start and end of a trip, picked on one calendar with the days between shaded. */
export function CaspianDateRange({ from = '', to = '', onChange, min, max, fields, className = '', wrapperClassName = 'flex min-w-0 flex-1 items-start gap-1.5', separator = null }) {
  const [open, setOpen] = useState(null);
  const today = todayIST();
  const low = min || undefined;
  const close = () => {
    open?.anchor.focus({ preventScroll: true });
    setOpen(null);
  };
  const pick = (iso) => {
    if (open.side === 'from') {
      onChange({ from: iso, to: to && to >= iso ? to : '' });
      setOpen({ ...open, side: 'to' });
    } else if (from && iso < from) {
      onChange({ from: iso, to: '' });
    } else {
      onChange({ from, to: iso });
      close();
    }
  };
  const preset = (start, end) => {
    const first = low && start < low ? low : start;
    onChange({ from: first, to: end < first ? first : end });
    close();
  };
  // A length counts from the start already picked, else from today.
  const stay = (days) => {
    const start = from || today;
    const end = addDays(start, days - 1);
    preset(start, max && end > max ? max : end);
  };
  const lasts = (days) => Boolean(from && to) && addDays(from, days - 1) === to;
  // This weekend is the coming Saturday and Sunday; on a Sunday, just today.
  const day = weekdayOf(today);
  const saturday = day === 0 ? today : addDays(today, 6 - day);
  const sunday = day === 0 ? today : addDays(saturday, 1);
  const chip = 'h-9 rounded-full bg-white/[0.06] px-3 text-[12.5px] font-semibold text-cp-ink transition hover:bg-white/[0.1] active:scale-[0.97]';
  const values = { from, to };

  return (
    <div className={wrapperClassName}>
      {['from', 'to'].map((side, index) => {
        const field = fields[index];
        return (
          <React.Fragment key={side}>
            {index === 1 && separator}
            <div className="min-w-0 flex-1">
              {field.caption && <span aria-hidden className="block">{field.caption}</span>}
              <button
                type="button"
                data-date-field={side}
                aria-haspopup="dialog"
                aria-expanded={open?.side === side}
                aria-label={`${field.label}: ${displayDate(values[side]) || 'not set'}`}
                aria-invalid={field.error ? true : undefined}
                onClick={(event) => setOpen({ side, anchor: event.currentTarget })}
                className={`w-full ${trigger(className, values[side])}`}
              >
                <CalendarDays size={14} aria-hidden className="shrink-0 text-cp-sub" />
                <span className="truncate">{displayDate(values[side]) || field.placeholder}</span>
              </button>
              {field.error}
            </div>
          </React.Fragment>
        );
      })}
      {open && (
        <CalendarPanel
          key="range"
          title={fields[open.side === 'from' ? 0 : 1].label}
          anchor={open.anchor}
          value=""
          from={from}
          to={to}
          min={open.side === 'to' && from ? from : low}
          max={max}
          onClose={close}
          onPick={pick}
          chips={(
            <div className="flex flex-wrap gap-1.5 border-t border-cp-line pt-2" data-calendar-chips="">
              {[1, 2, 3, 4, 5, 7].map((days) => (
                <button key={days} type="button" data-days={days} aria-pressed={lasts(days)} onClick={() => stay(days)} className={lasts(days) ? 'h-9 rounded-full bg-[#2563EB] px-3 text-[12.5px] font-semibold text-white' : chip}>{days === 1 ? '1 day' : `${days} days`}</button>
              ))}
              <button type="button" onClick={() => preset(saturday, sunday)} className={chip}>This weekend</button>

              <button type="button" onClick={() => { onChange({ from: '', to: '' }); close(); }} className={chip}>Clear</button>
            </div>
          )}
        />
      )}
    </div>
  );
}
