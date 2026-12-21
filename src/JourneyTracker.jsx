import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, CalendarDays, Check, Lightbulb, LogOut, MapPin, MessageCircle, RefreshCw, Route, Send, Star, UserMinus, Users, Wallet
} from 'lucide-react';
import {
  STAGE_HINTS, TRAVELLER_COLUMNS, TRIP_COLUMNS, TRIP_STAGES,
  formatDateRange, formatINR, formatTimestamp, friendlyTripError, stageIndex, suggestNextStage, tripLengthDays, tripTiming
} from './tripUtils';
import { Skeleton, SkeletonGroup, StarInput, StatusPill, TravellerAvatar, TripCodeBadge, VerifiedBadge } from './travelUi';
import { ui } from './travelTheme';

// Parcel-style tracker for one trip: Planning → Companions Locked → Trip Started →
// Reached Destination → Trip Completed. Only the creator moves stages (no GPS, ever);
// companions see milestones live and rate each other once the trip is completed.
export default function JourneyTracker({ tripId, currentUser, supabase, onClose, onOpenTripChat, onOpenProfile, onTripChanged }) {
  const userId = currentUser?.id || '';
  const [trip, setTrip] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [members, setMembers] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [myRatings, setMyRatings] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stageDraft, setStageDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [budgetDraft, setBudgetDraft] = useState('');
  const [busy, setBusy] = useState('');
  const [formError, setFormError] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState('');
  const onTripChangedRef = useRef(onTripChanged);
  useEffect(() => { onTripChangedRef.current = onTripChanged; }, [onTripChanged]);

  const load = useCallback(async (silent = false) => {
    if (!tripId || !userId) return;
    if (!silent) setLoading(true);
    setError('');
    const [tripResult, updatesResult, membersResult, ratingsResult] = await Promise.all([
      supabase.from('trips').select(TRIP_COLUMNS).eq('id', tripId).maybeSingle(),
      supabase.from('journey_updates').select('id,stage,note,budget_spent_snapshot,updated_by,created_at').eq('trip_id', tripId).order('created_at', { ascending: true }),
      supabase.from('trip_members').select('user_id,role,joined_at').eq('trip_id', tripId).order('joined_at', { ascending: true }),
      supabase.from('trip_ratings').select('ratee_id,score').eq('trip_id', tripId).eq('rater_id', userId)
    ]);
    const loadError = tripResult.error || updatesResult.error || membersResult.error || ratingsResult.error;
    if (loadError) {
      setError(friendlyTripError(loadError, 'Could not load this journey.'));
      setLoading(false);
      return;
    }
    if (!tripResult.data) {
      setTrip(null);
      setError('This journey is private to its companions, or the trip no longer exists.');
      setLoading(false);
      return;
    }
    const memberRows = membersResult.data || [];
    const userIds = [...new Set([tripResult.data.creator_id, ...memberRows.map((member) => member.user_id)])];
    const { data: profileRows } = await supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', userIds);
    setTrip(tripResult.data);
    setUpdates(updatesResult.data || []);
    setMembers(memberRows);
    setProfiles(Object.fromEntries((profileRows || []).map((profile) => [profile.id, profile])));
    setMyRatings(Object.fromEntries((ratingsResult.data || []).map((rating) => [rating.ratee_id, rating.score])));
    setStageDraft(tripResult.data.status);
    setBudgetDraft(String(tripResult.data.budget_spent ?? 0));
    setLoading(false);
  }, [supabase, tripId, userId]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- intentional: starts the load and shows its loading state.
    void load();
  }, [load]);

  // Companions see the creator's milestones as they are posted.
  useEffect(() => {
    if (!tripId) return undefined;
    const channel = supabase.channel(`journey-${tripId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'journey_updates', filter: `trip_id=eq.${tripId}` }, () => { void load(true); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, supabase, tripId]);

  const isCreator = Boolean(trip && trip.creator_id === userId);
  const myMembership = members.find((member) => member.user_id === userId);
  const isCompanion = Boolean(myMembership);
  const currentIndex = trip ? stageIndex(trip.status) : 0;
  const timing = trip ? tripTiming(trip) : null;
  const suggestion = trip && isCreator ? suggestNextStage(trip) : null;
  const plannedBudget = trip?.budget_per_person || 0;
  const spent = trip?.budget_spent || 0;
  const budgetPercent = plannedBudget > 0 ? Math.min(100, Math.round((spent / plannedBudget) * 100)) : 0;
  const overBudget = plannedBudget > 0 && spent > plannedBudget;
  const usedPercent = plannedBudget > 0 ? Math.round((spent / plannedBudget) * 100) : 0;
  const budgetTone = overBudget ? 'over' : budgetPercent >= 85 ? 'tight' : 'ok';
  const tripDone = trip?.status === 'Trip Completed';

  const updatesByStage = useMemo(() => {
    const grouped = Object.fromEntries(TRIP_STAGES.map((stage) => [stage, []]));
    updates.forEach((update) => grouped[update.stage]?.push(update));
    return grouped;
  }, [updates]);

  const companionsToRate = useMemo(() => (
    trip?.status === 'Trip Completed' && isCompanion
      ? members.filter((member) => member.user_id !== userId)
      : []
  ), [isCompanion, members, trip?.status, userId]);

  const postUpdate = async (stage, note, budget) => {
    if (!trip || busy) return;
    setBusy('stage');
    setFormError('');
    const budgetValue = budget === '' || budget === null || budget === undefined ? null : Number(budget);
    if (budgetValue !== null && (!Number.isInteger(budgetValue) || budgetValue < 0)) {
      setFormError('Enter the amount spent per person in whole rupees.');
      setBusy('');
      return;
    }
    const { data, error: rpcError } = await supabase.rpc('caspian_update_trip_stage', {
      p_trip_id: trip.id,
      p_stage: stage,
      p_note: note,
      p_budget_spent: budgetValue
    });
    setBusy('');
    if (rpcError) {
      setFormError(friendlyTripError(rpcError, 'Could not update the journey.'));
      return;
    }
    setNoteDraft('');
    if (data) onTripChangedRef.current?.(data);
    await load(true);
  };

  const rateCompanion = async (rateeId, score) => {
    if (busy || myRatings[rateeId]) return;
    setBusy(`rate-${rateeId}`);
    setFormError('');
    const { error: rateError } = await supabase.from('trip_ratings').insert({ trip_id: trip.id, rater_id: userId, ratee_id: rateeId, score });
    setBusy('');
    if (rateError) {
      setFormError(friendlyTripError(rateError, 'Could not save your rating.'));
      return;
    }
    setMyRatings((previous) => ({ ...previous, [rateeId]: score }));
  };

  const removeMember = async (memberId) => {
    if (busy) return;
    if (confirmRemoveId !== memberId) {
      setConfirmRemoveId(memberId);
      return;
    }
    setBusy(`remove-${memberId}`);
    setFormError('');
    const { error: deleteError, count } = await supabase.from('trip_members').delete({ count: 'exact' })
      .eq('trip_id', trip.id).eq('user_id', memberId);
    setBusy('');
    setConfirmRemoveId('');
    if (deleteError || count === 0) {
      setFormError(deleteError ? friendlyTripError(deleteError, 'Could not update the group.') : 'Companions cannot change after the trip is completed.');
      return;
    }
    if (memberId === userId) {
      onClose();
      return;
    }
    await load(true);
  };

  return (
    <div className="cp-ambient absolute inset-0 z-[88] flex flex-col text-[#F3F4F6]">
      <header className="cp-glass-header relative z-10 flex shrink-0 items-center gap-3 px-3 pb-3">
        <button type="button" aria-label="Close journey tracker" onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#F3F4F6] transition-transform duration-150 hover:bg-white/[0.1] active:scale-90"><ArrowLeft size={20} /></button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9CA3AF]">Caspian Journey</p>
          <h1 className="m-0 truncate text-base font-bold tracking-[-0.02em]">{trip?.title || 'Journey tracker'}</h1>
        </div>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 pt-2">
        {loading && (
          <SkeletonGroup label="Loading journey" className="space-y-4">
            <Skeleton className="h-44 rounded-3xl" />
            {[0, 1, 2, 3, 4].map((step) => (
              <div key={step} className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                <Skeleton className="h-12 flex-1 rounded-2xl" />
              </div>
            ))}
          </SkeletonGroup>
        )}
        {!loading && error && (
          <div role="alert" className="mt-6 rounded-2xl border border-white/[0.07] bg-[#121212] p-5 text-center text-sm text-[#9CA3AF]">
            {error}
            <button type="button" onClick={() => void load()} className="mx-auto mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#3B82F6]"><RefreshCw size={13} />Try again</button>
          </div>
        )}

        {!loading && trip && (
          <div className="space-y-4">
            <section aria-label="Trip telemetry" className="cp-surface relative overflow-hidden rounded-3xl">
              <span aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#2563EB]/[0.12] blur-3xl" />
              <div className="relative p-4">
                <div className="flex items-center justify-between gap-2">
                  <TripCodeBadge code={trip.trip_code} className="text-[11px]" />
                  <StatusPill tone={tripDone ? 'good' : 'accent'}>{trip.status}</StatusPill>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8A8A8A]">From</p>
                    <p className="truncate text-[17px] font-extrabold tracking-[-0.02em]">{trip.origin_city || 'Flexible'}</p>
                  </div>
                  <div aria-hidden className="flex shrink-0 items-center gap-1 pt-3 text-[#3B82F6]">
                    <span className="h-1.5 w-1.5 rounded-full border border-[#2563EB]" />
                    <span className="w-5 border-t border-dashed border-[#2563EB]/50 min-[380px]:w-9" />
                    <Route size={15} />
                    <span className="w-5 border-t border-dashed border-[#2563EB]/50 min-[380px]:w-9" />
                    <MapPin size={13} />
                  </div>
                  <div className="min-w-0 flex-1 text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8A8A8A]">To</p>
                    <p className="truncate text-[17px] font-extrabold tracking-[-0.02em]">{trip.destination}</p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums ${timing.phase === 'live'
                    ? 'bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/30'
                    : timing.phase === 'upcoming'
                      ? 'bg-[#2563EB]/15 text-[#60A5FA] ring-1 ring-[#2563EB]/30'
                      : 'bg-white/[0.06] text-[#D1D5DB] ring-1 ring-white/10'}`}
                  >
                    {timing.phase === 'done'
                      ? <Check size={12} strokeWidth={3} />
                      : <span className={`h-1.5 w-1.5 rounded-full ${timing.phase === 'live' ? 'cp-live-dot bg-emerald-400' : timing.phase === 'upcoming' ? 'cp-live-dot bg-[#2563EB]' : 'bg-slate-500'}`} />}
                    {timing.label}
                  </span>
                  <span className="flex items-center gap-1 text-xs tabular-nums text-[#9CA3AF]"><CalendarDays size={12} />{formatDateRange(trip)} · {tripLengthDays(trip)}d</span>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    [timing.daysLeft, timing.phase === 'upcoming' ? 'days to go' : 'days left', true],
                    [members.length || trip.companions_count + 1, 'travellers', false],
                    [`${currentIndex + 1}/5`, 'stage', false]
                  ].map(([value, label, accent]) => (
                    <div key={label} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-2 py-2.5">
                      <p className={`text-xl font-black leading-none tabular-nums tracking-[-0.02em] ${accent ? 'text-[#60A5FA]' : 'text-[#F3F4F6]'}`}>{value}</p>
                      <p className="mt-1 text-[10px] font-medium text-[#9CA3AF]">{label}</p>
                    </div>
                  ))}
                </div>

                <div aria-label="Budget" role="group" className="mt-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold"><Wallet size={14} className="text-[#3B82F6]" />Budget per person</p>
                    <p className={`text-xs font-bold tabular-nums ${budgetTone === 'over' ? 'text-rose-300' : budgetTone === 'tight' ? 'text-[#60A5FA]' : 'text-[#9CA3AF]'}`}>{usedPercent}% used</p>
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/[0.08]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={budgetPercent} aria-label="Budget used">
                    <div
                      className={`cp-bar cp-bar-grow h-full rounded-full ${budgetTone === 'over' ? 'bg-[linear-gradient(to_right,#F43F5E,#FB7185)]' : budgetTone === 'tight' ? 'bg-[linear-gradient(to_right,#60A5FA,#93C5FD)]' : 'bg-[linear-gradient(to_right,#3B82F6,#2563EB)]'}`}
                      style={{ width: `${budgetPercent}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span><span className="font-bold text-[#F3F4F6]">{formatINR(spent)}</span> <span className="text-[#9CA3AF]">spent</span></span>
                    <span className="text-right text-[#9CA3AF]">of <span className="font-semibold text-[#D1D5DB]">{formatINR(plannedBudget)}</span> planned</span>
                  </div>
                  <p className={`mt-1 text-[11px] font-semibold tabular-nums ${overBudget ? 'text-rose-300' : 'text-[#8A8A8A]'}`}>
                    {overBudget ? `${formatINR(spent - plannedBudget)} over budget` : `${formatINR(plannedBudget - spent)} left`}
                  </p>
                </div>
              </div>
            </section>

            {formError && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">{formError}</p>}

            {suggestion && suggestion.stage !== trip.status && (
              <section className="flex items-start gap-3 rounded-2xl border border-[#2563EB]/30 bg-[linear-gradient(to_bottom_right,rgba(37,99,235,0.14),rgba(37,99,235,0.04))] p-3.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-[#60A5FA]"><Lightbulb size={16} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[#F3F4F6]">{suggestion.reason}</p>
                  <button type="button" disabled={Boolean(busy)} onClick={() => void postUpdate(suggestion.stage, '', null)} className={`${ui.primary} mt-2 h-9 px-3 text-xs`}>
                    {busy === 'stage' ? 'Updating…' : `Mark “${suggestion.stage}”`}
                  </button>
                </div>
              </section>
            )}

            <section aria-label="Journey timeline" className={`${ui.card} p-4`}>
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-[-0.01em]"><Route size={15} className="text-[#3B82F6]" />Journey</h2>
                <span className="text-[11px] font-semibold tabular-nums text-[#9CA3AF]">{tripDone ? 'All stages done' : `Stage ${currentIndex + 1} of ${TRIP_STAGES.length}`}</span>
              </div>
              <ol className="relative">
                {TRIP_STAGES.map((stage, index) => {
                  // A completed trip shows its final stage as done rather than "in progress".
                  const done = index < currentIndex || (tripDone && index === currentIndex);
                  const current = !tripDone && index === currentIndex;
                  const reached = done || current;
                  const stageUpdates = updatesByStage[stage] || [];
                  const notes = stageUpdates.filter((update) => update.note);
                  const reachedAt = stageUpdates[0]?.created_at;
                  const isLast = index === TRIP_STAGES.length - 1;
                  const connector = index < currentIndex
                    ? (index + 1 === currentIndex && !tripDone ? 'bg-[linear-gradient(to_bottom,rgba(52,211,153,0.7),rgba(37,99,235,0.8))]' : 'bg-emerald-400/60')
                    : 'bg-white/[0.08]';
                  return (
                    <li key={stage} className="relative flex gap-3.5 pb-6 last:pb-0">
                      {!isLast && <span aria-hidden className={`absolute left-[15px] top-9 h-[calc(100%-2.5rem)] w-0.5 rounded-full ${connector}`} />}
                      <span
                        aria-hidden
                        className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${done
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/50'
                          : current
                            ? 'cp-beacon bg-[#2563EB] text-white shadow-[0_0_18px_rgba(37,99,235,0.55)]'
                            : 'border border-white/[0.1] bg-[#121212] text-[#8A8A8A]'}`}
                      >
                        {done ? <Check size={15} strokeWidth={3} /> : current ? <span className="h-2.5 w-2.5 rounded-full bg-[#0A0A0A]" /> : index + 1}
                      </span>
                      <div className="min-w-0 flex-1 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                          <p className={`flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] ${current ? 'text-[#60A5FA]' : reached ? 'text-[#F3F4F6]' : 'text-[#8A8A8A]'}`}>
                            {stage}
                            {current && <span className="rounded-full bg-[#2563EB]/15 px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-[#60A5FA]">Now</span>}
                            <span className="sr-only">{done ? ' (done)' : current ? ' (current stage)' : ' (upcoming)'}</span>
                          </p>
                          {reachedAt && <time className="text-[10px] tabular-nums text-[#9CA3AF]">{formatTimestamp(reachedAt)}</time>}
                        </div>
                        <p className={`mt-0.5 text-xs leading-relaxed ${reached ? 'text-[#9CA3AF]' : 'text-[#4B5563]'}`}>{STAGE_HINTS[stage]}</p>
                        {notes.length > 0 && (
                          <ul className="mt-2.5 space-y-2">
                            {notes.map((update) => (
                              <li key={update.id} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[#E5E7EB]">{update.note}</p>
                                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] tabular-nums text-[#8A8A8A]">
                                  <time>{formatTimestamp(update.created_at)}</time>
                                  {update.budget_spent_snapshot > 0 && <span className="rounded-full bg-[#2563EB]/10 px-1.5 py-px font-semibold text-[#60A5FA]">{formatINR(update.budget_spent_snapshot)} spent</span>}
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              {!isCompanion && <p className="mt-3 text-[11px] text-[#9CA3AF]">Milestone notes are visible to the trip’s companions only.</p>}
            </section>

            {isCreator && trip.status !== 'Trip Completed' && (
              <form
                onSubmit={(event) => { event.preventDefault(); void postUpdate(stageDraft, noteDraft, budgetDraft); }}
                className={`${ui.card} space-y-3 p-4`}
                aria-label="Post a journey update"
              >
                <h2 className="text-sm font-bold">Update the journey</h2>
                <label className={ui.label}>Stage
                  <select value={stageDraft} onChange={(event) => setStageDraft(event.target.value)} className={`${ui.input} mt-1`}>
                    {TRIP_STAGES.slice(currentIndex).map((stage) => (
                      <option key={stage} value={stage}>{stage === trip.status ? `${stage} (current)` : stage}</option>
                    ))}
                  </select>
                </label>
                <label className={ui.label}>Milestone note
                  <textarea rows={2} maxLength={500} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} placeholder="Volvo booked for Friday 9 PM from Majnu ka Tila." className={`${ui.textarea} mt-1`} />
                </label>
                <label className={ui.label}>Spent so far per person (₹)
                  <input inputMode="numeric" value={budgetDraft} onChange={(event) => setBudgetDraft(event.target.value.replace(/\D/g, '').slice(0, 9))} className={`${ui.input} mt-1`} />
                </label>
                <button type="submit" disabled={Boolean(busy)} className={`${ui.primary} h-11 w-full text-sm`}><Send size={15} />{busy === 'stage' ? 'Posting…' : 'Post update'}</button>
                <p className="text-[11px] text-[#8A8A8A]">Stages only move forward. Companions see every update; your live location is never shared.</p>
              </form>
            )}

            {companionsToRate.length > 0 && (
              <section className={`${ui.card} space-y-3 p-4`} aria-label="Rate your companions">
                <h2 className="flex items-center gap-1.5 text-sm font-bold"><Star size={15} className="text-[#3B82F6]" />How was travelling together?</h2>
                <p className="text-xs text-[#9CA3AF]">Ratings are private. Only an average appears on profiles, helping future travellers trust each other.</p>
                {companionsToRate.map((member) => {
                  const profile = profiles[member.user_id];
                  const rated = myRatings[member.user_id];
                  return (
                    <div key={member.user_id} className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <TravellerAvatar profile={profile} size="h-8 w-8" />
                        <span className="truncate text-sm font-semibold">@{profile?.username || 'companion'}</span>
                      </span>
                      {rated
                        ? <span className="text-xs text-[#9CA3AF]">Rated {rated}★</span>
                        : <StarInput label={`Rate @${profile?.username || 'companion'}`} disabled={Boolean(busy)} onChange={(score) => void rateCompanion(member.user_id, score)} />}
                    </div>
                  );
                })}
              </section>
            )}

            {isCompanion && (
              <section className={`${ui.card} p-4`} aria-label="Companions">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-sm font-bold"><Users size={15} className="text-[#3B82F6]" />Companions</h2>
                  <button type="button" disabled={!trip.group_chat_id} onClick={() => onOpenTripChat?.(trip.group_chat_id)} className={`${ui.secondary} h-8 px-3 text-xs`}>
                    <MessageCircle size={14} />Trip chat
                  </button>
                </div>
                <ul className="space-y-2.5">
                  {members.map((member) => {
                    const profile = profiles[member.user_id];
                    const canRemove = isCreator && member.role === 'member' && trip.status !== 'Trip Completed';
                    return (
                      <li key={member.user_id} className="flex items-center gap-3">
                        <button type="button" onClick={() => onOpenProfile?.(member.user_id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                          <TravellerAvatar profile={profile} size="h-9 w-9" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">@{profile?.username || 'traveller'}</span><VerifiedBadge verified={profile?.is_verified} /></span>
                            <span className="block text-[11px] text-[#9CA3AF]">{member.role === 'creator' ? 'Host' : `Joined ${formatTimestamp(member.joined_at)}`}</span>
                          </span>
                        </button>
                        {canRemove && (
                          <button type="button" disabled={Boolean(busy)} onClick={() => void removeMember(member.user_id)} className={`${ui.danger} h-8 shrink-0 px-2.5 text-[11px]`}>
                            <UserMinus size={13} />{confirmRemoveId === member.user_id ? 'Confirm' : 'Remove'}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {!trip.group_chat_id && <p className="mt-3 text-[11px] text-[#9CA3AF]">The trip chat opens when the first companion is accepted.</p>}
                {!isCreator && trip.status !== 'Trip Completed' && (
                  <button type="button" disabled={Boolean(busy)} onClick={() => void removeMember(userId)} className={`${ui.danger} mt-4 h-9 w-full text-xs`}>
                    <LogOut size={14} />{confirmRemoveId === userId ? 'Tap again to leave this trip' : 'Leave trip'}
                  </button>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
