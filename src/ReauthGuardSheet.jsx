// "Verify it's you": the current password, or a 6-digit code sent to the account's email, before a
// sensitive action (download your data, deactivate, delete, password, sign out other devices,
// phone number). Either one signs in again, which refreshes the sign-in time the server checks.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { Sheet } from './travelUi';
import { ui } from './travelTheme';
import { useBackLayer } from './backStack';
import { useSettingsLayer } from './settings/settingsContext';
import { maskEmail, reauthErrorText, reauthOptionsFor, recentlyVerified } from './reauth';

const NATIVE_AUTH_CALLBACK_URL = 'me.caspianpal.app://login-callback';
const RESEND_SECONDS = 45;

export default function ReauthGuardSheet({ supabase, authUser, purpose = '', onVerified, onClose }) {
  const options = reauthOptionsFor(authUser);
  const [method, setMethod] = useState(options.hasPassword ? 'password' : 'code');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const doneRef = useRef(false);
  const inputRef = useRef(null);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onVerified?.();
  }, [onVerified]);

  useBackLayer(true, () => { if (!busy) onClose?.(); });
  // Inside Settings, Back closes this sheet (through the layer above), not the page under it.
  useSettingsLayer(true, () => {});

  // A sign-in link (instead of a code) opened from the email also counts once it is back here.
  useEffect(() => {
    if (!sentAt) return undefined;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user?.id === authUser?.id && recentlyVerified(session, Date.now(), 120)) {
        window.setTimeout(finish, 0);
      }
    });
    return () => data?.subscription?.unsubscribe();
  }, [authUser?.id, finish, sentAt, supabase]);

  useEffect(() => {
    if (!sentAt) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [method, sentAt]);

  const checkPassword = async (event) => {
    event?.preventDefault();
    if (busy || !password) return;
    setBusy('Checking…');
    setError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: options.email, password });
    setBusy('');
    if (signInError) {
      setError(reauthErrorText(signInError));
      return;
    }
    setPassword('');
    finish();
  };

  const sendCode = async () => {
    if (busy) return;
    setBusy('Sending…');
    setError('');
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: options.email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: Capacitor.isNativePlatform() ? NATIVE_AUTH_CALLBACK_URL : window.location.origin
      }
    });
    setBusy('');
    if (sendError) {
      setError(reauthErrorText(sendError, 'Could not send a code. Try again.'));
      return;
    }
    setCode('');
    setSentAt(Date.now());
    setNow(Date.now());
  };

  const checkCode = async (event) => {
    event?.preventDefault();
    if (busy || code.length !== 6) return;
    setBusy('Checking…');
    setError('');
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: options.email, token: code, type: 'email' });
    setBusy('');
    if (verifyError) {
      setError(reauthErrorText(verifyError));
      return;
    }
    finish();
  };

  const waitLeft = sentAt ? Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000)) : 0;
  const both = options.hasPassword && options.canEmailCode;

  return (
    <Sheet title="Verify it’s you" onClose={onClose} busy={Boolean(busy)}>
      <div data-reauth-sheet={method} className="pb-1">
        <p className="flex items-start gap-2 text-[13px] leading-relaxed text-cp-sub">
          <ShieldCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-cp-link" />
          <span>{purpose ? `${purpose}. ` : ''}{method === 'password' ? 'Enter your Caspian Pal password.' : 'We’ll email you a 6-digit code.'}</span>
        </p>

        {both && (
          <div role="radiogroup" aria-label="How to verify" className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1">
            {[['password', 'Password', KeyRound], ['code', 'Email code', Mail]].map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={method === value}
                disabled={Boolean(busy)}
                onClick={() => { setMethod(value); setError(''); }}
                data-reauth-method={value}
                className={`flex h-9 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition ${method === value ? 'bg-[#2563EB] text-white' : 'text-cp-sub'} cp-hit`}
              >
                <Icon size={15} aria-hidden />{label}
              </button>
            ))}
          </div>
        )}

        {!options.canEmailCode && !options.hasPassword && (
          <p role="alert" className="mt-4 text-sm text-cp-danger">This account has no email to verify with. Contact support from Help Centre.</p>
        )}

        {method === 'password' && options.hasPassword && (
          <form onSubmit={(event) => void checkPassword(event)} className="mt-4">
            <label className={ui.label} htmlFor="reauth-password">Password</label>
            <input
              ref={inputRef}
              id="reauth-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); setError(''); }}
              data-reauth-field="password"
              className={`${ui.input} mt-1`}
            />
            {error && <p role="alert" className="mt-2 text-xs text-cp-danger">{error}</p>}
            <button type="submit" disabled={!password || Boolean(busy)} data-reauth-submit="" className={`${ui.primary} mt-4 h-12 w-full text-[15px]`}>
              {busy || 'Continue'}
            </button>
          </form>
        )}

        {method === 'code' && options.canEmailCode && (
          <div className="mt-4">
            {!sentAt ? (
              <>
                <p className="text-sm text-cp-ink">Code goes to <span className="font-semibold" data-reauth-email="">{maskEmail(options.email)}</span></p>
                {error && <p role="alert" className="mt-2 text-xs text-cp-danger">{error}</p>}
                <button type="button" onClick={() => void sendCode()} disabled={Boolean(busy)} data-reauth-send="" className={`${ui.primary} mt-4 h-12 w-full text-[15px]`}>
                  {busy || 'Send code'}
                </button>
              </>
            ) : (
              <form onSubmit={(event) => void checkCode(event)}>
                <label className={ui.label} htmlFor="reauth-code">Code sent to {maskEmail(options.email)}</label>
                <input
                  ref={inputRef}
                  id="reauth-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                  placeholder="000000"
                  data-reauth-field="code"
                  className={`${ui.input} mt-1 text-center font-mono text-lg tracking-[0.4em]`}
                />
                {error && <p role="alert" className="mt-2 text-xs text-cp-danger">{error}</p>}
                <button type="submit" disabled={code.length !== 6 || Boolean(busy)} data-reauth-submit="" className={`${ui.primary} mt-4 h-12 w-full text-[15px]`}>
                  {busy || 'Verify'}
                </button>
                <button
                  type="button"
                  disabled={waitLeft > 0 || Boolean(busy)}
                  onClick={() => void sendCode()}
                  data-reauth-resend=""
                  className="mt-1 flex h-11 w-full items-center justify-center text-[13px] font-semibold text-cp-link disabled:text-cp-faint"
                >
                  {waitLeft > 0 ? `Send a new code in ${waitLeft}s` : 'Send a new code'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
