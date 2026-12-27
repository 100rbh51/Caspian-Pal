// The Caspian Pal website at caspianpal.me (web only; the Android app always opens the app).
// Light editorial sections between a full-bleed photo hero and the royal-blue footer. Every claim
// here matches how the app works today (see src/legal/legalDocs.js); keep it that way.
//
// Hero photo: Pangong Lake, Ladakh, by Simranpreet Singh, from Pexels (free to use under the
// Pexels license). public/website/ holds 1280, 1920 and 2560 px WebP copies and a JPEG fallback.
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ArrowUp, BadgeCheck, CalendarClock, ChevronRight, CircleCheck, Clock3, Coins, Download, Eye, Globe, HeartPulse,
  LifeBuoy, Lock, Mail, MapPin, Menu, Percent, Phone, ScanFace, ShieldCheck, Smartphone, Trash2, Users, X, Route
} from 'lucide-react';
import ReelsIcon from '../ReelsIcon.jsx';
import { FEATURES as FLAGS } from '../featureFlags.js';
import { APP_PATH, hasSavedSession, inPlace, openWebApp } from './siteRoute.js';

const EMAIL = 'support@caspianpal.me';
const PHONE_DISPLAY = '+91 6391801434';
const PHONE_HREF = 'tel:+916391801434';
const APK_HREF = '/download/caspian-pal.apk';
const HELP_HREF = `mailto:${EMAIL}?subject=${encodeURIComponent('Safety and verification help')}`;
const CREATOR_TERMS_HREF = '/terms.html#creator-terms';
const FOOTER_GRADIENT = 'linear-gradient(180deg, #0d2b6b 0%, #103b99 55%, #0a2257 100%)';
// Darker at the top (under the header) and the bottom (under the copy); the lake shows between.
const HERO_SHADE = 'linear-gradient(180deg, rgba(4,10,24,0.62) 0%, rgba(4,10,24,0.18) 34%, rgba(4,10,24,0.35) 58%, rgba(4,10,24,0.86) 100%), linear-gradient(90deg, rgba(4,10,24,0.55) 0%, rgba(4,10,24,0) 62%)';
// What the app hides (featureFlags.js), the website doesn't advertise either.
const CREATORS = FLAGS.creatorMonetization;
const NAV = [
  { id: 'features', label: 'Features' },
  { id: 'safety', label: 'Safety & KYC' },
  CREATORS && { id: 'creators', label: 'Creators' },
  { id: 'contact', label: 'Contact' }
].filter(Boolean);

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
    className="block shrink-0 select-none rounded-full object-cover ring-2 ring-white/80"
    style={{ width: size, height: size }}
  />
);

const IndiaFlag = () => (
  <svg viewBox="0 0 30 20" role="img" aria-label="Flag of India" className="h-5 w-[30px] shrink-0 overflow-hidden rounded-[4px] shadow-[0_0_0_1px_rgba(255,255,255,0.35)]">
    <rect width="30" height="6.67" fill="#FF9933" />
    <rect y="6.67" width="30" height="6.67" fill="#FFFFFF" />
    <rect y="13.33" width="30" height="6.67" fill="#138808" />
    <circle cx="15" cy="10" r="2.55" fill="none" stroke="#000080" strokeWidth="0.55" />
    <circle cx="15" cy="10" r="0.55" fill="#000080" />
  </svg>
);

const Eyebrow = ({ children, dark = false }) => (
  <p className={`m-0 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold tracking-wide ${dark ? 'bg-white/10 text-[#BFD3FF]' : 'bg-[#2563EB]/[0.08] text-[#1D4ED8]'}`}>
    {children}
  </p>
);

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

// A signed-in visitor gets a way back into the app ("Open web app ›") and no "Log in".
function SiteHeader({ signedIn }) {
  const [onLight, setOnLight] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Glass over the photo, frosted white once the light sections are under it.
  useEffect(() => {
    const update = () => {
      const hero = document.getElementById('top');
      setOnLight(window.scrollY > (hero ? hero.offsetHeight - 76 : 400));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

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

  const light = onLight || menuOpen;
  const close = () => setMenuOpen(false);
  const navLink = `inline-flex h-11 items-center rounded-full px-4 text-[14.5px] font-medium transition-colors ${light ? 'text-slate-700 hover:bg-slate-900/[0.05] hover:text-slate-950' : 'text-white/85 hover:bg-white/10 hover:text-white'}`;

  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3 sm:top-5 sm:px-6" data-site-header={light ? 'light' : 'glass'}>
      <div ref={menuRef} className="relative mx-auto max-w-6xl">
        <div
          className={`flex items-center gap-1 rounded-full border py-1.5 pl-2 pr-1.5 backdrop-blur-xl transition-[background-color,border-color,box-shadow,color] duration-300 sm:gap-2 sm:py-2 sm:pl-3 sm:pr-2 ${light
            ? 'border-slate-200/90 bg-white/[0.88] text-slate-950 shadow-[0_12px_40px_-14px_rgba(15,23,42,0.28)]'
            : 'border-white/[0.18] bg-[rgba(8,16,34,0.32)] text-white shadow-[0_12px_40px_-16px_rgba(0,0,0,0.45)]'}`}
        >
          <SectionLink id="top" onNavigate={close} className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-full py-1 pl-0.5 pr-2">
            <Logo />
            <span className="truncate text-[17px] font-extrabold tracking-[-0.02em]">Caspian Pal</span>
          </SectionLink>

          <nav aria-label="Website" className="mx-auto hidden items-center gap-0.5 md:flex">
            {NAV.map((item) => <SectionLink key={item.id} id={item.id} className={navLink}>{item.label}</SectionLink>)}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
            {!signedIn && (
              <AppLink className={`hidden h-11 items-center rounded-full px-4 text-[14.5px] font-semibold transition-colors lg:inline-flex ${light ? 'text-slate-800 hover:bg-slate-900/[0.05]' : 'text-white hover:bg-white/10'}`}>
                Log in
              </AppLink>
            )}
            <AppLink
              className={`inline-flex h-11 items-center gap-1 rounded-full bg-[#2563EB] text-[14px] font-semibold text-white shadow-[0_6px_20px_-6px_rgba(37,99,235,0.7)] transition-[background-color,transform] duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] sm:text-[14.5px] ${signedIn ? 'pl-4 pr-3 sm:pl-5 sm:pr-3.5' : 'px-4 sm:px-5'}`}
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
              className={`flex size-11 items-center justify-center rounded-full transition-colors md:hidden ${light ? 'text-slate-900 hover:bg-slate-900/[0.06]' : 'text-white hover:bg-white/10'}`}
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
// Hero and trust strip
// ---------------------------------------------------------------------------

function Hero() {
  return (
    <section id="top" aria-labelledby="cp-site-title" className="relative isolate flex min-h-[100svh] items-end overflow-hidden bg-[#07101f] text-white md:items-center">
      <picture>
        <source
          type="image/webp"
          srcSet="/website/hero-1280.webp 1280w, /website/hero-1920.webp 1920w, /website/hero-2560.webp 2560w"
          sizes="(max-aspect-ratio: 3/2) 150vh, 100vw"
        />
        <img
          src="/website/hero-1920.jpg"
          alt="Mountains catching the evening light above Pangong Lake in Ladakh"
          width="1920"
          height="1280"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[62%_45%] sm:object-center"
        />
      </picture>
      <div aria-hidden className="absolute inset-0 -z-10" style={{ background: HERO_SHADE }} />

      <div className="mx-auto w-full max-w-6xl px-5 pb-14 pt-32 sm:px-8 sm:pb-20 md:pt-28">
        <p className="cp-site-rise m-0 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 py-1.5 pl-2 pr-3.5 text-[13px] font-medium text-white backdrop-blur-md">
          <span className="flex size-5 items-center justify-center rounded-full bg-[#2563EB]"><ShieldCheck size={12} strokeWidth={2.5} aria-hidden /></span>
          India’s verified travel & social network
        </p>
        <h1 id="cp-site-title" className="cp-site-rise m-0 mt-6 max-w-[14ch] text-[44px] font-extrabold leading-[1.02] tracking-[-0.035em] text-white [animation-delay:80ms] sm:text-[68px] lg:text-[84px]">
          Travel smarter. Connect safer.
        </h1>
        <p className="cp-site-rise m-0 mt-6 max-w-[34rem] text-[17px] leading-relaxed text-white/[0.84] [animation-delay:160ms] sm:text-[19px]">
          Find travellers heading your way on your dates, plan the stops on a shared map and share the journey in Reels. Every trip host and companion verifies a government ID first.
        </p>
        <div className="cp-site-rise mt-9 flex flex-col gap-3 [animation-delay:240ms] sm:flex-row sm:items-center">
          <AppLink className="group inline-flex h-14 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[16px] font-semibold text-white shadow-[0_14px_36px_-12px_rgba(37,99,235,0.85)] transition-[background-color,transform] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98]">
            Open web app
            <ArrowRight size={18} aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
          </AppLink>
          <a href={APK_HREF} download className="inline-flex h-14 items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-7 text-[16px] font-semibold text-white backdrop-blur-md transition-colors duration-150 hover:bg-white/[0.16]">
            <Download size={18} aria-hidden />
            Download Android app
          </a>
        </div>
        <p className="cp-site-rise m-0 mt-5 text-[13px] text-white/[0.68] [animation-delay:300ms]">Free to use · 18+ only · Android 7.0 or later</p>
      </div>
    </section>
  );
}

const TRUST = [
  { icon: ShieldCheck, title: 'ID check before every trip', text: 'Hosts and companions verify a government ID.' },
  { icon: BadgeCheck, title: '18+ only', text: 'Every member must be 18 or older.' },
  { icon: Lock, title: 'Your data stays yours', text: 'No ad trackers, and we never sell your data.' },
  { icon: MapPin, title: 'Made for India', text: 'Built for travellers exploring India.' }
];

function TrustStrip() {
  return (
    <div className="relative z-10 mx-auto -mt-8 max-w-6xl px-4 sm:-mt-10 sm:px-8">
      <ul className="m-0 grid list-none grid-cols-1 gap-px overflow-hidden rounded-[28px] border border-slate-200/90 bg-slate-200/70 p-0 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] sm:grid-cols-2 lg:grid-cols-4" data-site-trust="">
        {TRUST.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex items-start gap-3.5 bg-white px-5 py-5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB]/[0.08] text-[#2563EB]"><Icon size={20} strokeWidth={2} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-[#0B1220]">{title}</span>
              <span className="mt-0.5 block text-[13.5px] leading-snug text-slate-600">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

const FEATURES = [
  {
    icon: ScanFace,
    title: 'Verified companions',
    text: 'Your government ID and a live selfie, reviewed by our safety team before you host or join a trip.',
    tags: ['Government ID', 'Live selfie', 'Team reviewed']
  },
  {
    icon: Route,
    title: 'Smart route & stops',
    text: 'Trip plans with every stop on a shared map, and turn-by-turn directions inside the app while you travel.',
    tags: ['Shared map', 'Turn-by-turn', 'Live location']
  },
  {
    icon: ReelsIcon,
    title: 'Travel Reels & stories',
    text: 'Vertical travel videos of 15 seconds to 3 minutes and 24-hour stories, with one sound playing at a time.',
    tags: ['15 s to 3 min', '24-hour stories', 'One sound']
  },
  CREATORS && {
    icon: Coins,
    title: 'Creator Coins wallet',
    text: 'Earn a 35% share of the net revenue your Reels make, counted on unique views of 10 seconds or more.',
    tags: ['35% net share', '10 s views', 'UPI or bank']
  }
].filter(Boolean);

function Features() {
  return (
    <section id="features" aria-labelledby="cp-site-features" className="scroll-mt-24 bg-white px-5 pb-24 pt-20 sm:px-8 sm:pt-28">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <Eyebrow>Features</Eyebrow>
          <h2 id="cp-site-features" className="m-0 mt-4 text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0B1220] sm:text-[48px]">
            Everything a trip together needs, in one app.
          </h2>
          <p className="m-0 mt-4 text-[17px] leading-relaxed text-slate-600">
            From finding the right people to reaching the last stop, Caspian Pal keeps the plan, the group and the memories in one place.
          </p>
        </div>
        <div className={`mt-12 grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5 ${FEATURES.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`} data-site-features="">
          {FEATURES.map(({ icon: Icon, title, text, tags }, index) => (
            <article
              key={title}
              data-site-feature=""
              className="group flex flex-col rounded-[28px] border border-slate-200/90 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-24px_rgba(15,23,42,0.18)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_1px_2px_rgba(15,23,42,0.04),0_28px_56px_-24px_rgba(37,99,235,0.28)]"
            >
              <div className="flex items-center justify-between">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-[#2563EB] text-white shadow-[0_10px_24px_-10px_rgba(37,99,235,0.8)]">
                  <Icon size={22} strokeWidth={2} aria-hidden />
                </span>
                <span className="text-[13px] font-semibold tabular-nums text-slate-500">{String(index + 1).padStart(2, '0')}</span>
              </div>
              <h3 className="m-0 mt-6 text-[19px] font-bold tracking-[-0.01em] text-[#0B1220]">{title}</h3>
              <p className="m-0 mt-2 flex-1 text-[15px] leading-relaxed text-slate-600">{text}</p>
              <ul className="m-0 mt-5 flex list-none flex-wrap gap-1.5 p-0">
                {tags.map((tag) => <li key={tag} className="rounded-full bg-slate-100 px-2.5 py-1 text-[12px] font-medium text-slate-600">{tag}</li>)}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Safety & privacy
// ---------------------------------------------------------------------------

const SAFETY = [
  { icon: ScanFace, title: 'ID reviewed by our safety team', text: 'Your phone checks the photos, then our safety team reviews them, usually within 24 hours. Your full ID number never leaves your phone.' },
  { icon: Lock, title: 'Private, encrypted verification storage', text: 'We keep a locked fingerprint of your ID number and its last 4 characters. ID photos stay in private storage only our review team can open.' },
  { icon: Trash2, title: '45-day deletion control', text: 'Delete your account at any time. It is hidden at once and erased for good after 45 days, and you can cancel until then.' },
  { icon: HeartPulse, title: 'Live trip check-ins', text: 'A daily safety check-in on your trips, an emergency contact, and live location with your companions while the app is open.' }
];

const CHECK_ROWS = ['Photos checked on this phone', 'Live selfie taken', 'Reviewed by our safety team', 'ID number kept only as a fingerprint'];

function SafetyVisual() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[440px] pb-16 pt-2 lg:pb-20">
      <div className="rounded-[32px] border border-slate-200/90 bg-white p-6 shadow-[0_40px_80px_-36px_rgba(15,23,42,0.4)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-[#2563EB]/[0.08] text-[#2563EB]"><ScanFace size={22} aria-hidden /></span>
            <div>
              <p className="m-0 text-[15px] font-bold text-[#0B1220]">ID check</p>
              <p className="m-0 text-[12.5px] text-slate-500">Before hosting or joining</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[12px] font-semibold text-[#047857]"><CircleCheck size={13} aria-hidden /> Approved</span>
        </div>
        <ul className="m-0 mt-5 list-none space-y-2.5 p-0">
          {CHECK_ROWS.map((row) => (
            <li key={row} className="flex items-center gap-2.5 rounded-2xl bg-[#F8FAFC] px-3.5 py-3 text-[14px] font-medium text-slate-700">
              <CircleCheck size={17} className="shrink-0 text-emerald-600" />
              {row}
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute bottom-0 left-4 right-10 rounded-[24px] border border-slate-200/90 bg-white p-4 shadow-[0_30px_60px_-30px_rgba(15,23,42,0.45)] sm:left-10 sm:right-0">
        <div className="flex items-center gap-3">
          <span className="relative flex size-10 items-center justify-center rounded-full bg-[#2563EB] text-white">
            <MapPin size={18} />
            <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-white bg-emerald-500" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[14px] font-bold text-[#0B1220]">Live location</p>
            <p className="m-0 truncate text-[12.5px] text-slate-500">Shared with your trip companions</p>
          </div>
          <div className="flex -space-x-2">
            {['#B45309', '#047857', '#4F46E5'].map((tone, index) => (
              <span key={tone} className="flex size-8 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white" style={{ background: tone }}>{['A', 'R', 'M'][index]}</span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Safety() {
  return (
    <section id="safety" aria-labelledby="cp-site-safety" className="scroll-mt-24 bg-[#F5F7FB] px-5 py-24 sm:px-8 sm:py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20">
        <div>
          <Eyebrow>Safety & KYC</Eyebrow>
          <h2 id="cp-site-safety" className="m-0 mt-4 text-[34px] font-extrabold leading-[1.08] tracking-[-0.03em] text-[#0B1220] sm:text-[48px]">
            Safety and privacy first.
          </h2>
          <p className="m-0 mt-4 max-w-xl text-[17px] leading-relaxed text-slate-600">
            Every trip starts with people who have shown a real government ID, and what you share for that check stays locked down.
          </p>
          <ul className="m-0 mt-10 grid list-none gap-6 p-0 sm:grid-cols-2" data-site-safety="">
            {SAFETY.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex flex-col">
                <span className="flex size-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-[#2563EB] shadow-[0_6px_16px_-10px_rgba(15,23,42,0.3)]"><Icon size={20} aria-hidden /></span>
                <h3 className="m-0 mt-4 text-[16.5px] font-bold text-[#0B1220]">{title}</h3>
                <p className="m-0 mt-1.5 text-[14.5px] leading-relaxed text-slate-600">{text}</p>
              </li>
            ))}
          </ul>
        </div>
        <SafetyVisual />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Creator program
// ---------------------------------------------------------------------------

const CREATOR_RULES = [
  { icon: Clock3, text: 'Reels of 15 seconds to 3 minutes' },
  { icon: Eye, text: '1 view = at least 10 seconds watched, 1 per account' },
  { icon: Percent, text: '35% of net revenue: ₹10 net earns you ₹3.50' },
  { icon: CalendarClock, text: 'Withdraw from Month 7, with ₹500 or more and a verified ID' }
];

function Creators() {
  return (
    <section id="creators" aria-labelledby="cp-site-creators" className="scroll-mt-24 bg-white px-4 py-24 sm:px-8 sm:py-28">
      <div
        className="relative mx-auto max-w-6xl overflow-hidden rounded-[36px] px-6 py-12 text-white sm:px-12 sm:py-16"
        style={{ background: 'radial-gradient(120% 90% at 100% 0%, rgba(37,99,235,0.45) 0%, rgba(37,99,235,0) 55%), #0B1220' }}
      >
        <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <div>
            <Eyebrow dark>Creator program</Eyebrow>
            <h2 id="cp-site-creators" className="m-0 mt-4 text-[32px] font-extrabold leading-[1.1] tracking-[-0.03em] text-white sm:text-[44px]">
              Your Reels can earn Caspian Coins.
            </h2>
            <p className="m-0 mt-4 max-w-xl text-[16.5px] leading-relaxed text-white/[0.74]">
              Creators get 35% of the net revenue their Reels make, after streaming and payment costs, as Caspian Coins. 1 Coin = ₹1.
            </p>
            <ul className="m-0 mt-8 list-none space-y-3.5 p-0" data-site-creator-rules="">
              {CREATOR_RULES.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-[15.5px] font-medium text-white/90">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#93B4FF]"><Icon size={18} aria-hidden /></span>
                  {text}
                </li>
              ))}
            </ul>
            <p className="m-0 mt-8 max-w-xl rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3 text-[14px] leading-relaxed text-white/[0.74]" data-site-no-revenue="">
              No Reel earns revenue yet, so every balance starts at 0 Coins. Your qualified views still add up.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <AppLink className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-[15px] font-semibold text-[#0B1220] transition-transform duration-150 hover:bg-slate-100 active:scale-[0.98]">
                Open Creator Studio <ArrowRight size={17} aria-hidden />
              </AppLink>
              <a href={CREATOR_TERMS_HREF} className="inline-flex h-12 items-center justify-center rounded-full px-5 text-[15px] font-semibold text-white/85 underline-offset-4 hover:text-white hover:underline">
                Read the creator terms
              </a>
            </div>
          </div>

          <div className="rounded-[28px] border border-white/[0.12] bg-white/[0.06] p-6 backdrop-blur-sm sm:p-7" data-site-example="">
            <p className="m-0 text-[13px] font-semibold uppercase tracking-[0.08em] text-white/60">How a payout adds up</p>
            <dl className="m-0 mt-5 space-y-3">
              <div className="flex items-center justify-between gap-4 text-[15px]"><dt className="text-white/70">Net revenue from your Reel</dt><dd className="m-0 font-semibold tabular-nums">₹10.00</dd></div>
              <div className="flex items-center justify-between gap-4 text-[15px]"><dt className="text-white/70">Your share</dt><dd className="m-0 font-semibold tabular-nums">35%</dd></div>
              <div className="border-t border-white/[0.12] pt-4">
                <dt className="text-[13px] text-white/60">You receive</dt>
                <dd className="m-0 mt-1 flex items-baseline gap-3">
                  <span className="text-[44px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">₹3.50</span>
                  <span className="text-[14px] font-medium text-[#93B4FF]">3.50 Caspian Coins</span>
                </dd>
              </div>
            </dl>
            <div className="mt-7">
              <div className="grid grid-cols-7 gap-1.5" aria-hidden>
                {Array.from({ length: 7 }, (_, index) => (
                  <span key={index} className={`h-2 rounded-full ${index < 6 ? 'bg-[#2563EB]/70' : 'bg-emerald-400'}`} />
                ))}
              </div>
              <div className="mt-2.5 flex justify-between text-[12.5px] text-white/[0.66]">
                <span>Months 1 to 6: Coins add up</span>
                <span className="font-semibold text-emerald-300">Month 7: withdraw</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ClosingCall({ signedIn }) {
  return (
    <section aria-labelledby="cp-site-start" className="bg-white px-5 pb-24 sm:px-8 sm:pb-28">
      <div className="mx-auto flex max-w-4xl flex-col items-center rounded-[36px] border border-slate-200/90 bg-[#F5F7FB] px-6 py-14 text-center sm:px-12">
        <span className="flex size-14 items-center justify-center rounded-full bg-white shadow-[0_10px_30px_-12px_rgba(15,23,42,0.35)]"><Logo size={44} /></span>
        <h2 id="cp-site-start" className="m-0 mt-6 text-[30px] font-extrabold leading-[1.12] tracking-[-0.03em] text-[#0B1220] sm:text-[40px]">
          Your next trip starts with the right people.
        </h2>
        <p className="m-0 mt-3 max-w-lg text-[16.5px] leading-relaxed text-slate-600">Sign in with Google, verify your ID once for trips, and find companions heading your way.</p>
        <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <AppLink className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[15.5px] font-semibold text-white shadow-[0_14px_36px_-14px_rgba(37,99,235,0.85)] transition-[background-color,transform] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98]">
            {signedIn ? 'Open web app' : 'Get started'} <ArrowRight size={17} aria-hidden />
          </AppLink>
          {!signedIn && (
            <AppLink className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-300 bg-white px-7 text-[15.5px] font-semibold text-slate-800 transition-colors hover:bg-slate-50">
              Log in
            </AppLink>
          )}
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Footer
// ---------------------------------------------------------------------------

const footerLink = 'text-[14.5px] text-white/[0.82] transition-colors hover:text-white';

function FooterColumn({ title, children }) {
  return (
    <div>
      <h3 className="m-0 text-[12.5px] font-semibold uppercase tracking-[0.1em] text-white/[0.62]">{title}</h3>
      <ul className="m-0 mt-4 list-none space-y-3 p-0">{children}</ul>
    </div>
  );
}

function ContactRow({ icon: Icon, children }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white"><Icon size={16} aria-hidden /></span>
      <span className="min-w-0 pt-1 text-[15px] leading-snug text-white/90">{children}</span>
    </li>
  );
}

const PILLS = ['Explore trips', 'Travel Reels', FLAGS.communities && 'Travel communities', CREATORS && 'Creator Studio'].filter(Boolean);

function SiteFooter() {
  const toTop = () => window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
  return (
    <footer id="contact" className="scroll-mt-24 px-5 pb-8 pt-20 text-white sm:px-8" style={{ background: FOOTER_GRADIENT }} data-site-footer="">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-12 lg:grid-cols-[1.35fr_1fr_1fr_1fr] lg:gap-10">
          <div className="max-w-sm">
            <div className="flex items-center gap-3">
              <Logo size={42} />
              <span className="text-[22px] font-extrabold tracking-[-0.02em]">Caspian Pal</span>
            </div>
            <p className="m-0 mt-4 text-[15px] leading-relaxed text-white/[0.78]">
              Caspian Pal helps travellers in India find companions they can trust, plan the route together and share the journey.
            </p>
          </div>
          <FooterColumn title="Platform">
            <li><SectionLink id="features" className={footerLink}>Features</SectionLink></li>
            <li><AppLink className={footerLink}>Open web app</AppLink></li>
            <li><a href={APK_HREF} download className={footerLink}>Android app</a></li>
            <li><a href="/sitemap.xml" className={footerLink}>Sitemap</a></li>
          </FooterColumn>
          <FooterColumn title={CREATORS ? 'Safety & creators' : 'Safety'}>
            <li><SectionLink id="safety" className={footerLink}>Safety & KYC</SectionLink></li>
            {CREATORS && <li><SectionLink id="creators" className={footerLink}>Creator program</SectionLink></li>}
            {CREATORS && <li><a href={CREATOR_TERMS_HREF} className={footerLink}>Caspian Coins terms</a></li>}
            <li><a href={HELP_HREF} className={footerLink}>Safety and verification help</a></li>
          </FooterColumn>
          <FooterColumn title="Legal & support">
            <li><a href="/privacy.html" className={footerLink}>Privacy Policy</a></li>
            <li><a href="/terms.html" className={footerLink}>Terms of Service</a></li>
            <li><a href="/privacy.html#delete-account" className={footerLink}>Delete your account</a></li>
            <li><a href={`mailto:${EMAIL}`} className={footerLink}>Contact support</a></li>
          </FooterColumn>
        </div>

        <div className="mt-14 grid gap-4 md:grid-cols-2">
          <section aria-labelledby="cp-site-hq" className="rounded-[28px] border border-white/[0.16] bg-white/[0.07] p-6 backdrop-blur-sm sm:p-7" data-site-hq="">
            <div className="flex items-center gap-3">
              <IndiaFlag />
              <h3 id="cp-site-hq" className="m-0 text-[17px] font-bold text-white">India headquarters</h3>
            </div>
            <ul className="m-0 mt-5 list-none space-y-3.5 p-0">
              <ContactRow icon={MapPin}>Ghaziabad, Uttar Pradesh, India</ContactRow>
              <ContactRow icon={Phone}><a href={PHONE_HREF} className="font-semibold text-white underline-offset-4 hover:underline" data-site-phone="">{PHONE_DISPLAY}</a></ContactRow>
              <ContactRow icon={Mail}><a href={`mailto:${EMAIL}`} className="font-semibold text-white underline-offset-4 hover:underline" data-site-email="">{EMAIL}</a></ContactRow>
            </ul>
          </section>
          <section aria-labelledby="cp-site-access" className="rounded-[28px] border border-white/[0.16] bg-white/[0.07] p-6 backdrop-blur-sm sm:p-7" data-site-access="">
            <div className="flex items-center gap-3">
              <span className="flex h-5 w-[30px] items-center justify-center"><Smartphone size={20} aria-hidden /></span>
              <h3 id="cp-site-access" className="m-0 text-[17px] font-bold text-white">Mobile & web access</h3>
            </div>
            <ul className="m-0 mt-5 list-none space-y-3.5 p-0">
              <ContactRow icon={Globe}><AppLink className="font-semibold text-white underline-offset-4 hover:underline">caspianpal.me/app</AppLink></ContactRow>
              <ContactRow icon={Download}>
                <a href={APK_HREF} download className="font-semibold text-white underline-offset-4 hover:underline">Android release APK</a>
                <span className="block text-[13px] text-white/[0.66]">Android 7.0 or later. Your phone may ask you to allow installs from your browser.</span>
              </ContactRow>
              <ContactRow icon={LifeBuoy}><a href={HELP_HREF} className="font-semibold text-white underline-offset-4 hover:underline">Safety and verification help</a></ContactRow>
            </ul>
          </section>
        </div>

        <div className="mt-10 flex flex-col gap-4 md:flex-row md:items-center">
          <p className="m-0 flex items-center gap-2 text-[14px] font-semibold text-white/[0.78]"><Users size={16} aria-hidden /> Stay connected</p>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0" data-site-pills="">
            {PILLS.map((label) => (
              <li key={label}>
                <AppLink className="inline-flex h-11 items-center rounded-full border border-white/20 bg-white/[0.06] px-4 text-[14px] font-medium text-white transition-colors hover:bg-white/[0.14]">{label}</AppLink>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-12 flex flex-col-reverse gap-5 border-t border-white/[0.16] pt-6 md:flex-row md:items-center md:justify-between">
          <p className="m-0 text-[13.5px] text-white/[0.72]">© 2026 Caspian Pal. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <a href="/sitemap.xml" className="inline-flex min-h-11 items-center text-[13.5px] text-white/[0.8] hover:text-white">Sitemap</a>
            <a href="/privacy.html" className="inline-flex min-h-11 items-center text-[13.5px] text-white/[0.8] hover:text-white">Privacy Policy</a>
            <a href="/terms.html" className="inline-flex min-h-11 items-center text-[13.5px] text-white/[0.8] hover:text-white">Terms of Service</a>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[12.5px] font-semibold text-white" data-site-age="">
              <ShieldCheck size={14} aria-hidden /> 18+ only · ID-checked trips
            </span>
            <button type="button" onClick={toTop} aria-label="Back to top" className="flex size-11 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20">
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
  // Opening the page at #features (a shared link) lands on that section once it has painted.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id || !/^[a-z-]+$/.test(id)) return undefined;
    const timer = window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="cp-site min-h-[100svh]" data-site-root="">
      <a href="#features" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-[14px] focus:font-semibold focus:text-[#0B1220]">
        Skip to content
      </a>
      <SiteHeader signedIn={signedIn} />
      <main>
        <Hero />
        <TrustStrip />
        <Features />
        <Safety />
        {CREATORS && <Creators />}
        <ClosingCall signedIn={signedIn} />
      </main>
      <SiteFooter />
    </div>
  );
}
