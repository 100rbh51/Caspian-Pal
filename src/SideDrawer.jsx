import React, { useEffect, useState } from 'react';
import {
  Bell, Bookmark, ChevronRight, Film, Headset, Info, LifeBuoy, LogOut, Luggage, Route,
  Settings, SlidersHorizontal, UserRound, Users, X
} from 'lucide-react';
import { TravellerAvatar, VerifiedBadge } from './travelUi';

const DRAWER_ITEMS = [
  ['profile', 'My Profile', UserRound],
  ['trips', 'My Trips', Luggage],
  ['reels', 'My Travel Reels', Film],
  ['companions', 'My Companions', Users],
  ['journeys', 'Journey Tracker', Route, 'CP-TRIP IDs'],
  ['saved', 'Saved Trips & Reels', Bookmark],
  ['notifications', 'Notifications', Bell],
  ['preferences', 'Travel Preferences', SlidersHorizontal],
  ['settings', 'Settings & Privacy', Settings],
  ['help', 'Help & Safety Center', LifeBuoy],
  ['about', 'About Us', Info],
  ['contact', 'Contact Us', Headset]
];

// Grouped like a native settings list so the 12 destinations scan quickly.
const DRAWER_GROUPS = [
  ['Travel', ['profile', 'trips', 'reels', 'companions', 'journeys']],
  ['Activity', ['saved', 'notifications']],
  ['Preferences', ['preferences', 'settings']],
  ['Support', ['help', 'about', 'contact']]
];
const DRAWER_BY_KEY = Object.fromEntries(DRAWER_ITEMS.map((item) => [item[0], item]));

const countLabel = (value) => (value === null ? '–' : value > 999 ? `${(value / 1000).toFixed(1)}k` : value);

// Slide-over menu opened from the profile photo in the top-left of the header.
function SideDrawer({
  open, supabase, currentUser, profile, unreadCount = 0, onClose, onOpenProfileCounter, onSelect, onLogout
}) {
  const userId = currentUser?.id || '';
  const [counts, setCounts] = useState({ trips: null, followers: null, following: null });

  useEffect(() => {
    if (!open || !userId) return undefined;
    let active = true;
    const head = { count: 'exact', head: true };
    void Promise.all([
      supabase.from('trip_members').select('trip_id', head).eq('user_id', userId),
      supabase.from('follows').select('follower_id', head).eq('following_id', userId).eq('status', 'accepted'),
      supabase.from('follows').select('following_id', head).eq('follower_id', userId).eq('status', 'accepted')
    ]).then(([tripsResult, followersResult, followingResult]) => {
      if (!active) return;
      setCounts({
        trips: tripsResult.error ? null : tripsResult.count || 0,
        followers: followersResult.error ? null : followersResult.count || 0,
        following: followingResult.error ? null : followingResult.count || 0
      });
    });
    return () => { active = false; };
  }, [open, supabase, userId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const name = profile?.full_name || currentUser?.name || 'Traveller';
  const username = profile?.username || currentUser?.username || '';

  return (
    <div className={`absolute inset-0 z-[84] ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <button
        type="button"
        tabIndex={open ? 0 : -1}
        aria-label="Close menu"
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-md transition-[opacity,visibility] duration-300 ${open ? 'visible opacity-100' : 'invisible opacity-0'}`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className={`absolute inset-y-0 left-0 flex w-[84%] max-w-[330px] flex-col overflow-hidden rounded-r-[28px] border-r border-white/[0.08] bg-[#111111] text-[#F3F4F6] shadow-[24px_0_80px_-12px_rgba(0,0,0,0.85),inset_-1px_0_0_rgba(255,255,255,0.04)] transition-[translate,visibility] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <span aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-[#2563EB]/[0.1] blur-3xl" />
        <div className="relative shrink-0 px-4 pb-4" style={{ paddingTop: 'max(calc(0.75rem + var(--cp-safe-top)), 14px)' }}>
          <div className="flex items-start justify-between gap-2">
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onSelect('profile')} className="flex min-w-0 items-center gap-3 rounded-2xl text-left transition-transform duration-150 active:scale-[0.98]">
              <span className="cp-story-ring shrink-0 rounded-full p-[2px] shadow-[0_0_18px_rgba(37,99,235,0.3)]">
                <TravellerAvatar profile={{ ...profile, avatar_url: profile?.avatar_url || currentUser?.avatar_url, username }} size="h-14 w-14" className="ring-2 ring-[#111111]" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-base font-bold tracking-[-0.02em]"><span className="truncate">{name}</span><VerifiedBadge verified={profile?.is_verified} size={15} /></span>
                {username && <span className="block truncate text-xs text-[#9CA3AF]">@{username}</span>}
              </span>
            </button>
            <button type="button" tabIndex={open ? 0 : -1} aria-label="Close menu" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#9CA3AF] transition hover:bg-white/[0.1] hover:text-[#F3F4F6] active:scale-90"><X size={17} /></button>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-1.5">
            {[['trips', 'Trips'], ['followers', 'Followers'], ['following', 'Following']].map(([key, label]) => (
              <button key={key} type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter(key)} className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-1 py-2 text-center transition duration-150 hover:bg-white/[0.06] active:scale-95">
                <span className="block text-[15px] font-extrabold tabular-nums tracking-[-0.02em]">{countLabel(counts[key])}</span>
                <span className="block text-[10px] font-medium text-[#9CA3AF]">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <nav aria-label="Menu" className="native-scrollbar-hidden relative min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-3 pt-1">
          {DRAWER_GROUPS.map(([group, keys]) => (
            <section key={group} aria-label={group}>
              <h2 className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#8A8A8A]">{group}</h2>
              <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.025]">
                {keys.map((key, index) => {
                  const [, label, Icon, hint] = DRAWER_BY_KEY[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      tabIndex={open ? 0 : -1}
                      onClick={() => onSelect(key)}
                      className={`group flex w-full items-center gap-3 px-3 py-2.5 text-left transition duration-150 hover:bg-white/[0.04] active:bg-[#2563EB]/[0.08] ${index ? 'border-t border-white/[0.05]' : ''}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/[0.1] text-[#60A5FA] transition group-active:scale-90">
                        <Icon size={17} />
                      </span>
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
                        <span className="truncate">{label}</span>
                        {hint && <span className="shrink-0 rounded-md border border-[#2563EB]/30 bg-[#2563EB]/10 px-1 py-px font-mono text-[9px] font-bold text-[#3B82F6]">{hint}</span>}
                      </span>
                      {key === 'notifications' && unreadCount > 0 && (
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#2563EB] px-1.5 text-[10px] font-bold tabular-nums text-white">{unreadCount > 99 ? '99+' : unreadCount}</span>
                      )}
                      <ChevronRight size={15} className="shrink-0 text-[#4B5563] transition group-hover:translate-x-0.5 group-hover:text-[#9CA3AF]" />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </nav>

        <div className="relative shrink-0 border-t border-white/[0.06] px-3 pt-3" style={{ paddingBottom: 'max(0.875rem, var(--cp-safe-bottom))' }}>
          <button type="button" tabIndex={open ? 0 : -1} onClick={onLogout} className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-sm font-bold text-rose-300 transition duration-150 hover:bg-rose-500/[0.16] hover:text-rose-200 active:scale-[0.98]">
            <LogOut size={17} />Logout
          </button>
        </div>
      </aside>
    </div>
  );
}

// Memoized: App re-renders often (typing, overlays) while the drawer stays mounted and hidden.
export default React.memo(SideDrawer);
