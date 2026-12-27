// "Where from, where to": real routes with distance, time and a rough per-person split.
import React, { useState } from 'react';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { CITIES, RATES, driveHours, splitEstimate } from './routes';
import Milestone from './Milestone';

const money = (value) => `₹${value.toLocaleString('en-IN')}`;

export default function RouteExplorer({ onExplore }) {
  const [from, setFrom] = useState(CITIES[0].from);
  const [to, setTo] = useState(CITIES[0].routes[0].to);
  const [people, setPeople] = useState(4);
  const city = CITIES.find((item) => item.from === from);
  const route = city.routes.find((item) => item.to === to) || city.routes[0];
  const split = splitEstimate(route, people);
  const step = 'flex size-11 items-center justify-center rounded-full border border-[#D9D6CD] bg-white text-[#15181D] disabled:opacity-35';

  return (
    <section id="routes" aria-labelledby="cp-site-routes" className="scroll-mt-20 bg-[#F6F4EF] px-5 py-20 sm:px-8 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <h2 id="cp-site-routes" className="cp-display m-0 max-w-2xl text-[34px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#15181D] sm:text-[50px]">Where from, and where to?</h2>
        <p className="m-0 mt-3 max-w-xl text-[17px] leading-relaxed text-[#4A515C]">Pick your city. See how far it is, how long the drive takes and what each person might spend.</p>

        <div role="group" aria-label="Where from" className="mt-8 flex flex-wrap gap-2">
          {CITIES.map((item) => (
            <button key={item.from} type="button" aria-pressed={item.from === from} data-site-from={item.from} onClick={() => { setFrom(item.from); setTo(item.routes[0].to); }}
              className={`h-11 rounded-full px-5 text-[15px] font-semibold transition-colors ${item.from === from ? 'bg-[#15181D] text-white' : 'border border-[#D9D6CD] bg-white text-[#15181D] hover:border-[#15181D]'}`}>
              {item.from}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
          <ul role="list" aria-label={`Routes from ${from}`} className="m-0 flex list-none gap-2 overflow-x-auto p-0 pb-1 lg:flex-col lg:overflow-visible">
            {city.routes.map((item) => (
              <li key={item.to} className="shrink-0">
                <button type="button" aria-pressed={item.to === route.to} data-site-to={item.to} onClick={() => setTo(item.to)}
                  className={`flex h-full w-full min-w-[150px] items-baseline justify-between gap-4 rounded-2xl border px-4 py-3 text-left transition-colors ${item.to === route.to ? 'border-[#2563EB] bg-white shadow-[inset_0_0_0_1px_#2563EB]' : 'border-[#E4E1D8] bg-white hover:border-[#B9B5AA]'}`}>
                  <span className="cp-display text-[19px] font-bold text-[#15181D]">{item.to}</span>
                  <span className="text-[13px] font-semibold tabular-nums text-[#5B636F]">{item.km} km</span>
                </button>
              </li>
            ))}
          </ul>

          <article aria-live="polite" data-site-route={`${from}-${route.to}`} className="overflow-hidden rounded-[28px] border border-[#E4E1D8] bg-white md:grid md:grid-cols-[1.1fr_1fr]">
            <div className="relative min-h-[260px]">
              <img src={route.photo} alt={route.alt} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" />
              <Milestone place={route.to} km={route.km} className="absolute bottom-0 left-4" />
            </div>
            <div className="p-6 sm:p-8">
              <h3 className="cp-display m-0 text-[28px] font-extrabold leading-tight text-[#15181D]">{from} to {route.to}</h3>
              <p className="m-0 mt-2 text-[15.5px] leading-relaxed text-[#4A515C]">{route.line}</p>
              <p className="m-0 mt-3 text-[14.5px] font-semibold text-[#15181D]">About {driveHours(route)} hours by road · {route.days} day{route.days === 1 ? '' : 's'}</p>

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#ECE9E1] pt-4">
                <span className="text-[14.5px] font-semibold text-[#15181D]">Travellers</span>
                <span className="flex items-center gap-3">
                  <button type="button" aria-label="One traveller fewer" disabled={people <= 2} onClick={() => setPeople(people - 1)} className={step}><Minus size={16} aria-hidden /></button>
                  <span className="w-5 text-center text-[17px] font-bold tabular-nums text-[#15181D]" data-site-people="">{people}</span>
                  <button type="button" aria-label="One traveller more" disabled={people >= 6} onClick={() => setPeople(people + 1)} className={step}><Plus size={16} aria-hidden /></button>
                </span>
              </div>
              <p className="m-0 mt-4 flex items-baseline gap-2">
                <span className="cp-display text-[40px] font-extrabold leading-none tabular-nums text-[#15181D]" data-site-total="">{money(split.total)}</span>
                <span className="text-[14px] text-[#5B636F]">per person, roughly</span>
              </p>
              <p className="m-0 mt-2 text-[12.5px] leading-relaxed text-[#5B636F]">
                Cab both ways {money(split.travel)} (₹{people > 4 ? RATES.bigCar : RATES.car}/km for the car), stay {money(split.stay)} (₹{RATES.room.toLocaleString('en-IN')} a room for two), food {money(split.food)}. Tolls and tickets are extra.
              </p>
              <button type="button" onClick={() => onExplore(route.to)} data-site-explore="" className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] px-6 text-[15.5px] font-semibold text-white hover:bg-[#1D4ED8] active:scale-[0.98]">
                Find people for {route.to} <ArrowRight size={17} aria-hidden />
              </button>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
