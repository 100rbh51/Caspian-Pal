// Beside the Reel on laptops: who made it, the place with open trips going there, and comments.
import React, { useEffect, useState } from 'react';
import { MapPin, Send } from 'lucide-react';
import { VerifiedBadge } from '../travelUi';
import { findTrips } from '../search/travelPartners';
import { formatDateRange, perPersonLabel, placeNameOf, seatsLabel, tripTitleOf } from '../tripUtils';
import { tripCoverFor } from '../trips/tripCovers';
import { useHiddenAuthors } from '../hiddenAuthors';
import { userError } from '../userMessages';
import { COMMENT_MAX, fetchReelComments, postReelComment, timeAgo } from './reelsApi';
import { Avatar } from './ReelTiles';

const card = 'rounded-3xl border border-white/10 bg-white/[0.05] p-4 backdrop-blur-xl';

export default function ReelCompanion({ supabase, reel, userId, fallbackUsername, onProfile, onOpenComments, onCount, onExploreTrips, onOpenTrip }) {
  const [data, setData] = useState({ id: '', comments: null, trips: [] });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { hidden } = useHiddenAuthors();
  const reelId = reel?.id || '';
  const place = reel?.location ? placeNameOf(reel.location) : '';
  const commentCount = reel?.comments_count || 0;

  useEffect(() => {
    if (!reelId) return undefined;
    let active = true;
    // A short wait, so scrolling past a Reel costs nothing.
    const timer = window.setTimeout(() => {
      void Promise.all([
        fetchReelComments(reelId, userId),
        place ? findTrips(supabase, { destination: place }) : { trips: [] }
      ]).then(([found, going]) => {
        if (active) setData({ id: reelId, comments: found.error ? 'error' : found.comments, trips: (going.trips || []).slice(0, 2) });
      });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [commentCount, place, reelId, supabase, userId]);

  if (!reel) return null;
  const ready = data.id === reelId;
  const comments = ready && Array.isArray(data.comments)
    ? data.comments.filter((item) => !item.is_hidden && !hidden.has(item.user_id)).slice(-20)
    : null;
  const send = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    const { error: postError } = await postReelComment({ userId, fallbackUsername, reelId, body });
    setBusy(false);
    if (postError) { setError(userError('Your comment could not be posted.', postError)); return; }
    setDraft('');
    onCount(reelId, 1);
  };

  return (
    <aside aria-label="About this Reel" data-reel-companion={reelId} className="flex h-full min-w-0 max-w-[460px] flex-1 flex-col gap-3 py-4 text-cp-ink">
      <div className={card}>
        <button type="button" onClick={() => onProfile?.(reel.user_id)} className="flex min-w-0 items-center gap-2.5 text-left">
          <Avatar person={reel} className="h-10 w-10 text-sm" />
          <span className="flex min-w-0 items-center gap-1 text-[15px] font-bold"><span className="truncate">{reel.username || 'Member'}</span><VerifiedBadge verified={reel.is_verified} size={15} /></span>
        </button>
        {reel.caption && <p className="m-0 mt-2 line-clamp-3 break-words text-[13.5px] leading-relaxed text-cp-ink-2">{reel.caption}</p>}
      </div>
      {place && (
        <div className={card} data-companion-place="">
          <p className="m-0 flex items-center gap-1.5 text-[15px] font-bold"><MapPin size={15} aria-hidden className="text-cp-link" />{place}</p>
          {ready && data.trips.map((trip) => (
            <button key={trip.id} type="button" onClick={() => onOpenTrip?.(trip.id)} className="mt-2.5 flex w-full min-w-0 items-center gap-3 text-left">
              <img src={tripCoverFor(trip.destination, trip.origin_city, trip.cover_url)} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-semibold">{tripTitleOf(trip)}</span>
                <span className="block truncate text-[12px] tabular-nums text-cp-sub">{formatDateRange(trip)} · {perPersonLabel(trip.budget_per_person)} · {seatsLabel(trip)}</span>
              </span>
            </button>
          ))}
          {ready && !data.trips.length && <p className="m-0 mt-2 text-[12.5px] text-cp-sub">No open trips there right now.</p>}
          {onExploreTrips && <button type="button" onClick={() => onExploreTrips(place)} data-companion-explore="" className="mt-3 h-10 w-full rounded-full bg-[#2563EB] text-[13.5px] font-semibold text-white">Explore trips to this place</button>}
        </div>
      )}
      <div className={`${card} flex min-h-0 flex-1 flex-col`} data-companion-comments="">
        <div className="flex items-center justify-between gap-2">
          <h2 className="m-0 text-[15px] font-bold">Comments</h2>
          <button type="button" onClick={() => onOpenComments(reel)} className="text-[12.5px] font-semibold text-cp-link">Open all</button>
        </div>
        <ul className="native-scrollbar-hidden m-0 mt-2 min-h-0 flex-1 list-none space-y-3 overflow-y-auto p-0">
          {!ready && <li className="text-[13px] text-cp-sub">Loading…</li>}
          {ready && data.comments === 'error' && <li className="text-[13px] text-cp-sub">Comments could not load.</li>}
          {comments && !comments.length && <li className="text-[13px] text-cp-sub">No comments yet. Ask about the route.</li>}
          {comments?.map((item) => (
            <li key={item.id} className="flex gap-2.5">
              <Avatar person={item} className="h-7 w-7 text-[11px]" />
              <p className="m-0 min-w-0 break-words text-[13px] leading-snug"><b>{item.username || 'Member'}</b> {item.body}<span className="block text-[11px] text-cp-faint">{timeAgo(item.created_at)}</span></p>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="m-0 mt-2 text-xs text-rose-300">{error}</p>}
        <form onSubmit={send} className="mt-2 flex gap-2">
          <input value={draft} onChange={(event) => setDraft(event.target.value.slice(0, COMMENT_MAX))} placeholder="Add a comment" aria-label="Add a comment" className="cp-input h-10 min-w-0 flex-1 rounded-full px-4 text-[13px]" />
          <button type="submit" aria-label="Post comment" disabled={!draft.trim() || busy} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white disabled:opacity-40"><Send size={16} aria-hidden /></button>
        </form>
      </div>
    </aside>
  );
}
