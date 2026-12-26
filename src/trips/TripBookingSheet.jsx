import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { formatMoney } from '../tripMoney';
import { useMonetization } from '../monetization/AdSlotConfig';
import { feeBreakdown, hostShareOf, percentLabel } from '../monetization/platformFee';

/**
 * Host's share + Caspian Pal's service fee = total per traveller. Renders nothing while the fee is
 * switched off, so the price people see stays the host's own number.
 */
export function TripCostBreakdown({ share, settings, className = '' }) {
  if (!settings?.tripFeeEnabled || !(Number(share) > 0)) return null;
  const parts = feeBreakdown(share, settings.tripFeePercent);
  return (
    <section aria-label="Cost breakdown" data-cost-breakdown="" className={`rounded-2xl bg-cp-raised px-3.5 py-3 ${className}`}>
      <h3 className="m-0 text-[13px] font-semibold text-cp-ink">Cost breakdown</h3>
      <dl className="m-0 mt-2 space-y-1.5 text-[13px] tabular-nums">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-cp-sub">Host trip share</dt>
          <dd className="m-0 text-cp-ink">{formatMoney(parts.share)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="min-w-0 text-cp-sub">Caspian platform and safety fee ({percentLabel(parts.percent)})</dt>
          <dd className="m-0 shrink-0 text-cp-ink">{formatMoney(parts.fee)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 border-t border-cp-line pt-1.5">
          <dt className="font-semibold text-cp-ink">Total per traveller</dt>
          <dd className="m-0 font-bold text-cp-ink" data-cost-total="">{formatMoney(parts.total)}</dd>
        </div>
      </dl>
      <p className="m-0 mt-2 flex items-start gap-1.5 text-xs leading-snug text-cp-sub">
        <ShieldCheck size={13} aria-hidden className="mt-px shrink-0 text-cp-link" />
        The host receives their full share. The fee pays for ID checks, safety tools and support.
      </p>
    </section>
  );
}

/**
 * The "Request to join" sheet: the trip summary, the cost breakdown when the service fee is on,
 * then the request form and a link to the full trip.
 */
export default function TripBookingSheet({ trip, summary, busy = false, onClose, onOpenDetail, showDone = false, children }) {
  const settings = useMonetization();
  return (
    <Sheet title="Request to join" onClose={onClose} busy={busy}>
      <div className="space-y-4 pt-1" data-trip-booking="">
        {summary}
        <TripCostBreakdown share={hostShareOf(trip)} settings={settings} />
        {children}
        <div className="flex items-center justify-between gap-3 pb-1">
          <button type="button" disabled={busy} onClick={() => onOpenDetail(trip.id)} className="text-xs font-semibold text-cp-link disabled:opacity-40">See trip details</button>
          {showDone && (
            <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-9 px-5 text-xs cp-hit`}>Done</button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
