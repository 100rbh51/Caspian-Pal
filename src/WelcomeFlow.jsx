import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Google's standard multi-colour "G" mark, as required on Google sign-in buttons. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5 shrink-0">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/** Two travel companions side by side, drawn in the app's blue and indigo. */
const CompanionPortrait = () => (
  <svg viewBox="0 0 140 140" role="img" aria-label="Two companions" className="h-full w-full">
    <defs>
      <linearGradient id="cpPortraitBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#1E3A8A" />
        <stop offset="1" stopColor="#1E1B4B" />
      </linearGradient>
    </defs>
    <rect width="140" height="140" fill="url(#cpPortraitBg)" />
    <circle cx="112" cy="28" r="10" fill="#93C5FD" opacity=".55" />
    <circle cx="90" cy="60" r="16" fill="#C7D2FE" />
    <path d="M60 140c0-31 12-46 30-46s30 15 30 46z" fill="#6366F1" />
    <circle cx="54" cy="68" r="18" fill="#DBEAFE" />
    <path d="M20 140c0-29 14-44 34-44s34 15 34 44z" fill="#3B82F6" />
  </svg>
);

const BACKGROUND = 'linear-gradient(180deg, #0A0E17 0%, #05070B 100%)';
const PANEL_PADDING = {
  paddingTop: 'max(1.25rem, calc(0.75rem + var(--cp-safe-top)))',
  paddingBottom: 'max(1.5rem, calc(1rem + var(--cp-safe-bottom)))'
};

/**
 * Logged-out onboarding: a welcome step, then Google sign-in. Both steps sit side by side and
 * slide with a transform; the step that is off screen is inert, so it can't take focus.
 */
export default function WelcomeFlow({ onGoogleLogin, busy = false, privacyUrl }) {
  const [step, setStep] = useState(1);
  const welcomeHeadingRef = useRef(null);
  const joinHeadingRef = useRef(null);
  const stepChangedRef = useRef(false);

  // After a step change, move focus to the new step's heading so screen readers follow along.
  useEffect(() => {
    if (!stepChangedRef.current) return;
    (step === 1 ? welcomeHeadingRef : joinHeadingRef).current?.focus({ preventScroll: true });
  }, [step]);

  // Android's back button returns from sign-in to the welcome step.
  useEffect(() => {
    if (step !== 2 || !Capacitor.isNativePlatform()) return undefined;
    const listener = CapApp.addListener('backButton', () => {
      stepChangedRef.current = true;
      setStep(1);
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [step]);

  const goTo = (next) => {
    stepChangedRef.current = true;
    setStep(next);
  };

  return (
    <div className="relative h-full overflow-hidden text-white" style={{ background: BACKGROUND }}>
      <div
        className="flex h-full w-[200%] transition-transform duration-[400ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
        style={{ transform: step === 2 ? 'translateX(-50%)' : 'translateX(0)' }}
      >
        {/* Step 1: welcome */}
        <section aria-labelledby="cp-welcome-title" inert={step !== 1} className="flex h-full w-1/2 flex-col px-6" style={PANEL_PADDING}>
          <div className="native-scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="my-auto flex flex-col items-center py-2">
              <div className="size-[clamp(88px,15svh,144px)] shrink-0 overflow-hidden rounded-[28px] border-2 border-white shadow-[0_0_32px_rgba(59,130,246,0.45),0_0_72px_rgba(139,92,246,0.3)]">
                <CompanionPortrait />
              </div>
              <h1
                id="cp-welcome-title"
                ref={welcomeHeadingRef}
                tabIndex={-1}
                className="mt-[clamp(14px,3svh,24px)] text-center text-[28px] font-extrabold leading-tight tracking-tight text-white outline-none"
              >
                Welcome to Caspian Pal
              </h1>
              <div className="mt-[clamp(14px,3svh,24px)] w-full max-w-[360px] rounded-3xl bg-[#F8FAFC] p-5 text-[#334155] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]">
                <p className="text-lg font-extrabold text-[#0F172A]">Namaskar Dosto!</p>
                <p className="mt-2 text-[15px] leading-relaxed">Find companions for travel, sports, study guidance and interesting activities.</p>
                <p className="mt-2 text-[15px] leading-relaxed">Connect with people who share your interests and discover new experiences together.</p>
                <p className="mt-4 text-[15px] font-bold text-[#0F172A]">Caspian Pal</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => goTo(2)}
            className="mt-4 flex h-14 w-full shrink-0 items-center justify-center gap-1 rounded-2xl bg-[#2563EB] text-base font-bold text-white shadow-[0_12px_32px_-12px_rgba(37,99,235,0.8)] transition-[transform,background-color] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98]"
          >
            Get Started
            <ChevronRight size={20} strokeWidth={2.6} aria-hidden />
          </button>
        </section>

        {/* Step 2: Google sign-in */}
        <section aria-labelledby="cp-join-title" inert={step !== 2} className="flex h-full w-1/2 flex-col px-6" style={PANEL_PADDING}>
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => goTo(1)}
              aria-label="Back"
              className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-white transition-[transform,background-color] duration-150 hover:bg-white/[0.06] active:scale-95"
            >
              <ChevronLeft size={26} strokeWidth={2.4} aria-hidden />
            </button>
          </div>
          <div className="native-scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="my-auto flex flex-col items-center py-4 text-center">
              <span aria-hidden className="flex size-20 items-center justify-center rounded-[22px] bg-[#2563EB] text-[28px] font-black tracking-tight text-white shadow-[0_0_40px_rgba(37,99,235,0.45)]">
                CP
              </span>
              <h1
                id="cp-join-title"
                ref={joinHeadingRef}
                tabIndex={-1}
                className="mt-6 text-[28px] font-extrabold leading-tight tracking-tight text-white outline-none"
              >
                Join Caspian Pal
              </h1>
              <p className="mt-2 text-[15px] text-[#9CA3AF]">Sign in with Google to continue.</p>
            </div>
          </div>
          <div className="mt-4 shrink-0 space-y-3">
            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={busy}
              className="flex h-14 w-full items-center justify-center gap-3 rounded-2xl bg-white text-base font-bold text-[#0F172A] shadow-[0_12px_32px_-14px_rgba(255,255,255,0.35)] transition-[transform,background-color] duration-150 hover:bg-[#F1F5F9] active:scale-[0.98] disabled:opacity-60"
            >
              <GoogleMark />
              Continue with Google
            </button>
            <p className="text-center text-[11px] text-[#6B7280]">
              By continuing you agree to our{' '}
              <a href={privacyUrl} target="_blank" rel="noreferrer" className="font-semibold text-[#9CA3AF] underline underline-offset-2">Terms &amp; Privacy Policy</a>.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
