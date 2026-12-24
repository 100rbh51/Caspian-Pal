// The plan inside a trip: the route map and stop timeline, the host's cost estimate, the group's
// expense splitter ("who owes whom") and the safety card.
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, CircleAlert, HandCoins, Phone, Plus, Route, Share2, ShieldCheck, Siren, Trash2, Undo2, UserPlus, Wallet
} from 'lucide-react';
import { TRAVELLER_COLUMNS, formatTripDate } from './tripUtils';
import { TravellerAvatar } from './travelUi';
import { ui } from './travelTheme';
import { distanceKm, legsOf, routeForTrip, routeSummary, travelModeOf } from './tripRoute';
import {
  EXPENSE_CATEGORIES, equalShare, estimateBreakdown, estimateTotalOf, expenseCategoryLabel, formatMoney, groupSizeOf, guessExpenseCategory,
  splitEqually, toPaise, tripBalances
} from './tripMoney';
import { MapFallback } from './RouteBuilder';
import { shareWithDevice } from './deviceShare';
import { WEBSITE_URL } from './privacyDefaults';
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';

const TripRouteMap = lazy(() => import('./TripRouteMap'));

const SectionTitle = ({ icon: Icon, children, aside = null }) => (
  <div className="mb-2 flex items-center justify-between gap-2">
    <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-cp-sub"><Icon size={13} className="text-cp-link" />{children}</h3>
    {aside}
  </div>
);

const failText = (error, fallback) => {
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  const text = String(error?.message || '');
  return text && text.length < 200 && !/violates|syntax|relation|column|jwt|permission denied/i.test(text) ? text : fallback;
};

export function TripRouteSection({ trip, stops: rows, loading = false }) {
  const { stops, approximate } = useMemo(() => routeForTrip(trip, rows), [rows, trip]);
  const onMap = stops.some((stop) => stop.lat !== null && stop.lat !== undefined);
  return (
    <section aria-label="Route" data-trip-route="">
      <SectionTitle icon={Route}>Route{stops.length > 1 ? ` · ${stops.length} stops` : ''}</SectionTitle>
      {loading ? <MapFallback height={170} /> : onMap && (
        <Suspense fallback={<MapFallback height={170} />}>
          <TripRouteMap stops={stops} height={170} title={routeSummary(stops) || trip.destination} label={`Map of the route: ${routeSummary(stops)}`} />
        </Suspense>
      )}
      <ol className="mt-3 space-y-0">
        {stops.map((stop, index) => {
          const leg = index ? legsOf(stops)[index - 1] : null;
          const Mode = leg ? travelModeOf(leg.mode).icon : null;
          const km = leg ? distanceKm(leg.from, leg.to) : 0;
          const dates = [stop.arrival_date && `Arrive ${formatTripDate(stop.arrival_date)}`, stop.departure_date && `Leave ${formatTripDate(stop.departure_date)}`].filter(Boolean).join(' · ');
          return (
            <li key={stop.key || stop.id || index}>
              {leg && (
                <p className="ml-[11px] flex items-center gap-1.5 border-l-2 border-dashed border-white/[0.12] py-1.5 pl-4 text-[11px] text-cp-sub">
                  <Mode size={12} className="text-cp-link" />{travelModeOf(leg.mode).label}{km > 0 ? ` · about ${km.toLocaleString('en-IN')} km` : ''}
                </p>
              )}
              <div className="flex items-center gap-2.5">
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold tabular-nums text-white ${index === 0 ? 'bg-[#1D4ED8]' : 'bg-[#2563EB]'}`}>{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-cp-ink">{stop.place_name}{stop.country && stop.country !== 'India' ? `, ${stop.country}` : ''}</span>
                  {dates && <span className="block truncate text-[11px] tabular-nums text-cp-faint">{dates}</span>}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {approximate && stops.length > 0 && <p className="mt-2 text-[11px] text-cp-faint">The host has not added stops yet, so this shows the start and destination only.</p>}
    </section>
  );
}

export function CostBreakdown({ trip }) {
  const total = estimateTotalOf(trip);
  if (!total) return null;
  const people = groupSizeOf(trip);
  const rows = estimateBreakdown(trip);
  return (
    <section aria-label="Cost estimate" data-trip-costs="" className={`${ui.card} p-3.5`}>
      <SectionTitle icon={Wallet}>Cost estimate</SectionTitle>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.key}>
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="text-cp-ink-3">{row.label}</span>
              <span className="font-semibold tabular-nums text-cp-ink">{formatMoney(row.amount)}</span>
            </div>
            <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-white/[0.08]">
              <span className="block h-full rounded-full bg-[#2563EB]" style={{ width: `${Math.max(3, row.percent)}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.08] pt-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">Total for the group</p>
          <p className="text-[17px] font-extrabold tabular-nums text-cp-ink" data-trip-total>{formatMoney(total)}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">Per person</p>
          <p className="text-[17px] font-extrabold tabular-nums text-cp-link" data-trip-per-person>{formatMoney(equalShare(total, people))}</p>
        </div>
      </div>
      <p className="mt-1.5 text-[11px] text-cp-faint">Split equally between {people} people: the host and {people - 1} companion{people === 2 ? '' : 's'}.</p>
    </section>
  );
}

// ---------- Expenses ----------

const nameOf = (profiles, id, viewerId) => (id === viewerId ? 'You' : profiles[id]?.username || 'traveller');

function AddExpense({ members, profiles, userId, isHost, busy, onSave, onCancel }) {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  // Guessed from the name until the member picks a category.
  const [picked, setPicked] = useState('');
  const category = picked || guessExpenseCategory(title);
  const [paidBy, setPaidBy] = useState(userId);
  const [split, setSplit] = useState('equal');
  const [included, setIncluded] = useState(() => new Set(members.map((member) => member.user_id)));
  const [custom, setCustom] = useState({});
  const [error, setError] = useState('');
  const total = Number(amount) || 0;
  const people = members.filter((member) => included.has(member.user_id));
  const equalParts = splitEqually(total, people.length);
  const customPaise = members.reduce((sum, member) => sum + toPaise(custom[member.user_id] || 0), 0);
  const leftPaise = toPaise(total) - customPaise;

  const save = () => {
    const name = title.trim();
    if (!name) return setError('Give the expense a short name, like Dinner at Old Manali.');
    if (!(total > 0) || total > 10000000) return setError('Enter an amount in rupees.');
    if (split === 'equal' && !people.length) return setError('Choose who shares this expense.');
    if (split === 'custom' && leftPaise !== 0) return setError(`The shares need to add up to ${formatMoney(total)}.`);
    setError('');
    const shares = split === 'equal'
      ? (people.length === members.length ? null : people.map((member) => member.user_id))
      : members.map((member) => ({ user_id: member.user_id, amount: Number(custom[member.user_id] || 0) })).filter((row) => row.amount > 0);
    return onSave({ title: name, amount: Math.round(total * 100) / 100, category, split, shares, paidBy });
  };

  return (
    <div data-expense-form="" className="space-y-3 rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/[0.05] p-3">
      <div className="grid grid-cols-[1fr_8rem] gap-2">
        <label className={ui.label}>What for
          <input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} placeholder="Dinner, cab to Solang" className={`${ui.input} mt-1`} data-expense-title />
        </label>
        <label className={ui.label}>Amount (₹)
          <input value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, '').replace(/(\.\d{0,2}).*$/, '$1').slice(0, 11))} placeholder="1200" className={`${ui.input} mt-1 tabular-nums`} data-expense-amount />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
        {EXPENSE_CATEGORIES.map((item) => (
          <button key={item.key} type="button" role="radio" aria-checked={category === item.key} onClick={() => setPicked(item.key)} className={`h-8 rounded-full border px-3 text-[11px] font-semibold ${category === item.key ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink-3'}`}>{item.label}</button>
        ))}
      </div>
      {isHost && (
        <label className={ui.label}>Paid by
          <select value={paidBy} onChange={(event) => setPaidBy(event.target.value)} className={`${ui.input} mt-1`}>
            {members.map((member) => <option key={member.user_id} value={member.user_id}>{nameOf(profiles, member.user_id, userId)}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.06] bg-white/[0.03] p-1" role="radiogroup" aria-label="How to split">
        {[['equal', 'Split equally'], ['custom', 'Custom amounts']].map(([key, label]) => (
          <button key={key} type="button" role="radio" aria-checked={split === key} onClick={() => setSplit(key)} className={`rounded-lg py-1.5 text-xs font-semibold ${split === key ? 'bg-[#2563EB] text-white' : 'text-cp-sub'}`}>{label}</button>
        ))}
      </div>
      <ul className="space-y-1.5">
        {members.map((member) => {
          const on = included.has(member.user_id);
          const part = split === 'equal' && on ? equalParts[people.findIndex((person) => person.user_id === member.user_id)] || 0 : 0;
          return (
            <li key={member.user_id} className="flex items-center gap-2.5">
              {split === 'equal' ? (
                <input
                  type="checkbox"
                  checked={on}
                  aria-label={`Include ${nameOf(profiles, member.user_id, userId)}`}
                  onChange={() => setIncluded((current) => {
                    const next = new Set(current);
                    if (next.has(member.user_id)) next.delete(member.user_id);
                    else next.add(member.user_id);
                    return next;
                  })}
                  className="h-4 w-4 accent-[#2563EB]"
                />
              ) : <span className="w-4" />}
              <TravellerAvatar profile={profiles[member.user_id]} size="h-7 w-7" />
              <span className="min-w-0 flex-1 truncate text-[13px] text-cp-ink">{nameOf(profiles, member.user_id, userId)}</span>
              {split === 'equal'
                ? <span className="text-[12px] font-semibold tabular-nums text-cp-sub">{on ? formatMoney(part) : 'Not sharing'}</span>
                : (
                  <input
                    value={custom[member.user_id] || ''}
                    inputMode="decimal"
                    aria-label={`Share for ${nameOf(profiles, member.user_id, userId)}`}
                    onChange={(event) => setCustom((current) => ({ ...current, [member.user_id]: event.target.value.replace(/[^\d.]/g, '').replace(/(\.\d{0,2}).*$/, '$1').slice(0, 11) }))}
                    placeholder="0"
                    className={`${ui.input} h-9 w-24 text-right tabular-nums`}
                  />
                )}
            </li>
          );
        })}
      </ul>
      {split === 'custom' && total > 0 && (
        <p className={`text-[11px] tabular-nums ${leftPaise === 0 ? 'text-cp-good' : 'text-cp-sub'}`}>
          {leftPaise === 0 ? 'The shares add up.' : leftPaise > 0 ? `${formatMoney(leftPaise / 100)} still to share out` : `${formatMoney(-leftPaise / 100)} too much`}
        </p>
      )}
      {error && <p role="alert" className="text-[11px] text-cp-danger">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={`${ui.secondary} h-10 text-xs`}>Cancel</button>
        <button type="button" disabled={busy} onClick={save} className={`${ui.primary} h-10 text-xs`} data-expense-save>{busy ? 'Saving…' : 'Add expense'}</button>
      </div>
    </div>
  );
}

export function ExpenseSplitter({ supabase, trip, userId, isHost }) {
  const [members, setMembers] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [expenses, setExpenses] = useState([]);
  const [shares, setShares] = useState([]);
  const [state, setState] = useState('loading');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [lastSettled, setLastSettled] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const completed = trip.status === 'Trip Completed';

  const load = useCallback(async () => {
    const [memberResult, expenseResult] = await Promise.all([
      supabase.from('trip_members').select('user_id,role,joined_at').eq('trip_id', trip.id).order('joined_at', { ascending: true }),
      supabase.from('trip_expenses').select('id,trip_id,paid_by,created_by,category,title,amount,split_type,expense_date,created_at').eq('trip_id', trip.id)
        .order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(300)
    ]);
    const loadError = memberResult.error || expenseResult.error;
    if (loadError) {
      console.error('Trip expenses load error:', loadError.message);
      setState('error');
      return;
    }
    const memberRows = (memberResult.data || []).sort((first, second) => (first.role === 'creator' ? -1 : second.role === 'creator' ? 1 : 0));
    const expenseRows = expenseResult.data || [];
    const ids = expenseRows.map((expense) => expense.id);
    const [shareResult, profileResult] = await Promise.all([
      ids.length ? supabase.from('trip_expense_shares').select('expense_id,user_id,share_amount,is_settled,settled_at').in('expense_id', ids) : Promise.resolve({ data: [], error: null }),
      memberRows.length ? supabase.from('profiles').select(TRAVELLER_COLUMNS).in('id', memberRows.map((member) => member.user_id)) : Promise.resolve({ data: [], error: null })
    ]);
    if (shareResult.error) {
      console.error('Trip expense shares load error:', shareResult.error.message);
      setState('error');
      return;
    }
    setMembers(memberRows);
    setExpenses(expenseRows);
    setShares(shareResult.data || []);
    setProfiles(Object.fromEntries((profileResult.data || []).map((profile) => [profile.id, profile])));
    setState('ready');
  }, [supabase, trip.id]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const balances = useMemo(() => tripBalances(expenses, shares), [expenses, shares]);
  const mine = balances.people.get(userId) || { paid: 0, share: 0, owes: 0, owed: 0 };
  const myShares = useMemo(() => new Map(shares.filter((share) => share.user_id === userId).map((share) => [share.expense_id, share])), [shares, userId]);

  const addExpense = async (draft) => {
    setBusy('add');
    setError('');
    const { error: addError } = await supabase.rpc('add_trip_expense', {
      p_trip_id: trip.id, p_title: draft.title, p_category: draft.category, p_amount: draft.amount,
      p_split_type: draft.split, p_shares: draft.shares, p_paid_by: draft.paidBy || userId, p_expense_date: null
    });
    setBusy('');
    if (addError) {
      setError(failText(addError, 'Could not add the expense.'));
      return;
    }
    setAdding(false);
    await load();
  };
  const settle = async (debt, settled = true) => {
    setBusy(`settle-${debt.from}-${debt.to}`);
    setError('');
    const { error: settleError } = await supabase.rpc('settle_trip_share', { p_trip_id: trip.id, p_debtor: debt.from, p_creditor: debt.to, p_settled: settled });
    setBusy('');
    if (settleError) {
      setError(failText(settleError, 'Could not update the balance.'));
      return;
    }
    setLastSettled(settled ? debt : null);
    await load();
  };
  const remove = async (expense) => {
    setBusy(`delete-${expense.id}`);
    setError('');
    const { error: deleteError } = await supabase.rpc('delete_trip_expense', { p_expense_id: expense.id });
    setBusy('');
    if (deleteError) {
      setError(failText(deleteError, 'Could not remove the expense.'));
      return;
    }
    await load();
  };

  const visible = showAll ? expenses : expenses.slice(0, 5);
  return (
    <section aria-label="Group expenses" data-expense-splitter="" className={`${ui.card} space-y-3 p-3.5`}>
      <SectionTitle
        icon={HandCoins}
        aside={!completed && state === 'ready' && !adding && (
          <button type="button" onClick={() => { setAdding(true); setError(''); }} className="inline-flex items-center gap-1 text-xs font-semibold text-cp-link" data-expense-add><Plus size={13} />Add expense</button>
        )}
      >
        Group expenses
      </SectionTitle>
      {state === 'loading' && <p className="text-xs text-cp-faint">Loading expenses…</p>}
      {state === 'error' && <p className="text-xs text-cp-faint">Could not load expenses. <button type="button" onClick={() => { setState('loading'); void load(); }} className="font-semibold text-cp-link">Try again</button></p>}
      {state === 'ready' && (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Group spent', formatMoney(balances.total)], ['You paid', formatMoney(mine.paid)], ['Your share', formatMoney(mine.share)]].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-1.5 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-cp-faint">{label}</p>
                <p className="mt-0.5 text-[13px] font-bold tabular-nums text-cp-ink">{value}</p>
              </div>
            ))}
          </div>

          {adding && (
            <AddExpense
              members={members}
              profiles={profiles}
              userId={userId}
              isHost={isHost}
              busy={busy === 'add'}
              onSave={(draft) => void addExpense(draft)}
              onCancel={() => { setAdding(false); setError(''); }}
            />
          )}
          {error && <p role="alert" className="flex items-start gap-1.5 text-[11px] text-cp-danger"><CircleAlert size={13} className="mt-px shrink-0" />{error}</p>}

          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-cp-sub">Who owes whom</p>
            {balances.debts.length === 0 ? (
              <p className="flex items-center gap-1.5 text-xs text-cp-good" data-expense-settled><Check size={14} />{expenses.length ? 'Everyone is settled up.' : 'Add the first bill and the app works out who owes whom.'}</p>
            ) : (
              <ul className="space-y-1.5" data-expense-debts="">
                {balances.debts.map((debt) => {
                  const canSettle = debt.to === userId || isHost;
                  const key = `settle-${debt.from}-${debt.to}`;
                  return (
                    <li key={`${debt.from}-${debt.to}`} className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
                      <TravellerAvatar profile={profiles[debt.from]} size="h-7 w-7" />
                      <p className="min-w-0 flex-1 text-[12px] leading-snug text-cp-ink">
                        <span className="font-semibold">{nameOf(profiles, debt.from, userId)}</span> {debt.from === userId ? 'owe' : 'owes'} <span className="font-semibold">{debt.to === userId ? 'you' : nameOf(profiles, debt.to, userId)}</span>
                        <span className="block text-[13px] font-bold tabular-nums text-cp-link">{formatMoney(debt.amount)}</span>
                      </p>
                      {canSettle ? (
                        <button type="button" disabled={Boolean(busy)} onClick={() => void settle(debt)} className={`${ui.secondary} h-8 shrink-0 px-2.5 text-[11px]`}>{busy === key ? 'Saving…' : 'Mark paid'}</button>
                      ) : debt.from === userId ? (
                        <span className="shrink-0 text-[10px] text-cp-faint">They mark it paid</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {lastSettled && (
              <p className="mt-1.5 flex items-center gap-2 text-[11px] text-cp-sub">
                Marked as paid.
                <button type="button" disabled={Boolean(busy)} onClick={() => void settle(lastSettled, false)} className="inline-flex items-center gap-1 font-semibold text-cp-link"><Undo2 size={12} />Undo</button>
              </p>
            )}
          </div>

          {expenses.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-cp-sub">Expenses ({expenses.length})</p>
              <ul className="divide-y divide-white/[0.06]">
                {visible.map((expense) => {
                  const share = myShares.get(expense.id);
                  const canDelete = !completed && (isHost || [expense.created_by, expense.paid_by].includes(userId));
                  return (
                    <li key={expense.id} className="flex items-center gap-2.5 py-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-[10px] font-bold text-cp-link">{expenseCategoryLabel(expense.category).slice(0, 4)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-cp-ink">{expense.title}</span>
                        <span className="block truncate text-[11px] text-cp-faint">{nameOf(profiles, expense.paid_by, userId)} paid · {formatTripDate(expense.expense_date)}</span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block text-[13px] font-bold text-cp-ink">{formatMoney(expense.amount)}</span>
                        {share && <span className="block text-[10px] text-cp-faint">your share {formatMoney(share.share_amount)}</span>}
                      </span>
                      {canDelete && (
                        <button type="button" aria-label={`Remove ${expense.title}`} disabled={Boolean(busy)} onClick={() => void remove(expense)} className="shrink-0 rounded-full p-1 text-cp-faint hover:text-cp-danger"><Trash2 size={13} /></button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {expenses.length > 5 && (
                <button type="button" onClick={() => setShowAll((value) => !value)} className="mt-1 text-[11px] font-semibold text-cp-link">{showAll ? 'Show fewer' : `Show all ${expenses.length}`}</button>
              )}
            </div>
          )}
          {balances.byCategory.length > 1 && (
            <p className="text-[11px] tabular-nums text-cp-faint">{balances.byCategory.map((row) => `${row.label} ${formatMoney(row.amount)}`).join(' · ')}</p>
          )}
          <p className="text-[11px] text-cp-faint">{completed ? 'The trip is completed, so expenses are final. You can still mark debts as paid.' : 'Only people on this trip can see these expenses. Pay each other directly, then mark it paid here.'}</p>
        </>
      )}
    </section>
  );
}

// ---------- Safety ----------

export function SafetyCard({ trip, stops = [], safetySettings = null, onOpenSafetySettings = null }) {
  const [shareNote, setShareNote] = useState('');
  const route = routeSummary(stops) || (trip.origin_city ? `${trip.origin_city} → ${trip.destination}` : trip.destination);
  const sharePlan = async () => {
    const dates = trip.start_date === trip.end_date ? formatTripDate(trip.start_date, true) : `${formatTripDate(trip.start_date, true)} to ${formatTripDate(trip.end_date, true)}`;
    const text = `My trip plan: ${trip.title}\n${route}\n${dates}\nTrip ID ${trip.trip_code} on Caspian Pal (${WEBSITE_URL})`;
    setShareNote('');
    try {
      const result = await shareWithDevice({ title: trip.title, text, dialogTitle: 'Share trip plan' });
      if (result === 'unavailable') {
        await navigator.clipboard?.writeText?.(text);
        setShareNote('Trip plan copied. Paste it to someone you trust.');
      }
    } catch {
      setShareNote('Could not open the share menu. Try again.');
    }
  };
  const contactPhone = safetySettings?.emergency_contact_phone || '';
  return (
    <section aria-label="Trip safety" data-trip-safety="" className={`${ui.card} space-y-2.5 p-3.5`}>
      <SectionTitle icon={ShieldCheck}>Trip safety</SectionTitle>
      <div className="grid grid-cols-2 gap-2">
        <a href="tel:112" className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[13px] font-bold text-cp-danger active:scale-[0.97]">
          <Siren size={16} />Emergency 112
        </a>
        {contactPhone ? (
          <a href={`tel:${contactPhone}`} className={`${ui.secondary} h-11 min-w-0 px-2 text-[13px]`}>
            <Phone size={15} /><span className="truncate">Call {safetySettings.emergency_contact_name || 'contact'}</span>
          </a>
        ) : (
          <button type="button" onClick={onOpenSafetySettings || undefined} disabled={!onOpenSafetySettings} className={`${ui.secondary} h-11 px-2 text-[12px]`}>
            <UserPlus size={15} />Add emergency contact
          </button>
        )}
      </div>
      <button type="button" onClick={() => void sharePlan()} className={`${ui.secondary} h-10 w-full text-xs`}><Share2 size={14} />Share trip plan</button>
      {shareNote && <p role="status" className="text-[11px] text-cp-sub">{shareNote}</p>}
      <p className="text-[11px] leading-relaxed text-cp-faint">Travellers verify a government ID before they can join a trip. Meet in public places first and keep plans in the trip chat.</p>
    </section>
  );
}
