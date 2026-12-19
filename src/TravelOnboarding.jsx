import React, { useState } from 'react';
import { AlertCircle, LogOut } from 'lucide-react';
import { GENDER_OPTIONS, TRAVEL_INTERESTS, TRAVEL_PROFILE_COLUMNS } from './tripUtils';
import { ChipToggleGroup, PlacesInput } from './travelUi';
import { ui } from './travelTheme';

const USERNAME_RE = /^[a-z0-9._]{3,30}$/;
const AUTO_USERNAME_RE = /^member_[0-9a-f]{12}$/;

// Escapes LIKE wildcards so "a_b" only matches the username "a_b".
const escapeLike = (value) => value.replace(/[\\%_]/g, (character) => `\\${character}`);

const suggestUsername = (name) => {
  const base = String(name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
  return base.length >= 3 ? base : '';
};

// First-time setup shown after sign-in until the traveller has chosen a gender.
export default function TravelOnboarding({ currentUser, supabase, initialProfile, onComplete, onSignOut }) {
  const startingUsername = AUTO_USERNAME_RE.test(initialProfile?.username || '')
    ? suggestUsername(initialProfile?.full_name || currentUser?.name)
    : initialProfile?.username || '';
  const [username, setUsername] = useState(startingUsername);
  const [gender, setGender] = useState(initialProfile?.gender || '');
  const [bio, setBio] = useState(initialProfile?.bio || '');
  const [interests, setInterests] = useState(initialProfile?.travel_interests || []);
  const [places, setPlaces] = useState(initialProfile?.visited_places || []);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const save = async (event) => {
    event.preventDefault();
    if (saving || !currentUser?.id) return;
    const nextUsername = username.trim().replace(/^@/, '').toLowerCase();
    const nextErrors = {};
    if (!USERNAME_RE.test(nextUsername)) nextErrors.username = 'Use 3–30 lowercase letters, numbers, periods or underscores.';
    if (!GENDER_OPTIONS.includes(gender)) nextErrors.gender = 'Choose an option to continue.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    setServerError('');
    try {
      const { data: duplicate, error: duplicateError } = await supabase.from('profiles')
        .select('id').ilike('username', escapeLike(nextUsername)).neq('id', currentUser.id).limit(1).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicate) {
        setErrors({ username: 'That username is taken. Try another one.' });
        return;
      }
      const values = {
        username: nextUsername,
        bio: bio.trim().slice(0, 150) || null,
        travel_interests: interests,
        visited_places: places
      };
      // Gender is locked once saved, so only send it when it is being set for the first time.
      if (!initialProfile?.gender) values.gender = gender;
      const { data, error } = await supabase.from('profiles')
        .update(values).eq('id', currentUser.id)
        .select(TRAVEL_PROFILE_COLUMNS).single();
      if (error) throw error;
      onComplete(data);
    } catch (saveError) {
      setServerError(saveError.message || 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="absolute inset-0 z-[95] flex flex-col bg-[#0B0E14] text-[#F3F4F6]">
      <div className="safe-top-header flex shrink-0 items-center justify-between px-5 pb-2" style={{ backgroundColor: '#0B0E14' }}>
        <span className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B] text-sm font-black text-[#0B0E14]">CP</span>
          <span className="text-base font-extrabold tracking-tight">Caspian Pal</span>
        </span>
        {onSignOut && <button type="button" onClick={onSignOut} className="flex items-center gap-1.5 text-xs font-semibold text-[#9CA3AF]"><LogOut size={14} />Sign out</button>}
      </div>
      <form onSubmit={save} noValidate className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-5 pb-8">
        <h1 className="mt-4 text-2xl font-extrabold leading-tight">Find your travel people</h1>
        <p className="mt-1 text-sm text-[#9CA3AF]">Set up your traveller profile so hosts and companions know who you are.</p>

        <div className="mt-6 space-y-6">
          <label className={ui.label}>Username
            <div className="relative mt-1">
              <span className="pointer-events-none absolute left-3 top-3 text-sm text-[#6B7280]">@</span>
              <input value={username} maxLength={30} autoCapitalize="none" autoCorrect="off" onChange={(event) => { setUsername(event.target.value.toLowerCase()); setErrors((e) => ({ ...e, username: undefined })); }} placeholder="your_name" className={`${ui.input} pl-7`} aria-invalid={Boolean(errors.username)} />
            </div>
            {errors.username && <span className="mt-1 flex items-center gap-1 text-[11px] font-normal text-rose-300"><AlertCircle size={12} />{errors.username}</span>}
          </label>

          <fieldset>
            <legend className={ui.label}>Gender <span className="text-[#F59E0B]">*</span></legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {GENDER_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={gender === option}
                  disabled={Boolean(initialProfile?.gender)}
                  onClick={() => { setGender(option); setErrors((e) => ({ ...e, gender: undefined })); }}
                  className={`h-11 rounded-xl border text-sm font-semibold transition disabled:opacity-60 ${gender === option ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0E14]' : 'border-[#242B38] bg-[#141821] text-[#F3F4F6]'}`}
                >
                  {option}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#9CA3AF]">
              {errors.gender
                ? <span className="text-rose-300">{errors.gender}</span>
                : 'Used for Boys Only and Girls Only trips, so other members can see it. It is locked once saved.'}
            </p>
          </fieldset>

          <label className={ui.label}>Bio
            <textarea rows={2} maxLength={150} value={bio} onChange={(event) => setBio(event.target.value)} placeholder="Weekend trekker from Delhi. Chai, hills and budget hostels." className={`${ui.textarea} mt-1`} />
            <span className="mt-1 block text-right text-[10px] font-normal text-[#6B7280]">{bio.length}/150</span>
          </label>

          <div>
            <p className={ui.label}>Travel interests</p>
            <div className="mt-2"><ChipToggleGroup label="Travel interests" options={TRAVEL_INTERESTS} value={interests} onChange={setInterests} max={10} /></div>
          </div>

          <div>
            <p className={ui.label}>Places you have visited</p>
            <div className="mt-2"><PlacesInput value={places} onChange={setPlaces} /></div>
          </div>
        </div>

        {serverError && <p role="alert" className="mt-5 text-sm text-rose-300">{serverError}</p>}
        <button type="submit" disabled={saving} className={`${ui.primary} mt-6 h-12 w-full text-[15px]`}>{saving ? 'Saving…' : 'Start exploring'}</button>
        <p className="mt-3 text-center text-[11px] text-[#6B7280]">Live location is always off. You choose what to share.</p>
      </form>
    </div>
  );
}
