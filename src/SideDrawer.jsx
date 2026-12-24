import React, { useEffect, useState } from 'react';
import {
  Bookmark, CircleHelp, LogOut, Luggage, Moon, Settings, SlidersHorizontal, Sun, UserRound, Users, X
} from 'lucide-react';
import ReelsIcon from './ReelsIcon';
import { TravellerAvatar, VerifiedBadge } from './travelUi';
import { toggleTheme, useTheme } from './devicePrefs';

const NAV_ITEMS = [
  ['profile', 'My profile', UserRound],
  ['trips', 'My trips', Luggage],
  ['reels', 'My Reels', ReelsIcon],
  ['companions', 'Companions', Users],
  ['saved', 'Saved trips and Reels', Bookmark],
  ['preferences', 'Travel preferences', SlidersHorizontal]
];
const SUPPORT_ITEMS = [
  ['settings', 'Settings and privacy', Settings],
  ['help', 'Help & safety', CircleHelp]
];

const countLabel = (value) => (value === null ? '–' : value > 9999 ? `${Math.round(value / 1000)}k` : value > 999 ? `${(value / 1000).toFixed(1)}k` : value);

const DrawerRow = ({ open, label, Icon, onClick }) => (
  <button
    type="button"
    tabIndex={open ? 0 : -1}
    onClick={onClick}
    className="group flex min-h-11 w-full shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition duration-150 hover:bg-white/[0.04] active:bg-[#2563EB]/[0.08]"
  >
    <Icon size={19} strokeWidth={1.9} className="shrink-0 text-cp-ink transition group-active:scale-90" />
    <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold tracking-[-0.01em]">{label}</span>
  </button>
);

// Slide-over menu opened from the profile photo in the top-left of the header.
function SideDrawer({
  open, supabase, currentUser, profile, onClose, onOpenProfileCounter, onSelect, onLogout
}) {
  const userId = currentUser?.id || '';
  const theme = useTheme();
  const [counts, setCounts] = useState({ followers: null, following: null });
  const [confirmLogout, setConfirmLogout] = useState(false);
  // The confirmation belongs to this opening of the menu.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setConfirmLogout(false);
  }

  useEffect(() => {
    if (!open || !userId) return undefined;
    let active = true;
    const head = { count: 'exact', head: true };
    void Promise.all([
      supabase.from('follows').select('follower_id', head).eq('following_id', userId).eq('status', 'accepted'),
      supabase.from('follows').select('following_id', head).eq('follower_id', userId).eq('status', 'accepted')
    ]).then(([followersResult, followingResult]) => {
      if (!active) return;
      setCounts({
        followers: followersResult.error ? null : followersResult.count || 0,
        following: followingResult.error ? null : followingResult.count || 0
      });
    });
    return () => { active = false; };
  }, [open, supabase, userId]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (confirmLogout) setConfirmLogout(false);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmLogout, onClose, open]);

  const name = profile?.full_name || currentUser?.name || 'Traveller';
  const username = profile?.username || currentUser?.username || '';
  const lightTheme = theme === 'light';
  const ThemeIcon = lightTheme ? Moon : Sun;

  return (
    <div className={`absolute inset-0 z-[84] ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <button
        type="button"
        tabIndex={open ? 0 : -1}
        aria-label="Close menu"
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 transition-[opacity,visibility] duration-300 ${open ? 'visible opacity-100' : 'invisible opacity-0'}`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        data-side-drawer=""
        className={`absolute inset-y-0 left-0 flex w-[270px] max-w-[74%] flex-col overflow-hidden rounded-r-[24px] border-r border-white/[0.08] bg-cp-card text-cp-ink shadow-[8px_0_24px_rgba(0,0,0,0.35)] transition-[translate,visibility] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className="relative shrink-0 px-4 pb-3" style={{ paddingTop: 'max(calc(0.75rem + var(--cp-safe-top)), 14px)' }}>
          <div className="flex items-start justify-between gap-2">
            <button type="button" tabIndex={open ? 0 : -1} aria-label="My profile" onClick={() => onSelect('profile')} className="rounded-full transition-transform duration-150 active:scale-95">
              <TravellerAvatar profile={{ ...profile, avatar_url: profile?.avatar_url || currentUser?.avatar_url, username }} size="h-11 w-11" />
            </button>
            <button type="button" tabIndex={open ? 0 : -1} aria-label="Close menu" onClick={onClose} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90 cp-hit"><X size={17} /></button>
          </div>
          <button type="button" tabIndex={open ? 0 : -1} onClick={() => onSelect('profile')} className="mt-2.5 block max-w-full text-left">
            <span className="flex items-center gap-1 text-[16px] font-extrabold leading-tight tracking-[-0.02em]"><span className="truncate">{name}</span><VerifiedBadge verified={profile?.is_verified} size={15} /></span>
            {username && <span className="mt-0.5 block truncate text-sm text-cp-sub">{username}</span>}
          </button>
          <div className="mt-2 flex items-center gap-1.5 text-[13px]" data-drawer-counts="">
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter('following')} className="rounded-md hover:underline">
              <span className="font-bold tabular-nums text-cp-ink">{countLabel(counts.following)}</span> <span className="text-cp-sub">Following</span>
            </button>
            <span aria-hidden className="text-cp-faint">·</span>
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter('followers')} className="rounded-md hover:underline">
              <span className="font-bold tabular-nums text-cp-ink">{countLabel(counts.followers)}</span> <span className="text-cp-sub">Followers</span>
            </button>
          </div>
        </div>

        {/* The rows spread over the full height between the profile header and the footer. */}
        <nav aria-label="Menu" data-drawer-nav="" className="native-scrollbar-hidden relative flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-1.5 py-1">
          {NAV_ITEMS.map(([key, label, Icon]) => (
            <DrawerRow key={key} open={open} label={label} Icon={Icon} onClick={() => onSelect(key)} />
          ))}
          <div role="separator" className="mx-3 h-px shrink-0 bg-white/[0.08]" />
          {SUPPORT_ITEMS.map(([key, label, Icon]) => (
            <DrawerRow key={key} open={open} label={label} Icon={Icon} onClick={() => onSelect(key)} />
          ))}
        </nav>

        <div className="relative shrink-0 px-1.5 pt-1.5" style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}>
          <div className="px-3 pb-1">
            <button
              type="button"
              tabIndex={open ? 0 : -1}
              aria-label={lightTheme ? 'Switch to Dark mode' : 'Switch to Light mode'}
              title={lightTheme ? 'Dark mode' : 'Light mode'}
              data-theme-toggle={theme}
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] text-cp-ink transition duration-150 hover:bg-white/[0.06] active:scale-90 cp-hit"
            >
              <ThemeIcon size={18} strokeWidth={1.9} />
            </button>
          </div>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={() => setConfirmLogout(true)}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-cp-danger transition duration-150 hover:bg-rose-500/[0.08] active:bg-rose-500/[0.12]"
          >
            <LogOut size={19} strokeWidth={1.9} className="shrink-0" />
            <span className="text-[14.5px] font-semibold">Log out</span>
          </button>
        </div>

        {confirmLogout && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50 px-4 cp-fade-in">
            <section role="alertdialog" aria-modal="true" aria-labelledby="cp-logout-title" aria-describedby="cp-logout-text" className="w-full rounded-2xl border border-white/[0.08] bg-cp-card p-5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.35)] cp-pop-in">
              <h2 id="cp-logout-title" className="text-base font-bold">Log out of Caspian Pal?</h2>
              <p id="cp-logout-text" className="mt-1.5 text-sm text-cp-sub">You can sign back in any time. Your trips and messages stay saved.</p>
              <div className="mt-5 space-y-2">
                <button type="button" autoFocus onClick={() => { setConfirmLogout(false); onLogout(); }} className="flex h-11 w-full items-center justify-center rounded-xl bg-rose-600 text-sm font-bold text-white transition active:scale-[0.98]">Log out</button>
                <button type="button" onClick={() => setConfirmLogout(false)} className="flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.1] text-sm font-semibold text-cp-ink transition active:scale-[0.98]">Cancel</button>
              </div>
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}

// Memoized: App re-renders often (typing, overlays) while the drawer stays mounted and hidden.
export default React.memo(SideDrawer);
