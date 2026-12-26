// Public communities (listSuggestedCommunities in communitiesApi.js): only communities whose admins
// explicitly switched on "Public community", with one-tap Join. Members-only communities never come
// back from the database here. Only what a card needs comes back (name, region or interest,
// description, photo, member count); the chat stays members only.
//
// On Home (variant "home") this is the Communities tab for a traveller in no community yet: an
// intro with Create a travel community, any public communities and, while there are none, starter
// ideas that open Create community filled in. In the Community tab (variant "list") it is only the
// public communities, under your own, and nothing at all while there are none.
import React, { useCallback, useEffect, useState } from 'react';
import { MessagesSquare, Plus, ShieldCheck, Users } from 'lucide-react';
import { COMMUNITY_STARTERS, joinCommunity, joinErrorText, listSuggestedCommunities } from './communitiesApi';
import { safeWebUrl } from './richMessages';

const membersLabel = (count) => `${count || 0} ${count === 1 ? 'member' : 'members'}`;
const HEADING = 'm-0 pb-2 pt-5 text-[11px] font-semibold uppercase tracking-wide text-cp-faint';

function CommunityBadge({ community, muted = false }) {
  const letters = String(community?.name || '').trim().split(/\s+/).slice(0, 2).map((word) => word[0] || '').join('').toUpperCase();
  const photo = safeWebUrl(community?.avatar_url || '');
  return (
    <span aria-hidden className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-sm font-extrabold tracking-wide ${muted ? 'bg-white/[0.06] text-cp-sub' : 'bg-[#2563EB]/15 text-cp-link'}`}>
      {photo ? <img src={photo} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" /> : letters || <Users size={18} />}
    </span>
  );
}

export default function SuggestedCommunities({ supabase, variant = 'home', reloadKey = 0, onJoined, onStart, onVerify, onToast }) {
  const [state, setState] = useState({ status: 'loading', communities: [], missing: false });
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    const result = await listSuggestedCommunities(supabase, 8);
    if (result.error) console.warn('Suggested communities could not load:', result.error.message);
    setState((previous) => ({
      status: result.error ? 'error' : 'ready',
      // Keep what was shown if a refresh fails.
      communities: result.error ? previous.communities : result.communities,
      missing: result.missing
    }));
  }, [supabase]);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- showing suggestions loads them.
    void load();
  }, [load, reloadKey]);

  const dropCard = (id) => setState((previous) => ({ ...previous, communities: previous.communities.filter((item) => item.id !== id) }));

  const join = async (community) => {
    if (busyId) return;
    if (!community.can_join) {
      onVerify?.();
      return;
    }
    setBusyId(community.id);
    const result = await joinCommunity(supabase, community.id);
    setBusyId('');
    if (result.error) {
      console.warn('Join community error:', result.error);
      onToast?.(joinErrorText(result.error, result.migrationPending), 'err');
      const text = result.error.code === 'P0001' ? String(result.error.message || '') : '';
      // The database knows best: a verified-only community asks for an ID check, and one that is
      // no longer open to you leaves the list.
      if (/verif/i.test(text)) setState((previous) => ({ ...previous, communities: previous.communities.map((item) => (item.id === community.id ? { ...item, can_join: false } : item)) }));
      else if (/open to join/i.test(text)) dropCard(community.id);
      return;
    }
    dropCard(community.id);
    onToast?.(`You joined ${result.community.name}.`);
    onJoined?.(result.community);
  };

  const card = (community) => {
    const busy = busyId === community.id;
    return (
      <li key={community.id} data-suggested-community={community.name} className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-cp-card px-3.5 py-3">
        <CommunityBadge community={community} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate text-sm font-bold text-cp-ink">{community.name}</span>
            {community.verified_only && <ShieldCheck size={14} aria-label="Verified travellers only" className="shrink-0 text-cp-link" />}
          </span>
          <span className="block truncate text-xs text-cp-sub">{[community.tag, membersLabel(community.member_count)].filter(Boolean).join(' · ')}</span>
          {community.description && <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-cp-faint">{community.description}</span>}
        </span>
        <button
          type="button"
          data-join-community={community.name}
          aria-label={community.can_join ? `Join ${community.name}` : `Verify your ID to join ${community.name}`}
          disabled={Boolean(busyId)}
          onClick={() => void join(community)}
          className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition active:scale-95 disabled:opacity-60 cp-hit ${community.can_join ? 'bg-[#2563EB] text-white' : 'bg-white/[0.07] text-cp-ink'}`}
        >
          {busy ? 'Joining…' : community.can_join ? 'Join' : 'Verify to join'}
        </button>
      </li>
    );
  };

  const list = state.communities;
  const loading = state.status === 'loading' && !list.length;

  if (variant === 'list') {
    if (!list.length) return null;
    return (
      <section aria-label="Public communities" data-suggested-communities="list" className="pt-2">
        <p className="m-0 px-4 pb-1.5 pt-3 text-[13px] font-bold">Public communities</p>
        <ul className="m-0 list-none space-y-2 px-3 py-0">{list.map(card)}</ul>
      </section>
    );
  }

  const showStarters = !loading && !list.length;
  return (
    <section aria-label="Find a travel community" data-suggested-communities="home" className="px-4 pb-6 pt-1">
      <div className="rounded-2xl border border-white/[0.08] bg-cp-card p-4">
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><MessagesSquare size={19} /></span>
          <div className="min-w-0">
            <h2 className="m-0 text-[15px] font-bold text-cp-ink">Find your travel community</h2>
            <p className="m-0 mt-0.5 text-xs leading-relaxed text-cp-sub">Start one for your favourite place and add your travel companions. Only members see it unless you make it public.</p>
          </div>
        </div>
        <button
          type="button"
          data-create-travel-community=""
          onClick={() => onStart?.(null)}
          className="mt-3.5 flex h-11 w-full items-center justify-center gap-1.5 rounded-full bg-[#2563EB] text-sm font-bold text-white transition active:scale-[0.98]"
        >
          <Plus size={17} strokeWidth={2.6} aria-hidden /> Create a travel community
        </button>
      </div>

      {(loading || list.length > 0) && <h3 className={HEADING}>Public communities</h3>}
      {loading && (
        <div role="status" aria-label="Loading public communities" className="space-y-2">
          <span aria-hidden className="cp-skeleton block h-[72px] rounded-2xl" />
          <span aria-hidden className="cp-skeleton block h-[72px] rounded-2xl" />
        </div>
      )}
      {list.length > 0 && <ul className="m-0 list-none space-y-2 p-0">{list.map(card)}</ul>}

      {showStarters && (
        <>
          <h3 className={HEADING}>Start one of these</h3>
          <p data-starter-note="" className="m-0 mb-2 text-xs leading-snug text-cp-sub">
            {state.status === 'error'
              ? <>Public communities couldn’t load. <button type="button" onClick={() => void load()} className="font-semibold text-cp-link-soft">Try again</button></>
              : 'No public community to join yet. Pick an idea and change anything before you create it.'}
          </p>
          <ul className="m-0 list-none space-y-2 p-0">
            {COMMUNITY_STARTERS.map((starter) => (
              <li key={starter.name}>
                <button
                  type="button"
                  data-community-starter={starter.name}
                  aria-label={`Start ${starter.name}`}
                  onClick={() => onStart?.(starter)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-white/[0.14] px-3.5 py-3 text-left transition active:scale-[0.99]"
                >
                  <CommunityBadge community={starter} muted />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-cp-ink">{starter.name}</span>
                    <span className="block truncate text-xs text-cp-sub">{starter.tag}</span>
                    <span className="mt-0.5 line-clamp-1 text-xs text-cp-faint">{starter.description}</span>
                  </span>
                  <span aria-hidden className="shrink-0 rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-bold text-cp-ink">Start</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
