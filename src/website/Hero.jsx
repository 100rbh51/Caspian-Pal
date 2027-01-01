// The first screen: Indian places that change every six seconds behind one clear offer.
// Photos from Pexels (ids in src/data/destinationCovers.js), shipped with the site.
import React, { useEffect, useState } from 'react';
import { ArrowRight, Download, Pause, Play, ShieldCheck } from 'lucide-react';
import AppLink from './AppLink.jsx';
import { APK_HREF, LOGIN_PATH, REGISTER_PATH } from './links.js';

const SCENES = [
  { key: 'manali', place: 'Manali', alt: 'Snow on the mountains above Manali' },
  { key: 'kasol', place: 'Kasol', alt: 'The Parvati river at Manikaran, near Kasol' },
  { key: 'varanasi', place: 'Varanasi', alt: 'Boats along the Varanasi ghats at sunrise' },
  { key: 'goa', place: 'Goa', alt: 'Coconut palms in Goa' },
  { key: 'coorg', place: 'Coorg', alt: 'Green hillside plantations in Coorg' }
];
const EVERY = 6000;

const glass = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 text-[15px] font-semibold text-white backdrop-blur-xl transition-colors hover:bg-white/20';

export default function Hero({ signedIn }) {
  const [index, setIndex] = useState(0);
  // Photos are fetched as they are needed: the one on screen, then the one after it.
  const [wanted, setWanted] = useState(() => new Set([0]));
  const [paused, setPaused] = useState(false);

  const show = (next) => {
    setWanted((seen) => new Set(seen).add(next));
    setIndex(next);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setWanted((seen) => new Set(seen).add((index + 1) % SCENES.length)), 2500);
    return () => window.clearTimeout(timer);
  }, [index]);

  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = window.setTimeout(() => {
      // Nothing to change while the tab is hidden or the page has covered the photos.
      if (!document.hidden && window.scrollY < window.innerHeight) show((index + 1) % SCENES.length);
      else setIndex((now) => now);
    }, EVERY);
    return () => window.clearTimeout(timer);
  }, [index, paused]);

  return (
    <section id="top" aria-labelledby="cp-site-title" data-site-hero="" className="cp-hero relative flex min-h-[640px] flex-col overflow-hidden bg-[#0B1220] text-white">
      {SCENES.map((scene, position) => wanted.has(position) && (
        <picture key={scene.key} className="cp-scene" data-scene={scene.key} data-on={position === index ? '' : undefined} aria-hidden={position !== index}>
          <source media="(max-width: 699px)" srcSet={`/website/scene-${scene.key}-900.webp`} />
          <img src={`/website/scene-${scene.key}-1920.webp`} alt={position === index ? scene.alt : ''} width="1920" height="1200" fetchPriority={position ? 'low' : 'high'} className="h-full w-full object-cover" />
        </picture>
      ))}
      <div aria-hidden className="cp-scrim absolute inset-0" />

      <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-5 pb-6 pt-24 text-center">
        <p className="m-0 inline-flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-black/30 px-4 py-2 text-[12.5px] font-semibold leading-snug backdrop-blur-xl sm:text-[13.5px]">
          <ShieldCheck size={15} aria-hidden className="shrink-0 text-[#93C5FD]" />
          Govt-ID verified companions · Zero booking fees · UPI split
        </p>
        <h1 id="cp-site-title" className="cp-display m-0 mt-5 max-w-[14ch] text-balance text-[38px] font-extrabold leading-[1.02] tracking-[-0.035em] text-white sm:text-[64px] lg:text-[80px]">
          Never cancel a road trip because no one’s free.
        </h1>
        <p className="m-0 mt-5 max-w-2xl text-pretty text-[16px] leading-relaxed text-white/90 sm:text-[19px]">
          Find ID-verified travel companions for weekend road trips across India. Plan every stop together, chat as a group, and split costs transparently by UPI.
        </p>
        <div className="mt-7 flex w-full max-w-sm flex-col gap-2.5 sm:max-w-none sm:flex-row sm:justify-center">
          <AppLink to={signedIn ? undefined : REGISTER_PATH} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[15px] font-semibold text-white transition-colors hover:bg-[#1D4ED8]" data-hero-register="">
            {signedIn ? 'Open web app' : 'Create free account'} <ArrowRight size={18} aria-hidden />
          </AppLink>
          {!signedIn && <AppLink to={LOGIN_PATH} className={glass} data-hero-login="">Log in</AppLink>}
          <a href={APK_HREF} download className={glass}><Download size={17} aria-hidden /> Download Android App</a>
        </div>
      </div>

      <div role="group" aria-label="Photos" className="relative z-10 flex items-center justify-center gap-1 px-3 pb-10">
        {SCENES.map((scene, position) => (
          <button key={scene.key} type="button" aria-label={`Show ${scene.place}`} aria-pressed={position === index} data-scene-to={scene.key} onClick={() => show(position)} className="group flex h-11 min-w-9 flex-col items-center justify-center gap-1.5 px-1 sm:min-w-20">
            <span className="h-[3px] w-full overflow-hidden rounded-full bg-white/35">
              {position === index && <span key={index} className={`block h-full bg-white ${paused ? '' : 'cp-progress'}`} />}
            </span>
            <span className={`hidden text-[12px] font-semibold sm:block ${position === index ? 'text-white' : 'text-white/60 group-hover:text-white'}`}>{scene.place}</span>
          </button>
        ))}
        <button type="button" aria-label={paused ? 'Play the photos' : 'Pause the photos'} onClick={() => setPaused((now) => !now)} className="ml-1 flex size-11 items-center justify-center rounded-full text-white hover:bg-white/15">
          {paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
        </button>
      </div>
    </section>
  );
}
