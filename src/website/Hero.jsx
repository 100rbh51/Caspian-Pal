// The first screen: places across India that change every few seconds behind one clear offer.
// The first five photos ship with the site (Pexels). The rest are listed in indiaScenes.js.
import React, { useEffect, useState } from 'react';
import { ArrowRight, Download, MapPin, Pause, Play, ShieldCheck, SkipForward } from 'lucide-react';
import AppLink from './AppLink.jsx';
import { APK_HREF, LOGIN_PATH, REGISTER_PATH } from './links.js';

// Also what stands in for a photo that will not load, under its own name.
const local = (key, name, state) => ({ key, local: key, name, state });
const LOCAL = [
  local('manali', 'Manali', 'Himachal Pradesh'),
  local('kasol', 'Manikaran, near Kasol', 'Himachal Pradesh'),
  local('varanasi', 'Varanasi Ghats', 'Uttar Pradesh'),
  local('goa', 'Palm coast', 'Goa'),
  local('coorg', 'Coorg', 'Karnataka')
];
const EVERY = 2800;

const shuffle = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const remote = (scene) => ({
  ...scene,
  key: scene.imageUrl,
  src: window.innerWidth < 700 ? scene.imageUrl.replace('/1280px-', '/960px-') : scene.imageUrl
});

// Resolves with the slide to show once its photo is ready.
const load = (slide) => new Promise((resolve) => {
  const standIn = () => {
    const spare = LOCAL.find((item) => slide.fallbackUrl?.includes(item.local)) || LOCAL[0];
    return { ...spare, key: `${spare.local}-for-${slide.key}` };
  };
  const image = new Image();
  image.onload = () => resolve(slide);
  image.onerror = () => resolve(slide.local ? slide : standIn());
  image.src = slide.src || `/website/scene-${slide.local}-${window.innerWidth < 700 ? 900 : 1920}.webp`;
});

const control = 'flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/35 text-white backdrop-blur-xl hover:bg-white/20';
const glass = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 text-[15px] font-semibold text-white backdrop-blur-xl transition-colors hover:bg-white/20';

export default function Hero({ signedIn }) {
  const [deck, setDeck] = useState(LOCAL);
  // The photo on screen and the one it is fading in over.
  const [shown, setShown] = useState({ index: 0, slide: LOCAL[0], previous: null });
  const [next, setNext] = useState(null);
  const [due, setDue] = useState(false);
  const [paused, setPaused] = useState(false);

  // The long list is fetched after the first screen is up, and not at all on a data saver.
  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    let current = true;
    import('./indiaScenes.js').then(({ INDIA_SCENES }) => {
      if (current) setDeck([...LOCAL, ...shuffle(INDIA_SCENES)]);
    }).catch(() => { /* The five local photos carry on. */ });
    return () => { current = false; };
  }, []);

  // Only the next photo is ever fetched ahead.
  useEffect(() => {
    let current = true;
    const scene = deck[(shown.index + 1) % deck.length];
    load(scene.local ? scene : remote(scene)).then((slide) => { if (current) setNext(slide); });
    return () => { current = false; };
  }, [deck, shown.index]);

  useEffect(() => {
    if (paused || due || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let timer;
    const tick = () => {
      // Nothing to change while the tab is hidden or the page has covered the photos.
      if (!document.hidden && window.scrollY < window.innerHeight) setDue(true);
      else timer = window.setTimeout(tick, EVERY);
    };
    timer = window.setTimeout(tick, EVERY);
    return () => window.clearTimeout(timer);
  }, [shown.index, paused, due]);

  // Time to move on and the photo is ready: switch (set during render, no extra effect pass).
  if (due && next) {
    setShown({ index: (shown.index + 1) % deck.length, slide: next, previous: shown.slide });
    setNext(null);
    setDue(false);
  }

  const { slide, previous } = shown;

  return (
    <section id="top" aria-labelledby="cp-site-title" data-site-hero="" className="cp-hero relative flex min-h-[640px] flex-col overflow-hidden bg-[#0B1220] text-white">
      {[previous, slide].filter(Boolean).map((scene) => (
        <picture key={scene.key} className="cp-scene" data-scene={scene.local || 'india'} data-on={scene === slide ? '' : undefined} data-fade={previous ? '' : undefined} aria-hidden={scene !== slide}>
          {scene.local && <source media="(max-width: 699px)" srcSet={`/website/scene-${scene.local}-900.webp`} />}
          <img src={scene.src || `/website/scene-${scene.local}-1920.webp`} alt={scene === slide ? `${scene.name}, ${scene.state}` : ''} width="1920" height="1200" fetchPriority={previous ? 'auto' : 'high'} className="h-full w-full object-cover" />
        </picture>
      ))}
      <div aria-hidden className="cp-scrim absolute inset-0" />

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-5 pb-6 pt-24 text-center">
        <p className="m-0 inline-flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-black/30 px-4 py-2 text-[12.5px] font-semibold leading-snug backdrop-blur-xl sm:text-[13.5px]">
          <ShieldCheck size={15} aria-hidden className="shrink-0 text-[#93C5FD]" />
          Govt-ID verified companions · Zero booking fees · UPI split
        </p>
        <h1 id="cp-site-title" className="cp-display m-0 mt-5 w-full text-balance text-[38px] font-extrabold leading-[1.04] tracking-[-0.035em] text-white sm:text-[clamp(40px,6vw,76px)]">
          <span className="sm:block">Never cancel a road trip </span>
          <span className="sm:block">because no one’s free.</span>
        </h1>
        <p className="m-0 mt-5 max-w-2xl text-pretty text-[16px] leading-relaxed text-white/90 sm:text-[19px]">
          Find ID-verified travel companions for weekend road trips across India. Plan every stop together, chat as a group, and split costs transparently by UPI.
        </p>
        <div className="mt-7 flex w-full max-w-sm flex-col gap-2.5 sm:max-w-none sm:flex-row sm:justify-center">
          <AppLink to={signedIn ? undefined : REGISTER_PATH} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-7 text-[15px] font-semibold text-white transition-colors hover:bg-[#1D4ED8]" data-hero-register="">
            {signedIn ? 'Open web app' : 'Create free account'} <ArrowRight size={18} aria-hidden />
          </AppLink>
          {!signedIn && <AppLink to={LOGIN_PATH} className={glass} data-hero-login="">Log in</AppLink>}
        </div>
        <a href={APK_HREF} download className="mt-2 inline-flex min-h-11 items-center gap-2 text-[14px] font-semibold text-white underline-offset-4 hover:underline"><Download size={16} aria-hidden /> Download Android App</a>
      </div>

      <div role="group" aria-label="Photos" className="relative z-10 flex items-end justify-between gap-3 px-3 pb-5 sm:px-6 sm:pb-6">
        <div className="min-w-0 rounded-2xl border border-white/20 bg-black/35 px-3.5 py-2 backdrop-blur-xl" data-site-place="">
          <p className="m-0 flex items-center gap-1.5 text-[13px] font-semibold leading-snug">
            <MapPin size={14} aria-hidden className="shrink-0 text-[#93C5FD]" />
            <span className="min-w-0">{slide.name} · {slide.state}</span>
          </p>
          {slide.page && (
            <a href={slide.page} target="_blank" rel="noopener noreferrer" className="block truncate text-[11px] leading-relaxed text-white/75 underline-offset-2 hover:underline">
              Photo: {slide.credit}, {slide.license}
            </a>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" aria-label={paused ? 'Play the photos' : 'Pause the photos'} onClick={() => setPaused((now) => !now)} className={control}>
            {paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
          </button>
          <button type="button" aria-label="Next photo" onClick={() => setDue(true)} className={control} data-site-next="">
            <SkipForward size={16} aria-hidden />
          </button>
        </div>
      </div>
    </section>
  );
}
