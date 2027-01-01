// Inside Caspian: three sample screens that work like the app. Names, numbers and amounts are made
// up, and say so. Every claim matches how the app works (see src/legal/legalDocs.js).
import React, { useState } from 'react';
import { BadgeCheck, Check, ShieldCheck, UserRound } from 'lucide-react';

const action = 'flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-[#2563EB] py-2.5 text-[14px] font-semibold text-white transition active:scale-[0.98] disabled:bg-white/10 disabled:text-white/70';
const note = 'm-0 text-[12.5px] leading-snug text-white/65';

function IdMasking() {
  const [covered, setCovered] = useState(false);
  const steps = [['Photo taken', true], ['Number covered on this phone', covered], ['Reviewed by our team, usually within 24 hours', false]];
  return (
    <>
      <div className="rounded-2xl bg-[#FAF9F6] p-3.5 text-[#15181D]">
        <p className="m-0 flex items-center justify-between text-[12px] font-semibold text-[#5B616D]">Sample ID card<ShieldCheck size={18} aria-hidden className={`transition-colors duration-300 ${covered ? 'text-[#16A34A]' : 'text-[#C4C8D0]'}`} /></p>
        <div className="mt-2 flex items-center gap-3">
          <span aria-hidden className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E7E5DF] text-[#8A8F99]"><UserRound size={24} /></span>
          <span><span className="block text-[15px] font-semibold">Riya Sharma</span><span className="block text-[12.5px] text-[#5B616D]">DOB 00/00/0000</span></span>
        </div>
        <p className="m-0 mt-2.5 flex items-center font-mono text-[17px] font-bold tabular-nums" data-site-id="">
          <span className="relative">
            0000 0000
            <span aria-label={covered ? 'covered' : undefined} className={`absolute inset-y-0 left-0 rounded-sm bg-black transition-[width] duration-500 ${covered ? 'w-full' : 'w-0'}`} />
          </span>
          <span className="pl-[1ch]">4321</span>
        </p>
      </div>
      <ol className="m-0 flex flex-1 list-none flex-col justify-center gap-1.5 p-0 text-[12.5px]">
        {steps.map(([text, done]) => (
          <li key={text} className={`flex items-center gap-2.5 ${done ? 'text-white' : 'text-white/55'}`}>
            <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-300 ${done ? 'bg-[#16A34A] text-white' : 'border border-white/25'}`}>{done && <Check size={12} strokeWidth={3} />}</span>
            {text}
          </li>
        ))}
      </ol>
      <p className={note}>{covered ? 'Only the last 4 characters can be read.' : 'Your phone covers the number before upload. If it misses, you do.'}</p>
      <button type="button" aria-pressed={covered} onClick={() => setCovered(!covered)} data-site-cover="" className={action}>{covered ? 'Show the number' : 'Cover the number'}</button>
    </>
  );
}

const ROSTER = [
  ['Riya', 'Lead traveller, 31', 'ID verified'],
  ['Kabir', 'Partner, 33', 'ID reviewed'],
  ['Meher', 'Child, 9', 'School ID'],
  ['Aarav', 'Child, 6', 'Parent’s word']
];

function Roster() {
  return (
    <>
      <ul className="m-0 flex flex-1 list-none flex-col gap-1.5 p-0">
        {ROSTER.map(([name, who, proof]) => (
          <li key={name} className="flex items-center justify-between gap-3 grow rounded-2xl bg-white/[0.07] px-4 py-1.5">
            <span className="min-w-0"><span className="block text-[14.5px] font-semibold">{name}</span><span className="block text-[12.5px] text-white/60">{who}</span></span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#93C5FD]"><BadgeCheck size={14} aria-hidden />{proof}</span>
          </li>
        ))}
      </ul>
      <p className={note}>Adults are 18 or older and show an ID. Children aged 1 to 17 come on a family trip with a birth certificate, school ID or a verified parent’s word, and get no account.</p>
    </>
  );
}

function ChatAndSplit() {
  const [paid, setPaid] = useState(false);
  return (
    <>
      <div className="flex flex-1 flex-col justify-end gap-2 text-[14px]">
        <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white/10 px-3 py-2">Add Murthal for breakfast?</p>
        <p className="m-0 max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#2563EB] px-3 py-2">Added it to the route</p>
        <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white/10 px-3 py-2">I’ll book the cab tonight</p>
      </div>
      <div className="space-y-1.5 rounded-2xl bg-white/[0.07] px-4 py-3 text-[13.5px]">
        <p className="m-0 flex justify-between"><span>Cab, paid by Riya</span><span className="tabular-nums">₹7,200</span></p>
        <p className="m-0 flex justify-between text-white/70"><span>Your share of 4</span><span className="tabular-nums">₹1,800</span></p>
      </div>
      <button type="button" disabled={paid} onClick={() => setPaid(true)} data-site-pay="" className={action}>{paid ? <><Check size={16} aria-hidden />Waiting for Riya to confirm</> : 'Pay ₹1,800 by UPI'}</button>
      <p className="m-0 text-center text-[12px] text-white/55">Money moves between your banks, never through Caspian Pal.</p>
    </>
  );
}

const TABS = [
  ['id', 'ID Masking', IdMasking],
  ['family', 'Family Roster', Roster],
  ['chat', 'Route Chat & Split', ChatAndSplit]
];

// A column beside the route planner, and where "Inside the App" scrolls to.
export default function AppPreview() {
  const [tab, setTab] = useState(TABS[0][0]);
  return (
    <div id="inside" role="region" aria-labelledby="cp-site-app" className="flex min-w-0 scroll-mt-[180px] flex-col rounded-3xl lg:scroll-mt-[262px] border border-white/10 bg-[#0B1220] p-5 text-white sm:p-6 lg:py-5 shadow-[0_20px_50px_-20px_rgba(15,23,42,0.45)] lg:col-span-5">
      <h3 id="cp-site-app" className="cp-display m-0 text-[20px] font-bold leading-tight text-white">Inside Caspian</h3>
      <p className="m-0 mt-1 text-[13.5px] leading-snug text-white/65">Interactive preview · Sample Indian itinerary</p>
      <div role="tablist" aria-label="Sample screens" className="mt-3 grid grid-cols-3 gap-1 rounded-2xl bg-white/[0.07] p-1">
        {TABS.map(([key, label]) => (
          <button key={key} id={`cp-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`cp-panel-${key}`} data-site-tab={key} onClick={() => setTab(key)} className={`min-h-11 rounded-xl px-1.5 py-1 lg:min-h-9 text-[12.5px] font-semibold leading-tight transition-colors ${tab === key ? 'bg-white text-[#0B1220]' : 'text-white/70 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {/* The three screens share one cell, so the card is as tall as the tallest and never jumps. */}
      <div className="mt-3 grid flex-1">
        {TABS.map(([key, , Screen]) => (
          <div key={key} id={`cp-panel-${key}`} role="tabpanel" aria-labelledby={`cp-tab-${key}`} className={`flex min-w-0 flex-col gap-2.5 transition-opacity duration-300 [grid-area:1/1] ${tab === key ? 'opacity-100' : 'invisible opacity-0'}`} data-site-screen={key}>
            <Screen />
          </div>
        ))}
      </div>
    </div>
  );
}
