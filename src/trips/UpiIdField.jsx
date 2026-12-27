// "Your UPI ID": optional, saved for the people who owe you on a trip. Used in Settings, Trips and
// under a trip's balances.
import React, { useEffect, useState } from 'react';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { UPI_ID_RE, cleanUpiId, fetchMyUpiId, saveMyUpiId } from './upi';

export default function UpiIdField({ supabase, onSaved = null, hint = 'Only people who owe you on a trip can see it. Money goes straight to you, never through Caspian Pal.' }) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState('');
  // loading, ready or unavailable
  const [state, setState] = useState('loading');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: '', bad: false });

  useEffect(() => {
    let active = true;
    void fetchMyUpiId(supabase).then(({ upiId, error }) => {
      if (!active) return;
      if (error) console.warn('UPI ID could not load:', error.message);
      setValue(upiId);
      setSaved(upiId);
      setState(error ? 'unavailable' : 'ready');
    });
    return () => { active = false; };
  }, [supabase]);

  const next = cleanUpiId(value);
  const invalid = Boolean(next) && !UPI_ID_RE.test(next);

  const save = async (event) => {
    event.preventDefault();
    if (invalid) {
      setMessage({ text: 'Enter a UPI ID like name@bank.', bad: true });
      return;
    }
    setBusy(true);
    setMessage({ text: '', bad: false });
    const { upiId, error } = await saveMyUpiId(supabase, next);
    setBusy(false);
    if (error) {
      setMessage({ text: userError('Could not save your UPI ID. Try again.', error), bad: true });
      return;
    }
    setValue(upiId);
    setSaved(upiId);
    setMessage({ text: upiId ? 'UPI ID saved.' : 'UPI ID removed.', bad: false });
    onSaved?.(upiId);
  };

  if (state === 'unavailable') return <p className="m-0 text-[12px] text-cp-faint">UPI IDs could not load. Try again later.</p>;
  return (
    <form onSubmit={save} className="space-y-1.5" data-upi-field="">
      <label className="block text-[12px] font-semibold text-cp-ink">
        Your UPI ID (optional)
        <span className="mt-1.5 flex gap-2">
          <input
            value={value}
            onChange={(event) => { setValue(event.target.value); setMessage({ text: '', bad: false }); }}
            placeholder="name@bank"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="email"
            maxLength={129}
            disabled={state === 'loading' || busy}
            className="cp-input h-11 min-w-0 flex-1 rounded-xl px-3 text-[14px] font-normal"
          />
          <button type="submit" disabled={state === 'loading' || busy || next === saved} className={`${ui.primary} h-11 shrink-0 px-4 text-[13px]`}>{busy ? 'Saving…' : 'Save'}</button>
        </span>
      </label>
      <p className={`m-0 text-[11px] leading-relaxed ${message.bad ? 'text-cp-danger' : 'text-cp-faint'}`} role={message.bad ? 'alert' : undefined}>{message.text || hint}</p>
    </form>
  );
}
