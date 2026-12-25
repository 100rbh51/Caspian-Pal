import React, { useEffect, useMemo, useState } from 'react';
import { Bike, Bus, Car, Check, Compass, Gauge, MapPin, Phone, Plane, ShieldCheck, Sparkles, TrainFront, Wallet } from 'lucide-react';
import { TRAVEL_INTERESTS, isMissingSchemaError } from './tripUtils';
import { ChipToggleGroup, PlacesInput, Skeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { userError } from './userMessages';
import { useBackLayer } from './backStack';
import { BUDGET_TIERS, PACES, TRANSPORTS, cleanTravelStyle, readTravelStyle } from './travelStyle';
import { PHONE_PATTERN, cleanPhone, fetchSafetySettings, saveSafetySettings } from './safetyApi';
import DrawerScreen from './drawer/DrawerScreen';

const PREFERENCE_COLUMNS = 'id,travel_interests,visited_places,privacy_settings';
const TRANSPORT_ICONS = { bus: Bus, train: TrainFront, car: Car, bike: Bike, flight: Plane };
const sameList = (first = [], second = []) => first.length === second.length && first.every((item) => second.includes(item));
const snapshot = (value) => JSON.stringify(value);

function Section({ icon: Icon, title, note, children }) {
  return (
    <section className={`${ui.card} p-4`}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/12 text-cp-link"><Icon size={16} aria-hidden /></span>
        <div className="min-w-0">
          <h2 className="m-0 text-[15px] font-bold tracking-[-0.01em]">{title}</h2>
          {note && <p className="m-0 mt-0.5 text-xs leading-relaxed text-cp-sub">{note}</p>}
        </div>
      </div>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

/** One choice of several (tap again to clear), each with a short note. */
function ChoiceCards({ label, options, value, onChange, columns = 'grid-cols-1' }) {
  return (
    <div role="group" aria-label={label} className={`grid gap-2 ${columns}`}>
      {options.map((option) => {
        const on = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? '' : option.id)}
            className={`flex min-h-[52px] items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition duration-150 active:scale-[0.98] ${on
              ? 'border-[#2563EB] bg-[#2563EB]/12'
              : 'border-white/[0.08] bg-cp-input hover:border-white/[0.16]'}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold text-cp-ink">{option.label}</span>
              <span className="block text-[11.5px] leading-snug text-cp-sub">{option.note}</span>
            </span>
            <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.16]'}`}>
              {on && <Check size={12} strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// Travel style (pace, budget, trip types, transport), the default emergency contact, places
// visited, and whether suggestions use all of this. Explore, Connect and Home read it.
export default function TravelPreferencesScreen({ supabase, currentUser, onClose, onSaved, onOpenSafety }) {
  const userId = currentUser?.id || '';
  const [loading, setLoading] = useState(true);
  // Saving rewrites privacy_settings, so it is only allowed after a successful load.
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState({});
  const [form, setForm] = useState({ interests: [], places: [], pace: '', budget: '', transport: [], personalise: true, contactName: '', contactPhone: '' });
  const [initial, setInitial] = useState('');
  const [contactReady, setContactReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [profileResult, safetyResult] = await Promise.all([
        supabase.from('profiles').select(PREFERENCE_COLUMNS).eq('id', userId).maybeSingle(),
        fetchSafetySettings(supabase, userId)
      ]);
      if (!active) return;
      setLoading(false);
      const { data, error: loadError } = profileResult;
      if (loadError || !data) {
        if (loadError) console.error('Travel preferences load error:', loadError);
        setError(isMissingSchemaError(loadError)
          ? 'Travel preferences are not available right now. Try again in a little while.'
          : userError('Could not load your preferences.', loadError));
        return;
      }
      const privacy = data.privacy_settings || {};
      const interests = data.travel_interests || [];
      const feedTopics = privacy.feed_topics || [];
      const style = readTravelStyle(privacy);
      const next = {
        interests,
        places: data.visited_places || [],
        pace: style.pace,
        budget: style.budget,
        transport: style.transport,
        // Older saves only had the Home feed switch: empty topics with interests meant off.
        personalise: privacy.travel_style ? style.personalise : (!feedTopics.length || sameList(feedTopics, interests)),
        contactName: safetyResult.data?.emergency_contact_name || '',
        contactPhone: safetyResult.data?.emergency_contact_phone || ''
      };
      setSettings(privacy);
      setForm(next);
      setInitial(snapshot(next));
      setContactReady(!safetyResult.error);
      setLoaded(true);
    })();
    return () => { active = false; };
  }, [supabase, userId]);

  const dirty = loaded && snapshot(form) !== initial;
  const set = (key) => (value) => {
    setFieldError('');
    setForm((current) => ({ ...current, [key]: value }));
  };
  const leave = () => {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  useBackLayer(confirmDiscard, () => setConfirmDiscard(false));

  const contactError = useMemo(() => {
    const name = form.contactName.trim();
    const phone = cleanPhone(form.contactPhone);
    if (!name && !phone) return '';
    if (!name) return 'Add the name of your emergency contact.';
    if (!PHONE_PATTERN.test(phone)) return 'Enter a phone number with 8 to 15 digits. You can start it with +.';
    return '';
  }, [form.contactName, form.contactPhone]);

  const save = async () => {
    if (busy || !loaded) return;
    if (contactReady && contactError) {
      setFieldError(contactError);
      return;
    }
    setBusy(true);
    setError('');
    const before = JSON.parse(initial);
    const style = cleanTravelStyle({ pace: form.pace, budget: form.budget, transport: form.transport, personalise: form.personalise });
    const nextSettings = { ...settings, travel_style: style, feed_topics: form.personalise ? form.interests : [] };
    const contactChanged = contactReady
      && (form.contactName.trim() !== before.contactName.trim() || cleanPhone(form.contactPhone) !== cleanPhone(before.contactPhone));
    const [profileResult, contactResult] = await Promise.all([
      supabase.from('profiles')
        .update({ travel_interests: form.interests, visited_places: form.places, privacy_settings: nextSettings })
        .eq('id', userId)
        .select('*')
        .single(),
      contactChanged
        ? saveSafetySettings(supabase, userId, {
          emergency_contact_name: form.contactName.trim(),
          emergency_contact_phone: cleanPhone(form.contactPhone)
        })
        : Promise.resolve({ error: null })
    ]);
    setBusy(false);
    if (profileResult.error) {
      setError(userError('Could not save your preferences.', profileResult.error));
      return;
    }
    setSettings(profileResult.data?.privacy_settings || nextSettings);
    if (contactResult.error) {
      // The rest saved; keep the screen open so the contact can be fixed and saved again.
      const saved = { ...form, contactName: before.contactName, contactPhone: before.contactPhone };
      setInitial(snapshot(saved));
      setError(userError('Your preferences were saved, but the emergency contact was not.', contactResult.error));
      onSaved?.(profileResult.data, { quiet: true });
      return;
    }
    onSaved?.(profileResult.data);
    onClose();
  };

  return (
    <DrawerScreen
      title="Travel preferences"
      subtitle="Shapes the trips and travellers we suggest"
      onClose={leave}
      backActive={!confirmDiscard}
    >
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-3">
        {loading && (
          <SkeletonGroup label="Loading your preferences" className="space-y-3">
            {[150, 190, 170].map((height) => <Skeleton key={height} className="rounded-2xl" style={{ height }} />)}
          </SkeletonGroup>
        )}
        {!loading && !loaded && error && <p role="alert" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
        {loaded && (
          <div className="space-y-3">
            <Section icon={Gauge} title="Travel pace" note="How full you like your days.">
              <ChoiceCards label="Travel pace" options={PACES} value={form.pace} onChange={set('pace')} />
            </Section>

            <Section icon={Wallet} title="Budget per person" note="For a whole trip, not counting travel to the start.">
              <ChoiceCards label="Budget per person" options={BUDGET_TIERS} value={form.budget} onChange={set('budget')} columns="grid-cols-2" />
            </Section>

            <Section icon={Compass} title="Trip types" note="Up to 10. Shown on your profile so hosts know your style.">
              <ChipToggleGroup label="Trip types" options={TRAVEL_INTERESTS} value={form.interests} onChange={set('interests')} max={10} />
            </Section>

            <Section icon={Car} title="Getting around" note="Pick every way you are happy to travel.">
              <div role="group" aria-label="Preferred transport" className="flex flex-wrap gap-2">
                {TRANSPORTS.map((option) => {
                  const on = form.transport.includes(option.id);
                  const Icon = TRANSPORT_ICONS[option.id];
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('transport')(on ? form.transport.filter((id) => id !== option.id) : [...form.transport, option.id])}
                      className={`cp-hit inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition duration-150 active:scale-95 ${on
                        ? 'border-[#2563EB] bg-[#2563EB] text-white'
                        : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'}`}
                    >
                      <Icon size={15} aria-hidden />{option.label}
                    </button>
                  );
                })}
              </div>
            </Section>

            <Section icon={ShieldCheck} title="Emergency contact" note="Your default contact for trip safety tools. Only you can see it.">
              {contactReady ? (
                <div className="space-y-2.5">
                  <label className="block">
                    <span className={ui.label}>Name</span>
                    <input
                      value={form.contactName}
                      onChange={(event) => set('contactName')(event.target.value.slice(0, 80))}
                      autoComplete="off"
                      placeholder="For example, Amma"
                      className={`${ui.input} mt-1`}
                    />
                  </label>
                  <label className="block">
                    <span className={ui.label}>Phone number</span>
                    <span className="relative mt-1 block">
                      <Phone size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cp-faint" />
                      <input
                        value={form.contactPhone}
                        onChange={(event) => set('contactPhone')(event.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 20))}
                        inputMode="tel"
                        autoComplete="off"
                        placeholder="+91 98765 43210"
                        aria-invalid={Boolean(fieldError)}
                        className={`${ui.input} pl-9`}
                      />
                    </span>
                  </label>
                  {fieldError && <p role="alert" className="m-0 text-xs text-rose-300">{fieldError}</p>}
                  {onOpenSafety && (
                    <button type="button" onClick={onOpenSafety} className="text-[13px] font-semibold text-cp-link cp-hit">Safety check-ins and live location</button>
                  )}
                </div>
              ) : (
                <p className="m-0 text-xs text-cp-sub">Your emergency contact could not load. You can still save the rest, or set it later in Settings and privacy.</p>
              )}
            </Section>

            <Section icon={MapPin} title="Places you have visited" note="Shown on your profile.">
              <PlacesInput value={form.places} onChange={set('places')} />
            </Section>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/[0.08] bg-cp-card p-4 transition hover:border-white/[0.14]">
              <input type="checkbox" checked={form.personalise} onChange={(event) => set('personalise')(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#2563EB]" />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles size={14} aria-hidden className="text-cp-link" />Personalise my suggestions</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-cp-sub">Show matching trips first in Explore, explain matches in Connect and put posts about your trip types first on Home.</span>
              </span>
            </label>
            {error && <p role="alert" className="m-0 px-1 text-xs text-rose-300">{error}</p>}
          </div>
        )}
      </div>
      {loaded && (
        <div className="shrink-0 border-t border-white/[0.06] bg-cp-bg px-3 pt-2.5" style={{ paddingBottom: 'max(calc(0.625rem + var(--cp-safe-bottom)), 12px)' }}>
          <button type="button" disabled={busy || !dirty} onClick={() => void save()} className={`${ui.primary} h-12 w-full text-[15px]`}>
            {busy ? 'Saving…' : dirty ? 'Save preferences' : 'All changes saved'}
          </button>
        </div>
      )}

      {confirmDiscard && (
        <div className="cp-fade-in absolute inset-0 z-10 flex items-center justify-center bg-black/50 px-4" onClick={() => setConfirmDiscard(false)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="prefs-discard-title" aria-describedby="prefs-discard-text" onClick={(event) => event.stopPropagation()} className="w-full rounded-2xl border border-white/[0.08] bg-cp-card p-5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
            <h2 id="prefs-discard-title" className="m-0 text-base font-bold">Discard your changes?</h2>
            <p id="prefs-discard-text" className="m-0 mt-1.5 text-sm text-cp-sub">Your new travel preferences have not been saved.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmDiscard(false)} className={`${ui.secondary} h-11 text-sm`}>Keep editing</button>
              <button type="button" onClick={onClose} className={`${ui.danger} h-11 text-sm`}>Discard</button>
            </div>
          </div>
        </div>
      )}
    </DrawerScreen>
  );
}
