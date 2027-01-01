// "Where from, where to": real routes with distance, time and a rough per-person split.
import LiveTrips from './LiveTrips.jsx';
import AppLink from './AppLink.jsx';
import { LOGIN_PATH } from './links.js';
import Terrain from './Terrain.jsx';
import React, { useState } from 'react';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { CITIES, MAX_PEOPLE, RATES, driveHours, perKm, splitEstimate, vehicleFor } from './routes';

const money = (value) => `₹${value.toLocaleString('en-IN')}`;

export default function RouteExplorer({ onExplore }) {
  const [from, setFrom] = useState(CITIES[0].from);
  const [to, setTo] = useState(CITIES[0].routes[0].to);
  const [people, setPeople] = useState(4);
  const city = CITIES.find((item) => item.from === from);
  const route = city.routes.find((item) => item.to === to) || city.routes[0];
  const split = splitEstimate(route, people);
  const step = 'flex size-11 items-center justify-center rounded-full border border-[#D8D2C4] bg-white text-[#060911] disabled:opacity-35';

  return (
    <section id="routes" aria-labelledby="cp-site-routes" className="relative isolate scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
      <Terrain horizon={0.08} />
      <div className="mx-auto max-w-6xl">
        <h2 id="cp-site-routes" data-reveal="" className="cp-display m-0 max-w-2xl text-[36px] font-extrabold leading-[1.02] tracking-[-0.03em] text-[#060911] sm:text-[56px]">Where from, and where to?</h2>
        <p className="m-0 mt-3 max-w-xl text-[17px] leading-relaxed text-[#4A4F5A]">Pick your city. See how far it is, how long the drive takes and what each person might spend.</p>

        <LiveTrips />

        <h3 className="cp-display m-0 mt-12 text-[24px] font-bold leading-tight text-[#060911]">Estimate a trip from your city</h3>
        <div role="group" aria-label="Where from" className="mt-4 flex flex-wrap gap-2">
          {CITIES.map((item) => (
            <button key={item.from} type="button" aria-pressed={item.from === from} data-site-from={item.from} onClick={() => { setFrom(item.from); setTo(item.routes[0].to); }}
              className={`h-11 rounded-full px-5 text-[15px] font-semibold transition-colors ${item.from === from ? 'bg-[#060911] text-white' : 'border border-[#D8D2C4] bg-white/80 text-[#060911] hover:border-[#060911]'}`}>
              {item.from}
            </button>
          ))}
        </div>

        <ul role="list" aria-label={`Routes from ${from}`} className="m-0 mt-6 flex list-none gap-2 overflow-x-auto p-0 pb-1">
          {city.routes.map((item) => (
            <li key={item.to} className="shrink-0">
              <button type="button" aria-pressed={item.to === route.to} data-site-to={item.to} onClick={() => setTo(item.to)}
                className={`flex items-baseline gap-3 rounded-2xl border bg-white px-4 py-3 text-left transition-colors ${item.to === route.to ? 'border-[#2563EB] shadow-[inset_0_0_0_1px_#2563EB]' : 'border-[#E6E1D5] hover:border-[#B7AF9C]'}`}>
                <span className="cp-display text-[18px] font-bold text-[#060911]">{item.to}</span>
                <span className="text-[13px] font-semibold tabular-nums text-[#5B616D]">{item.km} km</span>
              </button>
            </li>
          ))}
        </ul>

        <article data-tilt="2" aria-live="polite" data-site-route={`${from}-${route.to}`} className="mt-4 overflow-hidden rounded-[32px] bg-[#060911] text-white shadow-[0_50px_80px_-45px_rgba(6,9,17,0.7)] lg:grid lg:grid-cols-[1.25fr_1fr]">
          <div className="relative min-h-[260px] lg:min-h-[520px]">
            <img src={route.photo} alt={route.alt} width="800" height="500" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
          </div>
          <div className="relative isolate p-6 sm:p-9">
            <div aria-hidden className="cp-lines absolute inset-0 -z-10" />
            <h3 className="cp-display m-0 text-[30px] font-extrabold leading-tight text-white">{from} to {route.to}</h3>
            <p className="m-0 mt-2 text-[15.5px] leading-relaxed text-white/70">{route.line}</p>
            <p className="m-0 mt-3 text-[14.5px] font-semibold text-[#F59E0B]">About {driveHours(route)} hours by road · {route.days} day{route.days === 1 ? '' : 's'}</p>

            <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/10 pt-5">
              <span className="text-[14.5px] font-semibold">Travellers</span>
              <span className="flex items-center gap-3">
                <button type="button" aria-label="One traveller fewer" disabled={people <= 2} onClick={() => setPeople(people - 1)} className={step}><Minus size={16} aria-hidden /></button>
                <span className="w-5 text-center text-[18px] font-bold tabular-nums" data-site-people="">{people}</span>
                <button type="button" aria-label="One traveller more" disabled={people >= MAX_PEOPLE} onClick={() => setPeople(people + 1)} className={step}><Plus size={16} aria-hidden /></button>
              </span>
            </div>
            <p className="m-0 mt-5 flex items-baseline gap-2">
              <span className="cp-display text-[52px] font-extrabold leading-none tabular-nums" data-site-total="">{money(split.total)}</span>
              <span className="text-[14px] text-white/60">per person, roughly</span>
            </p>
            <p className="m-0 mt-3 text-[12.5px] leading-relaxed text-white/60">
              Road both ways {money(split.travel)} (₹{perKm(people)}/km for a {vehicleFor(people)}), stay {money(split.stay)} (₹{RATES.room.toLocaleString('en-IN')} a room for two), food {money(split.food)}. Tolls and tickets are extra.
            </p>
            <button type="button" onClick={() => onExplore(route.to)} data-site-explore="" className="mt-7 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] px-6 py-3.5 text-[15.5px] font-semibold text-white hover:bg-[#1D4ED8] active:scale-[0.98]">
              Create free account <ArrowRight size={17} aria-hidden />
            </button>
            <AppLink to={LOGIN_PATH} className="mt-2 flex min-h-11 items-center justify-center text-[14.5px] font-semibold text-white/85 underline-offset-4 hover:underline" data-route-login="">Already have an account? Log in</AppLink>
          </div>
        </article>
      </div>
    </section>
  );
}
