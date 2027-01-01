// "Where from, where to": real routes with distance, time and a rough per-person split.
import LiveTrips from './LiveTrips.jsx';
import useOpenTrips from './useOpenTrips.js';
import AppLink from './AppLink.jsx';
import { LOGIN_PATH, REGISTER_PATH } from './links.js';
import Terrain from './Terrain.jsx';
import React, { useState } from 'react';
import { ArrowRight, CalendarDays, Clock, Minus, Plus, Route } from 'lucide-react';
import { CITIES, MAX_PEOPLE, RATES, driveHours, perKm, splitEstimate, vehicleFor } from './routes';

const money = (value) => `₹${value.toLocaleString('en-IN')}`;

export default function RouteExplorer({ onExplore }) {
  const [from, setFrom] = useState(CITIES[0].from);
  const [to, setTo] = useState(CITIES[0].routes[0].to);
  const [people, setPeople] = useState(4);
  const trips = useOpenTrips();
  const city = CITIES.find((item) => item.from === from);
  const route = city.routes.find((item) => item.to === to) || city.routes[0];
  const split = splitEstimate(route, people);
  const step = 'flex size-11 items-center justify-center rounded-full border border-[#D8D2C4] bg-white text-[#060911] disabled:opacity-35';

  return (
    <section id="routes" aria-labelledby="cp-site-routes" className="relative isolate scroll-mt-20 px-5 py-20 sm:px-8 sm:py-28">
      <Terrain horizon={0.08} />
      <div className="mx-auto max-w-[1240px]">
        <div data-reveal="" className="flex flex-col items-start gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <div>
            <h2 id="cp-site-routes" className="cp-display m-0 text-[32px] font-bold leading-[1.05] tracking-tight text-[#090D16] sm:text-[48px]">Where from, and where to?</h2>
            <p className="m-0 mt-3 max-w-xl text-[17px] leading-relaxed text-[#4A4F5A]">Pick your city. See how far it is, how long the drive takes and what each person might spend.</p>
          </div>
          {!trips?.length && (
            <AppLink to={REGISTER_PATH} className="inline-flex min-h-12 max-w-full shrink-0 items-center gap-2.5 rounded-full border border-black/[0.08] bg-white px-5 py-2.5 text-[14.5px] font-semibold leading-snug text-[#090D16] shadow-sm transition-colors hover:border-[#2563EB]" data-site-live-pill="">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-[#16A34A] ring-4 ring-[#16A34A]/15" />
              <span>Live trips synced from the app <span aria-hidden>·</span> <span className="whitespace-nowrap text-[#2563EB]">Host a trip <ArrowRight size={15} aria-hidden className="inline align-[-2px]" /></span></span>
            </AppLink>
          )}
        </div>

        {trips?.length > 0 && <LiveTrips trips={trips} />}

        <div className="mt-10 rounded-2xl border border-black/[0.07] bg-white/95 p-4 shadow-sm sm:p-5" data-site-dock="">
          <p id="cp-from-label" className="m-0 text-[13px] font-bold tracking-wide text-[#5B616D]">FROM</p>
          <div role="group" aria-labelledby="cp-from-label" className="mt-2.5 flex flex-wrap gap-2">
            {CITIES.map((item) => (
              <button key={item.from} type="button" aria-pressed={item.from === from} data-site-from={item.from} onClick={() => { setFrom(item.from); setTo(item.routes[0].to); }}
                className={`h-12 rounded-full px-5 text-[15.5px] font-semibold transition-colors ${item.from === from ? 'bg-[#090D16] text-white' : 'border border-[#DDE0E6] bg-white text-[#090D16] hover:border-[#090D16]'}`}>
                {item.from}
              </button>
            ))}
          </div>

          <p id="cp-to-label" className="m-0 mt-5 border-t border-black/[0.06] pt-4 text-[13px] font-bold tracking-wide text-[#5B616D]">POPULAR WEEKEND DESTINATIONS</p>
          <ul role="list" aria-labelledby="cp-to-label" className="m-0 mt-2.5 grid list-none grid-cols-2 gap-2 p-0 sm:flex sm:flex-wrap">
            {city.routes.map((item) => (
              <li key={item.to}>
                <button type="button" aria-pressed={item.to === route.to} data-site-to={item.to} onClick={() => setTo(item.to)}
                  className={`flex min-h-14 w-full flex-col items-start justify-center rounded-2xl border px-5 py-2.5 text-left transition-colors sm:flex-row sm:items-center sm:justify-start sm:gap-2.5 ${item.to === route.to ? 'border-[#2563EB] bg-[#EFF5FF] shadow-[inset_0_0_0_1px_#2563EB]' : 'border-[#DDE0E6] bg-white hover:border-[#9AA1AD]'}`}>
                  <span className="cp-display text-[18px] font-bold leading-tight text-[#090D16]">{item.to}</span>
                  <span className="text-[13.5px] font-semibold tabular-nums text-[#5B616D]">{item.km} km</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <article data-tilt="2" aria-live="polite" data-site-route={`${from}-${route.to}`} className="mt-5 overflow-hidden rounded-[28px] bg-[#090D16] text-white shadow-xl lg:grid lg:grid-cols-12">
          <div className="relative min-h-[320px] sm:min-h-[420px] lg:col-span-7 lg:min-h-[580px]">
            <img src={route.photo} alt={route.alt} width="800" height="500" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
            <ul role="list" aria-label="The drive" className="absolute inset-x-4 bottom-4 m-0 flex list-none flex-wrap gap-2 p-0 sm:inset-x-6 sm:bottom-6" data-site-telemetry="">
              {[[Route, `${route.km} km by road`], [Clock, `About ${driveHours(route)} hours drive`], [CalendarDays, `${route.days} day${route.days === 1 ? '' : 's'}`]].map(([Icon, text]) => (
                <li key={text} className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-[#090D16]/75 px-4 py-2 text-[14px] font-semibold tabular-nums backdrop-blur-xl">
                  <Icon size={16} aria-hidden className="text-[#F59E0B]" />{text}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative isolate flex flex-col justify-center p-6 sm:p-9 lg:col-span-5">
            <div aria-hidden className="cp-lines absolute inset-0 -z-10" />
            <h3 className="cp-display m-0 text-[30px] font-extrabold leading-tight text-white">{from} to {route.to}</h3>
            <p className="m-0 mt-2 text-[15.5px] leading-relaxed text-white/70">{route.line}</p>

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
              Register to join or host <ArrowRight size={17} aria-hidden />
            </button>
            <AppLink to={LOGIN_PATH} className="mt-2 flex min-h-11 items-center justify-center text-[14.5px] font-semibold text-white/85 underline-offset-4 hover:underline" data-route-login="">Already have an account? Log in</AppLink>
          </div>
        </article>
      </div>
    </section>
  );
}
