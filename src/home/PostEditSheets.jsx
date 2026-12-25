import React, { useEffect, useState } from 'react';
import { Check, MapPin, Route, Search, UserPlus, X } from 'lucide-react';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { useBackLayer } from '../backStack';
import { userError } from '../userMessages';
import { Avatar } from '../reels/ReelTiles';
import MentionInput from '../reels/MentionInput';
import { fetchMentionSuggestions } from '../reels/reelsApi';
import {
  POST_CAPTION_MAX, POST_LOCATION_MAX, POST_TAG_LIMIT, addPostTags, fetchMyTrips, fetchPostTags,
  removePostTag, updatePostDetails
} from './homeApi';

const tripLabel = (trip) => [trip?.title, trip?.destination].filter(Boolean).join(' · ');

/**
 * Pick people to tag: suggestions start with people you follow, and typing searches everyone who
 * allows it. Whether a tag is allowed (their "Who can tag" setting, blocks) is checked when it is
 * saved. Up to 20 people.
 */
export function TagPeopleSheet({ userId, selected, onChange, onClose, isActive = true }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState({ key: null, people: [], error: '' });
  useBackLayer(isActive, onClose);
  const wanted = query.trim().replace(/^@/, '').toLowerCase();

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchMentionSuggestions(wanted, userId).then((result) => {
        if (cancelled) return;
        setFound({ key: wanted, people: result.people.filter((person) => person.id !== userId), error: result.error ? userError('People could not be loaded.', result.error) : '' });
      });
    }, wanted ? 160 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, wanted]);

  const chosen = new Set(selected.map((person) => person.id));
  const full = selected.length >= POST_TAG_LIMIT;
  const toggle = (person) => {
    if (chosen.has(person.id)) onChange(selected.filter((item) => item.id !== person.id));
    else if (!full) onChange([...selected, { id: person.id, username: person.username, avatar_url: person.avatar_url || '' }]);
  };
  const loading = found.key !== wanted;

  return (
    <Sheet
      title="Tag people"
      onClose={onClose}
      footer={<button type="button" onClick={onClose} className={`${ui.primary} mb-1 h-11 w-full text-sm`}>Done</button>}
    >
      <label className="relative block">
        <span className="sr-only">Search people</span>
        <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cp-faint" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search people" autoComplete="off" className={`${ui.input} pl-9`} />
      </label>
      {selected.length > 0 && (
        <ul aria-label="Tagged" className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
          {selected.map((person) => (
            <li key={person.id}>
              <button type="button" onClick={() => toggle(person)} aria-label={`Remove ${person.username}`} className="flex h-8 items-center gap-1.5 rounded-full bg-[#2563EB]/15 pl-1 pr-2.5 text-xs font-semibold text-cp-link cp-hit">
                <Avatar person={person} className="h-6 w-6 text-[10px]" />
                {person.username}
                <X size={13} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {full && <p className="m-0 mt-2 text-xs text-cp-sub">You can tag up to {POST_TAG_LIMIT} people.</p>}
      {found.error && <p role="alert" className="m-0 mt-3 text-xs text-rose-300">{found.error}</p>}
      <ul className="m-0 mt-3 list-none space-y-1 p-0" aria-busy={loading}>
        {found.people.map((person) => {
          const on = chosen.has(person.id);
          return (
            <li key={person.id}>
              <button type="button" aria-pressed={on} disabled={!on && full} onClick={() => toggle(person)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left active:bg-white/[0.06] disabled:opacity-50">
                <Avatar person={person} className="h-10 w-10 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-cp-ink">{person.username}</span>
                  {person.full_name && <span className="block truncate text-xs text-cp-sub">{person.full_name}</span>}
                </span>
                <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${on ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/20'}`}>
                  {on && <Check size={14} />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!loading && !found.error && found.people.length === 0 && (
        <p className="m-0 py-6 text-center text-sm text-cp-sub">{wanted ? `No one called ${wanted}.` : 'Search for people to tag.'}</p>
      )}
    </Sheet>
  );
}

/** Link a trip you created or joined to a post, or take the link off. */
export function TripLinkSheet({ userId, value = '', onPick, onClose, isActive = true }) {
  const [state, setState] = useState({ status: 'loading', trips: [], error: '' });
  useBackLayer(isActive, onClose);
  useEffect(() => {
    let cancelled = false;
    void fetchMyTrips(userId).then(({ trips, error }) => {
      if (cancelled) return;
      setState(error
        ? { status: 'error', trips: [], error: userError('Your trips could not be loaded.', error) }
        : { status: 'ready', trips, error: '' });
    });
    return () => { cancelled = true; };
  }, [userId]);

  const row = (trip) => {
    const on = (trip?.id || '') === value;
    return (
      <li key={trip?.id || 'none'}>
        <button type="button" aria-pressed={on} onClick={() => { onPick(trip); onClose(); }} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left active:bg-white/[0.06]">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-cp-link">
            {trip ? <Route size={18} /> : <X size={18} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-cp-ink">{trip ? trip.title || 'Trip' : 'No trip'}</span>
            {trip?.destination && <span className="block truncate text-xs text-cp-sub">{trip.destination}{trip.start_date ? ` · ${new Date(`${trip.start_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</span>}
          </span>
          {on && <Check size={18} aria-hidden className="shrink-0 text-cp-link" />}
        </button>
      </li>
    );
  };

  return (
    <Sheet title="Link a trip" onClose={onClose}>
      {state.status === 'loading' && (
        <div role="status" aria-label="Loading trips" className="space-y-3 py-2">
          {[0, 1, 2].map((item) => <div key={item} className="h-12 animate-pulse rounded-xl bg-white/[0.04]" />)}
        </div>
      )}
      {state.status === 'error' && <p role="alert" className="py-6 text-center text-sm text-rose-300">{state.error}</p>}
      {state.status === 'ready' && (
        <>
          <p className="m-0 mb-2 text-xs text-cp-sub">People who open the post can go to the trip.</p>
          <ul className="m-0 list-none space-y-1 p-0">
            {value && row(null)}
            {state.trips.map(row)}
          </ul>
          {state.trips.length === 0 && <p className="m-0 py-6 text-center text-sm text-cp-sub">Trips you create or join show up here.</p>}
        </>
      )}
    </Sheet>
  );
}

/**
 * Edit your post: caption (with @mention suggestions), place, trip link and the people tagged.
 * onSaved gets the new caption, location, trip and tags.
 */
export function EditPostSheet({ post, userId, onSaved, onClose, isActive = true }) {
  const [caption, setCaption] = useState(post.caption || '');
  const [location, setLocation] = useState(post.location || '');
  const [trip, setTrip] = useState(post.trip || (post.trip_id ? { id: post.trip_id } : null));
  const [tags, setTags] = useState({ status: 'loading', original: [], people: [] });
  const [picker, setPicker] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useBackLayer(isActive && !picker, () => { if (!busy) onClose(); });

  useEffect(() => {
    let cancelled = false;
    void fetchPostTags([post.id]).then(({ tags: found, error: tagError }) => {
      if (cancelled) return;
      if (tagError) setError(userError('Tagged people could not be loaded.', tagError));
      setTags({ status: tagError ? 'error' : 'ready', original: found, people: found });
    });
    return () => { cancelled = true; };
  }, [post.id]);

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const { post: saved, error: saveError } = await updatePostDetails({ postId: post.id, caption, location, tripId: trip?.id || null });
    if (saveError) {
      setBusy(false);
      setError(userError('Your changes could not be saved.', saveError));
      return;
    }
    let tagged = tags.original;
    let tagProblem = '';
    if (tags.status === 'ready') {
      const before = new Set(tags.original.map((person) => person.id));
      const after = new Set(tags.people.map((person) => person.id));
      const removed = tags.original.filter((person) => !after.has(person.id));
      const added = tags.people.filter((person) => !before.has(person.id));
      await Promise.all(removed.map((person) => removePostTag(post.id, person.id)));
      const { refused } = await addPostTags(post.id, added);
      if (refused.length) {
        tagProblem = `${refused.map((person) => person.username).join(', ')} could not be tagged. They may not allow tags from you.`;
      }
      // Read back what was saved: a new tag may wait for the person's approval.
      const fresh = await fetchPostTags([post.id]);
      if (!fresh.error) tagged = fresh.tags;
    }
    setBusy(false);
    onSaved({
      caption: saved?.caption ?? caption.trim(),
      location: saved?.location ?? (location.trim() || null),
      trip_id: saved?.trip_id ?? trip?.id ?? null,
      edited_at: saved?.edited_at ?? post.edited_at ?? null,
      trip: trip?.title ? trip : null,
      tagged: tagged.filter((person) => person.status !== 'pending')
    }, tagProblem);
  };

  return (
    <>
      <Sheet
        title="Edit post"
        onClose={onClose}
        busy={busy}
        footer={(
          <div className="mb-1 flex gap-2">
            <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
            <button type="submit" form="cp-edit-post" disabled={busy} className={`${ui.primary} h-11 flex-1 text-sm`}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        )}
      >
        <form id="cp-edit-post" onSubmit={(event) => void save(event)} className="space-y-4 pt-1">
          <label className={ui.label}>Caption
            <MentionInput
              multiline
              userId={userId}
              value={caption}
              onChange={setCaption}
              maxLength={POST_CAPTION_MAX}
              rows={4}
              placeholder="Write a caption. Use @ to mention someone."
              className={`${ui.textarea} mt-1`}
            />
          </label>
          <label className={ui.label}>Location
            <span className="relative mt-1 block">
              <MapPin size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cp-faint" />
              <input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={POST_LOCATION_MAX} placeholder="Add a place" className={`${ui.input} pl-9`} />
            </span>
          </label>
          <div className="space-y-2">
            <button type="button" onClick={() => setPicker('tags')} disabled={tags.status !== 'ready'} className={`${ui.secondary} h-11 w-full justify-between px-3 text-sm disabled:opacity-60`}>
              <span className="flex min-w-0 items-center gap-2"><UserPlus size={16} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">Tag people</span></span>
              <span className="min-w-0 truncate text-xs font-normal text-cp-sub">{tags.status === 'loading' ? <span role="status" aria-label="Loading" className="cp-skeleton inline-block h-3 w-14 rounded-full align-middle" /> : tags.people.length ? `${tags.people.length} tagged` : 'None'}</span>
            </button>
            <button type="button" onClick={() => setPicker('trip')} className={`${ui.secondary} h-11 w-full justify-between px-3 text-sm`}>
              <span className="flex min-w-0 items-center gap-2"><Route size={16} aria-hidden className="shrink-0 text-cp-link" /><span className="truncate">Link a trip</span></span>
              <span className="min-w-0 truncate text-xs font-normal text-cp-sub">{trip ? tripLabel(trip) || 'Linked' : 'None'}</span>
            </button>
          </div>
          {tags.people.some((person) => person.status === 'pending') && (
            <p className="m-0 text-xs text-cp-sub">Some tags wait for the person to approve them.</p>
          )}
          {error && <p role="alert" className="m-0 text-xs text-rose-300">{error}</p>}
        </form>
      </Sheet>
      {picker === 'tags' && (
        <TagPeopleSheet userId={userId} selected={tags.people} onChange={(people) => setTags((current) => ({ ...current, people }))} onClose={() => setPicker('')} />
      )}
      {picker === 'trip' && <TripLinkSheet userId={userId} value={trip?.id || ''} onPick={setTrip} onClose={() => setPicker('')} />}
    </>
  );
}
