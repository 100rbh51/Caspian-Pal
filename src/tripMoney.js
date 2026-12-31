// Trip money: the host's cost estimate, and the group's real expenses and who owes whom.
// Amounts are worked out in paise (whole numbers) so splits always add up exactly.

export const ESTIMATE_FIELDS = [
  { key: 'est_cab', category: 'cab', label: 'Cab and travel', short: 'Cab' },
  { key: 'est_stay', category: 'stay', label: 'Stay', short: 'Stay' },
  { key: 'est_trek', category: 'trek', label: 'Treks and activities', short: 'Trek' },
  { key: 'est_food', category: 'food', label: 'Food', short: 'Food' }
];

export const EXPENSE_CATEGORIES = [
  { key: 'cab', label: 'Cab' },
  { key: 'stay', label: 'Stay' },
  { key: 'trek', label: 'Trek' },
  { key: 'food', label: 'Food' },
  { key: 'other', label: 'Other' }
];
export const expenseCategoryLabel = (key) => EXPENSE_CATEGORIES.find((category) => category.key === key)?.label || 'Other';

// A first guess at the category from the bill's name, until the member picks one. The word that
// comes first decides: "Cab to Kaza" is a cab, "Dinner at the hotel" is food.
const CATEGORY_WORDS = [
  ['cab', /\b(cabs?|taxi|auto|rickshaw|bus|train|flights?|fuel|petrol|diesel|toll|parking|bikes?|scooty|rental|ferry|metro|jeep|drive)\b/i],
  ['stay', /\b(stay|hotels?|hostels?|homestays?|rooms?|camps?|tents?|guest ?house|resort|lodge|dorm)\b/i],
  ['trek', /\b(treks?|trekking|guides?|permits?|entry|rafting|paragliding|activit(y|ies)|tours?|porters?|gear|ski|skiing|safari|boating)\b/i],
  ['food', /\b(food|dinner|lunch|breakfast|snacks?|chai|tea|coffee|meals?|restaurant|cafe|dhaba|maggi|drinks?|groceries|thali)\b/i]
];
export const guessExpenseCategory = (title) => {
  const text = String(title || '');
  let best = { key: 'other', at: Infinity };
  for (const [key, words] of CATEGORY_WORDS) {
    const at = text.search(words);
    if (at >= 0 && at < best.at) best = { key, at };
  }
  return best.key;
};

export const toPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);
export const fromPaise = (paise) => paise / 100;

/** ₹1,234 or ₹1,234.50 (paise only when there are some). */
export const formatMoney = (rupees) => {
  const paise = Math.abs(toPaise(rupees));
  const whole = Math.floor(paise / 100);
  const rest = paise % 100;
  return `₹${whole.toLocaleString('en-IN')}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
};

/** Everyone on the trip when it is full: the host plus the companions they are looking for. */
export const groupSizeOf = (trip) => Math.max(1, Math.round(Number(trip?.party_size) || 1)) + Math.max(0, Math.round(Number(trip?.max_companions) || 0));

/** Sum of the host's estimates for the whole group, in rupees. */
export const estimateTotalOf = (trip) => ESTIMATE_FIELDS.reduce((sum, field) => sum + Math.max(0, Math.round(Number(trip?.[field.key]) || 0)), 0);
export const hasEstimate = (trip) => estimateTotalOf(trip) > 0;

/** The equal share of `total` for `people`, in rupees with paise (total / (1 + companions)). */
export const equalShare = (total, people) => (people > 0 ? Math.round((toPaise(total) / people)) / 100 : 0);
/** Whole rupees, rounded up so the group never comes up short (used for trips.budget_per_person). */
export const equalShareRupees = (total, people) => (people > 0 ? Math.ceil(Math.max(0, Number(total) || 0) / people) : 0);

/** The estimate per category with its share of the total, for the breakdown bars. */
export const estimateBreakdown = (trip) => {
  const total = estimateTotalOf(trip);
  return ESTIMATE_FIELDS
    .map((field) => ({ ...field, amount: Math.max(0, Math.round(Number(trip?.[field.key]) || 0)) }))
    .filter((row) => row.amount > 0)
    .map((row) => ({ ...row, percent: total ? Math.round((row.amount / total) * 100) : 0 }));
};

/**
 * The group's expenses worked out per person and per pair.
 *   expenses: [{ id, paid_by, amount, category }]
 *   shares:   [{ expense_id, user_id, share_amount, is_settled }]
 * Returns
 *   total      everything spent, in rupees
 *   byCategory [{ key, label, amount }]
 *   people     Map user_id → { paid, share, owes, owed } (rupees; owes/owed are still open)
 *   debts      [{ from, to, amount }] open debts between each pair after netting both ways,
 *              which is exactly what settle_trip_share clears for that pair.
 */
export const tripBalances = (expenses = [], shares = []) => {
  const payerOf = new Map(expenses.map((expense) => [expense.id, expense.paid_by]));
  const people = new Map();
  const person = (id) => {
    if (!people.has(id)) people.set(id, { paid: 0, share: 0, owes: 0, owed: 0 });
    return people.get(id);
  };
  const categoryTotals = new Map();
  let total = 0;
  expenses.forEach((expense) => {
    const paise = toPaise(expense.amount);
    total += paise;
    person(expense.paid_by).paid += paise;
    categoryTotals.set(expense.category, (categoryTotals.get(expense.category) || 0) + paise);
  });

  const pairKey = (first, second) => (first < second ? `${first}|${second}` : `${second}|${first}`);
  const pairs = new Map();
  shares.forEach((share) => {
    const payer = payerOf.get(share.expense_id);
    if (!payer) return;
    const paise = toPaise(share.share_amount);
    person(share.user_id).share += paise;
    if (share.is_settled || share.user_id === payer || paise <= 0) return;
    // Positive: the first id (alphabetically) owes the second.
    const key = pairKey(share.user_id, payer);
    const sign = share.user_id < payer ? 1 : -1;
    pairs.set(key, (pairs.get(key) || 0) + sign * paise);
  });

  const debts = [];
  pairs.forEach((net, key) => {
    if (!net) return;
    const [first, second] = key.split('|');
    const [from, to] = net > 0 ? [first, second] : [second, first];
    const paise = Math.abs(net);
    debts.push({ from, to, amount: fromPaise(paise) });
    person(from).owes += paise;
    person(to).owed += paise;
  });
  debts.sort((first, second) => second.amount - first.amount || first.from.localeCompare(second.from));

  const rupees = new Map([...people].map(([id, row]) => [id, {
    paid: fromPaise(row.paid), share: fromPaise(row.share), owes: fromPaise(row.owes), owed: fromPaise(row.owed)
  }]));
  return {
    total: fromPaise(total),
    byCategory: EXPENSE_CATEGORIES
      .map((category) => ({ ...category, amount: fromPaise(categoryTotals.get(category.key) || 0) }))
      .filter((row) => row.amount > 0),
    people: rupees,
    debts
  };
};

/** Splits `amount` equally between `count` people to the paisa (the first ones get any extra paisa). */
export const splitEqually = (amount, count) => {
  if (count <= 0) return [];
  const paise = toPaise(amount);
  const base = Math.floor(paise / count);
  const extra = paise - base * count;
  return Array.from({ length: count }, (_, index) => fromPaise(base + (index < extra ? 1 : 0)));
};
