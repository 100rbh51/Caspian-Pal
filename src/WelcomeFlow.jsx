import React, { useEffect, useRef, useState } from 'react';
import { useBackLayer } from './backStack';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';

/** Google's standard multi-colour "G" mark, as required on Google sign-in buttons. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" aria-hidden="true" className="h-5 w-5 shrink-0">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

// The app logo (public/app-logo.png). BASE_URL keeps the path right on the web and inside the Android app.
const LOGO_SRC = `${import.meta.env.BASE_URL}app-logo.png`;

/** The rounded-square app icon at the top of both steps. alt="" where a heading already names the app. */
const LogoTile = ({ alt = '', priority = false }) => (
  <div className="size-[clamp(88px,15svh,144px)] shrink-0 overflow-hidden rounded-[28px] border-2 border-white shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
    <img
      src={LOGO_SRC}
      alt={alt}
      width="144"
      height="144"
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      draggable="false"
      className="block h-full w-full select-none object-cover object-center"
    />
  </div>
);

// Each step is a px-6 panel; .cp-welcome-panel (index.css) keeps it clear of the status bar and the
// gesture bar, with more breathing room in the desktop phone preview.
const PANEL_CLASS = 'cp-welcome-panel flex h-full w-1/2 flex-col px-6';

/**
 * Logged-out onboarding: a welcome step, then Google sign-in. Both steps sit side by side and
 * slide with a transform; the step that is off screen is inert, so it can't take focus.
 */
// onOpenLegal opens the Terms of Service or Privacy Policy in the app's reader, over this screen.
// onBackToWebsite (web only) goes back to the caspianpal.me website.
// initialStep 2 opens straight on sign-in (from a profile link's "Sign in to follow & message").
// The website's "Log in" and "Register" arrive as /app?mode=login or ?mode=register.
const signInMode = () => {
  const mode = typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('mode');
  return mode === 'login' || mode === 'register' ? mode : '';
};
const HEADINGS = {
  login: ['Log in to Caspian App', 'Use the Google account you signed up with.'],
  register: ['Create your account', 'Sign up with Google. You need to be 18 or older.'],
  '': ['Join Caspian App', 'Sign in with Google to continue.']
};

export default function WelcomeFlow({ onGoogleLogin, busy = false, onOpenLegal, onBackToWebsite = null, initialStep = 1 }) {
  const [mode] = useState(signInMode);
  const [step, setStep] = useState(initialStep === 2 || mode ? 2 : 1);
  const [joinTitle, joinLine] = HEADINGS[mode];
  const welcomeHeadingRef = useRef(null);
  const joinHeadingRef = useRef(null);
  // Opened on sign-in by a tap: its heading takes focus, as after Get started.
  const stepChangedRef = useRef(initialStep === 2);

  // After a step change, move focus to the new step's heading so screen readers follow along.
  useEffect(() => {
    if (!stepChangedRef.current) return;
    (step === 1 ? welcomeHeadingRef : joinHeadingRef).current?.focus({ preventScroll: true });
  }, [step]);

  // Android back (and Escape) returns from sign-in to the welcome step. It shares the app's back
  // stack, so a policy opened on top closes first.
  useBackLayer(step === 2, () => {
    stepChangedRef.current = true;
    setStep(1);
  });

  const goTo = (next) => {
    stepChangedRef.current = true;
    setStep(next);
  };

  return (
    <div className="relative h-full overflow-hidden bg-cp-bg text-white">
      <div
        className="flex h-full w-[200%] transition-transform duration-[400ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
        style={{ transform: step === 2 ? 'translateX(-50%)' : 'translateX(0)' }}
      >
        {/* Step 1: welcome */}
        <section aria-labelledby="cp-welcome-title" inert={step !== 1} className={PANEL_CLASS}>
          {onBackToWebsite && (
            <div className="shrink-0">
              <a
                href="/"
                data-back-to-website=""
                onClick={(event) => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  onBackToWebsite();
                }}
                className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-cp-sub transition-colors duration-150 hover:text-white"
              >
                <ArrowLeft size={17} strokeWidth={2} aria-hidden />
                Back to website
              </a>
            </div>
          )}
          <div className="native-scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="my-auto flex flex-col items-center py-2">
              <LogoTile alt="Caspian Pal logo" priority />
              <h1
                id="cp-welcome-title"
                ref={welcomeHeadingRef}
                tabIndex={-1}
                className="mt-[clamp(14px,3svh,24px)] text-center text-[28px] font-extrabold leading-tight tracking-tight text-white outline-none"
              >
                Welcome to Caspian App
              </h1>
              <div className="mt-[clamp(14px,3svh,24px)] w-full max-w-[360px] rounded-2xl bg-[#F8FAFC] p-5 text-[#334155]">
                <p className="text-lg font-extrabold text-[#0F172A]">Namaskar Dosto!</p>
                <p className="mt-2 text-[15px] leading-relaxed">Travelling solo is great, until you want someone to split a cab with, share a trek, or just grab chai with in a new city.</p>
                <p className="mt-2 text-[15px] leading-relaxed">Caspian App helps you find travellers heading your way on the same dates, so you can talk before you plan anything.</p>
                <p className="mt-4 text-center text-[15px] font-bold text-[#0F172A]">Caspian</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => goTo(2)}
            className="mt-4 flex h-14 w-full shrink-0 items-center justify-center gap-1 rounded-2xl bg-[#2563EB] text-base font-bold text-white transition-[transform,background-color] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98]"
          >
            Get started
            <ChevronRight size={20} strokeWidth={2.25} aria-hidden />
          </button>
        </section>

        {/* Step 2: Google sign-in */}
        <section aria-labelledby="cp-join-title" inert={step !== 2} className={PANEL_CLASS}>
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => goTo(1)}
              aria-label="Back"
              className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-white transition-[transform,background-color] duration-150 hover:bg-white/[0.06] active:scale-95"
            >
              <ChevronLeft size={26} strokeWidth={1.9} aria-hidden />
            </button>
          </div>
          <div className="native-scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className="my-auto flex flex-col items-center py-4 text-center">
              <LogoTile />
              <h1
                id="cp-join-title"
                ref={joinHeadingRef}
                tabIndex={-1}
                className="mt-[clamp(14px,3svh,24px)] text-[28px] font-extrabold leading-tight tracking-tight text-white outline-none"
              >
                {joinTitle}
              </h1>
              <p className="mt-2 text-[15px] text-cp-sub">{joinLine}</p>
            </div>
          </div>
          <div className="mt-4 shrink-0 space-y-3">
            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={busy}
              data-google-signin=""
              className="flex h-14 w-full items-center justify-center gap-3 rounded-2xl bg-white text-base font-bold text-[#0F172A] transition-[transform,background-color] duration-150 hover:bg-[#F1F5F9] active:scale-[0.98] disabled:opacity-60"
            >
              <GoogleMark />
              Continue with Google
            </button>
            <p className="pt-1 text-center text-[11px] leading-5 text-cp-sub" data-welcome-legal="">
              By continuing you agree to our{' '}
              <button type="button" onClick={() => onOpenLegal('terms')} className="font-semibold text-cp-sub underline underline-offset-2 cp-hit">Terms of Service</button>
              {' '}and{' '}
              <button type="button" onClick={() => onOpenLegal('privacy')} className="font-semibold text-cp-sub underline underline-offset-2 cp-hit">Privacy Policy</button>.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
