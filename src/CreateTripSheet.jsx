import React, { useEffect, useMemo, useState } from 'react';
import { CaspianDateRange } from './components/CaspianDatePicker';
import { CalendarDays, CheckCircle2, ImagePlus, Lock, Minus, PenLine, Plus, Route, ShieldCheck, Sparkles, Users, Wallet, X } from 'lucide-react';
import {
  COST_SPLIT_OPTIONS, GENDER_PREFERENCES, addDays, coverSupported, formatDateRange, friendlyTripError, hostGenderAllows,
  isMissingCover, isMissingParty, isNamedTitle, markCoverMissing, markPartyMissing, partySupported, perPersonLabel, placeNameOf, todayIST, tripColumnsWithExtras, tripLengthDays, tripTitleOf
} from './tripUtils';
import { hostCoverPath, isHostCover, tripCoverFor } from './trips/tripCovers';
import { compressImageFile } from './mediaUploadUtils';
import { useMonetization } from './monetization/AdSlotConfig';
import { TripCostBreakdown } from './trips/TripBookingSheet';
import { CostSplitIcon, CostSplitTags, Sheet } from './travelUi';
import { ui } from './travelTheme';
import RouteBuilder from './RouteBuilder';
import { HostPartyFields } from './trips/HostParty';
import { partyErrors, saveParty, newCoTraveller, savedCoTraveller } from './trips/partyDetails';
import { clearTripDraft, readDraftCover, readTripDraft, writeDraftCover, writeTripDraft, readDraftDocs, writeDraftDoc } from './trips/tripDraft';
import { ageOn } from './idVerification';
import { STOP_COLUMNS, mainDestinationOf, newStop, normalizeStops, stopsPayload } from './tripRoute';
import { placeByName } from './placeSearch';
import { ESTIMATE_FIELDS, equalShare, equalShareRupees, formatMoney } from './tripMoney';
import { useBackLayer } from './backStack';

// What one person's share of a trip can sensibly be.
const MIN_BUDGET = 100;
const MAX_BUDGET = 500000;
const BUDGET_RANGE = 'Keep the cost per person between ₹100 and ₹5,00,000.';
const inBudget = (value) => value >= MIN_BUDGET && value <= MAX_BUDGET;
// A draft holding an impossible amount loses that amount, not the rest.
const saneDraft = (form) => {
  const next = { ...form };
  const people = 1 + (Number(next.max_companions) || 0) + (next.co_travellers?.length || 0);
  const total = ESTIMATE_FIELDS.reduce((sum, field) => sum + (Number(next[field.key]) || 0), 0);
  if (total && !inBudget(equalShareRupees(total, people))) ESTIMATE_FIELDS.forEach((field) => { next[field.key] = ''; });
  if (next.budget_per_person !== '' && !inBudget(Number(next.budget_per_person))) next.budget_per_person = '';
  return next;
};
const MEDIA_BUCKET = 'social-media';
const digits = (value, max = 8) => String(value || '').replace(/\D/g, '').slice(0, max);
const fieldError = (text) => text && <span className="mt-1 block text-[11px] font-normal text-cp-danger">{text}</span>;

// defaults: Settings → Trips and Explore → New trip defaults ({ gender_preference }).
const initialForm = (defaults = {}, hostGender = '', trip = null) => {
  if (trip) {
    return {
      title: trip.title || '',
      start_date: trip.start_date,
      end_date: trip.end_date,
      max_companions: String(trip.max_companions || 1),
      budget_per_person: String(trip.budget_per_person ?? ''),
      ...Object.fromEntries(ESTIMATE_FIELDS.map((field) => [field.key, Number(trip[field.key]) > 0 ? String(trip[field.key]) : ''])),
      cost_split: trip.cost_split || [],
      gender_preference: trip.gender_preference || 'Anyone',
      trusted_only: Boolean(trip.trusted_only),
      description: trip.description || ''
    };
  }
  const start = addDays(todayIST(), 7);
  const preference = GENDER_PREFERENCES.includes(defaults.gender_preference) && hostGenderAllows(hostGender, defaults.gender_preference)
    ? defaults.gender_preference : 'Anyone';
  return {
    title: '',
    start_date: start,
    end_date: addDays(start, 3),
    max_companions: '3',
    budget_per_person: '',
    ...Object.fromEntries(ESTIMATE_FIELDS.map((field) => [field.key, ''])),
    cost_split: [],
    gender_preference: preference,
    trusted_only: defaults.trusted_only === true,
    description: ''
  };
};

// The route of a trip posted before routes existed: its start and destination.
const stopsFromTrip = (trip) => [trip.origin_city, trip.destination].filter(Boolean).map((name, index) => {
  const place = placeByName(name) || { place_name: name, country: '', lat: null, lng: null };
  return newStop(place, index ? 'road' : null);
});

function Section({ number, icon: Icon, title, hint, children, id }) {
  return (
    <section aria-labelledby={id} className="border-t border-white/[0.07] pt-4 first:border-t-0 first:pt-1">
      <header className="mb-3 flex items-start gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-[12px] font-extrabold tabular-nums text-cp-link">{number}</span>
        <div className="min-w-0">
          <h3 id={id} className="flex items-center gap-1.5 text-[14px] font-bold text-cp-ink"><Icon size={14} className="text-cp-link" />{title}</h3>
          {hint && <p className="mt-0.5 text-[11px] leading-snug text-cp-sub">{hint}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

/**
 * Post a trip, or edit one (editTrip: the trip row; only while it is Planning).
 * onCreated(trip) after posting; onSaved(trip, stops) after an edit.
 */
export default function CreateTripSheet({
  currentUser, supabase, travellerProfile, tripDefaults = null, editTrip = null,
  onClose, onCreated, onSaved, onOpenTracker, onNeedVerification
}) {
  const editing = Boolean(editTrip);
  const hostGender = travellerProfile?.gender || '';
  // A draft from before the ID check comes back; dates that have passed are chosen again.
  const [draft] = useState(() => (editing ? null : readTripDraft(currentUser?.id)));
  const [form, setForm] = useState(() => {
    const fresh = initialForm(tripDefaults || {}, hostGender, editTrip);
    if (!draft) return fresh;
    const restored = saneDraft({ ...fresh, ...draft.form });
    return restored.start_date && restored.start_date < todayIST() ? { ...restored, start_date: fresh.start_date, end_date: fresh.end_date } : restored;
  });
  const [stops, setStops] = useState(() => draft?.stops || []);
  const [keepDraft, setKeepDraft] = useState(Boolean(draft));
  const [draftNote, setDraftNote] = useState(draft ? 'Resume draft' : '');
  const [stopsState, setStopsState] = useState(editing ? 'loading' : 'ready');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  // Android back (and Escape) closes this sheet unless it is saving.
  useBackLayer(true, () => { if (!busy) onClose?.(); });
  const [serverError, setServerError] = useState('');
  const [createdTrip, setCreatedTrip] = useState(null);
  // The cover: the host's own photo (a saved link, or a new file to upload on Post), else the place photo.
  const [cover, setCover] = useState(() => ({ url: isHostCover(editTrip?.cover_url) ? editTrip.cover_url : '', file: null, preview: '' }));
  const [coverNote, setCoverNote] = useState('');
  useEffect(() => () => { if (cover.preview) URL.revokeObjectURL(cover.preview); }, [cover.preview]);
  useEffect(() => {
    if (!draft) return undefined;
    let active = true;
    void readDraftCover(currentUser.id).then((file) => {
      if (active && file) setCover((now) => (now.file ? now : { url: '', file, preview: URL.createObjectURL(file) }));
    });
    return () => { active = false; };
  }, [currentUser?.id, draft]);
  // Once there is a draft, it follows every change.
  useEffect(() => { if (keepDraft) writeTripDraft(currentUser.id, form, stops); }, [currentUser?.id, form, keepDraft, stops]);
  useEffect(() => { if (keepDraft && cover.file) void writeDraftCover(currentUser.id, cover.file); }, [cover.file, currentUser?.id, keepDraft]);
  const startFresh = () => {
    clearTripDraft(currentUser.id);
    setKeepDraft(false);
    setDraftNote('');
    setForm(initialForm(tripDefaults || {}, hostGender, null));
    setStops([]);
    setDocs({});
    setStep(1);
    setErrors({});
    setCover({ url: '', file: null, preview: '' });
  };
  const pickCover = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || '')) {
      setCoverNote('Pick a JPG, PNG or WebP photo.');
      return;
    }
    setCoverNote('');
    setCover({ url: '', file, preview: URL.createObjectURL(file) });
  };
  const clearCover = () => { setCoverNote(''); setCover({ url: '', file: null, preview: '' }); };
  const [step, setStep] = useState(1);
  // Covered document photos, by co-traveller id. Uploaded only when the trip is published or saved.
  const [docs, setDocs] = useState({});
  useEffect(() => {
    if (!draft) return undefined;
    let active = true;
    void readDraftDocs(currentUser.id, draft.form.co_travellers).then((found) => { if (active) setDocs((now) => ({ ...found, ...now })); });
    return () => { active = false; };
  }, [currentUser?.id, draft]);
  const addDoc = (id, blob) => {
    setDocs((now) => ({ ...now, [id]: blob }));
    if (keepDraft) void writeDraftDoc(currentUser.id, id, blob);
    setErrors((previous) => ({ ...previous, [`co_${id}`]: undefined }));
  };
  useEffect(() => { document.querySelector('[data-trip-form]')?.scrollIntoView({ block: 'start' }); }, [step]);
  // Your details and co-travellers: offered once the database can keep them.
  const [partyOn, setPartyOn] = useState(false);
  useEffect(() => {
    let active = true;
    void supabase.from('trips').select('party_size').limit(1).then(({ error }) => {
      if (error && isMissingParty(error)) markPartyMissing();
      else if (!error && active) setPartyOn(partySupported());
    });
    return () => { active = false; };
  }, [supabase]);
  // The name starts from the profile (never the sign-in email), or from the trip being edited.
  useEffect(() => {
    let active = true;
    void Promise.all([
      supabase.from('profiles').select('full_name,city').eq('id', currentUser?.id).maybeSingle(),
      editing ? supabase.rpc('caspian_trip_party', { p_trip_id: editTrip.id }) : Promise.resolve({ data: null }),
      editing ? supabase.rpc('caspian_my_trip_travellers', { p_trip_id: editTrip.id }) : Promise.resolve({ data: null })
    ]).then(([profile, party, records]) => {
      if (!active) return;
      setForm((now) => ({
        ...now,
        host_name: now.host_name || party.data?.host_name || profile.data?.full_name || '',
        host_phone: now.host_phone || party.data?.phone || '',
        host_dob: now.host_dob || records.data?.host_dob || '',
        home_city: now.home_city || records.data?.home_city || profile.data?.city || '',
        party_consent: now.party_consent || Boolean(records.data?.travellers?.length),
        // People added before ages were asked for show up again, to be completed.
        co_travellers: now.co_travellers?.length ? now.co_travellers
          : records.data?.travellers?.length ? records.data.travellers.map(savedCoTraveller)
            : (party.data?.co_travellers || []).map((person) => ({ ...newCoTraveller('adult'), ...person }))
      }));
    });
    return () => { active = false; };
  }, [currentUser?.id, editTrip?.id, editing, supabase]);
  const today = todayIST();
  const locked = editing && editTrip.status !== 'Planning';
  const joined = editing ? Number(editTrip.companions_count) || 0 : 0;

  // Editing: the saved route (or the start and destination of an older trip).
  useEffect(() => {
    if (!editing) return undefined;
    let active = true;
    void supabase.from('trip_stops').select(STOP_COLUMNS).eq('trip_id', editTrip.id).order('stop_order', { ascending: true }).then(({ data, error }) => {
      if (!active) return;
      if (error) console.error('Trip stops load error:', error.message);
      setStops(data?.length ? normalizeStops(data) : stopsFromTrip(editTrip));
      setStopsState('ready');
    });
    return () => { active = false; };
  }, [editTrip, editing, supabase]);

  const update = (key, value) => {
    setForm((previous) => {
      const next = { ...previous, [key]: value };
      if (key === 'start_date' && value && next.end_date < value) next.end_date = value;
      return next;
    });
    setErrors((previous) => ({ ...previous, [key]: undefined }));
    setServerError('');
  };
  const updateStops = (next) => {
    setStops(next);
    setErrors((previous) => ({ ...previous, stops: undefined }));
    setServerError('');
  };

  const destination = mainDestinationOf(stops).slice(0, 80);
  const origin = stops.length > 1 ? String(stops[0].place_name || '').trim().slice(0, 80) : '';
  const companions = Math.max(0, Number(form.max_companions) || 0);
  const partySize = 1 + (partyOn ? form.co_travellers?.length || 0 : 0);
  const people = partySize + companions;
  const estimate = ESTIMATE_FIELDS.reduce((sum, field) => sum + (Number(form[field.key]) || 0), 0);
  const perPerson = equalShare(estimate, people);
  const budget = estimate > 0 ? equalShareRupees(estimate, people) : Number(form.budget_per_person);
  // Shown only when the team switches the trip service fee on.
  const monetization = useMonetization();
  const costSplit = estimate > 0
    ? ESTIMATE_FIELDS.filter((field) => Number(form[field.key]) > 0).map((field) => field.category)
    : form.cost_split;

  const lengthLabel = useMemo(() => {
    if (!form.start_date || !form.end_date || form.end_date < form.start_date) return '';
    const days = tripLengthDays(form);
    return `${days} day${days === 1 ? '' : 's'}${days > 1 ? ` · ${days - 1} night${days === 2 ? '' : 's'}` : ''}`;
  }, [form]);
  // Short names read better in a title: "Delhi to Sahson, 3 days", not every district and state.
  const originName = placeNameOf(origin);
  const destinationName = placeNameOf(destination);
  const titleIdea = destination
    ? `${originName && originName.toLowerCase() !== destinationName.toLowerCase() ? `${originName} to ` : ''}${destinationName}${lengthLabel ? `, ${lengthLabel.split(' · ')[0]}` : ''}`.slice(0, 80)
    : '';
  const coverSrc = cover.preview || cover.url || (destination ? tripCoverFor(destination, origin) : '');

  // Which step each problem belongs to.
  const stepOf = (key) => (/^(host_|home_city|co_|party_)/.test(key) ? 1 : ['stops', 'start_date', 'end_date', 'max_companions'].includes(key) ? 2 : 3);
  const validate = (upTo = 3) => {
    const next = {};
    const named = stops.filter((stop) => String(stop.place_name || '').trim().length >= 2);
    if (!stops.length) next.stops = 'Add where the trip starts and where it goes.';
    else if (named.length !== stops.length) next.stops = 'Give every stop a name (2 or more characters).';
    else if (destination.length < 2) next.stops = 'Add the place you are going to.';
    else {
      const dated = [];
      stops.forEach((stop) => {
        if (stop.arrival_date) dated.push(stop.arrival_date);
        if (stop.departure_date) dated.push(stop.departure_date);
      });
      if (dated.some((date) => date < form.start_date || date > form.end_date)) next.stops = 'Stop dates need to be within the trip dates.';
      else if (dated.some((date, index) => index && date < dated[index - 1])) next.stops = 'Stop dates need to follow the order of the route.';
    }
    const title = form.title.trim();
    if (title.length < 3) next.title = 'Give your trip a short title (3+ characters).';
    else if (!isNamedTitle(title, editTrip?.trip_code)) next.title = 'Use words for the title, like Shimla getaway. The price goes in the budget above.';
    if (!form.start_date || (form.start_date < today && (!editing || form.start_date !== editTrip.start_date))) next.start_date = 'Pick a start date from today onwards.';
    if (!form.end_date || form.end_date < form.start_date) next.end_date = 'End date must be on or after the start date.';
    else if (tripLengthDays(form) > 91) next.end_date = 'Trips can last up to 90 days.';
    if (!Number.isInteger(companions) || companions < 1 || companions > 30) next.max_companions = 'Choose 1 to 30 companions.';
    else if (companions < joined) next.max_companions = `${joined} companion${joined === 1 ? ' has' : 's have'} already joined.`;
    if (estimate > 0 && !inBudget(budget)) next.estimate = BUDGET_RANGE;
    if (estimate === 0 && form.budget_per_person === '') next.budget_per_person = 'Add a cost estimate above, or a budget per person in whole rupees.';
    else if (estimate === 0 && !inBudget(budget)) next.budget_per_person = BUDGET_RANGE;
    if (partyOn) Object.assign(next, partyErrors(form, form.gender_preference, docs, Boolean(travellerProfile?.is_verified)));
    if (!hostGenderAllows(hostGender, form.gender_preference)) next.gender_preference = `Only ${form.gender_preference === 'Girls Only' ? 'female' : 'male'} hosts can create ${form.gender_preference} trips.`;
    Object.keys(next).forEach((key) => { if (stepOf(key) > upTo) delete next[key]; });
    setErrors(next);
    const keys = Object.keys(next);
    if (keys.length) {
      setStep(Math.min(...keys.map(stepOf)));
      window.setTimeout(() => document.querySelector('[data-trip-form] [data-invalid="true"], [data-trip-form] [aria-invalid="true"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
    }
    return keys.length === 0;
  };
  const goNext = () => { if (validate(step)) setStep(step + 1); };

  const tripFields = () => ({
    title: form.title.trim(),
    destination,
    origin_city: origin || null,
    start_date: form.start_date,
    end_date: form.end_date,
    budget_per_person: budget,
    max_companions: companions,
    gender_preference: form.gender_preference,
    trusted_only: form.trusted_only,
    ...Object.fromEntries(ESTIMATE_FIELDS.map((field) => [field.key, Number(form[field.key]) || 0])),
    cost_split: costSplit,
    description: form.description.trim()
  });

  const saveStops = async (tripId) => {
    const { error } = await supabase.rpc('caspian_set_trip_stops', { p_trip_id: tripId, p_stops: stopsPayload(stops) });
    if (error) console.error('Trip stops save error:', error.message);
    return error;
  };

  // A new cover photo goes up first (compressed, into <your id>/trip-covers/). If it can't, the trip
  // still saves with the place photo and says so.
  const uploadCover = async () => {
    if (!cover.file || !coverSupported()) return { url: cover.url || null, path: '' };
    try {
      const file = await compressImageFile(cover.file);
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp';
      const path = `${currentUser.id}/trip-covers/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType: file.type || 'image/webp', upsert: false });
      if (error) throw error;
      return { url: supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl, path };
    } catch (error) {
      console.error('Trip cover upload error:', error?.message || error);
      setCoverNote('Your photo could not be uploaded, so the trip uses the place photo for now. You can add it again from Edit trip.');
      return { url: editing && isHostCover(editTrip?.cover_url) ? editTrip.cover_url : null, path: '' };
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    // Enter on an earlier step moves on rather than publishing.
    if (step < 3) { goNext(); return; }
    if (busy || locked || !currentUser?.id || !validate()) return;
    if (!editing && !travellerProfile?.is_verified) {
      const saved = writeTripDraft(currentUser.id, form, stops);
      if (cover.file) void writeDraftCover(currentUser.id, cover.file);
      Object.entries(docs).forEach(([id, blob]) => void writeDraftDoc(currentUser.id, id, blob));
      setKeepDraft(saved);
      setDraftNote(saved
        ? 'Draft saved on this device. Verify your ID, then publish.'
        : 'Verify your ID to publish. Keep this open: the draft could not be saved.');
      onNeedVerification?.();
      return;
    }
    setBusy(true);
    setServerError('');
    setCoverNote('');
    const uploaded = await uploadCover();
    const save = (withCover) => {
      const fields = withCover ? { ...tripFields(), cover_url: uploaded.url } : tripFields();
      const columns = tripColumnsWithExtras();
      return editing
        ? supabase.from('trips').update(fields).eq('id', editTrip.id).select(columns).single()
        : supabase.from('trips').insert({ ...fields, creator_id: currentUser.id, verified_only: true }).select(columns).single();
    };
    let { data, error } = await save(coverSupported());
    if (error && isMissingCover(error)) {
      // The database doesn't have trip covers yet: save without one.
      markCoverMissing();
      if (uploaded.path) void supabase.storage.from(MEDIA_BUCKET).remove([uploaded.path]);
      ({ data, error } = await save(false));
    }
    if (error) {
      if (uploaded.path) void supabase.storage.from(MEDIA_BUCKET).remove([uploaded.path]);
      setBusy(false);
      setServerError(friendlyTripError(error, editing ? 'Could not save your changes. Try again.' : 'Could not create the trip. Try again.'));
      return;
    }
    // A photo the host replaced or removed is deleted from storage.
    const oldPath = editing ? hostCoverPath(editTrip?.cover_url) : '';
    if (oldPath && oldPath !== hostCoverPath(data.cover_url || '')) void supabase.storage.from(MEDIA_BUCKET).remove([oldPath]);
    const stopsError = await saveStops(data.id);
    const { error: partyError } = partyOn ? await saveParty(supabase, currentUser.id, data.id, form, docs) : { error: null };
    if (partyError) console.error('Trip party save error:', partyError.message);
    else if (partyOn) data = { ...data, party_size: partySize };
    setBusy(false);
    if (editing) {
      if (partyError) {
        setServerError(friendlyTripError(partyError, 'The trip was saved, but your details could not be. Try again.'));
        onSaved?.(data, null);
        return;
      }
      if (stopsError) {
        setServerError(friendlyTripError(stopsError, 'The trip was saved, but the route could not be. Try again.'));
        onSaved?.(data, null);
        return;
      }
      onSaved?.(data, stopsPayload(stops).map((stop, index) => ({ ...stop, stop_order: index, trip_id: data.id })));
      onClose();
      return;
    }
    setKeepDraft(false);
    clearTripDraft(currentUser.id);
    setCreatedTrip({ ...data, routeSaved: !stopsError, partySaved: !partyError });
    onCreated?.(data);
  };

  if (createdTrip) {
    return (
      <Sheet title="Trip published" onClose={onClose}>
        <div className="flex flex-col items-center py-4 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.05] text-cp-good">
            <CheckCircle2 size={26} strokeWidth={1.75} />
          </span>
          <p className="mt-4 max-w-full break-words text-xl font-bold leading-tight tracking-[-0.02em] text-cp-ink">{tripTitleOf(createdTrip)}</p>
          <p className="mt-1 text-xs tabular-nums text-cp-sub">{createdTrip.destination} · {formatDateRange(createdTrip)} · {perPersonLabel(createdTrip.budget_per_person)}</p>
          {coverNote && <p className="mt-2 max-w-xs text-xs text-cp-sub" data-cover-note="">{coverNote}</p>}
          {createdTrip.cost_split?.length > 0 && <div className="mt-2 flex flex-wrap justify-center gap-1.5"><CostSplitTags trip={createdTrip} /></div>}
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#2563EB]/30 bg-[#2563EB]/[0.08] px-3 py-1 text-xs text-cp-sub" data-created-trip-id="">
            Trip ID <span className="font-mono font-semibold tracking-wide text-cp-link-soft">{createdTrip.trip_code}</span>
          </p>
          {!createdTrip.partySaved && <p className="mt-3 text-xs text-cp-danger">Your details could not be saved. Open the trip and tap Edit trip to add them again.</p>}
          {!createdTrip.routeSaved && <p className="mt-3 text-xs text-cp-danger">The route could not be saved. Open the trip and tap Edit trip to add it again.</p>}
          <p className="mt-4 max-w-xs text-xs leading-relaxed text-cp-sub">
            Share the ID so friends can search for it. Join requests show up in your notifications and in Trips → Requests, and the trip chat opens when your first companion is accepted.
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
      wide
      title={editing ? 'Edit trip' : 'Plan a trip'}
      onClose={onClose}
      busy={busy}
      footer={(
        <>
          {serverError && <p role="alert" className="mb-2 text-xs text-cp-danger">{serverError}</p>}
          {!locked && step > 1 && (estimate > 0 || destination) && (
            <p className="mb-2 flex items-center justify-between gap-2 text-[11px] tabular-nums text-cp-sub">
              <span className="truncate">{destination ? `${originName ? `${originName} → ` : ''}${destinationName}` : 'Add your route'}{lengthLabel ? ` · ${lengthLabel.split(' · ')[0]}` : ''}</span>
              <span className="shrink-0 font-semibold text-cp-ink">{!inBudget(budget) ? '' : estimate > 0 ? `${formatMoney(perPerson)} / person` : perPersonLabel(budget)}</span>
            </p>
          )}
          <div className="mb-1 flex gap-2">
            {step > 1 && <button key="back" type="button" onClick={() => setStep(step - 1)} disabled={busy} className={`${ui.secondary} h-12 px-5 text-[15px]`} data-trip-back="">Back</button>}
            {step < 3
              ? <button key="next" type="button" onClick={goNext} disabled={busy} className={`${ui.primary} h-12 flex-1 text-[15px]`} data-trip-next="">{step === 1 ? 'Next: route and map' : 'Next: budget'}</button>
              : (
                <button key="submit" type="submit" form="cp-create-trip" disabled={busy || locked || stopsState === 'loading'} className={`${ui.primary} h-12 flex-1 text-[15px]`} data-trip-submit>
                  {busy ? (editing ? 'Saving…' : 'Publishing…') : editing ? 'Save changes' : 'Publish trip'}
                </button>
              )}
          </div>
        </>
      )}
    >
      <form id="cp-create-trip" data-trip-form="" onSubmit={submit} noValidate className="space-y-3 pt-1">
        <ol className="grid grid-cols-3 gap-1.5" aria-label="Steps">
          {["Who's travelling", 'Route and map', 'Budget and publish'].map((label, index) => (
            <li key={label} className="min-w-0">
              <button type="button" onClick={() => { if (index + 1 < step) setStep(index + 1); else if (index + 1 > step && validate(index)) setStep(index + 1); }} aria-current={step === index + 1 ? 'step' : undefined} className={`block w-full border-t-[3px] pt-1.5 text-left text-[11px] font-semibold leading-tight ${step === index + 1 ? 'border-[#2563EB] text-cp-ink' : step > index + 1 ? 'border-[#2563EB]/50 text-cp-sub' : 'border-cp-line text-cp-faint'}`} data-trip-step={index + 1}>
                {label}
              </button>
            </li>
          ))}
        </ol>
        {draftNote && (
          <p role="status" data-trip-draft="" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.05] px-3 py-2.5 text-xs text-cp-ink">
            <span className="min-w-0">{draftNote}</span>
            <button type="button" onClick={startFresh} className="shrink-0 font-semibold text-cp-link cp-hit">Start fresh</button>
          </p>
        )}
        {!editing && !travellerProfile?.is_verified && !draftNote && (
          <p data-trip-verify-note="" className="m-0 text-xs text-cp-sub">Fill in your trip first. You verify your ID when you publish.</p>
        )}
        {locked && (
          <p className="flex items-start gap-2 py-1 text-xs text-cp-sub">
            <Lock size={14} className="mt-px shrink-0" />Trip details are locked once companions are locked.
          </p>
        )}
        <fieldset disabled={locked || busy} className="min-w-0 space-y-4">
          {step === 1 && (partyOn
            ? <HostPartyFields form={form} errors={errors} update={update} docs={docs} onDoc={addDoc} verified={Boolean(travellerProfile?.is_verified)} />
            : <p className="text-[13px] text-cp-sub">You are the lead traveller. Continue to plan the route.</p>)}

          {step === 2 && (<>
          <Section number={1} id="trip-route" icon={Route} title="Route and stops" hint="Your start, each stop and how you travel.">
            <div data-invalid={Boolean(errors.stops)}>
              {stopsState === 'loading'
                ? <div role="status" aria-label="Loading the route" className="space-y-2.5"><span className="cp-skeleton block h-11 rounded-xl" /><span className="cp-skeleton block h-11 rounded-xl" /></div>
                : <RouteBuilder stops={stops} onChange={updateStops} startDate={form.start_date} endDate={form.end_date} error={errors.stops} disabled={locked || busy} />}
            </div>
            {(destination || cover.preview || cover.url) && (
              <div className="mt-3" data-cover-preview={cover.preview || cover.url ? 'host' : 'place'}>
                <div className="flex min-w-0 items-center gap-3">
                  {coverSrc
                    ? <img src={coverSrc} alt="" decoding="async" className="h-16 w-24 shrink-0 rounded-xl object-cover" />
                    : <span aria-hidden className="h-16 w-24 shrink-0 rounded-xl bg-cp-raised" />}
                  <p className="m-0 min-w-0 flex-1 text-[13px] leading-snug text-cp-sub">
                    <span className="block truncate font-semibold text-cp-ink">{destination || 'Your trip'}</span>
                    <span className="block">{cover.preview || cover.url ? 'Your cover photo' : 'Cover photo · Upload your own'}</span>
                  </p>
                </div>
                {coverSupported() && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="relative inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border border-cp-line px-4 text-[13px] font-semibold text-cp-ink transition active:scale-[0.98]" data-cover-pick="">
                      <ImagePlus size={15} aria-hidden />{cover.preview || cover.url ? 'Change photo' : 'Add your own photo'}
                      <input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={pickCover} className="sr-only" />
                    </label>
                    {(cover.preview || cover.url) && (
                      <button type="button" onClick={clearCover} className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-cp-sub transition active:scale-[0.98]" data-cover-clear="">
                        <X size={15} aria-hidden />Use the place photo
                      </button>
                    )}
                  </div>
                )}
                {coverNote && <p className="mt-1.5 text-[12px] text-cp-sub" role="status" data-cover-note="">{coverNote}</p>}
              </div>
            )}
          </Section>

          <Section number={2} id="trip-dates" icon={CalendarDays} title="Dates and group size">
            <CaspianDateRange
              from={form.start_date}
              to={form.end_date}
              min={editing ? undefined : today}
              onChange={({ from, to }) => {
                if (from !== form.start_date) update('start_date', from);
                if (to !== form.end_date) update('end_date', to);
              }}
              className={`${ui.input} mt-1`}
              wrapperClassName="grid grid-cols-2 items-start gap-3"
              fields={[
                { label: 'Start date', caption: <span className={ui.label}>Start date</span>, placeholder: 'Choose date', error: fieldError(errors.start_date) },
                { label: 'End date', caption: <span className={ui.label}>End date</span>, placeholder: 'Choose date', error: fieldError(errors.end_date) }
              ]}
            />
            {lengthLabel && <p className="mt-1.5 text-xs text-cp-sub">{lengthLabel}</p>}
            <div className="mt-3" data-invalid={Boolean(errors.max_companions)}>
              <p className={ui.label}><span className="flex items-center gap-1"><Users size={12} />Companions you are looking for</span></p>
              <div className="mt-1 flex items-center gap-2">
                <button type="button" aria-label="Fewer companions" onClick={() => update('max_companions', String(Math.max(1, companions - 1)))} className={`${ui.secondary} h-11 w-11 shrink-0`}><Minus size={16} /></button>
                <input type="number" min={Math.max(1, joined)} max={30} value={form.max_companions} onChange={(event) => update('max_companions', digits(event.target.value, 2))} aria-label="Companions you are looking for" className={`${ui.input} text-center text-base font-bold tabular-nums`} aria-invalid={Boolean(errors.max_companions)} />
                <button type="button" aria-label="More companions" onClick={() => update('max_companions', String(Math.min(30, companions + 1)))} className={`${ui.secondary} h-11 w-11 shrink-0`}><Plus size={16} /></button>
              </div>
              <p className="mt-1 text-[11px] text-cp-sub">{errors.max_companions ? <span className="text-cp-danger">{errors.max_companions}</span> : `A group of ${people}: you${partySize > 1 ? `, ${partySize - 1} with you` : ''} and ${companions} companion${companions === 1 ? '' : 's'}.`}</p>
            </div>
          </Section>
          </>)}

          {step === 3 && (<>
          {partyOn && (
            <div className="rounded-xl border border-white/[0.08] p-3 text-[12.5px]" data-trip-summary="">
              <p className="font-semibold text-cp-ink">{partySize === 1 ? 'Just you' : `${partySize} of you`}{companions ? `, ${companions} open seat${companions === 1 ? '' : 's'}` : ''}</p>
              <p className="mt-0.5 text-cp-sub">{[form.host_name, ...(form.co_travellers || []).map((person) => `${person.name} (${ageOn(person.dob)})`)].filter(Boolean).join(', ')}</p>
              <p className="mt-0.5 text-cp-sub">{stops.map((stop) => placeNameOf(stop.place_name)).join(' → ')}{lengthLabel ? ` · ${lengthLabel.split(' · ')[0]}` : ''}</p>
              {inBudget(budget) && <p className="mt-0.5 font-semibold text-cp-link">{estimate > 0 ? `${formatMoney(perPerson)} / person` : perPersonLabel(budget)}</p>}
            </div>
          )}
          <Section number={1} id="trip-costs" icon={Wallet} title="Cost estimate" hint="The group total for each. We work out the equal share.">
            <div className="space-y-2">
              {ESTIMATE_FIELDS.map((field) => (
                <label key={field.key} className="flex items-center gap-2.5" data-invalid={Boolean(errors[field.key])}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-cp-link"><CostSplitIcon splitKey={field.category} size={15} /></span>
                  <span className="min-w-0 flex-1 text-[13px] font-semibold text-cp-ink">{field.label}</span>
                  <span className="relative w-32 shrink-0">
                    <span aria-hidden className="pointer-events-none absolute left-3 top-[11px] text-sm text-cp-faint">₹</span>
                    <input inputMode="numeric" value={form[field.key]} onChange={(event) => update(field.key, digits(event.target.value))} placeholder="0" aria-label={`${field.label}, total for the group in rupees`} className={`${ui.input} pl-7 text-right tabular-nums`} data-estimate={field.category} aria-invalid={Boolean(errors[field.key])} />
                  </span>
                </label>
              ))}
            </div>
            {errors.estimate && <p role="alert" data-invalid="true" className="mt-2 text-xs text-cp-danger">{errors.estimate}</p>}
            {estimate > 0 ? (
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/[0.08] p-2.5 text-center" data-estimate-summary>
                <div><p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">Total</p><p className="text-[14px] font-extrabold tabular-nums text-cp-ink">{formatMoney(estimate)}</p></div>
                <div><p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">People</p><p className="text-[14px] font-extrabold tabular-nums text-cp-ink">{people}</p></div>
                <div><p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">Per person</p><p className="text-[14px] font-extrabold tabular-nums text-cp-link" data-estimate-per-person>{formatMoney(perPerson)}</p></div>
              </div>
            ) : (
              <div className="mt-3" data-invalid={Boolean(errors.budget_per_person)}>
                <label className={ui.label}>
                  Or just a budget per person (₹)
                  <input inputMode="numeric" value={form.budget_per_person} onChange={(event) => update('budget_per_person', digits(event.target.value, 6))} placeholder="6000" className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.budget_per_person)} />
                  {fieldError(errors.budget_per_person)}
                </label>
                <p className="mt-2 text-[11px] text-cp-sub">What you will split with companions:</p>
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
                        className={`flex h-9 items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold transition active:scale-95 ${selected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'} cp-hit`}
                      >
                        <CostSplitIcon splitKey={option.key} size={13} />{option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <TripCostBreakdown share={estimate > 0 ? perPerson : budget} settings={monetization} className="mt-3" />
          </Section>

          <Section number={2} id="trip-safety" icon={ShieldCheck} title="Safety and who can join" hint="Everyone who asks to join has a verified government ID.">
            <fieldset data-invalid={Boolean(errors.gender_preference)} className="min-w-0">
              <legend className={ui.label}>Who can join</legend>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {GENDER_PREFERENCES.map((preference) => {
                  const allowed = hostGenderAllows(hostGender, preference) && (!editing || joined === 0 || preference === editTrip.gender_preference);
                  const selected = form.gender_preference === preference;
                  return (
                    <button
                      key={preference}
                      type="button"
                      aria-pressed={selected}
                      disabled={!allowed}
                      onClick={() => update('gender_preference', preference)}
                      className={`h-10 truncate rounded-xl border px-1 text-xs font-semibold transition duration-150 active:scale-95 disabled:opacity-35 disabled:active:scale-100 ${selected ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'} cp-hit`}
                    >
                      {preference}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-cp-sub">
                {errors.gender_preference
                  ? <span className="text-cp-danger">{errors.gender_preference}</span>
                  : editing && joined > 0
                    ? 'Who can join cannot change after companions have joined.'
                    : hostGender
                      ? 'Girls Only trips are hosted by women and Boys Only trips by men.'
                      : 'Add your gender in your profile to host Boys Only or Girls Only trips.'}
              </p>
            </fieldset>
            <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-cp-input p-3 transition hover:border-white/[0.14]">
              <input type="checkbox" checked={form.trusted_only} onChange={(event) => update('trusted_only', event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2563EB]" data-trusted-only />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles size={14} className="text-cp-link" />Extra trusted travellers only</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-cp-sub">Only people who have completed a Caspian Pal trip can ask to join. Leave it off to welcome first-time travellers too.</span>
              </span>
            </label>
          </Section>

          <Section number={3} id="trip-about" icon={PenLine} title="About the trip">
            <label className={ui.label}>
              Trip title
              <input value={form.title} maxLength={80} onChange={(event) => update('title', event.target.value)} placeholder={titleIdea || 'e.g. Manali long weekend under ₹6,000'} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.title)} data-trip-title />
              {fieldError(errors.title)}
            </label>
            {!form.title.trim() && titleIdea && (
              <button type="button" onClick={() => update('title', titleIdea)} className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#2563EB]/40 bg-[#2563EB]/10 px-2.5 py-1 text-[11px] font-semibold text-cp-link-soft cp-hit">
                <Sparkles size={11} />Use “{titleIdea}”
              </button>
            )}
            <label className={`${ui.label} mt-3`}>
              Plan and vibe (optional)
              <textarea rows={3} maxLength={1000} value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="e.g. Overnight bus from Delhi, hostel stay in Old Manali, an easy trek to Jogini falls." className={`${ui.textarea} mt-1`} />
              <span className="mt-1 block text-right text-[10px] font-normal text-cp-faint">{form.description.length}/1000</span>
            </label>
          </Section>
          </>)}
        </fieldset>
        <p className="text-[11px] leading-relaxed text-cp-faint">
          Your trip is shown with your profile. Optional live location is shared only with approved trip members while active.
        </p>
      </form>
    </Sheet>
  );
}
