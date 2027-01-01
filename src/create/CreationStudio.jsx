// "+ Create": one full screen with everything you can make. Used by the rail, the Profile "+" and
// every other Create button.
import React from 'react';
import { createPortal } from 'react-dom';
import { CircleFadingPlus, ImagePlus, Route, X } from 'lucide-react';
import ReelsIcon from '../ReelsIcon';
import { APP_FRAME } from '../appFrame';
import { useBackLayer } from '../backStack';

const card = 'group flex min-w-0 items-center gap-4 rounded-2xl border p-5 text-left transition active:scale-[0.99]';

export default function CreationStudio({ onClose, onTrip, onReel, onPost, onStory }) {
  useBackLayer(true, onClose);
  const others = [
    [ReelsIcon, 'Post a Reel', 'Record or pick a short clip of the place, the stay or the food', onReel],
    [ImagePlus, 'Share a post', 'Photos from your trip, cropped and captioned', onPost],
    [CircleFadingPlus, 'Add a story', 'A moment from your day that lasts 24 hours', onStory]
  ];
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Create" data-creation-studio="" className={`${APP_FRAME} cp-fade-in z-[60] flex flex-col bg-cp-bg text-cp-ink`}>
      <header className="flex shrink-0 items-center justify-between gap-3 px-5 pb-2" style={{ paddingTop: 'max(calc(0.75rem + var(--cp-safe-top)), 14px)' }}>
        <h2 className="m-0 text-xl font-bold tracking-[-0.02em]">Create</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07] text-cp-ink cp-hit"><X size={19} /></button>
      </header>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-5 pb-8">
        <div className="mx-auto grid max-w-[1080px] gap-3 pt-3 min-[900px]:grid-cols-3 min-[900px]:pt-10">
          <button type="button" onClick={onTrip} data-create="trip" className={`${card} border-[#2563EB] bg-[#2563EB] text-white min-[900px]:col-span-3 min-[900px]:min-h-[220px] min-[900px]:items-end min-[900px]:p-8`}>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15"><Route size={28} aria-hidden /></span>
            <span className="min-w-0">
              <span className="block text-lg font-bold min-[900px]:text-3xl">Host a trip</span>
              <span className="mt-1 block text-[13px] leading-snug text-white/85 min-[900px]:text-base">Add who is travelling, your route and budget, and see who wants to come along</span>
            </span>
          </button>
          {others.map(([Icon, title, description, action]) => (
            <button key={title} type="button" onClick={action} data-create={title.split(' ').at(-1).toLowerCase()} className={`${card} border-cp-line bg-cp-card hover:border-[#2563EB]/60 min-[900px]:min-h-[200px] min-[900px]:flex-col min-[900px]:items-start min-[900px]:justify-between`}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-cp-raised text-cp-link"><Icon size={23} aria-hidden /></span>
              <span className="min-w-0">
                <span className="block text-base font-bold">{title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-cp-sub">{description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.querySelector('[data-device-frame]') || document.body
  );
}
