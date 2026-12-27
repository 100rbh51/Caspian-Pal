// The plan inside a trip: the route map and stop timeline (with live companion pins and in-app
// directions to any stop, trips/InAppNavigationSheet), the host's cost estimate, the group's
// expense splitter ("who owes whom") and the safety card (live location sharing, emergency calls
// and the trip status for family).
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, CircleAlert, HandCoins, Navigation, Phone, Plus, Radio, Route, Share2, ShieldCheck, Siren, Trash2, Undo2, UserPlus, Wallet
} from 'lucide-react';
import { TRAVELLER_COLUMNS, formatTripDate, todayIST } from './tripUtils';
import { TravellerAvatar } from './travelUi';
import { ui } from './travelTheme';
import { distanceKm, legsOf, routeForTrip, routeSummary, stopHasPoint, travelModeOf } from './tripRoute';
import { routeProgress, tripStatusText } from './tripLive';
import {
  EXPENSE_CATEGORIES, equalShare, estimateBreakdown, estimateTotalOf, expenseCategoryLabel, formatMoney, groupSizeOf, guessExpenseCategory,
  splitEqually, toPaise, tripBalances
} from './tripMoney';
import { MapFallback } from './RouteBuilder';
import { shareWithDevice } from './deviceShare';
import { createPortal } from 'react-dom';
import { useSheetAside } from './components/sheetAside';
import { WEBSITE_URL } from './privacyDefaults';
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';
import { fetchPayeeUpiId, upiNote, upiPayLink } from './trips/upi';
import UpiIdField from './trips/UpiIdField';

const RouteMap = lazy(() => import('./RouteMap'));
import { flightOnly } from './trips/international';
const InAppNavigationSheet = lazy(() => import('./trips/InAppNavigationSheet'));

const placeLabel = (stop) => `${stop.place_name}${stop.country && stop.country !== 'India' ? `, ${stop.country}` : ''}`;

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

const IN_PROGRESS = ['Trip Started', 'Reached Destination'];

export function TripRouteSection({ trip, stops: rows, loading = false, livePins = [] }) {
  const { stops, approximate } = useMemo(() => routeForTrip(trip, rows), [rows, trip]);
  const onMap = stops.some((stop) => stop.lat !== null && stop.lat !== undefined);
  // Directions go to where the group is now, or to the start before the trip begins.
  const progress = routeProgress(trip, stops, todayIST());
  const inProgress = IN_PROGRESS.includes(trip.status);
  const target = stops[progress.index];
  const [navStop, setNavStop] = useState(null);
  // No road directions to a stop overseas or too far to drive.
  const drivable = (stop) => stopHasPoint(stop) && !flightOnly({ lat: Number(stop.lat), lng: Number(stop.lng), name: stop.place_name, country: stop.country });
  const directions = target && drivable(target) ? { onOpen: () => setNavStop(target), label: `Directions to ${target.place_name}` } : null;
  const firstStop = stops[0] && stopHasPoint(stops[0]) ? stops[0] : null;
  const aside = useSheetAside();
  const mapHeight = aside.wide ? '100%' : 170;
  const map = loading ? <MapFallback height={mapHeight} /> : (onMap || livePins.length > 0) ? (
    <Suspense fallback={<MapFallback height={mapHeight} />}>
      <RouteMap
        stops={stops}
        height={mapHeight}
        title={routeSummary(stops) || trip.destination}
        label={`Map of the route: ${routeSummary(stops)}${livePins.length ? `, with ${livePins.length} live location${livePins.length === 1 ? '' : 's'}` : ''}`}
        activeIndex={inProgress ? progress.index : -1}
        live={livePins}
        directions={directions}
      />
    </Suspense>
  ) : aside.wide ? <p className="flex h-full items-center justify-center rounded-2xl bg-cp-raised px-6 text-center text-[13px] text-cp-sub">This trip’s places aren’t on the map yet.</p> : null;
  return (
    <section aria-label="Route" data-trip-route="">
      <SectionTitle icon={Route}>Route{stops.length > 1 ? ` · ${stops.length} stops` : ''}</SectionTitle>
      {aside.wide ? aside.node && createPortal(map, aside.node) : map}
      <ol className="mt-3 space-y-0">
        {stops.map((stop, index) => {
          const leg = index ? legsOf(stops)[index - 1] : null;
          const Mode = leg ? travelModeOf(leg.mode).icon : null;
          const km = leg ? distanceKm(leg.from, leg.to) : 0;
          const dates = [stop.arrival_date && `Arrive ${formatTripDate(stop.arrival_date)}`, stop.departure_date && `Leave ${formatTripDate(stop.departure_date)}`].filter(Boolean).join(' · ');
          const canNavigate = drivable(stop);
          const current = inProgress && index === progress.index ? (progress.phase === 'heading' ? 'Next' : 'Now') : '';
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
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-cp-ink">{stop.place_name}{stop.country && stop.country !== 'India' ? `, ${stop.country}` : ''}</span>
                    {current && <span data-stop-now="" className="shrink-0 rounded-full bg-[#2563EB]/15 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-cp-link">{current}</span>}
                  </span>
                  {dates && <span className="block truncate text-[11px] tabular-nums text-cp-faint">{dates}</span>}
                </span>
                {canNavigate && (
                  <button
                    type="button"
                    onClick={() => setNavStop(stop)}
                    aria-label={`Directions to ${stop.place_name}`}
                    title="Directions"
                    data-open-in-maps="stop"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-cp-link active:scale-90 cp-hit"
                  >
                    <Navigation size={14} />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {approximate && stops.length > 0 && <p className="mt-2 text-[11px] text-cp-faint">The host has not added stops yet, so this shows the start and destination only.</p>}
      {navStop && (
        <Suspense fallback={null}>
          <InAppNavigationSheet
            destination={{ lat: navStop.lat, lng: navStop.lng, name: placeLabel(navStop), mode: navStop.travel_mode === 'trek' ? 'walking' : 'driving' }}
            fallbackStart={firstStop && firstStop !== navStop ? { lat: firstStop.lat, lng: firstStop.lng, name: placeLabel(firstStop) } : null}
            onClose={() => setNavStop(null)}
          />
        </Suspense>
      )}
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
          <button key={item.key} type="button" role="radio" aria-checked={category === item.key} onClick={() => setPicked(item.key)} className={`h-8 rounded-full border px-3 text-[11px] font-semibold ${category === item.key ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink-3'} cp-hit`}>{item.label}</button>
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
          <button key={key} type="button" role="radio" aria-checked={split === key} onClick={() => setSplit(key)} className={`rounded-lg py-1.5 text-xs font-semibold ${split === key ? 'bg-[#2563EB] text-white' : 'text-cp-sub'} cp-hit`}>{label}</button>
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
        <button type="button" disabled={busy} onClick={onCancel} className={`${ui.secondary} h-10 text-xs cp-hit`}>Cancel</button>
        <button type="button" disabled={busy} onClick={save} className={`${ui.primary} h-10 text-xs cp-hit`} data-expense-save>{busy ? 'Saving…' : 'Add expense'}</button>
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
  // UPI IDs of the people you owe, and whether you have saved your own.
  const [payees, setPayees] = useState({});
  const [copied, setCopied] = useState('');
  const owedTo = balances.debts.filter((debt) => debt.from === userId).map((debt) => debt.to).join(',');
  useEffect(() => {
    let active = true;
    const ids = owedTo ? owedTo.split(',') : [];
    void Promise.all(ids.map(async (id) => [id, (await fetchPayeeUpiId(supabase, trip.id, id)).upiId])).then((rows) => {
      if (active) setPayees(Object.fromEntries(rows));
    });
    return () => { active = false; };
  }, [supabase, trip.id, owedTo]);
  const copyPayment = async (debt) => {
    const text = `${formatMoney(debt.amount)} to ${nameOf(profiles, debt.to, userId)} for ${upiNote(trip.title)}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(debt.to);
    } catch {
      setError('Could not copy. The amount is shown above.');
    }
  };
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
      {state === 'loading' && <div role="status" aria-label="Loading expenses" className="space-y-2"><span className="cp-skeleton block h-10 rounded-xl" /><span className="cp-skeleton block h-10 w-3/4 rounded-xl" /></div>}
      {state === 'error' && <p className="text-xs text-cp-faint">Could not load expenses. <button type="button" onClick={() => { setState('loading'); void load(); }} className="font-semibold text-cp-link">Try again</button></p>}
      {state === 'ready' && (
        <>
          <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-y border-white/[0.07] text-center">
            {[['Group spent', formatMoney(balances.total)], ['You paid', formatMoney(mine.paid)], ['Your share', formatMoney(mine.share)]].map(([label, value]) => (
              <div key={label} className="px-1.5 py-2">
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
              <ul className="divide-y divide-white/[0.06]" data-expense-debts="">
                {balances.debts.map((debt) => {
                  const canSettle = debt.to === userId || isHost;
                  const key = `settle-${debt.from}-${debt.to}`;
                  return (
                    <li key={`${debt.from}-${debt.to}`} className="py-2">
                      <div className="flex items-center gap-2">
                      <TravellerAvatar profile={profiles[debt.from]} size="h-7 w-7" />
                      <p className="min-w-0 flex-1 text-[12px] leading-snug text-cp-ink">
                        <span className="font-semibold">{nameOf(profiles, debt.from, userId)}</span> {debt.from === userId ? 'owe' : 'owes'} <span className="font-semibold">{debt.to === userId ? 'you' : nameOf(profiles, debt.to, userId)}</span>
                        <span className="block text-[13px] font-bold tabular-nums text-cp-link">{formatMoney(debt.amount)}</span>
                      </p>
                      {canSettle ? (
                        <button type="button" disabled={Boolean(busy)} onClick={() => void settle(debt)} className={`${ui.secondary} h-8 shrink-0 px-2.5 text-[11px] cp-hit`}>{busy === key ? 'Saving…' : debt.to === userId ? 'Mark received' : 'Mark settled'}</button>
                      ) : debt.from === userId ? (
                        <span className="shrink-0 text-[10px] text-cp-faint">They mark it received</span>
                      ) : null}
                      </div>
                      {debt.from === userId && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 pl-9" data-upi-pay="">
                          {payees[debt.to] && (
                            <a href={upiPayLink({ upiId: payees[debt.to], name: nameOf(profiles, debt.to, userId), amount: debt.amount, note: upiNote(trip.title) })} className={`${ui.primary} h-9 px-3.5 text-[12px] no-underline`} data-upi-link="">
                              Pay via UPI
                            </a>
                          )}
                          <button type="button" onClick={() => void copyPayment(debt)} className={`${ui.secondary} h-9 px-3 text-[12px]`} data-upi-copy="">
                            {copied === debt.to ? <><Check size={13} />Copied</> : 'Copy amount and note'}
                          </button>
                          <p className="m-0 w-full break-all text-[11px] text-cp-faint">
                            {payees[debt.to] ? <>UPI ID <span className="select-all font-mono text-cp-sub">{payees[debt.to]}</span></> : 'They haven’t added a UPI ID. Ask them for it, or pay in cash.'}
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {lastSettled && (
              <p className="mt-1.5 flex items-center gap-2 text-[11px] text-cp-sub">
                Marked as received.
                <button type="button" disabled={Boolean(busy)} onClick={() => void settle(lastSettled, false)} className="inline-flex items-center gap-1 font-semibold text-cp-link"><Undo2 size={12} />Undo</button>
              </p>
            )}
          </div>

          {balances.debts.some((debt) => debt.to === userId) && <UpiIdField supabase={supabase} />}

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
          <p className="text-[11px] text-cp-faint">{completed ? 'The trip is completed, so expenses are final. You can still mark debts as received.' : 'Only people on this trip can see these expenses. Pay each other directly, then the person paid marks it received.'}</p>
        </>
      )}
    </section>
  );
}

// ---------- Safety ----------

const LiveSwitch = ({ on }) => (
  <span aria-hidden className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-[#2563EB]' : 'bg-zinc-700'}`}>
    <span className={`absolute left-[3px] top-[3px] h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)] transition-transform duration-200 ${on ? 'translate-x-[18px]' : ''}`} />
  </span>
);

// "Share live location with trip companions": the switch, what it is doing now, and who else is
// sharing. live comes from useTripLiveTracking.
function LiveShareControl({ live }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  if (!live?.active) return null;
  const { mine, otherDevice, companions, myFreshness } = live;
  const status = mine?.status || (otherDevice ? 'other' : 'off');
  const on = status === 'starting' || status === 'on' || status === 'other';
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    if (on) {
      const { error } = await live.stop();
      if (error) setNote(isNetworkError(error) ? 'Sharing is off on this phone. Your last pin clears when you are back online.' : 'Sharing is off on this phone. Your last pin may show for a little while.');
    } else {
      await live.start();
    }
    setBusy(false);
  };
  const statusText = {
    off: 'Off. Only companions on this trip would see your pin, never other travellers.',
    error: mine?.error || 'Live location stopped.',
    starting: 'Finding your location…',
    on: `Your pin: ${myFreshness?.label || 'Live · just now'}`,
    other: 'On from another phone signed in to your account. Turn off to stop.'
  }[status];
  return (
    <div data-live-share={status} className="border-y border-white/[0.07] py-3">
      <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={() => void toggle()} className="flex w-full items-center gap-3 text-left disabled:opacity-60">
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link">
          <Radio size={17} />
          {status === 'on' && (
            <span className="absolute right-0 top-0 flex h-2.5 w-2.5" data-live-pulse="">
              <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 motion-safe:animate-ping" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold leading-snug text-cp-ink">Share live location with trip companions</span>
          <span className={`mt-0.5 block text-[11px] leading-snug ${status === 'error' ? 'text-cp-danger' : status === 'on' ? 'text-cp-good' : 'text-cp-sub'}`}>{statusText}</span>
        </span>
        <LiveSwitch on={on} />
      </button>
      {mine?.error && status !== 'error' && <p className="mt-1.5 pl-12 text-[11px] text-cp-sub">{mine.error}</p>}
      {on && status !== 'other' && (
        <p className="mt-1.5 pl-12 text-[11px] leading-snug text-cp-faint">Battery friendly: updates at most every 10 seconds when you move, and only while Caspian Pal is open. It turns off when the trip ends or you leave.</p>
      )}
      {note && <p role="status" className="mt-1.5 pl-12 text-[11px] text-cp-sub">{note}</p>}
      {companions.length > 0 ? (
        <ul aria-label="Companions sharing their location" className="mt-2.5 space-y-1.5 border-t border-white/[0.06] pt-2.5">
          {companions.map((pin) => (
            <li key={pin.id} data-live-companion={pin.fresh ? 'fresh' : 'stale'} className="flex items-center gap-2">
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white ${pin.fresh ? 'bg-emerald-600' : 'bg-slate-500'}`}>{pin.initials}</span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-cp-ink">{pin.name}{pin.isHost ? ' · host' : ''}</span>
              <span className={`shrink-0 text-[11px] tabular-nums ${pin.fresh ? 'text-cp-good' : 'text-cp-faint'}`}>{pin.label}</span>
            </li>
          ))}
        </ul>
      ) : on && (
        <p className="mt-2 border-t border-white/[0.06] pt-2 text-[11px] text-cp-faint">No companions are sharing right now.</p>
      )}
    </div>
  );
}

export function SafetyCard({ trip, stops = [], safetySettings = null, onOpenSafetySettings = null, live = null, host = null }) {
  const [shareNote, setShareNote] = useState('');
  const shareStatus = async () => {
    const profiles = live?.profiles || {};
    const rosterKnown = Boolean(live?.active && live.members.length);
    const companionNames = rosterKnown
      ? live.members.filter((member) => member.user_id !== trip.creator_id).map((member) => profiles[member.user_id]?.username).filter(Boolean)
      : null;
    const text = tripStatusText({
      trip,
      stops,
      today: todayIST(),
      hostName: profiles[trip.creator_id]?.username || host?.username || '',
      companionNames,
      point: live?.mine?.status === 'on' ? live.mine.point : null,
      website: WEBSITE_URL
    });
    setShareNote('');
    try {
      const result = await shareWithDevice({ title: `Trip status: ${trip.title}`, text, dialogTitle: 'Share trip status' });
      if (result === 'unavailable') {
        await navigator.clipboard?.writeText?.(text);
        setShareNote('Trip status copied. Paste it to family or your emergency contact.');
      }
    } catch {
      setShareNote('Could not open the share menu. Try again.');
    }
  };
  const contactPhone = safetySettings?.emergency_contact_phone || '';
  return (
    <section aria-label="Trip safety" data-trip-safety="" className={`${ui.card} space-y-2.5 p-3.5`}>
      <SectionTitle icon={ShieldCheck}>Trip safety</SectionTitle>
      <LiveShareControl live={live} />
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
      <button type="button" data-share-status="" onClick={() => void shareStatus()} className={`${ui.secondary} h-10 w-full text-xs`}><Share2 size={14} />Share trip status with family</button>
      {shareNote && <p role="status" className="text-[11px] text-cp-sub">{shareNote}</p>}
      <p className="text-[11px] leading-relaxed text-cp-faint">Travellers verify a government ID before they can join a trip. Meet in public places first and keep plans in the trip chat.</p>
    </section>
  );
}
