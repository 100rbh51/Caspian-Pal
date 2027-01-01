import React, { useEffect, useRef, useState } from 'react';
import {
  Activity, Archive, Bookmark, Coins, IdCard, LifeBuoy, LogOut, MapPin, Moon, Pencil, QrCode, Scale, Settings, ShieldCheck,
  SlidersHorizontal, Sun, Users, X
} from 'lucide-react';
import { TravellerAvatar, VerifiedBadge } from './travelUi';
import { setTheme, useTheme } from './devicePrefs';
import { useBackLayer } from './backStack';
import useDrawerStats, { compactStat } from './drawer/useDrawerStats';
import ProfileShareSheet from './drawer/ProfileShareSheet';
import { formatCoins } from './creatorEarnings';
import { FEATURES } from './featureFlags';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';

// The Account & Travel Hub, in sections: [key, label, icon, the count shown on the row].
// "Help and safety" and "Legal" open a page of their own (drawer/MenuHub.jsx).
const SECTIONS = [
  ['Account', [
    ['edit', 'Edit profile', Pencil],
    ['verify', 'ID verification', IdCard],
    ['share', 'Share profile link', QrCode]
  ]],
  ['Travel', [
    ['saved', 'Saved trips & moments', Bookmark, 'saved'],
    ['companions', 'Companions', Users, 'companions'],
    ['preferences', 'Travel preferences', SlidersHorizontal],
    FEATURES.creatorMonetization && ['earnings', 'Creator studio & earnings', Coins, 'coins']
  ].filter(Boolean)],
  ['History', [
    ['archive', 'Archive', Archive],
    ['activity', 'Your activity', Activity]
  ]],
  ['App', [
    ['settings', 'Settings & privacy', Settings],
    ['help-safety', 'Help and safety', LifeBuoy],
    ['legal', 'Legal', Scale]
  ]]
];

const idStatusPill = (verified) => (verified
  ? { label: 'Verified', Icon: ShieldCheck, tone: 'bg-[#2563EB]/[0.14] text-cp-link', spoken: 'Verified' }
  : { label: 'Not verified', Icon: IdCard, tone: 'bg-white/[0.07] text-cp-sub', spoken: 'Not verified' });

// Your Coins balance as a small pill under the row's label, once it has loaded on this phone.
const coinsStatus = (value) => (value === null || value === undefined ? null : {
  label: `${formatCoins(value)} Coins`,
  Icon: Coins,
  tone: 'bg-[#2563EB]/[0.12] text-cp-link-soft',
  spoken: `${formatCoins(value)} Coins`
});

// A number that has not loaded on this phone yet shows as a soft placeholder, never a dash.
const StatValue = ({ value }) => (value === null || value === undefined
  ? <span aria-hidden className="cp-skeleton inline-block h-3.5 w-5 rounded align-[-2px]" />
  : <span className="font-bold tabular-nums text-cp-ink">{compactStat(value)}</span>);

const DrawerRow = ({ open, id, label, Icon, count = null, status = null, onClick }) => {
  const spoken = [label, count ? `${count}` : '', status?.spoken || ''].filter(Boolean).join(', ');
  return (
    <button
      type="button"
      tabIndex={open ? 0 : -1}
      aria-label={spoken}
      data-drawer-row={id}
      onClick={onClick}
      className="group flex min-h-11 w-full shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left transition duration-150 hover:bg-white/[0.04] active:bg-[#2563EB]/[0.08]"
    >
      <Icon size={19} strokeWidth={1.9} className="shrink-0 text-cp-ink transition group-active:scale-90" />
      {/* The status pill sits beside the label when it fits and drops under it when it doesn't. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="max-w-full truncate text-[14.5px] font-semibold tracking-[-0.01em]">{label}</span>
        {status && (
          <span aria-hidden data-drawer-status="" className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}>
            <status.Icon size={11.5} strokeWidth={2.4} />
            {status.label}
          </span>
        )}
      </span>
      {count > 0 && (
        <span aria-hidden className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-cp-sub">{compactStat(count)}</span>
      )}
    </button>
  );
};

// Slide-over menu opened from the profile photo in the top-left of the header. The profile header
// and the footer stay put; the rows between them scroll.
function SideDrawer({
  open, supabase, currentUser, profile, refreshKey = '', onClose, onOpenProfileCounter, onSelect, onLogout, onToast
}) {
  const userId = currentUser?.id || '';
  const theme = useTheme();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [sharing, setSharing] = useState(false);
  // The confirmation and the share sheet belong to this opening of the menu.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setConfirmLogout(false);
      setSharing(false);
    }
  }
  const { stats } = useDrawerStats({ supabase, userId, open, refreshKey });
  // Each opening starts at the top of the rows.
  const navRef = useRef(null);
  useEffect(() => {
    if (open && navRef.current) navRef.current.scrollTo({ top: 0, behavior: 'instant' });
  }, [open]);

  // Android back and Escape: the logout question first, then the menu (the share sheet has its own).
  useBackLayer(open && !sharing, onClose);
  useBackLayer(open && confirmLogout, () => setConfirmLogout(false));

  const name = profile?.full_name || profile?.username || 'Traveller';
  const username = profile?.username || '';
  const city = String(profile?.city || '').trim();
  const lightTheme = theme === 'light';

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
        className={`absolute inset-y-0 left-0 flex w-[304px] max-w-[84%] flex-col overflow-hidden rounded-r-[24px] border-r border-white/[0.08] bg-cp-card text-cp-ink shadow-[8px_0_24px_rgba(0,0,0,0.35)] transition-[translate,visibility] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
      >
        <div className="relative shrink-0 border-b border-white/[0.06] px-4 pb-2" style={{ paddingTop: 'max(calc(0.75rem + var(--cp-safe-top)), 14px)' }}>
          <div className="flex items-start justify-between gap-2">
            <button type="button" tabIndex={open ? 0 : -1} aria-label="My profile" onClick={() => onSelect('profile')} className="rounded-full transition-transform duration-150 active:scale-95">
              <TravellerAvatar profile={{ ...profile, username }} size="h-14 w-14" />
            </button>
            <div className="-mr-1.5 flex shrink-0 items-center gap-1">
              <button type="button" tabIndex={open ? 0 : -1} aria-label="Close menu" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub transition hover:bg-white/[0.1] hover:text-cp-ink active:scale-90">
                <X size={19} />
              </button>
            </div>
          </div>
          <button type="button" tabIndex={open ? 0 : -1} onClick={() => onSelect('profile')} className="mt-2.5 block max-w-full text-left" data-drawer-identity="">
            <span className="flex items-center gap-1 text-[17px] font-extrabold leading-tight tracking-[-0.02em]"><span className="truncate">{name}</span><VerifiedBadge verified={profile?.is_verified} size={18} /></span>
            {username && <span className="mt-0.5 block truncate text-sm text-cp-sub">{username}</span>}
            {city && <span className="mt-1 flex items-center gap-1 text-xs text-cp-faint"><MapPin size={12} aria-hidden className="shrink-0" /><span className="truncate">{city}</span></span>}
          </button>
          <div className="mt-0.5 flex items-center gap-1 text-[13px]" data-drawer-counts="">
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter('following')} className="-ml-1 inline-flex h-11 items-center gap-1 rounded-lg px-1 hover:bg-white/[0.04]">
              <StatValue value={stats.following} /> <span className="text-cp-sub">Following</span>
            </button>
            <span aria-hidden className="text-cp-faint">·</span>
            <button type="button" tabIndex={open ? 0 : -1} onClick={() => onOpenProfileCounter('followers')} className="inline-flex h-11 items-center gap-1 rounded-lg px-1 hover:bg-white/[0.04]">
              <StatValue value={stats.followers} /> <span className="text-cp-sub">Followers</span>
            </button>
          </div>
        </div>

        <nav ref={navRef} aria-label="Menu" data-drawer-nav="" className="native-scrollbar-hidden no-scrollbar relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-1.5 py-1.5">
          {SECTIONS.map(([heading, rows]) => (
            <div key={heading} role="group" aria-label={heading} data-drawer-section={heading} className="mb-2 flex shrink-0 flex-col rounded-2xl border border-white/[0.07] p-1">
              <p aria-hidden className="m-0 px-3 pb-0.5 pt-1.5 text-[12px] font-bold text-cp-sub">{heading}</p>
              {rows.map(([key, label, Icon, stat]) => (
                <DrawerRow
                  key={key}
                  open={open}
                  id={key}
                  label={label}
                  Icon={Icon}
                  count={stat && stat !== 'coins' ? stats[stat] : null}
                  status={stat === 'coins' ? coinsStatus(stats.coins) : key === 'verify' ? idStatusPill(profile?.is_verified) : null}
                  onClick={() => (key === 'share' ? setSharing(true) : onSelect(key))}
                />
              ))}
            </div>
          ))}
        </nav>

        <div className="relative shrink-0 border-t border-white/[0.06] px-3 pt-2.5" style={{ paddingBottom: 'max(0.625rem, var(--cp-safe-bottom))' }}>
          <div role="radiogroup" aria-label="Appearance" data-theme-toggle={theme} className="grid grid-cols-2 gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] p-1">
            {[['light', 'Light mode', Sun], ['dark', 'Dark mode', Moon]].map(([value, label, Icon]) => {
              const on = (value === 'light') === lightTheme;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={open ? 0 : -1}
                  onClick={() => { if (!on) setTheme(value); }}
                  className={`flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-semibold transition-colors duration-150 ${on ? 'bg-[#2563EB] text-white shadow-sm' : 'text-cp-sub hover:text-cp-ink'} cp-hit`}
                >
                  <Icon size={15} strokeWidth={2} aria-hidden className="shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={() => setConfirmLogout(true)}
            className="mt-1.5 flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-cp-danger transition duration-150 hover:bg-rose-500/[0.08] active:bg-rose-500/[0.12]"
          >
            <LogOut size={19} strokeWidth={1.9} className="shrink-0" />
            <span className="text-[14.5px] font-semibold">Sign out</span>
          </button>
          <p className="m-0 px-3 pt-0.5 text-[11px] text-cp-faint" data-app-version="">Caspian Pal · v{APP_VERSION}</p>
        </div>

        {confirmLogout && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50 px-4 cp-fade-in">
            <section role="alertdialog" aria-modal="true" aria-labelledby="cp-logout-title" aria-describedby="cp-logout-text" className="w-full rounded-2xl border border-white/[0.08] bg-cp-card p-5 text-center shadow-[0_12px_32px_rgba(0,0,0,0.35)] cp-pop-in">
              <h2 id="cp-logout-title" className="text-base font-bold">Sign out of Caspian Pal?</h2>
              <p id="cp-logout-text" className="mt-1.5 text-sm text-cp-sub">You can sign back in any time. Your trips and messages stay saved.</p>
              <div className="mt-5 space-y-2">
                <button type="button" autoFocus onClick={() => { setConfirmLogout(false); onLogout(); }} className="flex h-11 w-full items-center justify-center rounded-xl bg-rose-600 text-sm font-bold text-white transition active:scale-[0.98]">Sign out</button>
                <button type="button" onClick={() => setConfirmLogout(false)} className="flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.1] text-sm font-semibold text-cp-ink transition active:scale-[0.98]">Cancel</button>
              </div>
            </section>
          </div>
        )}
      </aside>
      {open && sharing && <ProfileShareSheet profile={profile} onClose={() => setSharing(false)} onToast={onToast} />}
    </div>
  );
}

// Memoized: App re-renders often (typing, overlays) while the drawer stays mounted and hidden.
export default React.memo(SideDrawer);
