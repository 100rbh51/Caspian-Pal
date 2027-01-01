// The right side of Messages on laptops before a chat is opened. Nothing opens by itself, so no
// message is marked as read until the traveller chooses a chat.
import React, { useEffect, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { formatDateRange, placeNameOf } from '../tripUtils';

const heading = 'm-0 pb-2.5 text-[15px] font-semibold text-cp-ink';
const row = 'flex w-full min-w-0 items-center gap-3 rounded-2xl border border-cp-line bg-cp-card p-3 text-left transition hover:border-[#2563EB]/60';
const face = 'flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-cp-raised text-sm font-bold text-cp-ink';

export default function ChatLauncher({ supabase, groups, people, onOpenGroup, onOpenPerson, onFind }) {
  const [trips, setTrips] = useState(() => new Map());
  const ids = groups.map((group) => group.id).join(',');
  useEffect(() => {
    if (!ids) return undefined;
    let active = true;
    void supabase.from('trips').select('group_chat_id,destination,start_date,end_date').in('group_chat_id', ids.split(','))
      .then(({ data }) => { if (active) setTrips(new Map((data || []).map((trip) => [trip.group_chat_id, trip]))); });
    return () => { active = false; };
  }, [ids, supabase]);
  // Trip chats first.
  const chats = [...groups].sort((a, b) => Number(trips.has(b.id)) - Number(trips.has(a.id))).slice(0, 6);

  return (
    <div data-chat-launcher="" className="native-scrollbar-hidden min-w-0 flex-1 overflow-y-auto px-8 py-8">
      <div className="mx-auto max-w-[640px]">
        <h2 className="m-0 text-2xl font-bold tracking-[-0.02em] text-cp-ink">Start a conversation</h2>
        <p className="m-0 mt-1 text-sm text-cp-sub">Plan with your trip group or message a companion.</p>

        <section aria-label="Trip group chats" className="pt-6">
          <h3 className={heading}>Trip group chats</h3>
          {chats.length ? (
            <ul className="m-0 grid list-none gap-2.5 p-0 min-[1280px]:grid-cols-2">
              {chats.map((group) => {
                const trip = trips.get(group.id);
                const name = group.name || group.members.map((member) => member.profile?.username).filter(Boolean).join(', ');
                return (
                  <li key={group.id} className="min-w-0">
                    <button type="button" onClick={() => onOpenGroup(group.id)} className={row}>
                      <span className={face}>{group.avatar_url ? <img src={group.avatar_url} alt="" className="h-full w-full object-cover" /> : <Users size={19} aria-hidden />}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-cp-ink">{name}</span>
                        <span className="block truncate text-xs text-cp-sub">{trip ? `${placeNameOf(trip.destination)} · ${formatDateRange(trip)}` : `${group.members.length} members`}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="m-0 text-sm text-cp-sub">A trip chat appears here once a companion joins your trip, or you join one.</p>}
        </section>

        <section aria-label="Companions" className="pt-6">
          <h3 className={heading}>People you chat with</h3>
          {people.length > 0 && (
            <ul className="m-0 grid list-none gap-2.5 p-0 min-[1280px]:grid-cols-2">
              {people.slice(0, 8).map(({ id, profile, online }) => (
                <li key={id} className="min-w-0">
                  <button type="button" onClick={() => onOpenPerson(id)} className={row}>
                    <span className={face}>{profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="h-full w-full object-cover" /> : (profile?.username || '?').slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-cp-ink">{profile?.username || profile?.full_name || 'Member'}</span>
                      <span className="block truncate text-xs text-cp-sub">{online ? 'Active now' : 'Send a message'}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={onFind} className="mt-2.5 inline-flex h-10 items-center gap-2 rounded-full bg-[#2563EB] px-4 text-[13px] font-semibold text-white">
            <Search size={15} aria-hidden />Search for someone to message
          </button>
        </section>
      </div>
    </div>
  );
}
