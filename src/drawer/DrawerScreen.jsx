import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useBackLayer } from '../backStack';
import useEdgeFade from './useEdgeFade';

/**
 * A full-screen page opened from the side drawer: Back, a title (and a line under it), optional
 * actions on the right, then the page. Android back and Escape close it while `backActive` is on;
 * anything opened on top of it (a player, a sheet) handles Back first.
 */
export default function DrawerScreen({ title, subtitle = '', label = '', onClose, actions = null, backActive = true, children }) {
  useBackLayer(backActive, onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label={label || title} data-drawer-screen="" className="cp-fade-in absolute inset-0 z-[87] flex flex-col bg-cp-bg text-cp-ink">
      <header className="safe-top-header flex shrink-0 items-center gap-1.5 border-b border-white/[0.06] px-2 pb-2">
        <button
          type="button"
          aria-label="Back"
          onClick={onClose}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-cp-ink transition hover:bg-white/[0.05] active:scale-90 active:bg-white/[0.08]"
        >
          <ArrowLeft size={21} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="m-0 truncate text-lg font-bold leading-tight tracking-[-0.02em]">{title}</h1>
          {subtitle && <p className="m-0 mt-0.5 truncate text-xs text-cp-sub">{subtitle}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}

/** A count in a small rounded pill, for tabs and headers. */
export const CountPill = ({ value, active = false }) => (
  <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-white/[0.07] text-cp-sub'}`}>{value}</span>
);

/** A row of tabs under a screen header; each tab is [id, label, count]. */
export function ScreenTabs({ label, tabs, value, onChange }) {
  const ref = useEdgeFade(value);
  return (
    <div ref={ref} role="tablist" aria-label={label} className="cp-edge-fade native-scrollbar-hidden flex shrink-0 gap-1.5 overflow-x-auto overscroll-x-contain px-3 py-2.5">
      {tabs.map(([id, text, count]) => {
        const on = id === value;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(id)}
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-150 ${on ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.03] text-cp-ink-2 hover:text-cp-ink'} cp-hit`}
          >
            {text}
            {count !== undefined && count !== null && <CountPill value={count} active={on} />}
          </button>
        );
      })}
    </div>
  );
}
