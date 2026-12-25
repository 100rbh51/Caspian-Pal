import React, { useEffect, useState } from 'react';
import { Hash, History, Music2, Search, SlidersHorizontal, X } from 'lucide-react';
import ReelsIcon from '../ReelsIcon';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import {
  DAILY_LIMITS, DURATIONS, FEED_MODES, categoryChoices, categoryLabel, compactCount, fetchReelsTrending, loadMutedCreators,
  parseHashtags, unmuteCreator
} from './reelsApi';

/** The bar over the feed: For you, Following and Fresh, then Customize feed and Your Reels
 *  (create, saved, watch history and Creator studio). */
export function ReelsTopBar({ mode, onMode, filters, onClearFilter, onCustomize, onHub }) {
  const chips = [
    filters.category !== 'all' && { key: 'category', label: categoryLabel(filters.category) },
    filters.duration !== 'all' && { key: 'duration', label: DURATIONS.find((item) => item.id === filters.duration)?.label },
    filters.hashtag && { key: 'hashtag', label: `#${filters.hashtag}` }
  ].filter(Boolean);
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-30 px-3"
      style={{ paddingTop: 'max(calc(0.5rem + var(--cp-safe-top)), 12px)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div role="tablist" aria-label="Reels feed" className="pointer-events-auto flex min-w-0 items-center gap-0.5 rounded-full bg-black/40 p-1 backdrop-blur-md">
          {FEED_MODES.map((item) => {
            const selected = item.id === mode;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onMode(item.id)}
                className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 ${selected ? 'bg-white text-black' : 'text-white/85 active:bg-white/10'} cp-hit`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={chips.length ? `Customize feed, ${chips.length} filter${chips.length === 1 ? '' : 's'} on` : 'Customize feed'}
            aria-haspopup="dialog"
            onClick={onCustomize}
            className="relative flex h-10 w-10 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md transition-transform active:scale-90 cp-hit"
          >
            <SlidersHorizontal size={19} />
            {chips.length > 0 && <span aria-hidden className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#2563EB] ring-2 ring-black/60" />}
          </button>
          <button
            type="button"
            aria-label="Your Reels"
            aria-haspopup="dialog"
            onClick={onHub}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-md transition-transform active:scale-90 cp-hit"
          >
            <ReelsIcon size={19} />
          </button>
        </div>
      </div>
      {chips.length > 0 && (
        <div className="native-scrollbar-hidden pointer-events-auto mt-2 flex gap-1.5 overflow-x-auto">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => onClearFilter(chip.key)}
              aria-label={`Remove filter ${chip.label}`}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white/90 pl-3 pr-2 text-xs font-semibold text-black cp-hit"
            >
              {chip.label} <X size={13} aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const Chip = ({ selected, onClick, children, role = 'checkbox' }) => (
  <button
    type="button"
    role={role}
    aria-checked={selected}
    onClick={onClick}
    className={`h-8 rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 ${
      selected ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.06] text-cp-ink'
    } cp-hit`}
  >
    {children}
  </button>
);

const Section = ({ title, note, children }) => (
  <section className="border-t border-white/[0.06] py-4 first:border-t-0 first:pt-1">
    <h3 className="m-0 text-sm font-bold text-cp-ink">{title}</h3>
    {note && <p className="m-0 mt-0.5 text-xs leading-relaxed text-cp-sub">{note}</p>}
    <div className="mt-3">{children}</div>
  </section>
);

const reelsCount = (count) => `${compactCount(count)} Reel${count === 1 ? '' : 's'}`;

/** Discover: find a hashtag, or pick one of the hashtags and tracks used most lately. */
function DiscoverSection({ activeTag, onHashtag, onAudio }) {
  const [trending, setTrending] = useState({ status: 'loading', hashtags: [], audio: [] });
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchReelsTrending().then(({ hashtags, audio, error, missing }) => {
      if (cancelled) return;
      setTrending({ status: error && !missing ? 'error' : 'ready', hashtags, audio });
    });
    return () => { cancelled = true; };
  }, []);

  const searchTag = parseHashtags(search)[0] || '';
  const submit = (event) => {
    event.preventDefault();
    if (searchTag) onHashtag(searchTag);
  };
  const nothing = trending.status === 'ready' && !trending.hashtags.length && !trending.audio.length;

  return (
    <Section title="Discover" note="Trending in Reels from the last 30 days.">
      <form onSubmit={submit} className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Find a hashtag</span>
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-cp-faint" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={60}
            enterKeyHint="search"
            placeholder="Find a hashtag"
            className="cp-input h-10 w-full rounded-full pl-9 pr-3 text-sm"
          />
        </label>
        <button type="submit" disabled={!searchTag} className={`${ui.primary} h-10 px-4 text-sm cp-hit`}>Show</button>
      </form>

      {trending.status === 'loading' && (
        <div role="status" aria-label="Loading trending" className="mt-3 flex gap-2">
          {[0, 1, 2].map((item) => <span key={item} className="h-8 w-20 animate-pulse rounded-full bg-white/[0.06]" />)}
        </div>
      )}
      {trending.status === 'error' && <p className="m-0 mt-3 text-xs text-rose-300">Trending could not load.</p>}
      {nothing && <p className="m-0 mt-3 text-xs text-cp-sub">Nothing trending yet. Hashtags and audio from new Reels show up here.</p>}

      {trending.hashtags.length > 0 && (
        <div className="mt-3">
          <h4 className="m-0 text-xs font-semibold text-cp-sub">Trending hashtags</h4>
          <div className="mt-2 flex flex-wrap gap-2">
            {trending.hashtags.map((item) => (
              <button
                key={item.tag}
                type="button"
                aria-pressed={activeTag === item.tag}
                aria-label={`#${item.tag}, ${reelsCount(item.reels)}`}
                onClick={() => onHashtag(item.tag)}
                className={`inline-flex h-8 max-w-full items-center gap-1 rounded-full px-3 text-[13px] font-semibold transition-colors duration-150 ${
                  activeTag === item.tag ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.06] text-cp-ink'
                } cp-hit`}
              >
                <Hash size={13} aria-hidden className="shrink-0 opacity-70" />
                <span className="truncate">{item.tag}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {trending.audio.length > 0 && (
        <div className="mt-3">
          <h4 className="m-0 text-xs font-semibold text-cp-sub">Trending audio</h4>
          <div className="native-scrollbar-hidden -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
            {trending.audio.map((item) => (
              <button
                key={`${item.name}|${item.artist || ''}`}
                type="button"
                aria-label={`Audio: ${item.name}${item.artist ? ` by ${item.artist}` : ''}, ${reelsCount(item.reels)}`}
                onClick={() => onAudio(item)}
                className="flex w-44 shrink-0 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] p-2 text-left active:bg-white/[0.08]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/20 text-[#60A5FA]"><Music2 size={16} aria-hidden /></span>
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-cp-ink">{item.name}</span>
                  <span className="block truncate text-[11px] text-cp-sub">{item.artist ? `${item.artist} · ` : ''}{reelsCount(item.reels)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}

const limitLabel = (minutes) => (minutes === 0 ? 'Off' : minutes < 60 ? `${minutes} min` : minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes / 60} h`);

/** Customize feed: Discover (hashtag search, trending hashtags and audio), filters for this
 *  session, and interests, hidden topics, muted creators, data saver, a daily limit and a reset,
 *  saved to the account. */
export function CustomizeFeedSheet({ userId, filters, onFilters, prefs, onPrefs, onReset, onUnmuted, onHistory, onHashtag, onAudio, onClose }) {
  const [muted, setMuted] = useState({ status: 'loading', creators: [] });
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadMutedCreators(userId).then(({ creators, error }) => {
      if (cancelled) return;
      setMuted({ status: error && !creators.length ? 'error' : 'ready', creators });
    });
    return () => { cancelled = true; };
  }, [userId]);

  const toggleIn = (list, id) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

  const unmute = async (creator) => {
    setMuted((current) => ({ ...current, creators: current.creators.filter((item) => item.id !== creator.id) }));
    const { error } = await unmuteCreator(userId, creator.id);
    if (error) setMuted((current) => ({ ...current, creators: [...current.creators, creator] }));
    else onUnmuted(creator);
  };

  const reset = async () => {
    setResetting(true);
    const ok = await onReset();
    setResetting(false);
    if (ok) setConfirmReset(false);
  };

  // Older categories stay listed while a filter or saved setting still uses one, so it can be undone.
  const categories = categoryChoices(filters.category, prefs.preferred, prefs.hidden);

  return (
    <Sheet
      title="Customize feed"
      onClose={onClose}
      busy={resetting}
      footer={<button type="button" onClick={onClose} className={`${ui.primary} mb-1 h-11 w-full text-sm`}>Done</button>}
    >
      {onHashtag && onAudio && <DiscoverSection activeTag={filters.hashtag} onHashtag={onHashtag} onAudio={onAudio} />}

      <Section title="Category">
        <div role="radiogroup" aria-label="Category" className="flex flex-wrap gap-2">
          <Chip role="radio" selected={filters.category === 'all'} onClick={() => onFilters({ category: 'all' })}>All</Chip>
          {categories.map((item) => (
            <Chip key={item.id} role="radio" selected={filters.category === item.id} onClick={() => onFilters({ category: item.id })}>{item.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Length">
        <div role="radiogroup" aria-label="Length" className="flex flex-wrap gap-2">
          {DURATIONS.map((item) => (
            <Chip key={item.id} role="radio" selected={filters.duration === item.id} onClick={() => onFilters({ duration: item.id })}>{item.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Select interests" note="Reels about these come first in For you.">
        <div className="flex flex-wrap gap-2" aria-label="Interests">
          {categories.filter((item) => !prefs.hidden.includes(item.id)).map((item) => (
            <Chip key={item.id} selected={prefs.preferred.includes(item.id)} onClick={() => onPrefs({ preferred: toggleIn(prefs.preferred, item.id) })}>{item.label}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Hide topics" note="You won't see these unless you pick the category above.">
        <div className="flex flex-wrap gap-2" aria-label="Hidden topics">
          {categories.map((item) => (
            <Chip
              key={item.id}
              selected={prefs.hidden.includes(item.id)}
              onClick={() => onPrefs({
                hidden: toggleIn(prefs.hidden, item.id),
                preferred: prefs.preferred.filter((id) => id !== item.id)
              })}
            >
              {item.label}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Muted creators">
        {muted.status === 'loading' && <div role="status" aria-label="Loading muted creators" className="space-y-2"><span className="cp-skeleton block h-10 rounded-xl" /><span className="cp-skeleton block h-10 w-4/5 rounded-xl" /></div>}
        {muted.status === 'error' && <p className="m-0 text-xs text-rose-300">Muted creators could not load.</p>}
        {muted.status === 'ready' && muted.creators.length === 0 && <p className="m-0 text-xs text-cp-sub">No one. Mute a creator from a reel's ⋮ menu.</p>}
        {muted.creators.length > 0 && (
          <ul className="m-0 list-none space-y-2 p-0">
            {muted.creators.map((creator) => (
              <li key={creator.id} className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-sm font-bold text-white">
                  {creator.avatar_url ? <img decoding="async" src={creator.avatar_url} alt="" className="h-full w-full object-cover" /> : (creator.username || 'M').slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-cp-ink">{creator.username || 'Member'}</span>
                <button type="button" onClick={() => void unmute(creator)} className={`${ui.secondary} h-8 px-3 text-xs cp-hit`}>Unmute</button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Watch history" note="Reels you have watched. Remove some, or clear it all.">
        <button type="button" onClick={onHistory} className={`${ui.secondary} h-10 w-full text-sm`}><History size={16} aria-hidden /> See watch history</button>
      </Section>

      <Section title="Data saver" note="Loads one reel at a time instead of getting the next one ready.">
        <button
          type="button"
          role="switch"
          aria-checked={prefs.dataSaver}
          aria-label="Data saver"
          onClick={() => onPrefs({ dataSaver: !prefs.dataSaver })}
          className={`relative h-7 w-12 rounded-full transition-colors duration-150 ${prefs.dataSaver ? 'bg-[#2563EB]' : 'bg-white/15'} cp-hit`}
        >
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform duration-150 ${prefs.dataSaver ? 'translate-x-6' : 'translate-x-1'}`} style={{ left: 0 }} />
        </button>
      </Section>

      <Section title="Daily time limit" note="A reminder when you reach it. Time is counted on this device.">
        <div role="radiogroup" aria-label="Daily time limit" className="flex flex-wrap gap-2">
          {DAILY_LIMITS.map((minutes) => (
            <Chip key={minutes} role="radio" selected={prefs.dailyLimit === minutes} onClick={() => onPrefs({ dailyLimit: minutes })}>{limitLabel(minutes)}</Chip>
          ))}
        </div>
      </Section>

      <Section title="Reset recommendations" note="Starts For you fresh: your watch history, likes and saves stop counting, and interests and Not interested choices are cleared. Hidden topics and muted creators stay.">
        {confirmReset ? (
          <div className="flex gap-2">
            <button type="button" disabled={resetting} onClick={() => setConfirmReset(false)} className={`${ui.secondary} h-10 flex-1 text-sm`}>Cancel</button>
            <button type="button" disabled={resetting} onClick={() => void reset()} className={`${ui.danger} h-10 flex-1 text-sm`}>{resetting ? 'Resetting…' : 'Reset'}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmReset(true)} className={`${ui.danger} h-10 w-full text-sm`}>Reset recommendations</button>
        )}
      </Section>
    </Sheet>
  );
}
