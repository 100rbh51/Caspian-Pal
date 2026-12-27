import React from 'react';
import { Heart, Menu, Plus, UserRound } from 'lucide-react';

const LOGO_SRC = `${import.meta.env.BASE_URL}app-logo.png`;

const badgeText = (count) => (count > 9 ? '9+' : count);

function RailButton({ label, name = label, active = false, badge = 0, dot = false, children, ...props }) {
  return (
    <button type="button" aria-label={name} title={label} aria-current={active ? 'page' : undefined} className="cp-rail-item" {...props}>
      <span className="cp-rail-icon">
        {children}
        {badge > 0 && <span aria-hidden className={dot ? 'cp-rail-dot' : 'cp-rail-badge'}>{dot ? null : badgeText(badge)}</span>}
      </span>
      <span aria-hidden className="cp-rail-label">{label}</span>
    </button>
  );
}

/** The left navigation of the desktop layout. `items` are the phone dock's own tabs. */
export default function SideRail({ items, tab, onSelect, onHome, notificationCount, onNotifications, onCreate, onProfile, onMenu, menuOpen, avatar }) {
  return (
    <nav aria-label="Main navigation" data-side-rail="" className="cp-rail">
      <button type="button" className="cp-rail-item cp-rail-brand" aria-label="Caspian home" onClick={onHome}>
        <span className="cp-rail-icon"><img src={LOGO_SRC} alt="" width="32" height="32" className="h-8 w-8 rounded-[9px] object-cover" /></span>
        <span aria-hidden className="cp-rail-label text-[19px] font-extrabold tracking-[-0.02em]">Caspian</span>
      </button>
      {items.map(({ key, label, Icon, badge = 0, dot = false, badgeLabel }) => (
        <RailButton
          key={key}
          data-nav={key}
          label={key === 'home' ? 'Feed' : label}
          name={badge && badgeLabel ? `${label}, ${badgeLabel(badge)}` : key === 'home' ? 'Feed' : label}
          active={tab === key}
          badge={badge}
          dot={dot}
          onClick={() => onSelect(key)}
        >
          <Icon size={24} strokeWidth={1.75} filled={tab === key} />
        </RailButton>
      ))}
      <RailButton label="Notifications" name={notificationCount > 0 ? `Notifications, ${notificationCount} new` : 'Notifications'} aria-haspopup="dialog" badge={notificationCount} onClick={onNotifications} data-rail="notifications">
        <Heart size={24} strokeWidth={1.75} />
      </RailButton>
      <RailButton label="Create" name="Host a trip or create" aria-haspopup="dialog" onClick={onCreate} data-rail="create">
        <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#2563EB] text-white"><Plus size={19} strokeWidth={2.5} /></span>
      </RailButton>
      <div className="mt-auto flex flex-col gap-1">
        <RailButton label="Profile" active={tab === 'profile'} onClick={onProfile} data-rail="profile">
          <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-cp-raised">{avatar || <UserRound size={18} />}</span>
        </RailButton>
        <RailButton label="Menu" name="Open menu" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={onMenu} data-rail="menu">
          <Menu size={24} strokeWidth={1.75} />
        </RailButton>
      </div>
    </nav>
  );
}
