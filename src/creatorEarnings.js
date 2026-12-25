// Caspian Coins for creators: what the earnings screen shows and does.
// Server side: supabase/migrations/20261231230000_creator_monetization_and_views.sql and
// 20261231240000_creator_full_bank_account.sql (bank account numbers, stored encrypted). Coins come
// only from verified net revenue (35% to the creator, 1 Coin = ₹1); the server checks every
// withdrawal rule itself, so these checks are only for showing them.
import { isMissingSchemaError } from './tripUtils';
import { needsFreshSignIn } from './reauth';

export const COIN_RULES = Object.freeze({
  minSeconds: 15,
  maxSeconds: 180,
  viewSeconds: 10,
  creatorShare: 0.35,
  lockDays: 180,
  minPayout: 500
});

const DAY_MS = 24 * 60 * 60 * 1000;
export const UPI_PATTERN = /^[a-z0-9._-]{2,200}@[a-z][a-z0-9]{1,63}$/;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const ACCOUNT_NUMBER_PATTERN = /^[0-9]{9,18}$/;
// Bank transfers carry the name in English letters.
export const HOLDER_PATTERN = /^[A-Za-z][A-Za-z .'-]*$/;

/** "0012 3456-7890" → "001234567890": spaces and dashes are dropped, leading zeros kept. */
export const cleanAccountNumber = (value) => String(value || '').replace(/[\s-]/g, '');
/** Collapses inner spaces and trims. */
export const cleanHolder = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** 3.5 → "3.50", 12 → "12", 1234.5 → "1,234.50" (Indian grouping). */
export function formatCoins(value) {
  const amount = money(value);
  const fraction = Math.round(Math.abs(amount) * 100) % 100 !== 0;
  return amount.toLocaleString('en-IN', { minimumFractionDigits: fraction ? 2 : 0, maximumFractionDigits: 2 });
}

/** 3.5 → "₹3.50". */
export const formatRupees = (value) => `₹${money(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "23 June 2027", in India time. */
export const longDate = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const shortDate = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** The server's answer, with numbers as numbers and lists always present. */
export function normalizeStudio(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    coinsBalance: money(data.coins_balance),
    lifetimeCoins: money(data.lifetime_coins),
    qualifiedViews: Math.max(0, Number(data.qualified_views_total) || 0),
    startedAt: data.monetization_started_at || null,
    unlockAt: data.unlock_at || null,
    unlocked: data.unlocked === true,
    eligibleReels: Math.max(0, Number(data.eligible_reels) || 0),
    totalReels: Math.max(0, Number(data.total_reels) || 0),
    isVerified: data.is_verified === true,
    upiId: data.upi_id || '',
    bankLast4: data.bank_account_last4 || '',
    bankIfsc: data.bank_ifsc || '',
    bankHolder: data.bank_account_holder || '',
    openPayout: data.open_payout && typeof data.open_payout === 'object'
      ? { ...data.open_payout, amount: money(data.open_payout.amount_inr) }
      : null,
    ledger: (Array.isArray(data.ledger) ? data.ledger : []).map((row) => ({
      ...row,
      coins: money(row.creator_coins),
      net: money(row.net_revenue_inr),
      gross: money(row.gross_inr)
    })),
    payouts: (Array.isArray(data.payouts) ? data.payouts : []).map((row) => ({ ...row, amount: money(row.amount_inr) })),
    serverNow: data.server_now || null
  };
}

/**
 * Where the 180 days stand: { started, day (1 to 180), ratio (0 to 1), daysLeft, unlockAt }.
 * Counts from the server's clock when it was given, so a phone set to the wrong date can't
 * show the wrong day.
 */
export function unlockProgress(studio, nowMs = Date.now()) {
  if (!studio?.startedAt) return { started: false, day: 0, ratio: 0, daysLeft: COIN_RULES.lockDays, unlockAt: null };
  const start = new Date(studio.startedAt).getTime();
  const unlockAt = studio.unlockAt ? new Date(studio.unlockAt).getTime() : start + COIN_RULES.lockDays * DAY_MS;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const elapsed = Math.max(0, now - start);
  const total = Math.max(unlockAt - start, 1);
  const done = studio.unlocked || now >= unlockAt;
  return {
    started: true,
    day: done ? COIN_RULES.lockDays : Math.min(Math.floor(elapsed / DAY_MS) + 1, COIN_RULES.lockDays),
    ratio: done ? 1 : Math.min(elapsed / total, 1),
    daysLeft: done ? 0 : Math.max(Math.ceil((unlockAt - now) / DAY_MS), 1),
    unlockAt: new Date(unlockAt).toISOString()
  };
}

/** The four things a withdrawal needs, each { id, ok }. */
export function withdrawalChecks(studio, progress) {
  const hasPayout = Boolean(studio?.upiId || (studio?.bankLast4 && studio?.bankIfsc));
  return [
    { id: 'days', ok: Boolean(progress?.started && progress.ratio >= 1) },
    { id: 'balance', ok: (studio?.coinsBalance || 0) >= COIN_RULES.minPayout },
    { id: 'id', ok: Boolean(studio?.isVerified) },
    { id: 'payout', ok: hasPayout }
  ];
}

/** A message for the payout form, or '' when it can be saved. Same rules as the server. */
export function payoutDetailsProblem({ method, upi, accountNumber, confirmNumber, ifsc, holder }) {
  if (method === 'upi') {
    const value = String(upi || '').trim().toLowerCase();
    if (!value) return 'Enter your UPI ID.';
    return UPI_PATTERN.test(value) ? '' : 'Enter a UPI ID like yourname@bank.';
  }
  const number = cleanAccountNumber(accountNumber);
  const name = cleanHolder(holder);
  const code = String(ifsc || '').trim().toUpperCase();
  if (!ACCOUNT_NUMBER_PATTERN.test(number)) return 'Enter the full account number: 9 to 18 digits.';
  if (cleanAccountNumber(confirmNumber) !== number) return 'The two account numbers don’t match.';
  if (!IFSC_PATTERN.test(code)) return 'Enter the 11-character IFSC, like ABCD0123456.';
  if (name.length < 2 || name.length > 100 || !HOLDER_PATTERN.test(name)) return 'Enter the name on the bank account in English letters, as the bank has it.';
  return '';
}

export async function loadCreatorStudio(db) {
  const { data, error } = await db.rpc('get_creator_studio');
  if (error) return { studio: null, error, missing: isMissingSchemaError(error) };
  return { studio: normalizeStudio(data), error: null, missing: false };
}

// Errors carry .reauth when the server wants a fresh "Verify it's you".
const failure = (error) => Object.assign(new Error(error?.message || 'Try again.'), {
  code: error?.code || '',
  reauth: needsFreshSignIn(error)
});

/**
 * Saves one payout method; the other is kept by the server. The full account number goes to the
 * server once and never comes back to the phone. Throws with .reauth when a fresh sign-in is needed.
 */
export async function savePayoutDetails(db, { method, upi, accountNumber, ifsc, holder }) {
  const { data, error } = method === 'upi'
    ? await db.rpc('set_creator_upi_id', { p_upi_id: String(upi || '').trim().toLowerCase() })
    : await db.rpc('set_creator_bank_account', {
      p_account_number: cleanAccountNumber(accountNumber),
      p_ifsc: String(ifsc || '').trim().toUpperCase(),
      p_account_holder: cleanHolder(holder)
    });
  if (error) throw failure(error);
  return data;
}

/** Removes one payout method, keeping the other. */
export async function removePayoutMethod(db, method) {
  const { data, error } = method === 'upi'
    ? await db.rpc('set_creator_upi_id', { p_upi_id: '' })
    : await db.rpc('set_creator_bank_account', { p_account_number: '', p_ifsc: '', p_account_holder: '' });
  if (error) throw failure(error);
  return data;
}

/** Withdraws the whole balance (or amount). */
export async function requestPayout(db, amount = null) {
  const { data, error } = await db.rpc('request_creator_payout', { p_amount: amount });
  if (error) throw failure(error);
  return data;
}
