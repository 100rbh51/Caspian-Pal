// What direct messages, group chats and travel communities share for rich messages: the attachment
// grid (Gallery, Camera, Location, Poll, Share trip, Document), the poll builder, location and trip
// sheets, a full-screen photo and video viewer, and the cards drawn inside chat bubbles (live poll,
// location pin, trip preview, document, voice note). Sheets render into the body inside the app frame,
// like every other sheet.
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays, Camera, ChartColumn, Check, ChevronRight, Download, ExternalLink, FileText, Images, Loader2, MapPin, Maximize2, Navigation, Plane, Plus, X
} from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { ui } from './travelTheme';
import { useNativeBackLayer } from './backStack';
import { tripTitleOf } from './tripUtils';
import {
  POLL_MAX_OPTIONS, POLL_MIN_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX, fileOf, formatBytes, formatCoordinates, getCurrentLocation,
  loadMyTrips, locationOf, pollOf, pollTally, reverseGeocode, richKind, safeWebUrl, tripDates, tripOf, waveformOf
} from './richMessages';

const PLAIN_MEDIA_BODIES = new Set(['Shared media', 'Photo', 'Video', 'Voice note']);

// Escape closes the sheet on top, and only that one (it is caught before the screens below see it).
// Android back does the same through the app's back stack, also where no chat screen tracks the sheet
// (a photo opened from Shared media in chat info).
function useEscape(onEscape) {
  const handlerRef = useRef(onEscape);
  useEffect(() => { handlerRef.current = onEscape; });
  useNativeBackLayer(true, () => handlerRef.current?.());
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      handlerRef.current?.();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

/** A bottom sheet inside the app frame. */
export function BottomSheet({ label, busy = false, onClose, children, data = '' }) {
  useEscape(() => { if (!busy) onClose(); });
  return createPortal(
    <div className={`${APP_FRAME} z-[150] flex items-end`} data-rich-sheet={data}>
      <div data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="cp-sheet-up relative box-border max-h-[min(82dvh,82%)] w-full overflow-y-auto overscroll-contain rounded-t-[20px] border border-white/[0.08] bg-cp-card text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
        {children}
      </section>
    </div>,
    document.body
  );
}

// Solid colours (no gradients) so each kind is easy to spot.
const ATTACHMENTS = [
  { key: 'gallery', title: 'Gallery', Icon: Images, tone: 'bg-[#7C3AED]' },
  { key: 'camera', title: 'Camera', Icon: Camera, tone: 'bg-[#E11D48]' },
  { key: 'location', title: 'Location', Icon: MapPin, tone: 'bg-[#059669]' },
  { key: 'poll', title: 'Poll', Icon: ChartColumn, tone: 'bg-[#D97706]' },
  { key: 'trip', title: 'Share trip', Icon: Plane, tone: 'bg-[#2563EB]' },
  { key: 'document', title: 'Document', Icon: FileText, tone: 'bg-[#0891B2]' }
];

/** The attachment grid: six kinds of thing to share, as round icon tiles. */
export function AttachmentSheet({ onPick, onClose }) {
  return (
    <BottomSheet label="Share in chat" onClose={onClose} data="attach">
      <div className="px-4 pb-3 pt-3">
        <h2 className="m-0 px-1 text-lg font-bold tracking-[-0.02em]">Share</h2>
        <div className="mt-4 grid grid-cols-3 gap-x-2 gap-y-4">
          {ATTACHMENTS.map(({ key, title, Icon, tone }) => (
            <button
              key={key}
              type="button"
              data-attach={key}
              onClick={() => onPick(key)}
              className="flex flex-col items-center gap-2 rounded-2xl py-1.5 transition active:scale-95"
            >
              <span className={`flex h-14 w-14 items-center justify-center rounded-full ${tone} text-white shadow-[0_6px_16px_rgba(0,0,0,0.35)]`}><Icon size={24} strokeWidth={2} aria-hidden /></span>
              <span className="text-[13px] font-semibold text-cp-ink">{title}</span>
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}

let optionKey = 0;
const blankOption = () => { optionKey += 1; return { key: optionKey, value: '' }; };

/** Question, 2 to 4 options and a multiple-answers switch. */
export function PollBuilderSheet({ busy = false, onSubmit, onClose }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(() => [blankOption(), blankOption()]);
  const [multiple, setMultiple] = useState(false);
  const filled = options.map((option) => option.value.trim()).filter(Boolean);
  const distinct = new Set(filled.map((value) => value.toLowerCase())).size === filled.length;
  const ready = question.trim().length > 0 && filled.length >= POLL_MIN_OPTIONS && distinct;
  const inputClass = 'cp-input h-11 w-full rounded-xl px-3.5 text-sm';

  const submit = (event) => {
    event.preventDefault();
    if (ready && !busy) onSubmit({ question: question.trim(), options: filled, multiple });
  };

  return (
    <BottomSheet label="Create poll" busy={busy} onClose={onClose} data="poll">
      <form className="px-5 pt-3" onSubmit={submit} noValidate>
        <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">Create poll</h2>
        <label className="mt-3 block">
          <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-cp-sub"><span>Question</span><span className="font-normal text-cp-faint">{question.length}/{POLL_QUESTION_MAX}</span></span>
          <input autoFocus value={question} maxLength={POLL_QUESTION_MAX} onChange={(event) => setQuestion(event.target.value)} placeholder="e.g. Which weekend works for Kasol?" aria-label="Poll question" data-poll-question="" className={inputClass} />
        </label>
        <p className="mb-1 mt-4 text-xs font-semibold text-cp-sub">Options</p>
        <div className="space-y-2">
          {options.map((option, index) => (
            <div key={option.key} className="flex items-center gap-2">
              <input
                value={option.value}
                maxLength={POLL_OPTION_MAX}
                onChange={(event) => setOptions((current) => current.map((item) => (item.key === option.key ? { ...item, value: event.target.value } : item)))}
                placeholder={`Option ${index + 1}`}
                aria-label={`Option ${index + 1}`}
                data-poll-option-input={index + 1}
                className={inputClass}
              />
              {options.length > POLL_MIN_OPTIONS && (
                <button type="button" aria-label={`Remove option ${index + 1}`} onClick={() => setOptions((current) => current.filter((item) => item.key !== option.key))} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-sub transition hover:bg-white/[0.06] cp-hit"><X size={17} /></button>
              )}
            </div>
          ))}
        </div>
        {options.length < POLL_MAX_OPTIONS && (
          <button type="button" data-poll-add-option="" onClick={() => setOptions((current) => [...current, blankOption()])} className="mt-2 flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-semibold text-cp-link transition hover:bg-white/[0.05] cp-hit">
            <Plus size={16} strokeWidth={2.4} /> Add option
          </button>
        )}
        {!distinct && <p role="alert" className="m-0 mt-1 text-xs text-rose-300">Each option needs to be different.</p>}
        <button
          type="button"
          role="switch"
          aria-checked={multiple}
          data-poll-multiple=""
          onClick={() => setMultiple((value) => !value)}
          className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-white/[0.04] px-3.5 py-3 text-left ring-1 ring-white/[0.06]"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Allow multiple answers</span>
            <span className="block text-xs text-cp-sub">{multiple ? 'People can pick more than one option.' : 'People pick one option.'}</span>
          </span>
          <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${multiple ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${multiple ? 'left-[22px]' : 'left-0.5'}`} />
          </span>
        </button>
        <div className="mt-4 grid grid-cols-2 gap-2 pb-1">
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
          <button type="submit" disabled={!ready || busy} data-poll-send="" className="flex h-11 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.97] disabled:opacity-40">{busy ? 'Sending…' : 'Send poll'}</button>
        </div>
      </form>
    </BottomSheet>
  );
}

/** Finds where you are, names the place, and shows it before you send. */
export function LocationSheet({ busy = false, onSend, onClose }) {
  const [state, setState] = useState({ status: 'locating', place: null, error: '' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const find = async () => {
      try {
        const position = await getCurrentLocation();
        if (!active) return;
        setState({ status: 'naming', place: { ...position, label: '' }, error: '' });
        const label = await reverseGeocode(position.lat, position.lng);
        if (active) setState({ status: 'ready', place: { ...position, label }, error: '' });
      } catch (error) {
        if (active) setState({ status: 'error', place: null, error: error?.message || 'Your location is not available right now.' });
      }
    };
    void find();
    return () => { active = false; };
  }, [attempt]);

  const retry = () => {
    setState({ status: 'locating', place: null, error: '' });
    setAttempt((value) => value + 1);
  };
  const { status, place } = state;

  return (
    <BottomSheet label="Share current location" busy={busy} onClose={onClose} data="location">
      <div className="px-5 pt-3">
        <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">Current location</h2>
        <div className="mt-3" data-location-status={status}>
          {status === 'locating' && (
            <div role="status" className="flex items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-5 text-sm text-cp-sub">
              <Loader2 size={20} className="shrink-0 animate-spin text-cp-link" aria-hidden />Finding where you are…
            </div>
          )}
          {status === 'error' && (
            <div role="alert" className="rounded-2xl bg-rose-500/10 px-4 py-4 text-sm leading-relaxed text-rose-200">
              {state.error}
              <button type="button" onClick={retry} className="mt-2 block text-xs font-bold text-white">Try again</button>
            </div>
          )}
          {place && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-900">
              <MapPreview lat={place.lat} lng={place.lng} />
              <div className="px-3.5 py-3">
                <p className="m-0 flex items-center gap-1.5 text-[15px] font-semibold text-cp-ink">
                  <MapPin size={16} className="shrink-0 text-cp-link" aria-hidden />
                  <span className="min-w-0 truncate" data-location-label="">{status === 'naming' ? 'Finding the place name…' : place.label || 'Your location'}</span>
                </p>
                <p className="m-0 mt-0.5 text-xs text-cp-sub">
                  {formatCoordinates(place.lat, place.lng)}{place.accuracy ? ` · Accurate to about ${place.accuracy} m` : ''}
                </p>
              </div>
            </div>
          )}
        </div>
        <p className="m-0 mt-2.5 text-xs leading-relaxed text-cp-faint">Everyone in this chat can see the place and open it in Maps.</p>
        <div className="mt-3 grid grid-cols-2 gap-2 pb-1">
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
          <button
            type="button"
            data-location-send=""
            disabled={!place || status === 'naming' || busy}
            onClick={() => onSend(place)}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.97] disabled:opacity-40"
          >
            <MapPin size={16} aria-hidden />{busy ? 'Sending…' : 'Send location'}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

/** Your trips (hosting or joined); tapping one shares it. */
export function TripPickerSheet({ supabase, userId, busy = false, onPick, onClose }) {
  const [state, setState] = useState({ status: 'loading', trips: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void loadMyTrips(supabase, userId).then(({ trips, error }) => {
      if (!active) return;
      if (error) console.error('Trips for sharing could not load:', error?.code ? `${error.code}: ${error.message}` : error);
      setState({ status: error ? 'error' : 'ready', trips });
    });
    return () => { active = false; };
  }, [attempt, supabase, userId]);

  return (
    <BottomSheet label="Share a trip" busy={busy} onClose={onClose} data="trip">
      <div className="px-4 pt-3">
        <h2 className="m-0 px-1 text-lg font-bold tracking-[-0.02em]">Share a trip</h2>
        <p className="m-0 mt-0.5 px-1 text-sm text-cp-sub">Pick one of your trips to post a preview card.</p>
        <div className="mt-3 pb-1">
          {state.status === 'loading' && (
            <div role="status" aria-label="Loading your trips" className="space-y-2.5 px-1 py-3"><span className="cp-skeleton block h-14 rounded-xl" /><span className="cp-skeleton block h-14 rounded-xl" /><span className="cp-skeleton block h-14 w-4/5 rounded-xl" /></div>
          )}
          {state.status === 'error' && (
            <div role="alert" className="px-1 py-6 text-center text-sm text-cp-sub">
              Couldn't load your trips.
              <button type="button" onClick={() => { setState({ status: 'loading', trips: [] }); setAttempt((value) => value + 1); }} className="mt-2 block w-full text-xs font-bold text-cp-link">Try again</button>
            </div>
          )}
          {state.status === 'ready' && !state.trips.length && (
            <p className="m-0 px-1 py-6 text-center text-sm leading-relaxed text-cp-sub">No trips yet. Create or join one in Trips, then share it here.</p>
          )}
          {state.trips.length > 0 && (
            <ul className="m-0 list-none space-y-1.5 p-0">
              {state.trips.map((trip) => {
                const dates = tripDates(trip);
                return (
                  <li key={trip.id}>
                    <button
                      type="button"
                      disabled={busy}
                      data-trip-option={trip.title}
                      onClick={() => onPick(trip)}
                      className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition hover:bg-white/[0.05] active:bg-white/[0.08] disabled:opacity-50"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/15 text-cp-link"><Plane size={19} aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-cp-ink">{trip.title}</span>
                        <span className="block truncate text-xs text-cp-sub">{[trip.destination, dates].filter(Boolean).join(' · ')}</span>
                      </span>
                      <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}

/** A photo or video over the whole app frame. Tap outside it, the X, or Escape to close. */
export function MediaLightbox({ media, onClose }) {
  useEscape(onClose);
  const url = safeWebUrl(media?.url);
  if (!url) return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={media.type === 'video' ? 'Video' : 'Photo'} data-media-lightbox={media.type} className={`${APP_FRAME} z-[170] flex flex-col bg-black`}>
      <div className="cp-chat-top flex shrink-0 items-center justify-between px-1.5 pb-1">
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 cp-hit"><X size={22} /></button>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Open original" className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 cp-hit"><ExternalLink size={19} /></a>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-2" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        {media.type === 'video'
          ? <video src={url} controls autoPlay playsInline className="max-h-full max-w-full" />
          : <img src={url} alt={media.caption || 'Shared photo'} decoding="async" className="max-h-full max-w-full object-contain" />}
      </div>
      {media.caption && <p className="m-0 shrink-0 px-5 pb-6 pt-3 text-center text-sm leading-relaxed text-zinc-200" style={{ paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>{media.caption}</p>}
    </div>,
    document.body
  );
}

// A small drawn map (no map tiles are loaded): streets that differ a little from place to place, and a pin.
function MapPreview({ lat, lng }) {
  const seed = Math.abs(Math.round(lat * 1000) * 31 + Math.round(lng * 1000) * 17);
  const shift = (step) => ((seed >> step) % 40) - 20;
  return (
    <svg viewBox="0 0 240 104" role="img" aria-label="Map preview" className="block h-[104px] w-full bg-[#0d1830]">
      <rect x="0" y="0" width="240" height="104" fill="#0d1830" />
      <path d={`M-10 ${62 + shift(1)} C 60 ${40 + shift(2)}, 150 ${86 + shift(3)}, 250 ${48 + shift(4)}`} stroke="#183056" strokeWidth="14" fill="none" />
      <path d={`M${70 + shift(5)} -10 L ${96 + shift(6)} 114`} stroke="#1c3866" strokeWidth="7" fill="none" />
      <path d={`M${168 + shift(7)} -10 L ${150 + shift(8)} 114`} stroke="#1c3866" strokeWidth="5" fill="none" />
      <path d={`M-10 ${22 + shift(9) / 2} L 250 ${30 + shift(10) / 2}`} stroke="#162b4e" strokeWidth="4" fill="none" />
      <circle cx="120" cy="50" r="22" fill="#2563EB" fillOpacity="0.18" />
      <circle cx="120" cy="50" r="9" fill="#2563EB" stroke="#ffffff" strokeWidth="3" />
    </svg>
  );
}

const InAppNavigationSheet = lazy(() => import('./trips/InAppNavigationSheet'));

/** A shared location: tap for directions to it, inside the app. */
export function LocationCard({ message, mine = false }) {
  const place = locationOf(message);
  const [directions, setDirections] = useState(false);
  if (!place) return null;
  const name = place.label || 'Shared location';
  return (
    <>
    <button
      type="button"
      onClick={() => setDirections(true)}
      data-location-card={name}
      aria-label={`${name}. Directions`}
      className={`-mx-1 -mt-0.5 block w-60 max-w-[calc(100%+0.5rem)] overflow-hidden rounded-2xl text-left ${mine ? 'bg-black/20' : 'bg-zinc-950/60'}`}
    >
      <MapPreview lat={place.lat} lng={place.lng} />
      <span className="block px-3 pb-2.5 pt-2">
        <span className="flex items-center gap-1.5 text-[14px] font-semibold leading-snug"><MapPin size={14} aria-hidden className="shrink-0" /><span className="min-w-0 truncate">{name}</span></span>
        <span className="block text-[11px] opacity-75">{formatCoordinates(place.lat, place.lng)}{place.accuracy ? ` · ±${place.accuracy} m` : ''}</span>
        <span className="mt-1.5 flex items-center gap-1 text-xs font-bold"><Navigation size={12} aria-hidden />Directions</span>
      </span>
    </button>
    {directions && (
      <Suspense fallback={null}>
        <InAppNavigationSheet destination={{ lat: place.lat, lng: place.lng, name }} onClose={() => setDirections(false)} />
      </Suspense>
    )}
    </>
  );
}

/** A shared trip: dates, place and status, with View trip. */
export function TripCard({ message, mine = false, onOpenTrip }) {
  const trip = tripOf(message);
  if (!trip) return null;
  const dates = tripDates(trip);
  return (
    <div data-trip-card={trip.title} className={`-mx-1 -mt-0.5 w-60 max-w-[calc(100%+0.5rem)] overflow-hidden rounded-2xl ${mine ? 'bg-black/20' : 'bg-zinc-950/60'}`}>
      <div className="flex items-center gap-2.5 px-3 pt-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white ring-2 ring-white/15"><Plane size={18} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-[0.08em] opacity-70">Trip</span>
          <span className="block truncate text-[15px] font-bold leading-tight">{tripTitleOf(trip)}</span>
        </span>
      </div>
      <div className="space-y-1 px-3 pb-2.5 pt-2 text-xs">
        {trip.destination && <p className="m-0 flex items-center gap-1.5"><MapPin size={13} aria-hidden className="shrink-0 opacity-80" /><span className="truncate">{trip.destination}</span></p>}
        {dates && <p className="m-0 flex items-center gap-1.5"><CalendarDays size={13} aria-hidden className="shrink-0 opacity-80" />{dates}</p>}
        {trip.status && <span className="mt-1 inline-block rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">{trip.status}</span>}
      </div>
      {typeof onOpenTrip === 'function' && (
        <button type="button" data-trip-open="" onClick={() => onOpenTrip(trip.id)} className="flex w-full items-center justify-center gap-1 border-t border-white/10 py-2.5 text-sm font-bold transition hover:bg-white/[0.06]">
          View trip<ChevronRight size={15} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** A shared document: name, type and size; tap to open or download it. */
export function FileCard({ message, mine = false }) {
  const file = fileOf(message);
  if (!file) return null;
  const details = [file.ext ? file.ext.toUpperCase() : 'File', formatBytes(file.size)].filter(Boolean).join(' · ');
  return (
    <a
      href={file.url}
      target="_blank"
      rel="noopener noreferrer"
      download={file.name}
      data-file-card={file.name}
      aria-label={`${file.name}, ${details}. Open or download`}
      className={`-mx-1 -mt-0.5 flex w-60 max-w-[calc(100%+0.5rem)] items-center gap-3 rounded-2xl px-3 py-2.5 ${mine ? 'bg-black/20' : 'bg-zinc-950/60'}`}
    >
      <span aria-hidden className="relative flex h-11 w-10 shrink-0 items-center justify-center rounded-lg bg-white/15">
        <FileText size={20} />
        {file.ext && <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-black/60 px-1 text-[8px] text-white font-bold uppercase leading-[12px] tracking-wide">{file.ext.slice(0, 4)}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold leading-snug">{file.name}</span>
        <span className="block text-[11px] opacity-75">{details}</span>
      </span>
      <Download size={18} aria-hidden className="shrink-0 opacity-90" />
    </a>
  );
}

/** A voice note: its waveform and a player. */
export function VoiceNote({ message }) {
  const url = safeWebUrl(message?.media_url);
  const bars = waveformOf(message);
  if (!url) return null;
  return (
    <div data-voice-note="">
      {bars.length > 0 && (
        <div aria-label="Voice note waveform" className="mb-1 flex h-6 items-center gap-[2px]">
          {bars.map((height, index) => <span key={index} className="w-1 rounded-full bg-current/70" style={{ height: `${Math.max(3, Math.round(height * 24))}px` }} />)}
        </div>
      )}
      <audio src={url} controls className="max-w-full" />
    </div>
  );
}

/** A live poll: tap to vote, with each option's votes and a bar for its share. */
export function PollCard({ message, userId, mine = false, pending = false, onVote }) {
  const poll = pollOf(message);
  const { counts, voters, mine: chosen } = pollTally(poll, userId);
  return (
    <div data-poll-card={poll.question} className="w-60 max-w-full">
      <p className="m-0 flex items-center gap-1.5 text-[11px] font-semibold opacity-75"><ChartColumn size={13} aria-hidden />{poll.multiple ? 'Poll · Pick one or more' : 'Poll · Pick one'}</p>
      <p className="m-0 mt-1 break-words text-[15px] font-semibold leading-snug">{poll.question}</p>
      <div role="group" aria-label={`Poll: ${poll.question}`} className="mt-2.5 space-y-1.5">
        {poll.options.map((option) => {
          const count = counts[option.id] || 0;
          const share = voters ? Math.round((count / voters) * 100) : 0;
          const picked = chosen.has(option.id);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={picked}
              aria-label={`${option.label}: ${count} ${count === 1 ? 'vote' : 'votes'}`}
              data-poll-option={option.label}
              disabled={pending || !onVote}
              onClick={() => onVote?.(message, option.id)}
              className={`relative flex w-full items-center gap-2.5 overflow-hidden rounded-xl px-2.5 py-2 text-left text-sm transition active:scale-[0.98] disabled:cursor-default ${mine ? 'bg-white/[0.14]' : 'bg-white/[0.06]'}`}
            >
              <span aria-hidden data-poll-bar={share} className={`absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${mine ? 'bg-white/[0.22]' : 'bg-[#2563EB]/40'}`} style={{ width: `${share}%` }} />
              <span aria-hidden className={`relative flex h-[18px] w-[18px] shrink-0 items-center justify-center border-2 ${poll.multiple ? 'rounded-[5px]' : 'rounded-full'} ${picked ? (mine ? 'border-white bg-white text-sky-700' : 'border-[#3B82F6] bg-[#2563EB] text-white') : 'border-current opacity-60'}`}>
                {picked && <Check size={11} strokeWidth={3.4} />}
              </span>
              <span className="relative min-w-0 flex-1 break-words font-medium">{option.label}</span>
              <span className="relative shrink-0 text-xs font-bold tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>
      <p className="m-0 mt-2 text-[11px] opacity-75" data-poll-total={voters}>
        {voters === 0 ? 'No votes yet. Tap an option to vote.' : `${voters} ${voters === 1 ? 'person' : 'people'} voted${chosen.size ? ' · Tap again to change' : ''}`}
      </p>
    </div>
  );
}

/** A message's content in a bubble: text, photo, video, voice note, document, poll, location or trip. */
export function RichMessageContent({ message, mine = false, userId, votePending = false, onVote, onOpenMedia, onOpenTrip }) {
  const kind = richKind(message);
  const caption = message.body && !PLAIN_MEDIA_BODIES.has(message.body) ? message.body : '';
  if (kind === 'poll') return <PollCard message={message} userId={userId} mine={mine} pending={votePending} onVote={onVote} />;
  if (kind === 'location') return <LocationCard message={message} mine={mine} />;
  if (kind === 'trip') return <TripCard message={message} mine={mine} onOpenTrip={onOpenTrip} />;
  if (kind === 'file') {
    const file = fileOf(message);
    return (
      <>
        <FileCard message={message} mine={mine} />
        {caption && caption !== file.name && <p className="m-0 mt-1.5 whitespace-pre-wrap break-words">{caption}</p>}
      </>
    );
  }
  const url = safeWebUrl(message.media_url);
  if (kind === 'image' && url) {
    return (
      <>
        <button type="button" data-media-thumb="image" aria-label="Open photo" onClick={() => onOpenMedia?.({ url, type: 'image', caption })} className="-mx-1 -mt-0.5 block overflow-hidden rounded-2xl">
          <img src={url} alt="Shared photo" loading="lazy" decoding="async" draggable={false} className="max-h-64 w-full max-w-60 object-cover" />
        </button>
        {caption && <p className="m-0 mt-1.5 whitespace-pre-wrap break-words">{caption}</p>}
      </>
    );
  }
  if (kind === 'video' && url) {
    return (
      <>
        <div className="relative -mx-1 -mt-0.5 overflow-hidden rounded-2xl">
          <video src={url} controls playsInline preload="metadata" className="max-h-64 w-full max-w-60" />
          <button type="button" aria-label="Open video full screen" data-media-thumb="video" onClick={() => onOpenMedia?.({ url, type: 'video', caption })} className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white cp-hit"><Maximize2 size={15} /></button>
        </div>
        {caption && <p className="m-0 mt-1.5 whitespace-pre-wrap break-words">{caption}</p>}
      </>
    );
  }
  if (kind === 'audio' && url) return <VoiceNote message={message} />;
  return <p className="m-0 whitespace-pre-wrap break-words">{message.body}</p>;
}
