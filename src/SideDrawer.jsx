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

const countLabel = (value) => (value === null ? '–' : value > 999 ? `${(value / 1000).toFixed(1)}k` : value);

// Slide-over menu opened from the profile photo in the top-left of the header.
export default function SideDrawer({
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
        className={`absolute inset-0 bg-black/60 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className={`absolute inset-y-0 left-0 flex w-[84%] max-w-[330px] flex-col border-r border-[#242B38] bg-[#141821] text-[#F3F4F6] shadow-2xl transition-transform duration-200 ease-out ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="safe-top-header shrink-0 border-b border-[#242B38] px-4 pb-4" style={{ backgroundColor: '#141821' }}>
          <div className="flex items-start justify-between gap-2">
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onSelect('profile')} className="flex min-w-0 items-center gap-3 text-left">
              <TravellerAvatar profile={{ ...profile, avatar_url: profile?.avatar_url || currentUser?.avatar_url, username }} size="h-14 w-14" className="ring-2 ring-[#F59E0B]/60" />
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-base font-bold"><span className="truncate">{name}</span><VerifiedBadge verified={profile?.is_verified} size={15} /></span>
                {username && <span className="block truncate text-xs text-[#9CA3AF]">@{username}</span>}
              </span>
            </button>
            <button type="button" tabIndex={open ? 0 : -1} aria-label="Close menu" onClick={onClose} className="rounded-full p-1 text-[#9CA3AF]"><X size={20} /></button>
          </div>
          <div className="mt-4 grid grid-cols-3 divide-x divide-[#242B38] rounded-xl border border-[#242B38] bg-[#0B0E14] py-2 text-center">
            {[['trips', 'Trips'], ['followers', 'Followers'], ['following', 'Following']].map(([key, label]) => (
              <button key={key} type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter(key)} className="px-1">
                <span className="block text-sm font-bold">{countLabel(counts[key])}</span>
                <span className="block text-[10px] text-[#9CA3AF]">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <nav aria-label="Menu" className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto py-2">
          {DRAWER_ITEMS.map(([key, label, Icon, hint]) => (
            <button
              key={key}
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => onSelect(key)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04] active:bg-[#F59E0B]/10"
            >
              <Icon size={19} className="shrink-0 text-[#F59E0B]" />
              <span className="min-w-0 flex-1 text-sm font-medium">
                {label}
                {hint && <span className="ml-1.5 rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1 py-px font-mono text-[9px] font-bold text-[#F59E0B]">{hint}</span>}
              </span>
              {key === 'notifications' && unreadCount > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F59E0B] px-1.5 text-[10px] font-bold text-[#0B0E14]">{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
              <ChevronRight size={15} className="shrink-0 text-[#3A4354]" />
            </button>
          ))}
        </nav>

        <div className="shrink-0 border-t border-[#242B38] p-4" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }}>
          <button type="button" tabIndex={open ? 0 : -1} onClick={onLogout} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 text-sm font-bold text-white transition active:scale-[0.98]">
            <LogOut size={17} />Logout
          </button>
        </div>
      </aside>
    </div>
  );
}
