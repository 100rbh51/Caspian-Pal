// Creator studio & earnings, from the side drawer and your profile: your Caspian Coins, qualified
// views, the 180 days until withdrawals unlock, where withdrawals go, a 1-tap withdrawal and the
// rules. Server side: 20261231230000_creator_monetization_and_views.sql.
import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3, CheckCircle2, ChevronRight, Circle, Clock3, Coins, Eye, Film, FileText, Info, Landmark, Lock, Percent,
  RotateCcw, Smartphone, Wallet
} from 'lucide-react';
import DrawerScreen from './drawer/DrawerScreen';
import { Skeleton, SkeletonGroup } from './travelUi';
import { ui } from './travelTheme';
import { errorReason, userError } from './userMessages';
import useReauthGuard from './useReauthGuard';
import {
  COIN_RULES, formatCoins, formatRupees, loadCreatorStudio, longDate, payoutDetailsProblem, removePayoutMethod,
  requestPayout, savePayoutDetails, shortDate, unlockProgress, withdrawalChecks
} from './creatorEarnings';

// The rules, word for word as creators agreed to them.
export const EARNINGS_EXAMPLE = 'Example: If your video generates ₹10 in net earnings (after streaming/gateway costs), you receive ₹3.50 (3.50 Caspian Coins). Likes, comments, and shares do not generate payouts. If net ad revenue is ₹0, 0 Coins are credited.';
export const EARNINGS_UNLOCK = 'Earnings accumulate as Caspian Coins for the first 6 months and unlock for direct bank/UPI withdrawal starting in Month 7 (minimum ₹500 balance + Govt ID verified).';
const LENGTH_RULE = 'Reels must be between 15 seconds and 3 minutes long.';
const VIEW_RULE = '1 view = minimum 10 seconds watched, strictly 1 per account.';

const CHECK_TEXT = {
  days: '180 days since your first eligible Reel',
  balance: `At least ${COIN_RULES.minPayout} Coins`,
  id: 'Government ID verified',
  payout: 'UPI ID or bank account saved'
};
const PAYOUT_STATUS = {
  requested: ['Requested', 'bg-amber-500/[0.14] text-amber-300'],
  paid: ['Paid', 'bg-emerald-500/[0.14] text-cp-good'],
  failed: ['Returned', 'bg-white/[0.07] text-cp-sub']
};
const LEDGER_TITLE = { reel_revenue: 'Reel earnings', payout: 'Withdrawal', payout_returned: 'Withdrawal returned' };
const compact = (value) => (Number(value) || 0).toLocaleString('en-IN');

function Stat({ icon: Icon, label, value, note, id }) {
  return (
    <div data-earnings-stat={id} className="min-w-0 border-l border-cp-line pl-3 first:border-l-0 first:pl-0">
      <p className="m-0 flex items-center gap-1.5 text-xs font-medium text-cp-sub"><Icon size={13.5} strokeWidth={1.75} aria-hidden className="shrink-0" />{label}</p>
      <p className="m-0 mt-1 text-[24px] font-bold leading-tight tracking-[-0.02em] tabular-nums text-cp-ink">{value}</p>
      <p className="m-0 mt-0.5 text-[11.5px] leading-snug text-cp-faint">{note}</p>
    </div>
  );
}

function Rule({ icon: Icon, children, id }) {
  return (
    <li data-earnings-rule={id} className="flex gap-3">
      <span aria-hidden className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-ink-3"><Icon size={14.5} strokeWidth={1.75} /></span>
      <span className="min-w-0 text-[13px] leading-relaxed text-cp-ink-2">{children}</span>
    </li>
  );
}

const SectionTitle = ({ children, id }) => <h2 id={id} className="m-0 text-[17px] font-semibold tracking-[-0.02em] text-cp-ink">{children}</h2>;

/**
 * isVerified: the app's own idea of your ID check, so verifying from here shows at once.
 * onCoinsChanged(balance): the drawer's Coins badge follows the balance.
 */
export default function CreatorStudioSheet({
  supabase, isVerified = false, onClose, onOpenReelStats, onCreateReel, onVerify, onOpenLegal, onToast, onCoinsChanged
}) {
  const [state, setState] = useState({ status: 'loading', studio: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState('');
  const [form, setForm] = useState({ upi: '', accountNumber: '', confirmNumber: '', ifsc: '', holder: '' });
  const [formProblem, setFormProblem] = useState('');
  const [busy, setBusy] = useState('');
  const [authUser, setAuthUser] = useState(null);
  const [guard, reauthSheet] = useReauthGuard({ supabase, authUser });
  const payoutRef = useRef(null);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => { if (active) setAuthUser(data?.user || null); });
    return () => { active = false; };
  }, [supabase]);

  useEffect(() => {
    let active = true;
    void loadCreatorStudio(supabase).then(({ studio, error, missing }) => {
      if (!active) return;
      if (error) {
        console.error('Creator studio could not load:', error.message);
        setState({ status: 'error', studio: null, error: missing ? 'Earnings are being set up. Check back in a few minutes.' : userError('Your earnings could not load.', error) });
        return;
      }
      setState({ status: 'ready', studio, error: '' });
      onCoinsChanged?.(studio.coinsBalance);
    });
    return () => { active = false; };
  }, [supabase, reloadKey, onCoinsChanged]);

  const reload = () => {
    setState((current) => ({ ...current, status: current.studio ? 'ready' : 'loading' }));
    setReloadKey((value) => value + 1);
  };

  const raw = state.studio;
  const studio = raw ? { ...raw, isVerified: raw.isVerified || isVerified } : null;
  // Day counts come from the server's clock (sent with the studio), not the phone's.
  const progress = unlockProgress(studio, studio?.serverNow ? new Date(studio.serverNow).getTime() : undefined);
  const checks = withdrawalChecks(studio, progress);
  const ready = checks.every((item) => item.ok) && !studio?.openPayout;
  const destination = studio?.upiId ? studio.upiId : studio?.bankLast4 ? `the bank account ending ${studio.bankLast4}` : '';
  // The team pays the account a withdrawal was asked for, so details stay put until it is settled.
  const locked = Boolean(studio?.openPayout);

  const startEditing = (method) => {
    setFormProblem('');
    // The full account number never comes back from the server, so it is always typed again.
    setForm({
      upi: method === 'upi' ? studio?.upiId || '' : '',
      accountNumber: '',
      confirmNumber: '',
      ifsc: method === 'bank' ? studio?.bankIfsc || '' : '',
      holder: method === 'bank' ? studio?.bankHolder || '' : ''
    });
    setEditing(method);
    window.requestAnimationFrame(() => payoutRef.current?.scrollIntoView({ block: 'center' }));
  };

  const saveDetails = async (retried = false) => {
    setBusy('save');
    try {
      await savePayoutDetails(supabase, { method: editing, ...form });
      setBusy('');
      setEditing('');
      onToast?.(editing === 'upi' ? 'UPI ID saved.' : 'Bank account saved.');
      reload();
    } catch (error) {
      setBusy('');
      // The server wants a fresher sign-in than this phone thought: ask once more.
      if (error.reauth && !retried) {
        void guard('To change where your earnings go', () => saveDetails(true), { force: true });
        return;
      }
      setFormProblem(errorReason(error));
    }
  };

  const submitDetails = (event) => {
    event.preventDefault();
    if (busy) return;
    const problem = payoutDetailsProblem({ method: editing, ...form });
    setFormProblem(problem);
    if (problem) return;
    void guard('To change where your earnings go', () => saveDetails());
  };

  const removeMethod = (method, retried = false) => {
    const run = async () => {
      setBusy(`remove-${method}`);
      try {
        await removePayoutMethod(supabase, method);
        setBusy('');
        onToast?.(method === 'upi' ? 'UPI ID removed.' : 'Bank account removed.');
        reload();
      } catch (error) {
        setBusy('');
        if (error.reauth && !retried) {
          void guard('To change where your earnings go', () => removeMethod(method, true), { force: true });
          return;
        }
        onToast?.(userError('Could not remove it.', error), 'error');
      }
    };
    if (retried) return run();
    return guard('To change where your earnings go', run);
  };

  const withdraw = async () => {
    if (!ready || busy) return;
    setBusy('withdraw');
    try {
      const result = await requestPayout(supabase, null);
      setBusy('');
      onToast?.(`Withdrawal of ${formatRupees(result?.amount)} requested.`);
      reload();
    } catch (error) {
      setBusy('');
      onToast?.(userError('Could not withdraw.', error), 'error');
      reload();
    }
  };

  return (
    <DrawerScreen title="Creator studio & earnings" subtitle="Caspian Coins and withdrawals" onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'calc(2rem + var(--cp-safe-bottom))' }} data-creator-studio={state.status}>
        {state.status === 'loading' && (
          <SkeletonGroup label="Loading your earnings" className="space-y-3 px-4 pt-5">
            <Skeleton className="h-3 w-32 rounded-full" />
            <Skeleton className="h-9 w-40 rounded-lg" />
            <Skeleton className="h-3 w-56 rounded-full" />
            <div className="grid grid-cols-2 gap-3 pt-3"><Skeleton className="h-16 rounded-xl" /><Skeleton className="h-16 rounded-xl" /></div>
            <Skeleton className="mt-4 h-40 rounded-2xl" />
          </SkeletonGroup>
        )}

        {state.status === 'error' && (
          <div role="alert" className="px-4 py-12 text-center">
            <p className="m-0 text-sm text-rose-300">{state.error}</p>
            <button type="button" onClick={reload} className={`${ui.secondary} mt-4 h-11 px-5 text-sm`}><RotateCcw size={15} aria-hidden /> Try again</button>
          </div>
        )}

        {state.status === 'ready' && studio && (
          <div className="divide-y divide-cp-line">
            <section aria-labelledby="cp-earn-balance" data-earnings-balance="" className="px-4 py-5">
              <div className="flex items-center justify-between gap-3">
                <p id="cp-earn-balance" className="m-0 text-xs font-semibold text-cp-sub">Caspian Coins balance</p>
                <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-cp-sub">1 Coin = ₹1</span>
              </div>
              <p className="m-0 mt-2 flex items-center gap-2 text-[40px] font-bold leading-none tracking-[-0.03em] tabular-nums text-cp-ink" data-coins-balance={studio.coinsBalance}>
                <Coins size={28} strokeWidth={1.75} aria-hidden className="shrink-0 text-cp-ink-3" />
                {formatCoins(studio.coinsBalance)}
              </p>
              <p className="m-0 mt-2 text-[13px] leading-snug text-cp-sub">
                About {formatRupees(studio.coinsBalance)}, estimated. {formatCoins(studio.lifetimeCoins)} Coins earned in all.
              </p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Stat id="views" icon={Eye} label="Qualified views" value={compact(studio.qualifiedViews)} note="10 s or more, 1 per account" />
                <Stat id="reels" icon={Film} label="Eligible Reels" value={compact(studio.eligibleReels)} note={`15 s to 3 min, of ${compact(studio.totalReels)} posted`} />
              </div>
              {studio.lifetimeCoins === 0 && studio.ledger.length === 0 && (
                <p data-earnings-note="" className="m-0 mt-4 flex gap-2 text-[12.5px] leading-relaxed text-cp-sub">
                  <Info size={15} aria-hidden className="mt-0.5 shrink-0 text-cp-faint" />
                  <span>No Reel earns revenue yet: Caspian Pal has no ads or paid features today, so balances stay at 0 Coins for now. Your qualified views still add up.</span>
                </p>
              )}
            </section>

            <section aria-labelledby="cp-earn-withdraw" data-earnings-unlock={progress.started ? Math.round(progress.ratio * 100) : 'not-started'} className="px-4 py-5">
              <div className="flex items-center justify-between gap-3">
                <SectionTitle id="cp-earn-withdraw">Withdrawals</SectionTitle>
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${progress.ratio >= 1 ? 'bg-emerald-500/[0.14] text-cp-good' : 'bg-white/[0.07] text-cp-sub'}`}>
                  {progress.ratio >= 1 ? <CheckCircle2 size={11.5} aria-hidden /> : <Lock size={11} aria-hidden />}
                  {progress.ratio >= 1 ? 'Unlocked' : 'Locked'}
                </span>
              </div>
              {progress.started ? (
                <>
                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12.5px]">
                    <span className="font-semibold tabular-nums text-cp-ink">{progress.ratio >= 1 ? 'Month 7 reached' : `Day ${progress.day} of ${COIN_RULES.lockDays}`}</span>
                    <span className="text-cp-sub" data-unlock-date={progress.unlockAt}>{progress.ratio >= 1 ? 'Unlocked on' : 'Unlocks on'} {longDate(progress.unlockAt)}</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Days until withdrawals unlock"
                    aria-valuemin={0}
                    aria-valuemax={COIN_RULES.lockDays}
                    aria-valuenow={progress.day}
                    aria-valuetext={progress.ratio >= 1 ? 'Unlocked' : `Day ${progress.day} of ${COIN_RULES.lockDays}, unlocks on ${longDate(progress.unlockAt)}`}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.08]"
                  >
                    <span className="block h-full rounded-full bg-[#2563EB] transition-[width] duration-500" style={{ width: `${Math.max(progress.ratio * 100, 2)}%` }} />
                  </div>
                  {progress.ratio < 1 && <p className="m-0 mt-2 text-xs text-cp-faint">{progress.daysLeft === 1 ? '1 day to go.' : `${progress.daysLeft} days to go.`} Coins keep adding up until then.</p>}
                </>
              ) : (
                <div className="mt-2">
                  <p className="m-0 text-[13px] leading-relaxed text-cp-sub">Your 180 days start with your first Reel of 15 seconds to 3 minutes.</p>
                  {onCreateReel && (
                    <button type="button" onClick={onCreateReel} className={`${ui.secondary} mt-3 h-10 px-4 text-[13px]`}><Film size={15} aria-hidden /> Create a Reel</button>
                  )}
                </div>
              )}

              <ul className="m-0 mt-3 list-none space-y-0.5 p-0" aria-label="What a withdrawal needs">
                {checks.map((item) => (
                  <li key={item.id} data-withdraw-check={item.id} data-ok={item.ok ? 'true' : 'false'} className="flex min-h-11 items-center gap-2.5">
                    {item.ok
                      ? <CheckCircle2 size={17} aria-hidden className="shrink-0 text-cp-good" />
                      : <Circle size={17} aria-hidden className="shrink-0 text-cp-faint" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold leading-snug text-cp-ink">{CHECK_TEXT[item.id]}<span className="sr-only">{item.ok ? ', done' : ', not yet'}</span></span>
                      {item.id === 'balance' && <span className="block text-[11.5px] text-cp-faint">You have {formatCoins(studio.coinsBalance)}</span>}
                    </span>
                    {item.id === 'id' && !item.ok && onVerify && (
                      <button type="button" onClick={onVerify} className="flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold text-cp-link-soft transition active:bg-white/[0.06] cp-hit">Verify</button>
                    )}
                    {item.id === 'payout' && !item.ok && !editing && (
                      <button type="button" onClick={() => startEditing('upi')} className="flex h-9 shrink-0 items-center rounded-full px-3 text-[13px] font-semibold text-cp-link-soft transition active:bg-white/[0.06] cp-hit">Add</button>
                    )}
                  </li>
                ))}
              </ul>

              {studio.openPayout ? (
                <p data-open-payout="" className="m-0 mt-3 flex gap-2 rounded-xl bg-amber-500/[0.08] px-3 py-2.5 text-[12.5px] leading-relaxed text-cp-ink-2">
                  <Clock3 size={15} aria-hidden className="mt-0.5 shrink-0 text-amber-300" />
                  <span>{formatRupees(studio.openPayout.amount)} requested on {shortDate(studio.openPayout.requested_at)}, to {studio.openPayout.destination}. It shows as paid here once it is sent.</span>
                </p>
              ) : (
                <>
                  <button
                    type="button"
                    data-withdraw=""
                    disabled={!ready || Boolean(busy)}
                    onClick={() => void withdraw()}
                    className={`${ui.primary} mt-3 h-12 w-full text-[15px]`}
                  >
                    <Wallet size={17} aria-hidden />
                    {busy === 'withdraw' ? 'Requesting…' : `Withdraw ${formatRupees(studio.coinsBalance)}`}
                  </button>
                  <p className="m-0 mt-2 text-center text-[11.5px] leading-snug text-cp-faint">
                    {ready ? `Your whole balance goes to ${destination}.` : 'Withdraw opens once all four are done.'}
                  </p>
                </>
              )}
            </section>

            <section ref={payoutRef} aria-labelledby="cp-earn-payout" data-earnings-payout={editing || (studio.upiId || studio.bankLast4 ? 'saved' : 'none')} className="px-4 py-5">
              <SectionTitle id="cp-earn-payout">Payout method</SectionTitle>
              <p className="m-0 mt-1 text-[12.5px] leading-snug text-cp-sub">Withdrawals go to your UPI ID when you have one, otherwise to your bank account.</p>

              {!editing && (
                <div className="mt-3 space-y-2">
                  {studio.upiId && (
                    <div className="flex items-start gap-3 rounded-xl bg-white/[0.04] py-1.5 pl-3 pr-1.5">
                      <Smartphone size={18} aria-hidden className="mt-2.5 shrink-0 text-cp-ink-2" />
                      <div className="min-w-0 flex-1 pb-1.5">
                        <div className="flex items-center gap-1">
                          <span className="min-w-0 flex-1 text-xs font-semibold text-cp-sub">UPI ID</span>
                          <button type="button" disabled={Boolean(busy) || locked} onClick={() => startEditing('upi')} className="flex h-9 shrink-0 items-center rounded-full px-2.5 text-[13px] font-semibold text-cp-link-soft active:bg-white/[0.06] disabled:opacity-50 cp-hit">Change</button>
                          <button type="button" disabled={Boolean(busy) || locked} onClick={() => void removeMethod('upi')} className="flex h-9 shrink-0 items-center rounded-full px-2.5 text-[13px] font-semibold text-cp-sub active:bg-white/[0.06] disabled:opacity-50 cp-hit">Remove</button>
                        </div>
                        <span className="block pr-1.5 text-[13.5px] font-semibold text-cp-ink [overflow-wrap:anywhere]" data-saved-upi="">{studio.upiId}</span>
                      </div>
                    </div>
                  )}
                  {studio.bankLast4 && (
                    <div className="flex items-start gap-3 rounded-xl bg-white/[0.04] py-1.5 pl-3 pr-1.5">
                      <Landmark size={18} aria-hidden className="mt-2.5 shrink-0 text-cp-ink-2" />
                      <div className="min-w-0 flex-1 pb-1.5">
                        <div className="flex items-center gap-1">
                          <span className="min-w-0 flex-1 text-xs font-semibold text-cp-sub">Bank account</span>
                          <button type="button" disabled={Boolean(busy) || locked} onClick={() => startEditing('bank')} className="flex h-9 shrink-0 items-center rounded-full px-2.5 text-[13px] font-semibold text-cp-link-soft active:bg-white/[0.06] disabled:opacity-50 cp-hit">Change</button>
                          <button type="button" disabled={Boolean(busy) || locked} onClick={() => void removeMethod('bank')} className="flex h-9 shrink-0 items-center rounded-full px-2.5 text-[13px] font-semibold text-cp-sub active:bg-white/[0.06] disabled:opacity-50 cp-hit">Remove</button>
                        </div>
                        <span className="block pr-1.5 text-[13.5px] font-semibold text-cp-ink [overflow-wrap:anywhere]" data-saved-bank="">Ending {studio.bankLast4}, IFSC {studio.bankIfsc}</span>
                        {studio.bankHolder && <span className="mt-0.5 block pr-1.5 text-xs text-cp-sub [overflow-wrap:anywhere]" data-saved-holder="">{studio.bankHolder}</span>}
                      </div>
                    </div>
                  )}
                  {(!studio.upiId || !studio.bankLast4) && (
                    <div className="grid grid-cols-2 gap-2">
                      {!studio.upiId && <button type="button" disabled={locked} onClick={() => startEditing('upi')} className={`${ui.secondary} h-11 text-[13px] ${studio.bankLast4 ? 'col-span-2' : ''}`}><Smartphone size={15} aria-hidden /> Add UPI ID</button>}
                      {!studio.bankLast4 && <button type="button" disabled={locked} onClick={() => startEditing('bank')} className={`${ui.secondary} h-11 text-[13px] ${studio.upiId ? 'col-span-2' : ''}`}><Landmark size={15} aria-hidden /> Add bank account</button>}
                    </div>
                  )}
                  {locked && <p className="m-0 text-[12px] leading-relaxed text-cp-faint" data-payout-locked="">You can change these once your withdrawal in progress is settled.</p>}
                </div>
              )}

              {editing && (
                <form onSubmit={submitDetails} noValidate className="mt-3 space-y-3" data-payout-form={editing}>
                  {editing === 'upi' ? (
                    <label className="block">
                      <span className={ui.label}>UPI ID</span>
                      <input
                        value={form.upi}
                        onChange={(event) => setForm((current) => ({ ...current, upi: event.target.value }))}
                        placeholder="yourname@bank"
                        inputMode="email"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        maxLength={264}
                        name="upi"
                        className={`${ui.input} mt-1.5`}
                      />
                    </label>
                  ) : (
                    <>
                      <label className="block">
                        <span className={ui.label}>Account number</span>
                        <input
                          value={form.accountNumber}
                          onChange={(event) => setForm((current) => ({ ...current, accountNumber: event.target.value.replace(/\D/g, '').slice(0, 18) }))}
                          placeholder="9 to 18 digits"
                          inputMode="numeric"
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={18}
                          name="account-number"
                          className={`${ui.input} mt-1.5 tabular-nums`}
                        />
                      </label>
                      <label className="block">
                        <span className={ui.label}>Account number again</span>
                        <input
                          value={form.confirmNumber}
                          onChange={(event) => setForm((current) => ({ ...current, confirmNumber: event.target.value.replace(/\D/g, '').slice(0, 18) }))}
                          placeholder="Type it once more"
                          inputMode="numeric"
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={18}
                          name="account-number-again"
                          className={`${ui.input} mt-1.5 tabular-nums`}
                        />
                      </label>
                      <label className="block">
                        <span className={ui.label}>IFSC</span>
                        <input
                          value={form.ifsc}
                          onChange={(event) => setForm((current) => ({ ...current, ifsc: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11) }))}
                          placeholder="ABCD0123456"
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          maxLength={11}
                          name="ifsc"
                          className={`${ui.input} mt-1.5 uppercase`}
                        />
                      </label>
                      <label className="block">
                        <span className={ui.label}>Name on the account</span>
                        <input
                          value={form.holder}
                          onChange={(event) => setForm((current) => ({ ...current, holder: event.target.value.slice(0, 100) }))}
                          placeholder="As your bank has it"
                          autoComplete="off"
                          autoCapitalize="words"
                          spellCheck={false}
                          maxLength={100}
                          name="account-holder"
                          className={`${ui.input} mt-1.5`}
                        />
                      </label>
                      <p className="m-0 text-[12px] leading-relaxed text-cp-faint" data-bank-note="">Your account number is stored encrypted. The app shows only its last 4 digits, and only our payouts team can read it to send your withdrawal.</p>
                    </>
                  )}
                  {formProblem && <p role="alert" className="m-0 text-[12.5px] text-rose-300">{formProblem}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy === 'save'} onClick={() => { setEditing(''); setFormProblem(''); }} className={`${ui.secondary} h-11 text-sm`}>Cancel</button>
                    <button type="submit" disabled={busy === 'save'} className={`${ui.primary} h-11 text-sm`}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
                  </div>
                  <p className="m-0 text-center text-[11.5px] text-cp-faint">You’ll verify it’s you before it saves.</p>
                </form>
              )}
            </section>

            <section aria-labelledby="cp-earn-rules" data-earnings-rules="" className="px-4 py-5">
              <SectionTitle id="cp-earn-rules">How earnings work</SectionTitle>
              <ul className="m-0 mt-3 list-none space-y-3 p-0">
                <Rule id="length" icon={Clock3}>{LENGTH_RULE}</Rule>
                <Rule id="views" icon={Eye}>{VIEW_RULE}</Rule>
                <Rule id="share" icon={Percent}>{EARNINGS_EXAMPLE}</Rule>
                <Rule id="unlock" icon={Lock}>{EARNINGS_UNLOCK}</Rule>
              </ul>
              {onOpenLegal && (
                <button type="button" onClick={() => onOpenLegal('creator-terms')} data-earnings-terms="" className="-mx-1 mt-3 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-2.5 rounded-xl px-1 text-left transition active:bg-white/[0.05]">
                  <FileText size={17} strokeWidth={1.75} aria-hidden className="shrink-0 text-cp-ink-3" />
                  <span className="min-w-0 flex-1 text-[13px] font-semibold text-cp-ink">Creator monetization & Caspian Coins terms</span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-cp-faint" />
                </button>
              )}
            </section>

            <section aria-labelledby="cp-earn-history" data-earnings-history={studio.ledger.length} className="px-4 py-5">
              <SectionTitle id="cp-earn-history">Coin history</SectionTitle>
              {studio.ledger.length === 0 ? (
                <p className="m-0 mt-2 text-[13px] leading-relaxed text-cp-sub">No Coins yet. When a Reel earns net revenue, your 35% share shows here, even when it comes to 0.</p>
              ) : (
                <ul className="m-0 mt-2 list-none divide-y divide-cp-line p-0">
                  {studio.ledger.map((row) => (
                    <li key={row.id} className="flex items-center gap-3 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-cp-ink">{LEDGER_TITLE[row.event_type] || 'Coins'}</span>
                        <span className="block truncate text-[11.5px] text-cp-faint">
                          {shortDate(row.created_at)}{row.event_type === 'reel_revenue' ? `, 35% of ${formatRupees(row.net)} net` : row.note ? `, ${row.note}` : ''}
                        </span>
                      </span>
                      <span className={`shrink-0 text-[13.5px] font-bold tabular-nums ${row.coins > 0 ? 'text-cp-good' : 'text-cp-ink'}`}>
                        {`${row.coins > 0 ? '+' : row.coins < 0 ? '\u2212' : ''}${formatCoins(Math.abs(row.coins))}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {studio.payouts.length > 0 && (
                <>
                  <h3 className="m-0 mt-4 text-[13px] font-bold text-cp-ink">Withdrawals</h3>
                  <ul className="m-0 mt-1 list-none divide-y divide-cp-line p-0">
                    {studio.payouts.map((row) => {
                      const [label, tone] = PAYOUT_STATUS[row.status] || PAYOUT_STATUS.requested;
                      return (
                        <li key={row.id} data-payout-row={row.status} className="flex items-center gap-3 py-2.5">
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] font-semibold tabular-nums text-cp-ink">{formatRupees(row.amount)}</span>
                            <span className="block truncate text-[11.5px] text-cp-faint">{shortDate(row.requested_at)}, {row.destination}</span>
                          </span>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>

            {onOpenReelStats && (
              <button type="button" onClick={onOpenReelStats} data-earnings-reel-stats="" className="flex min-h-14 w-full items-center gap-3 px-4 py-4 text-left transition active:bg-white/[0.04]">
                <BarChart3 size={21} strokeWidth={1.75} aria-hidden className="shrink-0 text-cp-ink" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-cp-ink">Reel stats</span>
                  <span className="block text-xs text-cp-sub">Views and watch time per Reel</span>
                </span>
                <ChevronRight size={16} aria-hidden className="shrink-0 text-cp-faint" />
              </button>
            )}
          </div>
        )}
      </div>
      {reauthSheet}
    </DrawerScreen>
  );
}
