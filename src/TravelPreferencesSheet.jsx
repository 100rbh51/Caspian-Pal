import React, { useEffect, useState } from 'react';
import { TRAVEL_INTERESTS, isMissingSchemaError } from './tripUtils';
import { ChipToggleGroup, PlacesInput, Sheet, Skeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { userError } from './userMessages';

const PREFERENCE_COLUMNS = 'id,travel_interests,visited_places,privacy_settings';
const sameList = (first = [], second = []) => first.length === second.length && first.every((item) => second.includes(item));

// Travel interests, places visited, and whether Home ranks posts by those interests.
export default function TravelPreferencesSheet({ supabase, currentUser, onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  // Saving rewrites privacy_settings, so it is only allowed after a successful load.
  const [loaded, setLoaded] = useState(false);
  const [interests, setInterests] = useState([]);
  const [places, setPlaces] = useState([]);
  const [personalise, setPersonalise] = useState(true);
  const [settings, setSettings] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error: loadError } = await supabase.from('profiles')
        .select(PREFERENCE_COLUMNS).eq('id', currentUser.id).maybeSingle();
      if (!active) return;
      setLoading(false);
      if (loadError || !data) {
        if (loadError) console.error('Travel preferences load error:', loadError);
        setError(isMissingSchemaError(loadError)
          ? 'Travel preferences are not available right now. Please try again later.'
          : userError('Could not load your preferences.', loadError));
        return;
      }
      const savedInterests = data.travel_interests || [];
      const feedTopics = data.privacy_settings?.feed_topics || [];
      setInterests(savedInterests);
      setPlaces(data.visited_places || []);
      setSettings(data.privacy_settings || {});
      setPersonalise(!feedTopics.length || sameList(feedTopics, savedInterests));
      setLoaded(true);
    })();
    return () => { active = false; };
  }, [currentUser.id, supabase]);

  const save = async () => {
    if (busy || !loaded) return;
    setBusy(true);
    setError('');
    const nextSettings = { ...settings, feed_topics: personalise ? interests : [] };
    const { data, error: saveError } = await supabase.from('profiles')
      .update({ travel_interests: interests, visited_places: places, privacy_settings: nextSettings })
      .eq('id', currentUser.id)
      .select('*')
      .single();
    setBusy(false);
    if (saveError) {
      setError(userError('Could not save your preferences.', saveError));
      return;
    }
    onSaved?.(data);
    onClose();
  };

  return (
    <Sheet
      title="Travel preferences"
      onClose={onClose}
      busy={busy}
      footer={!loading && (
        <button type="button" disabled={busy || !loaded} onClick={() => void save()} className={`${ui.primary} mb-1 h-11 w-full text-sm`}>
          {busy ? 'Saving…' : 'Save preferences'}
        </button>
      )}
    >
      {loading ? (
        <SkeletonGroup label="Loading your preferences" className="space-y-4 py-2">
          <Skeleton className="h-3 w-32" />
          <div className="flex flex-wrap gap-2">{[64, 88, 72, 96, 60, 80, 70].map((width, index) => <Skeleton key={index} className="h-8 rounded-full" style={{ width }} />)}</div>
          <Skeleton className="h-3 w-28" />
          <Skeleton className="h-11 rounded-xl" />
        </SkeletonGroup>
      ) : (
        <div className="space-y-6 pt-1">
          <section>
            <h3 className={ui.label}>Travel interests <span className="font-normal text-[#8A8A8A]">· up to 10</span></h3>
            <p className="mt-0.5 text-[11px] text-[#8A8A8A]">Shown on your profile so hosts know your travel style.</p>
            <div className="mt-2"><ChipToggleGroup label="Travel interests" options={TRAVEL_INTERESTS} value={interests} onChange={setInterests} max={10} /></div>
          </section>
          <section>
            <h3 className={ui.label}>Places you have visited</h3>
            <div className="mt-2"><PlacesInput value={places} onChange={setPlaces} /></div>
          </section>
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/[0.08] bg-[#171D2B] p-3.5 transition hover:border-white/[0.14]">
            <input type="checkbox" checked={personalise} onChange={(event) => setPersonalise(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2563EB]" />
            <span>
              <span className="block text-sm font-semibold">Personalise my Home feed</span>
              <span className="block text-xs text-[#9CA3AF]">Show posts about my travel interests first.</span>
            </span>
          </label>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        </div>
      )}
    </Sheet>
  );
}
