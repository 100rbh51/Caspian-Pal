// The Caspian Pal website at caspianpal.me (web only; the Android app always opens the app).
// Every claim here matches how the app works today (see src/legal/legalDocs.js); keep it that way.
// Photos ship with the app (src/assets/covers, Pexels licence, ids in src/data/destinationCovers.js).
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Download, Mail, MapPin, Menu, Phone, X } from 'lucide-react';
import { FEATURES as FLAGS } from '../featureFlags.js';
import { APP_PATH, hasSavedSession, inPlace, navigate } from './siteRoute.js';
import AppLink from './AppLink.jsx';
import AppPreview from './AppPreview.jsx';
import ContactForm from './ContactForm.jsx';
import Hero from './Hero.jsx';
import RouteExplorer from './RouteExplorer.jsx';
import useReveal from './useReveal.js';
import useTilt from './useTilt.js';
import Terrain from './Terrain.jsx';
import { CompassGlobe, SafetyShield } from './Visuals3D.jsx';
import { APK_HREF, LOGIN_PATH, REGISTER_PATH } from './links.js';
import { FAQ } from './faq.js';

const EMAIL = 'support@caspianpal.me';
const PHONE_DISPLAY = '+91 6391801434';
const PHONE_HREF = 'tel:+916391801434';
const NAV = [
  { id: 'routes', label: 'Routes' },
  { id: 'inside', label: 'Inside the App' },
  { id: 'safety', label: 'Safety' },
  { id: 'faq', label: 'FAQ' },
  { id: 'contact', label: 'Contact' }
];

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Scrolls to a section and leaves the address alone, so a refresh starts at the top again. */
function goToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  // Sections far down are only estimated until drawn; lay them out first so the jump lands exactly.
  for (const part of document.querySelectorAll('.cp-sheet > section, .cp-site footer')) part.style.contentVisibility = 'visible';
  const behavior = reducedMotion() ? 'auto' : 'smooth';
  // The first screen stays put while the page slides over it, so "top" means the top of the page.
  if (id === 'top') window.scrollTo({ top: 0, behavior });
  else target.scrollIntoView({ behavior, block: 'start' });
}

function SectionLink({ id, className, children, onNavigate }) {
  return (
    <a href={`#${id}`} className={className} onClick={(event) => inPlace(event, () => { onNavigate?.(); goToSection(id); })}>
      {children}
    </a>
  );
}

const Logo = ({ size = 34 }) => (
  <img
    src="/site-logo.webp"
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

function SiteHeader() {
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
  const navLink = 'inline-flex h-11 items-center whitespace-nowrap rounded-full px-1 text-[16px] font-semibold tracking-[-0.01em] text-[#090D16] transition-colors hover:text-[#2563EB] lg:text-[17px]';
  const primary = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#2563EB] px-3 py-2.5 text-[15px] font-semibold leading-[22px] text-white transition-colors hover:bg-[#1D4ED8] min-[430px]:text-[16px] sm:px-6';

  return (
    <header className="fixed inset-x-0 top-0 z-50 pt-3 sm:pt-4" data-site-header="pill">
      <div ref={menuRef} className="relative mx-auto w-[92%] max-w-[960px]">
        <div className="flex h-[60px] items-center gap-1 rounded-full border border-black/[0.06] bg-white/95 px-1.5 text-[#090D16] shadow-[0_14px_40px_-10px_rgba(0,0,0,0.28)] backdrop-blur-xl min-[430px]:px-4 sm:px-5">
          <SectionLink id="top" onNavigate={close} className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-full min-[430px]:gap-2 sm:pr-1">
            <Logo size={36} />
            <span className="cp-display truncate max-[349px]:sr-only text-[15px] font-bold tracking-tight text-[#090D16] min-[430px]:text-[19px] sm:text-[20px]">Caspian Pal</span>
          </SectionLink>

          <nav aria-label="Website" className="mx-auto hidden items-center gap-5 lg:flex lg:gap-6">
            {NAV.map((item) => <SectionLink key={item.id} id={item.id} className={navLink}>{item.label}</SectionLink>)}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-0.5 lg:ml-0">
            <AppLink to={LOGIN_PATH} className="inline-flex h-11 items-center whitespace-nowrap rounded-full px-1.5 text-[15px] font-semibold tracking-[-0.01em] text-[#090D16] hover:bg-[#EDF0F5] min-[430px]:text-[16px] sm:px-4 lg:text-[17px]" data-nav-login="">Log in</AppLink>
            <AppLink to={REGISTER_PATH} className={primary} data-nav-register="">Register</AppLink>
            <button
              type="button"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="cp-site-menu"
              onClick={() => setMenuOpen((open) => !open)}
              className="flex h-10 w-9 items-center justify-center rounded-full text-[#0B1220] hover:bg-[#F1F3F7] lg:hidden"
            >
              {menuOpen ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="cp-site-menu" className="cp-site-drop absolute inset-x-0 top-full mt-2 rounded-[28px] border border-slate-200/90 bg-white p-2 text-slate-900 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.35)] lg:hidden">
            <nav aria-label="Website" className="flex flex-col">
              {NAV.map((item) => (
                <SectionLink key={item.id} id={item.id} onNavigate={close} className="flex h-12 items-center rounded-2xl px-4 text-[16px] font-semibold text-slate-800 hover:bg-slate-100">
                  {item.label}
                </SectionLink>
              ))}
            </nav>
            <a href={APK_HREF} download onClick={close} className="mt-2 flex h-12 items-center justify-center gap-2 rounded-full bg-slate-100 text-[15px] font-semibold text-slate-800">
              <Download size={17} aria-hidden /> Download Android App
            </a>
          </div>
        )}
      </div>
    </header>
  );
}


// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const h2 = 'cp-display m-0 text-[32px] font-bold leading-[1.08] tracking-tight text-[#090D16] sm:text-[48px]';
const primary = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[16px] font-semibold text-white hover:bg-[#1D4ED8] active:scale-[0.98]';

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

// How a trip works and what keeps it safe, in one band: three steps across the top, safety beneath.
function HowAndSafety() {
  const heading = 'cp-display m-0 text-2xl font-bold leading-tight tracking-tight text-[#090D16] sm:text-3xl lg:text-[34px]';
  const card = 'h-full rounded-3xl border border-black/[0.07] bg-white/90 p-4 shadow-[0_20px_40px_-28px_rgba(15,23,42,0.35)] sm:p-5';
  return (
    <section id="safety" aria-labelledby="cp-site-how" className="relative isolate scroll-mt-8 border-t border-[#EAE5D9] bg-[#FAF8F5] px-5 py-12 sm:px-8 sm:py-14">
      <Terrain />
      <div className="mx-auto max-w-[1200px]">
        <h2 id="cp-site-how" data-reveal="" className={heading}>How a trip comes together</h2>
        <ol className="m-0 mt-5 grid list-none gap-4 p-0 md:grid-cols-3" data-site-steps="">
          {STEPS.map(([title, text], index) => (
            <li key={title} data-reveal="">
              <div data-tilt="5" className={card}>
                <h3 className="cp-display m-0 text-[17px] font-bold leading-snug text-[#060911]"><span className="text-[#B45309]">{index + 1} ·</span> {title}</h3>
                <p className="m-0 mt-1.5 text-[14px] leading-relaxed text-[#4A4F5A]">{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-8 grid gap-6 border-t border-[#E4E1D8] pt-8 lg:grid-cols-12 lg:items-center lg:gap-10">
          <div className="lg:col-span-5">
            <h3 id="cp-site-safety" data-reveal="" className={heading}>Know who’s in the seat next to you.</h3>
            <p className="m-0 mt-3 text-[14.5px] leading-relaxed text-[#4A4F5A]">A verified ID tells you who someone is, not how they will behave. Meet in a public place first and tell your family the plan.</p>
            <div className="mt-2 [&_.cp-3d-stage]:h-[230px]"><SafetyShield /></div>
          </div>
          <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:col-span-7" data-site-safety="">
            {SAFETY.map(([title, text]) => (
              <div key={title} data-reveal="">
                <div data-tilt="6" className={card}>
                  <dt className="cp-display text-[17px] font-bold text-[#060911]">{title}</dt>
                  <dd className="m-0 mt-1.5 text-[14px] leading-relaxed text-[#4A4F5A]">{text}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

function Questions() {
  return (
    <section id="faq" aria-labelledby="cp-site-faq" className="relative isolate scroll-mt-24 border-t border-[#EAE5D9] bg-[#FAF8F5] px-5 py-16 sm:px-8 sm:py-20">
      <Terrain />
      <div className="mx-auto max-w-[1200px] grid gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <h2 id="cp-site-faq" data-reveal="" className={h2}>Questions people ask</h2>
          <p className="m-0 mt-4 max-w-md text-[17px] leading-relaxed text-[#4A4F5A]">Who can come, what happens to your ID and what it costs. Your own account needs you to be 18 or older; children aged 1 to 17 come on family trips.</p>
          <div className="mt-6"><CompassGlobe /></div>
        </div>
        <div className="flex min-w-0 flex-col lg:col-span-7">
        <div className="flex flex-1 flex-col divide-y divide-[#E4E1D8] rounded-3xl border border-[#E4E1D8] bg-white/90 px-5 shadow-[0_24px_40px_-28px_rgba(15,23,42,0.35)]">
          {FAQ.map(([question, answer]) => (
            <details key={question} className="group grow content-center" data-site-faq="">
              <summary className="cp-display flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-[19px] font-bold text-[#15181D]">
                {question}<ChevronRight size={18} aria-hidden className="shrink-0 transition-transform group-open:rotate-90" />
              </summary>
              <p className="m-0 pb-5 text-[16px] leading-relaxed text-[#4A515C]">{answer}</p>
            </details>
          ))}
        </div>
        </div>
      </div>
    </section>
  );
}

function Contact() {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(EMAIL).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {});
  const row = 'flex min-h-[72px] items-center gap-3 rounded-2xl border border-black/[0.07] bg-[#FAF9F6] px-3 font-semibold text-[#090D16] min-[430px]:px-4';
  const icon = 'flex size-10 shrink-0 items-center justify-center rounded-full bg-[#EFF5FF] text-[#2563EB]';
  return (
    <section id="contact" aria-labelledby="cp-site-contact" className="relative isolate scroll-mt-24 px-5 py-16 sm:px-8 sm:py-20">
      <Terrain />
      <div data-reveal="" className="mx-auto grid max-w-[1200px] gap-10 rounded-3xl border border-black/[0.07] bg-white/95 p-6 shadow-xl backdrop-blur-xl sm:p-12 lg:grid-cols-12 lg:gap-12">
        <div className="flex min-w-0 flex-col lg:col-span-5">
          <h2 id="cp-site-contact" className="cp-display m-0 text-3xl font-bold tracking-tight text-[#090D16] sm:text-5xl">Contact us</h2>
          <p className="m-0 mt-3 text-[17px] leading-relaxed text-[#4A4F5A]">Questions, a problem with your account or a safety concern: write or call.</p>
          <div className="mt-7 grid gap-3">
            <div className={row}>
              <span className={icon}><Mail size={18} aria-hidden /></span>
              <a href={`mailto:${EMAIL}`} className="min-w-0 flex-1 break-all text-[13.5px] underline-offset-4 hover:underline min-[430px]:text-[16px]">{EMAIL}</a>
              <button type="button" onClick={copy} aria-label="Copy email address" className="min-h-11 shrink-0 rounded-full border border-[#DDE0E6] bg-white px-3 text-[13px] font-semibold hover:border-[#2563EB]" data-site-copy="">{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <a href={PHONE_HREF} className={`${row} hover:border-[#2563EB]`}><span className={icon}><Phone size={18} aria-hidden /></span>{PHONE_DISPLAY}</a>
            <p className={`${row} m-0`}><span className={icon}><MapPin size={18} aria-hidden /></span>Ghaziabad, Uttar Pradesh, India</p>
          </div>
          <p className="m-0 mt-6 inline-flex items-center gap-2.5 self-start rounded-full border border-[#16A34A]/25 bg-[#F0FDF4] px-4 py-2.5 text-[13.5px] font-semibold text-[#14532D] lg:mt-auto">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-[#16A34A] ring-4 ring-[#16A34A]/15" />Typical reply within 24 hours · 7 days a week
          </p>
        </div>
        <div className="min-w-0 lg:col-span-7"><ContactForm email={EMAIL} /></div>
      </div>
    </section>
  );
}

function ClosingCall() {
  const glass = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-7 text-[16px] font-semibold text-white hover:bg-white/20';
  return (
    <section aria-labelledby="cp-site-start" className="relative isolate overflow-hidden bg-[#0B1220] px-4 py-20 text-center text-white sm:px-8 sm:py-28" data-site-closing="">
      <picture>
        <source media="(max-width: 699px)" srcSet="/website/scene-manali-900.webp" />
        <img src="/website/scene-manali-1920.webp" alt="" width="1920" height="1200" loading="lazy" decoding="async" className="absolute inset-0 -z-20 h-full w-full object-cover" />
      </picture>
      {/* A flat dusk tint over the whole photo keeps the white text readable. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[#0A1430]/60" />
      <div data-site-stage="" className="mx-auto max-w-6xl px-2 text-center sm:px-6">
        <h2 id="cp-site-start" data-reveal="" className="cp-display m-0 text-balance text-3xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl lg:whitespace-nowrap lg:text-[54px] xl:text-[60px]">Your next trip needs one more person.</h2>
        <p className="mx-auto mb-0 mt-5 max-w-3xl text-balance text-lg leading-relaxed text-white/90 sm:text-xl lg:max-w-none lg:whitespace-nowrap">Sign in with Google, plan your trip, and verify your ID when you’re ready to publish.</p>
        <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
          <AppLink to={REGISTER_PATH} className={primary} data-cta-register="">Create free account <ArrowRight size={17} aria-hidden /></AppLink>
          <AppLink to={LOGIN_PATH} className={glass} data-cta-login="">Log in</AppLink>
        </div>
        <a href={APK_HREF} download className="mt-4 inline-flex min-h-11 items-center gap-2 text-[14.5px] font-semibold text-white underline-offset-4 hover:underline" data-cta-apk=""><Download size={16} aria-hidden /> Download Android App</a>
      </div>
    </section>
  );
}

const footerLink = 'inline-flex min-h-11 items-center gap-2.5 text-[15px] text-white/80 hover:text-white';

function SiteFooter() {
  const columns = [
    ['Explore', [
      ...NAV.filter((item) => item.id !== 'contact').map((item) => <SectionLink key={item.id} id={item.id} className={footerLink}>{item.label}</SectionLink>),
      <AppLink key="login" to={LOGIN_PATH} className={footerLink}>Log in</AppLink>,
      <AppLink key="register" to={REGISTER_PATH} className={footerLink}>Register</AppLink>,
      <a key="apk" href={APK_HREF} download className={footerLink}>Download Android app</a>,
      FLAGS.creatorMonetization && <a key="creators" href="/terms.html#creator-terms" className={footerLink}>Creator terms</a>
    ]],
    ['Legal', [
      <a key="p" href="/privacy" className={footerLink}>Privacy Policy</a>,
      <a key="t" href="/terms" className={footerLink}>Terms of Service</a>,
      <a key="d" href="/privacy#delete-account" className={footerLink}>Delete your account</a>,
      <a key="s" href="/sitemap.xml" className={footerLink}>Sitemap</a>
    ]],
    ['Talk to us', [
      <a key="m" href={`mailto:${EMAIL}`} className={`${footerLink} break-all`} data-site-email=""><Mail size={16} aria-hidden className="shrink-0" />{EMAIL}</a>,
      <a key="ph" href={PHONE_HREF} className={footerLink} data-site-phone=""><Phone size={16} aria-hidden className="shrink-0" />{PHONE_DISPLAY}</a>,
      <span key="a" className={footerLink}><MapPin size={16} aria-hidden className="shrink-0" />Ghaziabad, Uttar Pradesh</span>
    ]]
  ];
  return (
    <footer className="relative isolate overflow-hidden border-t border-white/10 bg-[#060911] text-white" data-site-footer="">
      <div aria-hidden className="cp-lines absolute inset-0 -z-10" />
      <div className="mx-auto max-w-[1200px] px-6 py-16">
        <div className="grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1.3fr]">
          <div data-site-brand="">
            <div className="flex items-center gap-3">
              <Logo size={40} />
              <span className="cp-display text-[22px] font-extrabold tracking-[-0.01em]">Caspian Pal</span>
            </div>
            <p className="m-0 mt-4 max-w-xs text-[15px] leading-relaxed text-white/70">ID-verified travel companions for weekend road trips across India. Plan together, chat as a group and split costs by UPI.</p>
          </div>
          {columns.map(([title, items]) => (
            <div key={title} className="min-w-0">
              <h3 className="cp-display m-0 text-[17px] font-bold text-white">{title}</h3>
              <ul className="m-0 mt-3 list-none p-0">{items.filter(Boolean).map((item) => <li key={item.key}>{item}</li>)}</ul>
            </div>
          ))}
        </div>
        <p className="m-0 mt-12 border-t border-white/10 pt-6 text-sm text-white/65">© 2027 Caspian Pal. 18+ only. Caspian Pal is not a travel agent or tour operator.</p>
      </div>
    </footer>
  );
}

export default function LandingPage() {
  // Read once, after the built page has taken over (it is written signed out): signing in or out
  // happens in the app, which this page hands over to.
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSignedIn(hasSavedSession()), 0);
    return () => window.clearTimeout(timer);
  }, []);
  // Every visit and refresh starts at the top: no #section left in the address, no restored scroll.
  useEffect(() => {
    const before = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    window.scrollTo(0, 0);
    return () => { window.history.scrollRestoration = before; };
  }, []);
  useReveal();
  useTilt();
  // The app's Trips search starts with the place picked here, after sign-in too.
  const explore = (place) => {
    try { window.sessionStorage.setItem('caspian.site-search', place); } catch { /* Trips opens unfiltered. */ }
    navigate(signedIn ? APP_PATH : REGISTER_PATH);
  };

  return (
    <div className="cp-site min-h-[100svh] bg-[#0B1220]" data-site-root="">
      <a href="#routes" onClick={(event) => { event.preventDefault(); goToSection('routes'); }} className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[#15181D]">
        Skip to content
      </a>
      <SiteHeader />
      <main>
        <Hero />
        {/* The page slides up over the first screen like a sheet. */}
        <div className="cp-sheet relative z-10 overflow-hidden rounded-t-[32px] border-t border-white/60 bg-[#FAF9F6] shadow-[0_-30px_60px_-20px_rgba(6,9,17,0.55)]" data-site-sheet="">
          <RouteExplorer onExplore={explore} aside={<AppPreview />} />
          <HowAndSafety />
          <Questions />
          <Contact />
          <ClosingCall />
        </div>
      </main>
      <div className="relative z-10"><SiteFooter /></div>
    </div>
  );
}
