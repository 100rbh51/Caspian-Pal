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

// One stage: a shared heading, then the planner and `aside` (the app preview) in two cards that
// share their top and bottom edges.
export default function RouteExplorer({ onExplore, aside }) {
  const [from, setFrom] = useState(CITIES[0].from);
  const [to, setTo] = useState(CITIES[0].routes[0].to);
  const [people, setPeople] = useState(4);
  const trips = useOpenTrips();
  const city = CITIES.find((item) => item.from === from);
  const route = city.routes.find((item) => item.to === to) || city.routes[0];
  const split = splitEstimate(route, people);
  const step = 'flex size-10 shrink-0 items-center justify-center rounded-full text-[#090D16] transition hover:bg-white active:scale-90 disabled:opacity-35';
  const label = 'm-0 text-[13px] font-semibold text-[#5B616D]';
  const cost = [
    [`Fuel both ways, ₹${perKm(people)}/km for a shared ${vehicleFor(people)}`, split.travel],
    [`Stay, ₹${RATES.room.toLocaleString('en-IN')} a twin room a night`, split.stay],
    ['Dhaba and local meals', split.food]
  ];

  return (
    <section id="routes" aria-labelledby="cp-site-routes" className="relative isolate scroll-mt-[68px] px-5 pb-12 pt-24 sm:scroll-mt-[60px] sm:px-8 sm:pb-14 sm:pt-28">
      <Terrain horizon={0.08} />
      <div className="mx-auto max-w-[1200px]">
        <div data-reveal="" className="flex flex-col items-start gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <div>
            <h2 id="cp-site-routes" className="cp-display m-0 text-2xl font-bold leading-tight tracking-tight text-[#090D16] sm:text-3xl lg:text-[34px]">Where from, and where to?</h2>
            <p className="m-0 mt-1 text-[14.5px] leading-normal text-[#4A4F5A]">Distance, drive time and a fair estimate of each person’s share.</p>
          </div>
          {!trips?.length && (
            <AppLink to={REGISTER_PATH} className="inline-flex min-h-11 max-w-full shrink-0 items-center gap-2.5 rounded-full border border-black/[0.07] bg-white/90 px-4 py-2 text-[13.5px] font-semibold leading-snug text-[#090D16] shadow-sm backdrop-blur-xl transition-colors hover:border-[#2563EB]" data-site-live-pill="">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-[#16A34A] ring-4 ring-[#16A34A]/15" />
              <span>Live trips synced from the app <span aria-hidden>·</span> <span className="whitespace-nowrap text-[#2563EB]">Host a trip <ArrowRight size={14} aria-hidden className="inline align-[-2px]" /></span></span>
            </AppLink>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-black/[0.07] bg-white/90 shadow-[0_20px_50px_-20px_rgba(15,23,42,0.12)] backdrop-blur-xl lg:col-span-7" data-site-planner="">
            <div data-site-dock="">
              <div className="px-5 py-3 sm:px-6">
                <p id="cp-from-label" className={label}>From</p>
                <div role="group" aria-labelledby="cp-from-label" className="mt-1.5 flex flex-wrap gap-1.5">
                  {CITIES.map((item) => (
                    <button key={item.from} type="button" aria-pressed={item.from === from} data-site-from={item.from} onClick={() => { setFrom(item.from); setTo(item.routes[0].to); }}
                      className={`h-11 rounded-full px-4 text-[13.5px] lg:h-9 font-semibold transition active:scale-95 ${item.from === from ? 'bg-[#090D16] text-white' : 'bg-[#F1F2F4] text-[#090D16] hover:bg-[#E5E7EB]'}`}>
                      {item.from}
                    </button>
                  ))}
                </div>
              </div>
              <div className="border-t border-black/[0.07] px-5 py-3 sm:px-6">
                <p id="cp-to-label" className={label}>Weekend destinations</p>
                <ul role="list" aria-labelledby="cp-to-label" className="m-0 mt-1.5 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
                  {city.routes.map((item) => (
                    <li key={item.to}>
                      <button type="button" aria-pressed={item.to === route.to} data-site-to={item.to} onClick={() => setTo(item.to)}
                        className={`flex min-h-12 w-full flex-col items-start justify-center rounded-xl border px-3 py-1 text-left transition active:scale-[0.97] ${item.to === route.to ? 'border-[#2563EB] bg-[#EFF5FF] shadow-[inset_0_0_0_1px_#2563EB]' : 'border-black/[0.09] bg-white hover:border-[#9AA1AD]'}`}>
                        <span className="cp-display text-[15px] font-bold leading-tight text-[#090D16]">{item.to}</span>
                        <span className="whitespace-nowrap text-[12px] font-medium tabular-nums text-[#5B616D]">{item.km} km</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <article aria-live="polite" data-site-route={`${from}-${route.to}`} className="flex-1 border-t border-black/[0.07] md:grid md:grid-cols-12">
              <div className="relative h-[200px] sm:h-[240px] md:col-span-5 md:h-auto">
                <img src={route.photo} alt={route.alt} width="800" height="500" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
                <ul role="list" aria-label="The drive" className="absolute inset-x-3 bottom-3 m-0 flex list-none flex-wrap gap-1.5 p-0" data-site-telemetry="">
                  {[[Route, `${route.km} km`], [Clock, `About ${driveHours(route)} hours`], [CalendarDays, `${route.days} day${route.days === 1 ? '' : 's'}`]].map(([Icon, text]) => (
                    <li key={text} className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#090D16]/75 px-3 py-1.5 text-[12px] font-semibold tabular-nums text-white backdrop-blur-xl">
                      <Icon size={13} aria-hidden />{text}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col justify-center p-5 md:col-span-7 lg:py-3.5">
                <h3 className="cp-display m-0 text-[19px] font-bold leading-tight text-[#090D16]">{from} to {route.to}</h3>
                <p className="m-0 mt-0.5 text-[13px] leading-snug text-[#5B616D]">{route.line}</p>

                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="m-0">
                    <span className="cp-display block text-2xl font-bold leading-none sm:text-3xl tracking-tight tabular-nums text-[#090D16]" data-site-total="">{money(split.total)}</span>
                    <span className="mt-0.5 block text-[12px] text-[#5B616D]">per person, roughly</span>
                  </p>
                  <span role="group" aria-label="Travellers" className="flex items-center gap-1 rounded-full bg-[#F1F2F4] p-1">
                    <button type="button" aria-label="One traveller fewer" disabled={people <= 2} onClick={() => setPeople(people - 1)} className={step}><Minus size={15} aria-hidden /></button>
                    <span className="min-w-9 text-center leading-tight text-[#090D16]"><span className="block text-[16px] font-bold tabular-nums" data-site-people="">{people}</span><span aria-hidden className="block text-[10.5px] text-[#5B616D]">people</span></span>
                    <button type="button" aria-label="One traveller more" disabled={people >= MAX_PEOPLE} onClick={() => setPeople(people + 1)} className={step}><Plus size={15} aria-hidden /></button>
                  </span>
                </div>

                <dl className="m-0 mt-2 border-t border-black/[0.07] pt-1.5 text-[12px]">
                  {cost.map(([name, value]) => (
                    <div key={name} className="flex justify-between gap-3 py-0.5">
                      <dt className="text-[#5B616D]">{name}</dt>
                      <dd className="m-0 font-semibold tabular-nums text-[#090D16]">{money(value)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="m-0 mt-0.5 text-[11px] text-[#6B7280]">A hired cab, tolls and tickets cost more.</p>

                <button type="button" onClick={() => onExplore(route.to)} data-site-explore="" className="mt-2.5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] px-5 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#1D4ED8] active:scale-[0.98]">
                  Register to join or host <ArrowRight size={16} aria-hidden />
                </button>
                <AppLink to={LOGIN_PATH} className="mt-0.5 flex min-h-8 items-center justify-center text-[12.5px] font-semibold text-[#5B616D] underline-offset-4 hover:underline" data-route-login="">Already have an account? Log in</AppLink>
              </div>
            </article>
          </div>
          {aside}
        </div>

        {trips?.length > 0 && <LiveTrips trips={trips} />}
      </div>
    </section>
  );
}
