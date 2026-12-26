import React from 'react';
import { CheckCircle2, Clock3, IdCard, ShieldCheck } from 'lucide-react';

// The travel badges under a profile's name: where the ID check stands and how many trips the
// person has finished. Both profiles use them, so they read the same everywhere.

const chip = 'inline-flex h-7 max-w-full shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold';

/**
 * status: 'verified', 'pending' (an ID is with the team), 'none', or '' while it loads (nothing
 * shows). On your own profile "none" is a button that starts the check.
 */
export function IdStatusChip({ status = '', own = false, onVerify = null }) {
  if (status === 'verified') {
    return <span data-id-status="verified" className={`${chip} bg-emerald-500/10 text-emerald-300`}><ShieldCheck size={14} aria-hidden className="shrink-0" /><span className="truncate">ID verified</span></span>;
  }
  if (status === 'pending' && own) {
    return <span data-id-status="pending" className={`${chip} bg-white/[0.08] text-cp-ink`}><Clock3 size={14} aria-hidden className="shrink-0" /><span className="truncate">ID in review</span></span>;
  }
  if (status !== 'none' && status !== 'pending') return null;
  if (own && typeof onVerify === 'function') {
    return (
      <button type="button" data-id-status="none" onClick={onVerify} className={`${chip} bg-[#2563EB]/[0.12] text-cp-link transition active:scale-95 cp-hit`}>
        <IdCard size={14} aria-hidden className="shrink-0" /><span className="truncate">Verify your ID</span>
      </button>
    );
  }
  // Someone else's ID that is not verified yet (a check in review counts as not verified).
  return <span data-id-status="none" className={`${chip} bg-white/[0.06] text-cp-sub`}><IdCard size={14} aria-hidden className="shrink-0" /><span className="truncate">ID not verified</span></span>;
}

/** "3 trips completed", or nothing before the count loads or while it is zero. */
export function CompletedTripsChip({ count = null, onClick = null }) {
  const value = Number(count);
  if (!Number.isFinite(value) || value <= 0) return null;
  const label = `${value} ${value === 1 ? 'trip' : 'trips'} completed`;
  const body = <><CheckCircle2 size={14} aria-hidden className="shrink-0" /><span className="truncate tabular-nums">{label}</span></>;
  return typeof onClick === 'function'
    ? <button type="button" data-completed-trips="" onClick={onClick} className={`${chip} bg-white/[0.06] text-cp-ink-2 transition active:scale-95 cp-hit`}>{body}</button>
    : <span data-completed-trips="" className={`${chip} bg-white/[0.06] text-cp-ink-2`}>{body}</span>;
}
