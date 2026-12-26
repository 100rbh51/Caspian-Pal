import { equalShare, estimateTotalOf, fromPaise, groupSizeOf, toPaise } from '../tripMoney';

// The trip service fee: a percentage on top of the host's per-person share. It only shows when the
// team switches it on (app_monetization_settings.trip_fee_enabled), which should wait until trips
// can be booked and paid in the app: until then travellers pay hosts directly and there is no fee.

/** { share, fee, total, percent } in rupees for a per-person share and a fee percentage. */
export function feeBreakdown(share, percent) {
  const base = Math.max(0, toPaise(share));
  const rate = Math.min(Math.max(Number(percent) || 0, 0), 20);
  const fee = Math.round((base * rate) / 100);
  return { share: fromPaise(base), fee: fromPaise(fee), total: fromPaise(base + fee), percent: rate };
}

/** "5%" or "2.5%". */
export const percentLabel = (percent) => {
  const value = Number(percent) || 0;
  return `${Number.isInteger(value) ? value : value.toFixed(1).replace(/\.0$/, '')}%`;
};

/** The host's share per traveller, as trip cards show it: the equal share of the estimate, or the budget. */
export function hostShareOf(trip) {
  const total = estimateTotalOf(trip);
  return total ? equalShare(total, groupSizeOf(trip)) : Math.max(0, Number(trip?.budget_per_person) || 0);
}
