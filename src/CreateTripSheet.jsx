import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, MapPin, Route, ShieldCheck, Users, Wallet } from 'lucide-react';
import {
  COST_SPLIT_OPTIONS, GENDER_PREFERENCES, POPULAR_DESTINATIONS, POPULAR_ORIGINS, TRIP_COLUMNS,
  addDays, costSplitSupported, formatDateRange, formatINR, friendlyTripError, hostGenderAllows, isMissingCostSplit,
  markCostSplitMissing, todayIST, tripLengthDays
} from './tripUtils';
import { CostSplitIcon, CostSplitTags, Sheet } from './travelUi';
import { ui } from './travelTheme';

// defaults: Settings → Trips and Explore → New trip defaults ({ gender_preference, verified_only }).
const initialForm = (defaults = {}, hostGender = '') => {
  const start = addDays(todayIST(), 7);
  const preference = GENDER_PREFERENCES.includes(defaults.gender_preference) && hostGenderAllows(hostGender, defaults.gender_preference)
    ? defaults.gender_preference : 'Anyone';
  return {
    title: '',
    destination: '',
    origin_city: '',
    start_date: start,
    end_date: addDays(start, 3),
    budget_per_person: '',
    max_companions: '3',
    gender_preference: preference,
    // Off unless the host turns it on, so a new trip can be joined straight away.
    verified_only: defaults.verified_only === true,
    cost_split: [],
    description: ''
  };
};

export default function CreateTripSheet({ currentUser, supabase, travellerProfile, tripDefaults = null, onClose, onCreated, onOpenTracker }) {
  const [form, setForm] = useState(() => initialForm(tripDefaults || {}, travellerProfile?.gender || ''));
  const [showCostSplit] = useState(costSplitSupported);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const [createdTrip, setCreatedTrip] = useState(null);
  const today = todayIST();
  const hostGender = travellerProfile?.gender || '';

  const update = (key, value) => {
    setForm((previous) => {
      const next = { ...previous, [key]: value };
      if (key === 'start_date' && value && next.end_date < value) next.end_date = value;
      return next;
    });
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setServerError('');
  };

  const lengthLabel = useMemo(() => {
    if (!form.start_date || !form.end_date || form.end_date < form.start_date) return '';
    const days = tripLengthDays(form);
    return `${days} day${days === 1 ? '' : 's'}${days > 1 ? ` · ${days - 1} night${days === 2 ? '' : 's'}` : ''}`;
  }, [form]);

  const validate = () => {
    const next = {};
    const title = form.title.trim();
    const destination = form.destination.trim();
    const budget = Number(form.budget_per_person);
    const companions = Number(form.max_companions);
    if (destination.length < 2) next.destination = 'Where are you going?';
    if (title.length < 3) next.title = 'Give your trip a short title (3+ characters).';
    if (!form.start_date || form.start_date < today) next.start_date = 'Pick a start date from today onwards.';
    if (!form.end_date || form.end_date < form.start_date) next.end_date = 'End date must be on or after the start date.';
    else if (tripLengthDays(form) > 91) next.end_date = 'Trips can last up to 90 days.';
    if (!form.budget_per_person || !Number.isInteger(budget) || budget < 0 || budget > 10000000) next.budget_per_person = 'Enter a budget per person in whole rupees.';
    if (!Number.isInteger(companions) || companions < 1 || companions > 30) next.max_companions = 'Choose 1 to 30 companions.';
    if (!hostGenderAllows(hostGender, form.gender_preference)) next.gender_preference = `Only ${form.gender_preference === 'Girls Only' ? 'female' : 'male'} hosts can create ${form.gender_preference} trips.`;
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !currentUser?.id || !validate()) return;
    setBusy(true);
    setServerError('');
    const trip = {
      creator_id: currentUser.id,
      title: form.title.trim(),
      destination: form.destination.trim(),
      origin_city: form.origin_city.trim() || null,
      start_date: form.start_date,
      end_date: form.end_date,
      budget_per_person: Number(form.budget_per_person),
      max_companions: Number(form.max_companions),
      gender_preference: form.gender_preference,
      verified_only: form.verified_only,
      description: form.description.trim()
    };
    const insert = (withCostSplit) => supabase.from('trips')
      .insert(withCostSplit ? { ...trip, cost_split: form.cost_split } : trip)
      .select(withCostSplit ? `${TRIP_COLUMNS},cost_split` : TRIP_COLUMNS).single();
    let { data, error } = await insert(costSplitSupported());
    // The database doesn't have cost-split tags yet: post the trip without them.
    if (isMissingCostSplit(error)) {
      markCostSplitMissing();
      ({ data, error } = await insert(false));
    }
    setBusy(false);
    if (error) {
      setServerError(friendlyTripError(error, 'Could not create the trip. Please try again.'));
      return;
    }
    setCreatedTrip(data);
    onCreated?.(data);
  };

  if (createdTrip) {
    return (
      <Sheet title="Trip posted" onClose={onClose}>
        <div className="flex flex-col items-center py-4 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.05] text-emerald-400">
            <CheckCircle2 size={26} strokeWidth={1.75} />
          </span>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-cp-sub">Your trip ID</p>
          <p className="mt-1.5 rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/[0.08] px-4 py-2 font-mono text-2xl font-black tabular-nums tracking-wide text-cp-link-soft min-[380px]:text-3xl">{createdTrip.trip_code}</p>
          <p className="mt-3 text-sm font-semibold tracking-[-0.01em] text-cp-ink">{createdTrip.title}</p>
          <p className="mt-1 text-xs tabular-nums text-cp-sub">{createdTrip.destination} · {formatDateRange(createdTrip)} · {formatINR(createdTrip.budget_per_person)}/person</p>
          {createdTrip.cost_split?.length > 0 && <div className="mt-2 flex flex-wrap justify-center gap-1.5"><CostSplitTags trip={createdTrip} /></div>}
          <p className="mt-4 max-w-xs text-xs leading-relaxed text-cp-sub">
            Share the ID so friends can search for it. Join requests show up in your notifications and in Explore → Requests, and the trip chat opens when your first companion is accepted.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 pb-2">
          <button type="button" onClick={onClose} className={`${ui.secondary} h-11 text-sm`}>Done</button>
          <button type="button" onClick={() => { onOpenTracker?.(createdTrip.id); onClose(); }} className={`${ui.primary} h-11 text-sm`}><Route size={16} />Journey tracker</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Post a trip"
      onClose={onClose}
      busy={busy}
      footer={(
        <>
          {serverError && <p role="alert" className="mb-2 text-xs text-rose-300">{serverError}</p>}
          <button type="submit" form="cp-create-trip" disabled={busy} className={`${ui.primary} mb-1 h-12 w-full text-[15px]`}>
            {busy ? 'Posting…' : 'Post trip'}
          </button>
        </>
      )}
    >
      <form id="cp-create-trip" onSubmit={submit} noValidate className="space-y-4 pt-1">
        <datalist id="cp-destination-options">{POPULAR_DESTINATIONS.map((place) => <option key={place} value={place} />)}</datalist>
        <datalist id="cp-origin-options">{POPULAR_ORIGINS.map((place) => <option key={place} value={place} />)}</datalist>

        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            <span className="flex items-center gap-1"><MapPin size={12} />Destination</span>
            <input list="cp-destination-options" value={form.destination} maxLength={80} onChange={(event) => update('destination', event.target.value)} placeholder="Manali" className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.destination)} />
            {errors.destination && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.destination}</span>}
          </label>
          <label className={ui.label}>
            <span>Starting from (optional)</span>
            <input list="cp-origin-options" value={form.origin_city} maxLength={80} onChange={(event) => update('origin_city', event.target.value)} placeholder="Delhi/NCR" className={`${ui.input} mt-1`} />
          </label>
        </div>

        <label className={ui.label}>
          Trip title
          <input value={form.title} maxLength={80} onChange={(event) => update('title', event.target.value)} placeholder="e.g. Manali long weekend under ₹6,000" className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.title)} />
          {errors.title && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.title}</span>}
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            <span className="flex items-center gap-1"><CalendarDays size={12} />Start date</span>
            <input type="date" min={today} value={form.start_date} onChange={(event) => update('start_date', event.target.value)} className={`${ui.input} mt-1 [color-scheme:dark]`} aria-invalid={Boolean(errors.start_date)} />
            {errors.start_date && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.start_date}</span>}
          </label>
          <label className={ui.label}>
            End date
            <input type="date" min={form.start_date || today} value={form.end_date} onChange={(event) => update('end_date', event.target.value)} className={`${ui.input} mt-1 [color-scheme:dark]`} aria-invalid={Boolean(errors.end_date)} />
            {errors.end_date && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.end_date}</span>}
          </label>
        </div>
        {lengthLabel && <p className="-mt-2 text-xs text-cp-sub">{lengthLabel}</p>}

        <div className="grid grid-cols-2 gap-3">
          <label className={ui.label}>
            <span className="flex items-center gap-1"><Wallet size={12} />Budget per person (₹)</span>
            <input inputMode="numeric" value={form.budget_per_person} onChange={(event) => update('budget_per_person', event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="6000" className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.budget_per_person)} />
            {errors.budget_per_person && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.budget_per_person}</span>}
          </label>
          <label className={ui.label}>
            <span className="flex items-center gap-1"><Users size={12} />Companions needed</span>
            <input type="number" min={1} max={30} value={form.max_companions} onChange={(event) => update('max_companions', event.target.value)} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.max_companions)} />
            {errors.max_companions && <span className="mt-1 block text-[11px] font-normal text-rose-300">{errors.max_companions}</span>}
          </label>
        </div>

        {showCostSplit && (
          <fieldset>
            <legend className={ui.label}>Splitting costs (optional)</legend>
            <div className="mt-1 grid grid-cols-4 gap-2">
              {COST_SPLIT_OPTIONS.map((option) => {
                const selected = form.cost_split.includes(option.key);
                return (
                  <button
                    key={option.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => update('cost_split', selected
                      ? form.cost_split.filter((key) => key !== option.key)
                      : COST_SPLIT_OPTIONS.map((item) => item.key).filter((key) => key === option.key || form.cost_split.includes(key)))}
                    className={`flex h-10 items-center justify-center gap-1.5 rounded-xl border px-1 text-xs font-semibold transition duration-150 active:scale-95 ${selected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'}`}
                  >
                    <CostSplitIcon splitKey={option.key} size={14} />{option.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-cp-sub">What you'd like to share with companions. Shown on your trip card.</p>
          </fieldset>
        )}

        <fieldset>
          <legend className={ui.label}>Who can join</legend>
          <div className="mt-1 grid grid-cols-3 gap-2">
            {GENDER_PREFERENCES.map((preference) => {
              const allowed = hostGenderAllows(hostGender, preference);
              const selected = form.gender_preference === preference;
              return (
                <button
                  key={preference}
                  type="button"
                  aria-pressed={selected}
                  disabled={!allowed}
                  onClick={() => update('gender_preference', preference)}
                  className={`h-10 truncate rounded-xl border px-1 text-xs font-semibold transition duration-150 active:scale-95 disabled:opacity-35 disabled:active:scale-100 ${selected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'}`}
                >
                  {preference}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-cp-sub">
            {errors.gender_preference
              || (hostGender
                ? 'Girls Only trips are hosted by women and Boys Only trips by men.'
                : 'Add your gender in your profile to host Boys Only or Girls Only trips.')}
          </p>
        </fieldset>

        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/[0.08] bg-cp-input p-3 transition hover:border-white/[0.14]">
          <input type="checkbox" checked={form.verified_only} onChange={(event) => update('verified_only', event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2563EB]" />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck size={15} className="text-cp-link" />Verified members only</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-cp-sub">Only members with a verified badge can send a join request. Leave it off so anyone who fits the trip can ask to join straight away.</span>
          </span>
        </label>

        <label className={ui.label}>
          Plan &amp; vibe (optional)
          <textarea rows={3} maxLength={1000} value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="e.g. Leaving Delhi for Kasol Friday night, 2 seats open in the cab. Hostel stay, easy treks." className={`${ui.textarea} mt-1`} />
          <span className="mt-1 block text-right text-[10px] font-normal text-cp-faint">{form.description.length}/1000</span>
        </label>
        <p className="text-[11px] leading-relaxed text-cp-faint">
          Your trip is shown with your profile. Live location is never shared; only you update the journey stages.
        </p>
      </form>
    </Sheet>
  );
}
