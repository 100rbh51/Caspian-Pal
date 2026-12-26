import React from 'react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { ExternalLink, EyeOff } from 'lucide-react';

// A sponsored card in Caspian Pal's own style: always marked "Sponsored" with the sponsor's name,
// never autoplaying, and hideable with one tap. "reel" fills one Reels slide; "explore" sits
// between trip cards. The link opens outside the app, with nothing about the member attached.

async function openSponsor(url) {
  if (!/^https:\/\//i.test(url || '')) return;
  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // Fall through to the web view's own handling.
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function HideButton({ onHide, dark = false }) {
  return (
    <button
      type="button"
      onClick={onHide}
      aria-label="Hide this sponsored card"
      title="Hide"
      className={`pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-90 cp-hit ${dark ? 'bg-black/40 text-white' : 'text-cp-sub hover:text-cp-ink'}`}
    >
      <EyeOff size={16} aria-hidden />
    </button>
  );
}

export default function NativeAdCard({ card, variant = 'explore', onHide }) {
  if (!card) return null;
  const cta = card.cta_label || 'Learn more';
  const open = () => void openSponsor(card.target_url);

  if (variant === 'reel') {
    return (
      <article
        aria-label={`Sponsored by ${card.sponsor_name}`}
        data-sponsored-card="reels"
        className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black text-white"
      >
        <img src={card.image_url} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-3/5 bg-[linear-gradient(to_top,rgba(0,0,0,0.82),rgba(0,0,0,0))]" />
        <div className="absolute bottom-8 left-3 right-3 z-20">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-white/20 px-2.5 text-[11px] font-semibold backdrop-blur-md">Sponsored</span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white/90">{card.sponsor_name}</span>
            <HideButton onHide={() => onHide?.(card.id)} dark />
          </div>
          <p className="m-0 mt-2 line-clamp-2 break-words text-lg font-bold leading-snug">{card.title}</p>
          {card.body && <p className="m-0 mt-1 line-clamp-2 break-words text-[13px] leading-snug text-white/85">{card.body}</p>}
          <button
            type="button"
            onClick={open}
            className="mt-3 inline-flex h-10 max-w-full items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-black transition active:scale-[0.98]"
          >
            <span className="truncate">{cta}</span>
            <ExternalLink size={14} aria-hidden className="shrink-0" />
          </button>
          <p className="m-0 mt-2 text-[11px] text-white/60">Swipe up to keep watching</p>
        </div>
      </article>
    );
  }

  return (
    <article aria-label={`Sponsored by ${card.sponsor_name}`} data-sponsored-card="explore" className="border-b border-cp-line pb-4">
      <div className="flex min-w-0 items-center gap-2 px-4 pb-2 pt-3">
        <span className="text-[13px] font-semibold text-cp-sub">Sponsored</span>
        <span aria-hidden className="text-[13px] text-cp-faint">·</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-cp-sub">{card.sponsor_name}</span>
        <HideButton onHide={() => onHide?.(card.id)} />
      </div>
      <button type="button" onClick={open} className="block w-full text-left transition-transform duration-150 active:scale-[0.98]">
        <span className="relative block aspect-[16/9] w-full overflow-hidden bg-zinc-900">
          <img src={card.image_url} alt="" loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        </span>
        <span className="block px-4 pt-3">
          <span className="block line-clamp-2 break-words text-lg font-bold leading-snug tracking-[-0.01em] text-cp-ink">{card.title}</span>
          {card.body && <span className="mt-0.5 block line-clamp-2 break-words text-[13px] leading-snug text-cp-sub">{card.body}</span>}
          <span className="mt-2.5 inline-flex h-9 max-w-full items-center gap-1.5 rounded-full bg-cp-raised px-4 text-[13px] font-semibold text-cp-ink">
            <span className="truncate">{cta}</span>
            <ExternalLink size={13} aria-hidden className="shrink-0" />
          </span>
        </span>
      </button>
    </article>
  );
}
