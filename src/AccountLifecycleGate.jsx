// Runs once per sign-in. A deactivated account comes back on its own; an account waiting for
// deletion gets a full-screen choice before anything else: keep it, or stay on course and log out.
import React, { useEffect, useState } from 'react';
import { userError } from './userMessages';
import { CalendarClock } from 'lucide-react';
import { ui } from './travelTheme';
import { useBackLayer } from './backStack';
import { cancelAccountDeletion, deletionDateLabel, reactivateAccount, readAccountState } from './accountLifecycle';

export default function AccountLifecycleGate({ supabase, userId, onLogout, onToast }) {
  const [pending, setPending] = useState(null); // { deletionScheduledFor } while the choice is open
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase || !userId) return undefined;
    let active = true;
    void (async () => {
      const state = await readAccountState(supabase, userId);
      if (!active || !state) return;
      if (state.status === 'deactivated') {
        try {
          await reactivateAccount(supabase);
          if (active) onToast?.('Welcome back. Your account is active again.');
        } catch (reactivateError) {
          console.warn('Reactivation skipped:', reactivateError?.message || reactivateError);
        }
      } else if (state.status === 'pending_deletion') {
        setPending({ deletionScheduledFor: state.deletionScheduledFor });
      }
    })();
    return () => { active = false; };
  }, [onToast, supabase, userId]);

  // The choice can't be dismissed with Back.
  useBackLayer(Boolean(pending), () => {});

  if (!pending) return null;

  const keep = async () => {
    if (busy) return;
    setBusy('keep');
    setError('');
    try {
      await cancelAccountDeletion(supabase);
      setPending(null);
      onToast?.('Deletion cancelled. Your account is safe.');
    } catch (cancelError) {
      setError(userError('Deletion could not be cancelled.', cancelError));
    } finally {
      setBusy('');
    }
  };

  const leave = () => {
    if (busy) return;
    setBusy('leave');
    onLogout?.();
  };

  const date = deletionDateLabel(pending.deletionScheduledFor);
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="cp-deletion-title" data-deletion-gate="" className="cp-page absolute inset-0 z-[96] flex flex-col bg-cp-bg px-6 text-cp-ink" style={{ paddingTop: 'max(3rem, var(--cp-safe-top))', paddingBottom: 'max(1.5rem, var(--cp-safe-bottom))' }}>
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/[0.12] text-rose-300"><CalendarClock size={26} /></span>
        <h1 id="cp-deletion-title" className="mt-5 text-[22px] font-extrabold leading-tight tracking-[-0.02em]">
          Account scheduled for permanent deletion{date ? ` on ${date}` : ''}
        </h1>
        <p className="mt-2 max-w-[300px] text-sm leading-relaxed text-cp-sub">Cancel to keep your profile, trips and messages. Otherwise it’s deleted for good on that date.</p>
      </div>
      {error && <p role="alert" className="mb-3 text-center text-xs text-cp-danger">{error}</p>}
      <div className="grid gap-2">
        <button type="button" disabled={Boolean(busy)} onClick={() => void keep()} data-deletion-keep="" className={`${ui.primary} h-12 w-full text-[15px]`}>
          {busy === 'keep' ? 'One moment…' : 'Cancel deletion & keep my account'}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={leave} data-deletion-leave="" className={`${ui.secondary} h-12 w-full text-[15px]`}>
          {busy === 'leave' ? 'Logging out…' : 'Keep scheduled for deletion'}
        </button>
      </div>
    </div>
  );
}
