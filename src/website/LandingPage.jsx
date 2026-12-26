// The Caspian Pal website at caspianpal.me (web only; the Android app always opens the app).
// One job: show the trips that are open right now and say plainly how the ID check works. White and
// mist sections in the brand ink and blue, the app's own screens in the hero, real open trips as
// tickets (OpenTrips.jsx) and an ink footer. Every claim matches how the app works today (see
// src/legal/legalDocs.js); keep it that way.
import { useEffect, useState } from 'react';
import { ArrowUp, ChevronRight, Download, LifeBuoy, Mail, Phone } from 'lucide-react';
import AppPreview from './AppPreview.jsx';
import OpenTrips from './OpenTrips.jsx';
import { APP_PATH, hasSavedSession, inPlace, openWebApp } from './siteRoute.js';

const EMAIL = 'support@caspianpal.me';
const PHONE_DISPLAY = '+91 6391801434';
const PHONE_HREF = 'tel:+916391801434';
const APK_HREF = '/download/caspian-pal.apk';
const HELP_HREF = `mailto:${EMAIL}?subject=${encodeURIComponent('Safety and verification help')}`;
const NAV = [
  { id: 'trips', label: 'Trips' },
  { id: 'safety', label: 'Safety' }
];
// Sections an older link may still point at.
const OLD_SECTIONS = { features: 'how', creators: 'trips' };

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Scrolls to a section and puts its #id in the address, so the link can be shared. */
function goToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  window.history.replaceState(window.history.state, '', id === 'top' ? window.location.pathname : `#${id}`);
}

function SectionLink({ id, className, children }) {
  return (
    <a href={`#${id}`} className={className} onClick={(event) => inPlace(event, () => goToSection(id))}>
      {children}
    </a>
  );
}

/** A link into the web app: a real address for crawlers and new tabs, an instant switch on a plain click. */
function AppLink({ className, children, label }) {
  return (
    <a href={APP_PATH} aria-label={label} className={className} onClick={(event) => inPlace(event, openWebApp)}>
      {children}
    </a>
  );
}

const Logo = ({ size = 32 }) => (
  <img
    src="/app-logo.png"
    alt=""
    width={size}
    height={size}
    decoding="async"
    draggable="false"
    className="block shrink-0 select-none rounded-full object-cover"
    style={{ width: size, height: size }}
  />
);

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]';

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------

// A signed-in visitor sees the same two actions; "Open web app" gets a chevron, as it goes straight in.
function SiteHeader({ signedIn }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return (
    <header className={`sticky top-0 z-50 bg-white/[0.94] backdrop-blur-md transition-shadow duration-200 ${scrolled ? 'shadow-[0_1px_0_#DCE3EE]' : ''}`} data-site-header="">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-8">
        <SectionLink id="top" className={`flex min-h-11 shrink-0 items-center gap-2.5 rounded-full pr-2 ${focusRing}`}>
          <Logo />
          <span className="text-[18px] font-extrabold tracking-[-0.02em] text-[#0B1220]">Caspian</span>
        </SectionLink>
        <nav aria-label="Website" className="ml-3 hidden items-center sm:flex">
          {NAV.map((item) => (
            <SectionLink key={item.id} id={item.id} className={`inline-flex h-11 items-center rounded-full px-3.5 text-[15px] font-medium text-[#334155] transition-colors hover:text-[#0B1220] ${focusRing}`}>
              {item.label}
            </SectionLink>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <a
            href={APK_HREF}
            download
            aria-label="Download APK"
            data-site-apk=""
            className={`inline-flex size-11 items-center justify-center gap-2 rounded-full border border-[#C9D3E3] text-[14.5px] font-semibold text-[#0B1220] transition-colors hover:bg-[#F2F5FA] sm:w-auto sm:px-4 ${focusRing}`}
          >
            <Download size={17} aria-hidden />
            <span className="hidden sm:inline">Download APK</span>
          </a>
          <AppLink className={`inline-flex h-11 items-center gap-0.5 rounded-full bg-[#2563EB] text-[14.5px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] ${signedIn ? 'pl-4 pr-3 sm:pl-5 sm:pr-3.5' : 'px-4 sm:px-5'} ${focusRing}`}>
            <span className="sm:hidden">Open app</span>
            <span className="hidden sm:inline">Open web app</span>
            {signedIn && <ChevronRight size={17} strokeWidth={2.4} aria-hidden data-site-chevron="" />}
          </AppLink>
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

function Hero() {
  return (
    <section id="top" aria-labelledby="cp-site-title" className="overflow-hidden bg-white">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-8 sm:px-8 sm:pb-24 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-10 lg:pt-16">
        <div className="cp-site-rise">
          <h1 id="cp-site-title" className="m-0 max-w-[11ch] text-[48px] font-extrabold leading-[0.98] tracking-[-0.045em] text-[#0B1220] sm:text-[76px] lg:text-[84px]">
            Never travel solo unless you want to.
          </h1>
          <p className="m-0 mt-6 max-w-[26ch] text-[20px] leading-snug text-[#334155] sm:text-[23px]">Find ID-verified travel companions across India.</p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <AppLink className={`inline-flex h-14 items-center justify-center rounded-full bg-[#2563EB] px-8 text-[16px] font-semibold text-white transition-colors hover:bg-[#1D4ED8] ${focusRing}`}>
              Open web app
            </AppLink>
            <a href={APK_HREF} download className={`inline-flex h-14 items-center justify-center gap-2 rounded-full border-2 border-[#0B1220] px-8 text-[16px] font-semibold text-[#0B1220] transition-colors hover:bg-[#0B1220] hover:text-white ${focusRing}`}>
              <Download size={18} aria-hidden /> Download APK
            </a>
          </div>
          <p className="m-0 mt-5 text-[14px] text-[#526071]">Free to use. For travellers 18 and over. The Android app needs Android 7.0 or later.</p>
        </div>
        <div className="cp-site-rise [animation-delay:140ms]">
          <AppPreview />
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// How it works (a real sequence, so the steps are numbered)
// ---------------------------------------------------------------------------

const STEPS = [
  { title: 'Verify your government ID', text: 'Take a photo of your ID and a live selfie. The check runs on your phone, and your full ID number never leaves it.' },
  { title: 'Pick a place and dates', text: 'Search open trips by where and when, or post your own with a plan and a price per person.' },
  { title: 'Chat and travel together', text: 'Ask to join. When the host says yes, you’re in the trip chat with everyone going.' }
];

function HowItWorks() {
  return (
    <section id="how" aria-labelledby="cp-site-how" className="scroll-mt-20 bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <h2 id="cp-site-how" className="m-0 text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[#0B1220] sm:text-[44px]">How it works</h2>
        <ol className="m-0 mt-12 grid list-none gap-10 p-0 sm:grid-cols-3 sm:gap-8" data-site-steps="">
          {STEPS.map(({ title, text }, index) => (
            <li key={title} className="border-t-2 border-[#0B1220] pt-5">
              <span aria-hidden className="block text-[56px] font-extrabold leading-none tracking-[-0.04em] text-[#2563EB] tabular-nums">{index + 1}</span>
              <h3 className="m-0 mt-5 text-[20px] font-bold tracking-[-0.01em] text-[#0B1220]">
                <span className="sr-only">Step {index + 1}: </span>{title}
              </h3>
              <p className="m-0 mt-2 max-w-[34ch] text-[16px] leading-relaxed text-[#526071]">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Safety: what is checked, what stays private and what no check can promise
// ---------------------------------------------------------------------------

const SAFETY_GROUPS = [
  {
    title: 'What we check',
    rows: [
      'A government ID and a live selfie from everyone who hosts or joins a trip.',
      'That the name on the ID matches the name on the profile.'
    ]
  },
  {
    title: 'What stays private',
    rows: [
      'Your full ID number. We keep only a locked fingerprint of it and its last 4 characters.',
      'Your ID photos, in private storage only our review team can open.',
      'Your live location, shared only with your trip companions and only while the app is open.',
      'Your data in general: no ad trackers, and we never sell it.'
    ]
  },
  {
    title: 'What no check can promise',
    rows: [
      'A Verified badge means the ID check passed. It isn’t a promise about how anyone will behave.',
      'Meet in a public place first, tell someone at home where you’re going, and leave if something feels wrong.',
      'Block or report anyone from their profile.'
    ]
  }
];

function Safety() {
  return (
    <section id="safety" aria-labelledby="cp-site-safety" className="scroll-mt-20 bg-white pb-20 sm:pb-24">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
        <div>
          <h2 id="cp-site-safety" className="m-0 max-w-[14ch] text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[#0B1220] sm:text-[44px]">
            What we check, and what we can’t
          </h2>
          <p className="m-0 mt-4 max-w-sm text-[16.5px] leading-relaxed text-[#526071]">Travelling with people you’ve just met takes trust. Here’s exactly what Caspian Pal does to earn it.</p>
          <a href={HELP_HREF} className={`mt-6 inline-flex min-h-11 items-center gap-2 text-[15px] font-semibold text-[#1D4ED8] underline-offset-4 hover:underline ${focusRing}`}>
            <LifeBuoy size={17} aria-hidden /> Safety and verification help
          </a>
        </div>
        <div className="divide-y divide-[#DCE3EE] border-y border-[#DCE3EE]" data-site-safety="">
          {SAFETY_GROUPS.map(({ title, rows }) => (
            <div key={title} className="grid gap-3 py-7 sm:grid-cols-[13rem_1fr] sm:gap-8">
              <h3 className="m-0 text-[17px] font-bold text-[#0B1220]">{title}</h3>
              <ul className="m-0 list-none space-y-2.5 p-0">
                {rows.map((row) => <li key={row} className="text-[15.5px] leading-relaxed text-[#334155]">{row}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// A note from the team
// ---------------------------------------------------------------------------

function TeamNote() {
  return (
    <section id="contact" aria-labelledby="cp-site-note" className="scroll-mt-20 bg-[#F2F5FA] py-20 sm:py-24">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 sm:px-8 lg:grid-cols-[1.25fr_0.75fr] lg:gap-20">
        <div className="max-w-[38rem]">
          <h2 id="cp-site-note" className="m-0 text-[34px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[#0B1220] sm:text-[44px]">A note from Ghaziabad</h2>
          <p className="m-0 mt-6 text-[19px] leading-[1.65] text-[#0B1220]">
            We’re building Caspian Pal in Ghaziabad, Uttar Pradesh, for people who want to see more of India and would rather not go alone, or with strangers nobody has checked.
          </p>
          <p className="m-0 mt-4 text-[17px] leading-[1.65] text-[#334155]">
            It’s early. If something goes wrong on a trip, or you have an idea that would make it better, write to us or call.
          </p>
          <p className="m-0 mt-8 text-[16px] font-semibold text-[#0B1220]" data-site-signature="">
            The Caspian Pal team
            <span className="block font-normal text-[#526071]">Ghaziabad, Uttar Pradesh, India</span>
          </p>
        </div>
        <ul className="m-0 list-none space-y-3 self-end p-0" data-site-contact="">
          <li>
            <a href={`mailto:${EMAIL}`} className={`flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 text-[16px] font-semibold text-[#0B1220] transition-colors hover:bg-[#E8EEF8] ${focusRing}`} data-site-email="">
              <Mail size={19} aria-hidden className="shrink-0 text-[#2563EB]" /> {EMAIL}
            </a>
          </li>
          <li>
            <a href={PHONE_HREF} className={`flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 text-[16px] font-semibold tabular-nums text-[#0B1220] transition-colors hover:bg-[#E8EEF8] ${focusRing}`} data-site-phone="">
              <Phone size={19} aria-hidden className="shrink-0 text-[#2563EB]" /> {PHONE_DISPLAY}
            </a>
          </li>
        </ul>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Footer
// ---------------------------------------------------------------------------

const footerLink = `inline-flex min-h-11 items-center text-[14.5px] text-white/[0.78] transition-colors hover:text-white ${focusRing}`;

function SiteFooter() {
  const toTop = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  return (
    <footer className="bg-[#0B1220] px-5 pb-8 pt-14 text-white sm:px-8" data-site-footer="">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <div className="flex items-center gap-3">
            <Logo size={36} />
            <span className="text-[19px] font-extrabold tracking-[-0.02em]">Caspian Pal</span>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-10 sm:grid-cols-3">
            <AppLink className={footerLink}>Open web app</AppLink>
            <a href={APK_HREF} download className={footerLink}>Download APK</a>
            <a href="/privacy.html" className={footerLink}>Privacy Policy</a>
            <a href="/terms.html" className={footerLink}>Terms of Service</a>
            <a href="/privacy.html#delete-account" className={footerLink}>Delete your account</a>
            <a href="/sitemap.xml" className={footerLink}>Sitemap</a>
          </nav>
        </div>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.12] pt-6">
          <p className="m-0 text-[13.5px] text-white/[0.66]">© 2026 Caspian Pal. Made in Ghaziabad, Uttar Pradesh.</p>
          <div className="flex items-center gap-3">
            <span className="rounded-full border border-white/20 px-3 py-1 text-[12.5px] font-semibold text-white/[0.86]" data-site-age="">18+ only</span>
            <button type="button" onClick={toTop} aria-label="Back to top" className={`flex size-11 items-center justify-center rounded-full border border-white/20 text-white transition-colors hover:bg-white/10 ${focusRing}`}>
              <ArrowUp size={18} aria-hidden />
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  // Read once: signing in or out happens in the app, which this page hands over to.
  const [signedIn] = useState(hasSavedSession);
  // Opening the page at #trips (a shared link) lands on that section once it has painted.
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash || !/^[a-z-]+$/.test(hash)) return undefined;
    const id = OLD_SECTIONS[hash] || hash;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="cp-site min-h-[100svh]" data-site-root="">
      <a href="#trips" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[#0B1220]">
        Skip to open trips
      </a>
      <SiteHeader signedIn={signedIn} />
      <main>
        <Hero />
        <OpenTrips AppLink={AppLink} />
        <HowItWorks />
        <Safety />
        <TeamNote />
      </main>
      <SiteFooter />
    </div>
  );
}
