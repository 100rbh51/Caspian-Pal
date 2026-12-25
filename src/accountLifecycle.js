// Deactivate, delete (after 45 days), come back. The database does the work and checks the
// sign-in is recent (20261231210000_post_views_and_account_lifecycle.sql); this is the app side.
import { useEffect, useState } from 'react';
import { isMissingSchemaError } from './tripUtils';
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';
import { needsFreshSignIn } from './reauth';

export const DELETION_GRACE_DAYS = 45;

export const DEACTIVATE_REASONS = [
  'Taking a break',
  'Too many notifications',
  'Privacy worries',
  'Not finding travel companions',
  'I have another account',
  'Something else'
];
export const DELETE_REASONS = [
  'I don’t travel much anymore',
  'Privacy worries',
  'Safety worries',
  'Not finding travel companions',
  'I have another account',
  'Something else'
];

export const ACCOUNT_PLACEHOLDER = { deactivated: 'Deactivated account', deleted: 'Deleted account' };

/** "Taking a break" or "Something else: <details>", at most 500 characters. */
export const reasonText = (reason, details = '') => {
  const extra = String(details || '').replace(/\s+/g, ' ').trim();
  return (extra ? `${reason}: ${extra}` : reason).slice(0, 500);
};

const lifecycleMessage = (error, fallback) => {
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  if (needsFreshSignIn(error)) return 'Verify it’s you again to continue.';
  if (isMissingSchemaError(error)) return 'This isn’t available yet. Try again in a little while.';
  const text = String(error?.message || '').trim();
  return text && text.length < 160 && !/violates|syntax|function|relation|column|jwt|permission denied/i.test(text) ? text : fallback;
};

const call = async (supabase, name, args, fallback) => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw Object.assign(new Error(lifecycleMessage(error, fallback)), { code: error.code, cause: error, reauth: needsFreshSignIn(error) });
  return data || {};
};

export const deactivateAccount = (supabase, reason) => call(supabase, 'caspian_deactivate_account', { p_reason: reason }, 'Could not deactivate your account. Try again.');
export const requestAccountDeletion = (supabase, reason) => call(supabase, 'caspian_request_account_deletion', { p_reason: reason }, 'Could not schedule the deletion. Try again.');
export const reactivateAccount = (supabase) => call(supabase, 'caspian_reactivate_account', {}, 'Could not reactivate your account. Try again.');
export const cancelAccountDeletion = (supabase) => call(supabase, 'caspian_cancel_account_deletion', {}, 'Could not cancel the deletion. Try again.');

/** Your own account's state: { status, deletionScheduledFor }, or null when it can't be read. */
export async function readAccountState(supabase, userId) {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase.from('profiles').select('account_status,deletion_scheduled_for').eq('id', userId).maybeSingle();
  if (error || !data) return null;
  return { status: data.account_status || 'active', deletionScheduledFor: data.deletion_scheduled_for || null };
}

/** "9 February 2027" */
export const deletionDateLabel = (value) => {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
};

// ---------- Placeholders for hidden people in lists ----------
// Hidden accounts can't be read, so lists ask which of their people are hidden. Answers are kept
// for a minute so scrolling and re-renders don't ask again.

const STATE_TTL_MS = 60 * 1000;
const known = new Map(); // id -> { state: '' | 'deactivated' | 'deleted', at }
const listeners = new Set();
let pending = new Set();
let flushTimer = 0;
let activeClient = null;

const fresh = (id) => {
  const entry = known.get(id);
  return entry && Date.now() - entry.at < STATE_TTL_MS ? entry : null;
};

const flush = async () => {
  flushTimer = 0;
  const ids = [...pending].slice(0, 500);
  pending = new Set([...pending].slice(500));
  if (pending.size) flushTimer = window.setTimeout(() => { void flush(); }, 0);
  if (!ids.length || !activeClient) return;
  const { data, error } = await activeClient.rpc('caspian_account_states', { p_ids: ids });
  const at = Date.now();
  if (error) {
    // Older database or offline: everyone shows as they are.
    ids.forEach((id) => known.set(id, { state: '', at }));
  } else {
    const hidden = new Map((data || []).map((row) => [row.id, row.account_status]));
    ids.forEach((id) => known.set(id, { state: hidden.get(id) || '', at }));
  }
  listeners.forEach((listener) => listener());
};

const request = (supabase, ids) => {
  activeClient = supabase;
  let added = false;
  ids.forEach((id) => {
    if (id && !fresh(id) && !pending.has(id)) {
      pending.add(id);
      added = true;
    }
  });
  if (added && !flushTimer) flushTimer = window.setTimeout(() => { void flush(); }, 30);
};

/** Forget what we know about these people (after a list reloads, for example). */
export const forgetAccountStates = (ids = null) => {
  if (!ids) known.clear();
  else ids.forEach((id) => known.delete(id));
};

/** { [id]: 'deactivated' | 'deleted' } for the hidden people among ids. */
export function useAccountStates(supabase, ids) {
  const key = [...new Set((ids || []).filter(Boolean))].sort().join(',');
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!supabase || !key) return undefined;
    const listener = () => setTick((value) => value + 1);
    listeners.add(listener);
    request(supabase, key.split(','));
    return () => { listeners.delete(listener); };
  }, [key, supabase]);
  const states = {};
  if (key) key.split(',').forEach((id) => {
    const state = known.get(id)?.state;
    if (state) states[id] = state;
  });
  return states;
}

/** The placeholder name for a hidden person, or ''. */
export const placeholderFor = (state) => ACCOUNT_PLACEHOLDER[state] || '';
