// "Help and safety" and "Legal", the two side-drawer rows that gather the smaller screens. Each
// row opens its screen over this one, so Back returns here.
import React from 'react';
import { BookOpen, ChevronRight, CircleHelp, FileText, Lightbulb, LifeBuoy, Lock, Route, ShieldCheck } from 'lucide-react';
import DrawerScreen from './DrawerScreen';

// [key the drawer's select handler knows, label, icon]
const HUBS = {
  help: {
    title: 'Help and safety',
    rows: [
      ['safety', 'Safety Centre', LifeBuoy],
      ['help', 'Help Centre', CircleHelp],
      ['support-trips', 'Trip & verification help', Route],
      ['support-feedback', 'Bugs and suggestions', Lightbulb],
      ['support-safety', 'Safety and privacy', ShieldCheck]
    ]
  },
  legal: {
    title: 'Legal',
    rows: [
      ['privacy', 'Privacy Policy', Lock],
      ['terms', 'Terms of Service', FileText],
      ['other-legal', 'Other legal', BookOpen]
    ]
  }
};

export default function MenuHub({ hub, onClose, onSelect }) {
  const { title, rows } = HUBS[hub] || HUBS.help;
  return (
    <DrawerScreen title={title} onClose={onClose}>
      <nav aria-label={title} data-menu-hub={hub} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {rows.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            data-drawer-row={key}
            onClick={() => onSelect(key)}
            className="flex min-h-13 w-full items-center gap-3.5 rounded-2xl px-3 py-3 text-left transition duration-150 hover:bg-white/[0.04] active:bg-[#2563EB]/[0.08]"
          >
            <Icon size={20} strokeWidth={1.9} aria-hidden className="shrink-0 text-cp-ink-2" />
            <span className="min-w-0 flex-1 text-[15px] font-semibold text-cp-ink">{label}</span>
            <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
          </button>
        ))}
      </nav>
    </DrawerScreen>
  );
}
