// Inside Caspian: three sample screens that work like the app. Names, numbers and amounts are made
// up, and say so. Every claim matches how the app works (see src/legal/legalDocs.js).
import React, { useState } from 'react';
import { BadgeCheck, Check } from 'lucide-react';

const action = 'flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] text-[14px] font-semibold text-white disabled:bg-white/10 disabled:text-white/70';

function IdMasking() {
  const [covered, setCovered] = useState(false);
  return (
    <>
      <div className="rounded-2xl bg-[#FAF9F6] p-4 text-[#15181D]">
        <p className="m-0 text-[11px] font-bold">SAMPLE ID CARD</p>
        <p className="m-0 mt-3 text-[14px] font-semibold">Riya Sharma</p>
        <p className="m-0 text-[12px] text-[#5B616D]">DOB 00/00/0000</p>
        <p className="m-0 mt-4 flex items-center gap-2 font-mono text-[18px] font-bold tabular-nums" data-site-id="">
          {covered ? <><span className="inline-block h-5 w-[8.5rem] rounded-sm bg-black" aria-label="covered" /><span>4321</span></> : <span>0000 0000 4321</span>}
        </p>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-white/70">
        {covered ? 'Only the last 4 characters can be read.' : 'Your phone covers the number before upload. If it misses, you do.'}
      </p>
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
      <ul className="m-0 list-none space-y-1.5 p-0">
        {ROSTER.map(([name, who, proof]) => (
          <li key={name} className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.07] px-4 py-2">
            <span className="min-w-0"><span className="block text-[14.5px] font-semibold">{name}</span><span className="block text-[12.5px] text-white/60">{who}</span></span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#93C5FD]"><BadgeCheck size={14} aria-hidden />{proof}</span>
          </li>
        ))}
      </ul>
      <p className="m-0 text-[13.5px] leading-relaxed text-white/70">Adults are 18 or older and show an ID. Children aged 1 to 17 come on a family trip with a birth certificate, school ID or a verified parent’s word, and get no account.</p>
    </>
  );
}

function ChatAndSplit() {
  const [paid, setPaid] = useState(false);
  return (
    <>
      <div className="flex flex-col gap-2 text-[14px]">
        <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white/10 px-3 py-2">Add Murthal for breakfast?</p>
        <p className="m-0 max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#2563EB] px-3 py-2">Added it to the route</p>
      </div>
      <div className="space-y-1.5 rounded-2xl bg-white/[0.07] px-4 py-3 text-[13.5px]">
        <p className="m-0 flex justify-between"><span>Cab, paid by Riya</span><span className="tabular-nums">₹14,400</span></p>
        <p className="m-0 flex justify-between text-white/70"><span>Your share of 4</span><span className="tabular-nums">₹3,600</span></p>
      </div>
      <button type="button" disabled={paid} onClick={() => setPaid(true)} data-site-pay="" className={action}>{paid ? <><Check size={16} aria-hidden />Waiting for Riya to confirm</> : 'Pay ₹3,600 by UPI'}</button>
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
    <div id="inside" role="region" aria-labelledby="cp-site-app" className="min-w-0 scroll-mt-24 rounded-[28px] bg-[#0B1220] p-5 text-white shadow-[0_40px_80px_-40px_rgba(15,23,42,0.6)] sm:p-6 lg:col-span-5">
      <h2 id="cp-site-app" className="cp-display m-0 text-[26px] font-bold leading-tight text-white">Inside Caspian</h2>
      <p className="m-0 mt-1 text-[13.5px] leading-snug text-white/65">Try three screens. People, numbers and prices are made up.</p>
      <div role="tablist" aria-label="Sample screens" className="mt-4 grid grid-cols-3 gap-1 rounded-2xl border border-white/12 bg-black/30 p-1">
        {TABS.map(([key, label]) => (
          <button key={key} id={`cp-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`cp-panel-${key}`} data-site-tab={key} onClick={() => setTab(key)} className={`min-h-11 rounded-xl px-1.5 py-1 text-[12.5px] font-semibold leading-tight sm:text-[13.5px] ${tab === key ? 'bg-[#2563EB] text-white' : 'text-white/70 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {TABS.map(([key, , Screen]) => (
        <div key={key} id={`cp-panel-${key}`} role="tabpanel" aria-labelledby={`cp-tab-${key}`} hidden={tab !== key} className="mt-4" data-site-screen={key}>
          <div className="flex flex-col gap-3"><Screen /></div>
        </div>
      ))}
    </div>
  );
}
