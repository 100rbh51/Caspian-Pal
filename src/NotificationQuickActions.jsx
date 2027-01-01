// What to do from an empty Notifications list.
import React from 'react';
import { BellRing, Compass, ShieldCheck } from 'lucide-react';

const EMPTY = {
  all: ['Nothing new yet', 'Trip requests, likes, comments and new followers show up here.'],
  trips: ['No trip updates or requests', 'Join requests and follow requests show up here.'],
  safety: ['No safety or ID notices', 'Results of your ID check show up here.']
};

export default function NotificationQuickActions({ filter, verified, onExplore, onVerify, onAlerts }) {
  const [title, note] = EMPTY[filter];
  const actions = [
    [Compass, 'Explore open trips', 'See who is going where', onExplore],
    !verified && [ShieldCheck, 'Complete ID verification', 'Needed to host or join a trip', onVerify],
    [BellRing, 'Manage trip alerts', 'Choose what you are told about', onAlerts]
  ].filter(Boolean);
  return (
    <div className="px-4 py-6" data-notifications-empty="">
      <p className="m-0 text-sm font-semibold text-cp-ink">{title}</p>
      <p className="m-0 mt-1 text-xs text-cp-sub">{note}</p>
      <div className="mt-4 flex flex-col gap-2">
        {actions.map(([Icon, label, detail, run]) => (
          <button key={label} type="button" onClick={run} className="flex w-full items-center gap-3 rounded-2xl border border-cp-line p-3 text-left transition hover:border-[#2563EB]/60">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><Icon size={19} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-cp-ink">{label}</span>
              <span className="block text-xs text-cp-sub">{detail}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
