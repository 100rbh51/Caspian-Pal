import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, LogOut, XCircle } from 'lucide-react';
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

// Usernames only allow lowercase letters, numbers, "_" and "." (no spaces).
const cleanUsername = (value) => String(value || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9._]/g, '').slice(0, 30);

const candidateUsernames = (seed, fullName) => {
  const base = (cleanUsername(seed).replace(/[._]+$/g, '') || suggestUsername(fullName) || 'traveller').slice(0, 22);
  const short = base.split(/[._]/)[0] || base;
  const year = new Date().getFullYear() % 100;
  return [...new Set([
    `${base}_travels`, `${base}123`, `${short}.trips`, `${base}_${year}`, `the.${short}`,
    `${base}${Math.floor(10 + Math.random() * 89)}`, `${short}_explores`
  ])].filter((name) => USERNAME_RE.test(name));
};

// First-time setup shown after sign-in until the traveller has chosen a gender.
export default function TravelOnboarding({ currentUser, supabase, initialProfile, onComplete, onSignOut }) {
  const startingUsername = AUTO_USERNAME_RE.test(initialProfile?.username || '')
    ? suggestUsername(initialProfile?.full_name || currentUser?.name)
    : initialProfile?.username || '';
  const [username, setUsername] = useState(() => cleanUsername(startingUsername));
  const [gender, setGender] = useState(initialProfile?.gender || '');
  const [bio, setBio] = useState(initialProfile?.bio || '');
  const [interests, setInterests] = useState(initialProfile?.travel_interests || []);
  const [places, setPlaces] = useState(initialProfile?.visited_places || []);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');
  // 'idle' | 'invalid' | 'checking' | 'available' | 'taken' | 'error'
  const [availability, setAvailability] = useState(() => {
    const first = cleanUsername(startingUsername);
    if (!first) return 'idle';
    return USERNAME_RE.test(first) ? 'checking' : 'invalid';
  });
  const [suggestions, setSuggestions] = useState([]);
  const checkSeq = useRef(0);
  const ownUsername = AUTO_USERNAME_RE.test(initialProfile?.username || '') ? '' : (initialProfile?.username || '');

  // Real-time availability check against public.profiles, plus free alternatives.
  useEffect(() => {
    const name = username;
    if (!name || !USERNAME_RE.test(name)) return undefined;
    const sequence = checkSeq.current + 1;
    checkSeq.current = sequence;
    const timer = window.setTimeout(async () => {
      try {
        const candidates = candidateUsernames(name, initialProfile?.full_name || currentUser?.name);
        const [takenResult, candidatesResult] = await Promise.all([
          name === ownUsername
            ? Promise.resolve({ data: null, error: null })
            : supabase.from('profiles').select('id').ilike('username', escapeLike(name)).neq('id', currentUser.id).limit(1).maybeSingle(),
          supabase.from('profiles').select('username').in('username', candidates).limit(candidates.length)
        ]);
        if (checkSeq.current !== sequence) return;
        if (takenResult.error) throw takenResult.error;
        const takenCandidates = new Set((candidatesResult.data || []).map((row) => String(row.username).toLowerCase()));
        setSuggestions(candidates.filter((candidate) => candidate !== name && !takenCandidates.has(candidate)).slice(0, 3));
        setAvailability(takenResult.data ? 'taken' : 'available');
      } catch {
        if (checkSeq.current === sequence) setAvailability('error');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentUser?.id, currentUser?.name, initialProfile?.full_name, ownUsername, supabase, username]);

  const changeUsername = (value) => {
    const next = cleanUsername(value);
    setUsername(next);
    setErrors((e) => ({ ...e, username: undefined }));
    if (!next) setAvailability('idle');
    else if (!USERNAME_RE.test(next)) setAvailability('invalid');
    else setAvailability('checking');
  };

  const canContinue = availability === 'available' && GENDER_OPTIONS.includes(gender) && !saving;

  const save = async (event) => {
    event.preventDefault();
    if (saving || !currentUser?.id) return;
    const nextUsername = cleanUsername(username);
    const nextErrors = {};
    if (!USERNAME_RE.test(nextUsername)) nextErrors.username = 'Use 3–30 lowercase letters, numbers, periods or underscores.';
    else if (availability !== 'available') nextErrors.username = availability === 'taken' ? 'That username is already taken. Pick one of the suggestions.' : 'Wait for the username check to finish.';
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
        setAvailability('taken');
        setErrors({ username: 'That username was just taken. Try another one.' });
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
    <div className="cp-ambient absolute inset-0 z-[95] flex flex-col text-[#F3F4F6]">
      <div className="cp-glass-header relative z-10 flex shrink-0 items-center justify-between px-5 pb-2">
        <span className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-sm font-black text-[#07090E] shadow-[0_0_18px_rgba(245,158,11,0.4)]">CP</span>
          <span className="text-base font-extrabold tracking-[-0.02em]">Caspian</span>
        </span>
        {onSignOut && <button type="button" onClick={onSignOut} className="flex h-8 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-xs font-semibold text-[#9CA3AF] transition hover:text-[#F3F4F6] active:scale-95"><LogOut size={14} />Sign out</button>}
      </div>
      <form onSubmit={save} noValidate className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-5 pb-[max(2rem,var(--cp-safe-bottom))]">
        <h1 className="mt-5 text-[28px] font-extrabold leading-[1.1] tracking-[-0.02em]">Find your travel people</h1>
        <p className="mt-2 text-sm leading-relaxed text-[#9CA3AF]">Set up your traveller profile so hosts and companions know who you are.</p>

        <div className="mt-6 space-y-6">
          <label className={ui.label}>Username
            <div className="relative mt-1">
              <span className="pointer-events-none absolute left-3 top-3 text-sm text-[#6B7280]">@</span>
              <input
                value={username}
                maxLength={30}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(event) => changeUsername(event.target.value)}
                placeholder="your_name"
                aria-describedby="username-status"
                aria-invalid={availability === 'taken' || availability === 'invalid' || Boolean(errors.username)}
                data-valid={availability === 'available'}
                className={`${ui.input} pl-7 pr-9`}
              />
              <span className="pointer-events-none absolute right-3 top-3" aria-hidden>
                {availability === 'checking' && <Loader2 size={18} className="animate-spin text-[#9CA3AF]" />}
                {availability === 'available' && <CheckCircle2 size={18} className="text-emerald-400" />}
                {(availability === 'taken' || availability === 'invalid') && <XCircle size={18} className="text-rose-400" />}
              </span>
            </div>
            <span id="username-status" role="status" aria-live="polite" className="mt-1 block min-h-[16px] text-[11px] font-semibold">
              {errors.username ? <span className="flex items-center gap-1 text-rose-300"><AlertCircle size={12} />{errors.username}</span>
                : availability === 'available' ? <span className="text-emerald-400">Available</span>
                : availability === 'taken' ? <span className="text-rose-400">Already taken</span>
                : availability === 'invalid' ? <span className="font-normal text-rose-300">3–30 characters: lowercase letters, numbers, _ and . only</span>
                : availability === 'checking' ? <span className="font-normal text-[#9CA3AF]">Checking…</span>
                : availability === 'error' ? <span className="font-normal text-rose-300">Could not check right now. Try again in a moment.</span>
                : <span className="font-normal text-[#6B7280]">Lowercase letters, numbers, _ and . only. No spaces.</span>}
            </span>
          </label>
          {availability === 'taken' && suggestions.length > 0 && (
            <div className="-mt-3">
              <p className="text-[11px] text-[#9CA3AF]">Try one of these:</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {suggestions.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => changeUsername(suggestion)} className="rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-1.5 text-xs font-semibold text-[#FBBF24] transition active:scale-95">
                    @{suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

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
                  className={`h-11 rounded-xl border text-sm font-semibold transition duration-150 active:scale-[0.97] disabled:opacity-60 disabled:active:scale-100 ${gender === option ? 'border-[#F59E0B] bg-[#F59E0B] text-[#07090E] shadow-[0_2px_14px_rgba(245,158,11,0.3)]' : 'border-white/[0.07] bg-[#161B26] text-[#F3F4F6] hover:border-white/[0.16]'}`}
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
        <button type="submit" disabled={!canContinue} className={`${ui.primary} mt-6 h-12 w-full text-[15px]`}>{saving ? 'Saving…' : 'Start exploring'}</button>
        {!canContinue && !saving && (
          <p className="mt-2 text-center text-[11px] text-[#9CA3AF]">
            {availability !== 'available' ? 'Choose an available username' : 'Choose your gender'} to continue.
          </p>
        )}
        <p className="mt-3 text-center text-[11px] text-[#6B7280]">Live location is always off. You choose what to share.</p>
      </form>
    </div>
  );
}
