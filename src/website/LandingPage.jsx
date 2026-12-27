// The Caspian Pal website at caspianpal.me (web only; the Android app always opens the app).
// Every claim here matches how the app works today (see src/legal/legalDocs.js); keep it that way.
// Photos ship with the app (src/assets/covers, Pexels licence, ids in src/data/destinationCovers.js).
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Download, Mail, MapPin, Menu, Phone, X } from 'lucide-react';
import { FEATURES as FLAGS } from '../featureFlags.js';
import { APP_PATH, hasSavedSession, inPlace, openWebApp } from './siteRoute.js';
import AppPreview from './AppPreview.jsx';
import Milestone from './Milestone.jsx';
import RouteExplorer from './RouteExplorer.jsx';
import { FAQ } from './faq.js';
import roadPhoto from '../assets/covers/road.webp';
import varanasiPhoto from '../assets/covers/varanasi.webp';

const EMAIL = 'support@caspianpal.me';
const PHONE_DISPLAY = '+91 6391801434';
const PHONE_HREF = 'tel:+916391801434';
const APK_HREF = '/download/caspian-pal.apk';
const NAV = [
  { id: 'routes', label: 'Routes' },
  { id: 'app', label: 'Inside the app' },
  { id: 'safety', label: 'Safety' },
  { id: 'faq', label: 'Questions' },
  { id: 'contact', label: 'Contact' }
];

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Scrolls to a section and puts its #id in the address, so the link can be shared. */
function goToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  window.history.replaceState(window.history.state, '', id === 'top' ? window.location.pathname : `#${id}`);
}

function SectionLink({ id, className, children, onNavigate }) {
  return (
    <a href={`#${id}`} className={className} onClick={(event) => inPlace(event, () => { onNavigate?.(); goToSection(id); })}>
      {children}
    </a>
  );
}

/** A link into the web app: a real address for crawlers and new tabs, an instant switch on a plain click. */
function AppLink({ className, children, label, onNavigate }) {
  return (
    <a href={APP_PATH} aria-label={label} className={className} onClick={(event) => inPlace(event, () => { onNavigate?.(); openWebApp(); })}>
      {children}
    </a>
  );
}

const Logo = ({ size = 34 }) => (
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

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

// A signed-in visitor gets a way back into the app ("Open web app ›") and no "Log in".
function SiteHeader({ signedIn }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false); };
    const onDown = (event) => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [menuOpen]);

  const close = () => setMenuOpen(false);
  const navLink = 'inline-flex h-11 items-center rounded-full px-4 text-[14.5px] font-medium text-[#3A4049] transition-colors hover:bg-[#F1EFE9] hover:text-[#15181D]';

  return (
    <header className="sticky top-0 z-50 border-b border-[#ECE9E1] bg-white px-3 sm:px-8" data-site-header="light">
      <div ref={menuRef} className="relative mx-auto max-w-6xl">
        <div className="flex h-16 items-center gap-1 text-[#15181D] sm:gap-2">
          <SectionLink id="top" onNavigate={close} className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-full py-1 pl-0.5 pr-2">
            <Logo />
            <span className="cp-display truncate text-[18px] font-extrabold tracking-[-0.01em]">Caspian Pal</span>
          </SectionLink>

          <nav aria-label="Website" className="mx-auto hidden items-center gap-0.5 md:flex">
            {NAV.map((item) => <SectionLink key={item.id} id={item.id} className={navLink}>{item.label}</SectionLink>)}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
            {!signedIn && (
              <AppLink className="hidden h-11 items-center rounded-full px-4 text-[14.5px] font-semibold text-[#15181D] hover:bg-[#F1EFE9] lg:inline-flex">
                Log in
              </AppLink>
            )}
            <AppLink
              className={`inline-flex h-11 items-center gap-1 rounded-full bg-[#2563EB] text-[14px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] sm:text-[14.5px] ${signedIn ? 'pl-4 pr-3 sm:pl-5 sm:pr-3.5' : 'px-4 sm:px-5'}`}
            >
              <span className="sm:hidden">Open app</span>
              <span className="hidden sm:inline">Open web app</span>
              {signedIn && <ChevronRight size={17} strokeWidth={2.4} aria-hidden data-site-chevron="" />}
            </AppLink>
            <button
              type="button"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="cp-site-menu"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex size-11 items-center justify-center rounded-full text-[#15181D] hover:bg-[#F1EFE9] md:hidden"
            >
              {menuOpen ? <X size={21} aria-hidden /> : <Menu size={21} aria-hidden />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="cp-site-menu" className="cp-site-drop absolute inset-x-0 top-full mt-2 rounded-[28px] border border-slate-200/90 bg-white p-2 text-slate-900 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)] md:hidden">
            <nav aria-label="Website" className="flex flex-col">
              {NAV.map((item) => (
                <SectionLink key={item.id} id={item.id} onNavigate={close} className="flex h-12 items-center rounded-2xl px-4 text-[16px] font-semibold text-slate-800 hover:bg-slate-100">
                  {item.label}
                </SectionLink>
              ))}
            </nav>
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-100 p-2 pt-3">
              {signedIn ? (
                <AppLink onNavigate={close} className="col-span-2 flex h-12 items-center justify-center gap-1 rounded-full bg-[#2563EB] text-[15px] font-semibold text-white">
                  Open web app <ChevronRight size={17} strokeWidth={2.4} aria-hidden />
                </AppLink>
              ) : (
                <>
                  <AppLink onNavigate={close} className="flex h-12 items-center justify-center rounded-full border border-slate-200 text-[15px] font-semibold text-slate-800">Log in</AppLink>
                  <AppLink onNavigate={close} className="flex h-12 items-center justify-center rounded-full bg-[#2563EB] text-[15px] font-semibold text-white">Open web app</AppLink>
                </>
              )}
              <a href={APK_HREF} download onClick={close} className="col-span-2 flex h-12 items-center justify-center gap-2 rounded-full bg-slate-100 text-[15px] font-semibold text-slate-800">
                <Download size={17} aria-hidden /> Download Android app
              </a>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}


// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const h2 = 'cp-display m-0 text-[34px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#15181D] sm:text-[50px]';
const primary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[16px] font-semibold text-white hover:bg-[#1D4ED8] active:scale-[0.98]';

function Hero() {
  return (
    <section id="top" aria-labelledby="cp-site-title" className="bg-white px-5 pb-16 pt-10 sm:px-8 sm:pb-24 sm:pt-16">
      <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2 lg:gap-14">
        <div>
          <h1 id="cp-site-title" className="cp-display m-0 text-[46px] font-extrabold leading-[0.98] tracking-[-0.03em] text-[#15181D] sm:text-[76px]">
            Find your people for the road.
          </h1>
          <p className="m-0 mt-6 max-w-[33rem] text-[18px] leading-relaxed text-[#4A515C]">
            Post where you’re headed, or join someone who is going. Plan the stops together, chat as a group and split costs by UPI. Hosts and companions verify a government ID first.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <AppLink className={primary}>Open web app <ArrowRight size={18} aria-hidden /></AppLink>
            <a href={APK_HREF} download className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-[#D9D6CD] px-7 text-[16px] font-semibold text-[#15181D] hover:border-[#15181D]">
              <Download size={18} aria-hidden /> Download Android app
            </a>
          </div>
          <p className="m-0 mt-4 text-[13.5px] text-[#5B636F]">Free to use · 18+ only · Android 7.0 or later</p>
        </div>

        <div className="relative pb-10">
          <img src={roadPhoto} alt="An empty highway running towards snow peaks in the mountains" width="800" height="500" fetchPriority="high" decoding="async" className="aspect-[4/3] w-full rounded-[28px] object-cover" />
          <img src={varanasiPhoto} alt="Boats along the ghats of Varanasi at sunset" width="800" height="500" decoding="async" className="absolute bottom-0 right-4 hidden aspect-[8/5] w-[46%] rounded-[20px] border-[6px] border-white object-cover shadow-[0_20px_40px_-20px_rgba(16,20,24,0.5)] sm:block" />
          <Milestone place="Kasol" km={517} className="absolute bottom-0 left-4 sm:left-8" />
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  ['Post or find a trip', 'Say where from, where to, your dates and budget. Or search what others have posted.'],
  ['Talk before you go', 'Ask to join, see the host’s profile and agree the plan in the group chat.'],
  ['Travel and split fairly', 'Follow the stops on the map, add expenses as you go and settle up by UPI.']
];

const SAFETY = [
  ['ID reviewed by people', 'Your phone checks the photos, then our team reviews them, usually within 24 hours, before you can host or join.'],
  ['Girls Only trips', 'Women can host trips that only women can ask to join. Boys Only works the same way for men.'],
  ['Check-ins and live location', 'A daily safety check-in, an emergency contact, and location sharing with your trip while the app is open.'],
  ['Your data', 'No ad trackers, and we never sell your data. Delete your account and it is hidden at once and erased after 45 days.']
];

function HowAndSafety() {
  return (
    <>
      <section aria-labelledby="cp-site-how" className="bg-[#15181D] px-5 py-20 text-white sm:px-8 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <h2 id="cp-site-how" className="cp-display m-0 text-[34px] font-extrabold leading-[1.05] tracking-[-0.02em] text-white sm:text-[50px]">How a trip comes together</h2>
          <ol className="m-0 mt-10 grid list-none gap-8 p-0 md:grid-cols-3">
            {STEPS.map(([title, text], index) => (
              <li key={title} className="border-t-4 border-dashed border-[#F5B50A] pt-5">
                <p className="cp-display m-0 text-[15px] font-bold text-[#F5B50A]">{index + 1}</p>
                <h3 className="cp-display m-0 mt-2 text-[23px] font-bold text-white">{title}</h3>
                <p className="m-0 mt-2 text-[15.5px] leading-relaxed text-white/70">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section id="safety" aria-labelledby="cp-site-safety" className="scroll-mt-20 bg-white px-5 py-20 sm:px-8 sm:py-24">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 id="cp-site-safety" className={h2}>Know who’s in the seat next to you.</h2>
            <p className="m-0 mt-4 text-[17px] leading-relaxed text-[#4A515C]">A verified ID tells you who someone is, not how they will behave. Meet in a public place first and tell your family the plan.</p>
          </div>
          <dl className="m-0 divide-y divide-[#ECE9E1] border-y border-[#ECE9E1]" data-site-safety="">
            {SAFETY.map(([title, text]) => (
              <div key={title} className="grid gap-1 py-6 sm:grid-cols-[220px_1fr] sm:gap-6">
                <dt className="cp-display text-[19px] font-bold text-[#15181D]">{title}</dt>
                <dd className="m-0 text-[15.5px] leading-relaxed text-[#4A515C]">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}

function Questions() {
  return (
    <section id="faq" aria-labelledby="cp-site-faq" className="scroll-mt-20 bg-[#F6F4EF] px-5 py-20 sm:px-8 sm:py-24">
      <div className="mx-auto max-w-3xl">
        <h2 id="cp-site-faq" className={h2}>Questions people ask</h2>
        <div className="mt-8 divide-y divide-[#E4E1D8] border-y border-[#E4E1D8]">
          {FAQ.map(([question, answer]) => (
            <details key={question} className="group" data-site-faq="">
              <summary className="cp-display flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[19px] font-bold text-[#15181D]">
                {question}<ChevronRight size={18} aria-hidden className="shrink-0 transition-transform group-open:rotate-90" />
              </summary>
              <p className="m-0 pb-5 text-[16px] leading-relaxed text-[#4A515C]">{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function ClosingCall({ signedIn }) {
  return (
    <section aria-labelledby="cp-site-start" className="bg-white px-5 py-20 text-center sm:px-8 sm:py-24">
      <h2 id="cp-site-start" className={`${h2} mx-auto max-w-2xl`}>Your next trip needs one more person.</h2>
      <p className="mx-auto mb-0 mt-4 max-w-lg text-[17px] leading-relaxed text-[#4A515C]">Sign in with Google, plan your trip, and verify your ID when you’re ready to publish.</p>
      <AppLink className={`${primary} mt-8`}>{signedIn ? 'Open web app' : 'Get started'} <ArrowRight size={17} aria-hidden /></AppLink>
    </section>
  );
}

const footerLink = 'inline-flex min-h-11 items-center gap-2 text-[14.5px] text-white/80 hover:text-white';

function SiteFooter() {
  const columns = [
    ['Caspian Pal', [
      <SectionLink key="routes" id="routes" className={footerLink}>Weekend routes</SectionLink>,
      <AppLink key="app" className={footerLink}>Open web app</AppLink>,
      <a key="apk" href={APK_HREF} download className={footerLink}>Download Android app</a>,
      FLAGS.creatorMonetization && <a key="creators" href="/terms.html#creator-terms" className={footerLink}>Creator terms</a>
    ]],
    ['Legal', [
      <a key="p" href="/privacy.html" className={footerLink}>Privacy Policy</a>,
      <a key="t" href="/terms.html" className={footerLink}>Terms of Service</a>,
      <a key="d" href="/privacy.html#delete-account" className={footerLink}>Delete your account</a>,
      <a key="s" href="/sitemap.xml" className={footerLink}>Sitemap</a>
    ]],
    ['Talk to us', [
      <a key="m" href={`mailto:${EMAIL}`} className={footerLink} data-site-email=""><Mail size={15} aria-hidden />{EMAIL}</a>,
      <a key="ph" href={PHONE_HREF} className={footerLink} data-site-phone=""><Phone size={15} aria-hidden />{PHONE_DISPLAY}</a>,
      <span key="a" className={footerLink}><MapPin size={15} aria-hidden />Ghaziabad, Uttar Pradesh</span>
    ]]
  ];
  return (
    <footer id="contact" className="scroll-mt-20 bg-[#15181D] px-5 pb-10 pt-16 text-white sm:px-8" data-site-footer="">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-10 sm:grid-cols-3">
          {columns.map(([title, items]) => (
            <div key={title}>
              <h3 className="cp-display m-0 text-[17px] font-bold text-white">{title}</h3>
              <ul className="m-0 mt-3 list-none p-0">{items.filter(Boolean).map((item) => <li key={item.key}>{item}</li>)}</ul>
            </div>
          ))}
        </div>
        <p className="m-0 mt-10 border-t border-white/10 pt-6 text-[13px] text-white/60">© 2026 Caspian Pal. 18+ only. Caspian Pal is not a travel agent or tour operator.</p>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  // Read once: signing in or out happens in the app, which this page hands over to.
  const [signedIn] = useState(hasSavedSession);
  // Opening the page at #routes (a shared link) lands on that section once it has painted.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id || !/^[a-z-]+$/.test(id)) return undefined;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60);
    return () => window.clearTimeout(timer);
  }, []);
  // The app's Trips search starts with the place picked here, after sign-in too.
  const explore = (place) => {
    try { window.sessionStorage.setItem('caspian.site-search', place); } catch { /* Trips opens unfiltered. */ }
    openWebApp();
  };

  return (
    <div className="cp-site min-h-[100svh] bg-white" data-site-root="">
      <a href="#routes" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[#15181D]">
        Skip to content
      </a>
      <SiteHeader signedIn={signedIn} />
      <main>
        <Hero />
        <RouteExplorer onExplore={explore} />
        <AppPreview />
        <HowAndSafety />
        <Questions />
        <ClosingCall signedIn={signedIn} />
      </main>
      <SiteFooter />
    </div>
  );
}
