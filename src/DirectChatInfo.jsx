// "Chat info" for a one-to-one chat, full height inside the app frame (the same layout as Group and
// Community info): who it is with, four quick actions (Profile, Search, Mute, Theme), what was shared
// (Media, Trips & posts, Files & links), the chat's settings (notifications, vanish mode, theme and
// wallpaper), then Block and Delete chat. Opened from the chat header and its ••• menu.
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Ban, Bell, BellOff, ChevronRight, Eye, Palette, Search, Trash2, UserRound } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { TravellerAvatar } from './travelUi';
import SharedChatContent from './SharedChatContent';

// An on/off switch drawn inside a row button (the row carries role="switch").
const SwitchKnob = ({ on }) => (
  <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ${on ? 'left-[22px]' : 'left-0.5'}`} />
  </span>
);

export default function DirectChatInfo({
  supabase, userId, profile, partnerId, online = false, muted, vanishMode, appearance, backRef, isHidden,
  onClose, onViewProfile = null, onSearch, onToggleMute, onToggleVanish, onOpenTheme, onBlock, onDelete, onShowMessage, onOpenTrip = null
}) {
  const name = profile?.full_name || profile?.username || 'Traveller';
  const handle = profile?.username && profile.username !== name ? profile.username : '';

  // Android back and Escape close this screen (sheets over it handle their own first).
  useEffect(() => {
    backRef.current = onClose;
  });
  useEffect(() => () => { backRef.current = null; }, [backRef]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) backRef.current?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [backRef]);

  const rowClass = 'flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]';
  const sectionLabel = 'm-0 px-5 pb-2 pt-6 text-[12px] font-bold uppercase tracking-[0.07em] text-zinc-500';
  const quickAction = (label, Icon, onSelect, disabled = false) => (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      data-quick-action={label}
      className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/[0.06] bg-cp-card px-1 py-3 text-[12px] font-semibold text-cp-ink transition active:scale-95 disabled:opacity-40"
    >
      <Icon size={21} strokeWidth={2} aria-hidden className="text-cp-link" />
      {label}
    </button>
  );

  return createPortal(
    <div className={`${APP_FRAME} z-[140] flex flex-col bg-black text-white`} data-direct-info="">
      <header className="cp-chat-top relative z-10 flex shrink-0 items-center bg-black pb-1 pl-1 pr-1.5">
        <button type="button" aria-label="Back to chat" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/10 active:bg-white/15 cp-hit"><ArrowLeft size={22} /></button>
        <h1 className="m-0 min-w-0 flex-1 truncate pl-1 text-[17px] font-bold tracking-[-0.01em]">Chat info</h1>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>
        <section aria-label="Chat with" className="flex flex-col items-center px-6 pb-1 pt-2 text-center">
          <span className="relative">
            <TravellerAvatar profile={profile} size="h-[96px] w-[96px]" className="text-3xl" />
            {online && <i aria-hidden className="absolute bottom-1 right-1 h-4 w-4 rounded-full border-[3px] border-black bg-emerald-500" />}
          </span>
          <h2 data-direct-info-title="" className="m-0 mt-3.5 max-w-full break-words text-[22px] font-bold leading-tight tracking-[-0.02em]">{name}</h2>
          {(handle || online) && (
            <p className="m-0 mt-0.5 text-[13px] text-zinc-400">{[handle, online ? 'Active now' : ''].filter(Boolean).join(' · ')}</p>
          )}
        </section>

        <div className="mt-5 grid grid-cols-4 gap-2 px-4" data-direct-quick-actions="">
          {quickAction('Profile', UserRound, onViewProfile, typeof onViewProfile !== 'function')}
          {quickAction('Search', Search, onSearch)}
          {quickAction(muted ? 'Unmute' : 'Mute', muted ? Bell : BellOff, onToggleMute)}
          {quickAction('Theme', Palette, onOpenTheme)}
        </div>

        <SharedChatContent
          supabase={supabase}
          chat={{ kind: 'dm', userId, otherId: partnerId }}
          isHidden={isHidden}
          onShowMessage={onShowMessage}
          onOpenTrip={onOpenTrip}
        />

        <h3 className={sectionLabel}>Chat settings</h3>
        <section aria-label="Chat settings" className="mx-4 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <button type="button" data-chat-wallpaper-row="" onClick={onOpenTheme} className={rowClass}>
            <Palette size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">Theme & wallpaper</span>
              <span className="block truncate text-xs text-zinc-400" data-chat-wallpaper-summary="">{appearance}</span>
            </span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />
          </button>
          <button type="button" role="switch" aria-checked={!muted} aria-label="Notifications" data-direct-mute="" onClick={onToggleMute} className={rowClass}>
            {muted ? <BellOff size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" /> : <Bell size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />}
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">Notifications</span>
              <span className="block text-xs text-zinc-400">{muted ? 'Muted on this device' : 'On'}</span>
            </span>
            <SwitchKnob on={!muted} />
          </button>
          <button type="button" role="switch" aria-checked={vanishMode} aria-label="Vanish mode" data-direct-vanish="" onClick={onToggleVanish} className={rowClass}>
            <Eye size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-zinc-300" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] text-cp-ink">Vanish mode</span>
              <span className="block text-xs text-zinc-400">{vanishMode ? 'On: messages clear when you leave the chat' : 'Off'}</span>
            </span>
            <SwitchKnob on={vanishMode} />
          </button>
        </section>

        <section aria-label="Privacy and support" className="mx-4 mt-5 divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
          <button type="button" data-direct-block="" onClick={onBlock} className={`${rowClass} text-[15px] font-semibold text-rose-400`}>
            <Ban size={20} strokeWidth={1.9} aria-hidden className="shrink-0" />Block {profile?.username || 'this account'}
          </button>
          <button type="button" data-direct-delete="" onClick={onDelete} className={`${rowClass} text-[15px] font-semibold text-rose-400`}>
            <Trash2 size={20} strokeWidth={1.9} aria-hidden className="shrink-0" />Delete chat
          </button>
        </section>
      </div>
    </div>,
    document.body
  );
}
