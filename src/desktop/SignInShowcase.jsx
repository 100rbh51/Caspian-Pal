import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { tripCoverFor } from '../trips/tripCovers';

const ROUTES = [
  ['Delhi', 'Manali'],
  ['Mumbai', 'Goa'],
  ['Bengaluru', 'Hampi'],
  ['Kolkata', 'Darjeeling']
];

/** The left half of the desktop sign-in screen: what the app is for, over a few Indian routes. */
export default function SignInShowcase({ onBackToWebsite = null }) {
  return (
    <section aria-label="About Caspian" data-signin-showcase="" className="cp-showcase">
      <div className="cp-showcase-inner">
        {onBackToWebsite && (
          <button type="button" onClick={onBackToWebsite} className="-ml-2 inline-flex h-11 items-center gap-1.5 self-start rounded-full px-2 text-[14px] font-semibold text-cp-sub hover:text-cp-ink">
            <ArrowLeft size={17} aria-hidden />Back to website
          </button>
        )}
        <h2 className="m-0 mt-4 max-w-[24ch] text-[clamp(30px,3.4vw,46px)] font-extrabold leading-[1.08] tracking-[-0.03em] text-cp-ink">Find your travel companion before you leave</h2>
        <p className="m-0 mt-3 max-w-[52ch] text-[16px] leading-relaxed text-cp-sub">Hosts and travellers who join a trip verify a government ID. Plan the route, chat and split expenses in one place.</p>
        <ul className="m-0 mt-7 grid list-none grid-cols-2 gap-3 p-0">
          {ROUTES.map(([from, to]) => (
            <li key={to} className="cp-keep-dark relative overflow-hidden rounded-2xl">
              <img src={tripCoverFor(to, from)} alt="" decoding="async" className="block h-[clamp(96px,17vh,170px)] w-full object-cover" />
              <span className="absolute bottom-2 left-2 rounded-full bg-black/70 px-3 py-1 text-[13px] font-semibold text-white">{from} to {to}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
