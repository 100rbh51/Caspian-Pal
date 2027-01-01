// Inside Caspian: three sample screens that work like the app. Names, numbers and amounts are made
// up, and say so. Every claim matches how the app works (see src/legal/legalDocs.js).
import Terrain from './Terrain.jsx';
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
      <p className="m-0 text-[13.5px] leading-relaxed text-white/70">
        {covered ? 'Only the last 4 characters can be read. Check the photo, then send it.' : 'Your phone covers the number before the photo leaves it. If it misses any, you cover it by hand.'}
      </p>
      <div role="group" aria-label="Sample card" className="mt-auto grid grid-cols-2 gap-1 rounded-full border border-white/15 bg-black/30 p-1">
        {[[false, 'Raw card'], [true, 'Masked on device']].map(([value, text]) => (
          <button key={text} type="button" aria-pressed={covered === value} onClick={() => setCovered(value)} {...(value ? { 'data-site-cover': '' } : {})} className={`min-h-11 rounded-full text-[14px] font-semibold ${covered === value ? 'bg-[#2563EB] text-white' : 'text-white/70 hover:text-white'}`}>{text}</button>
        ))}
      </div>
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
      <ul className="m-0 list-none space-y-2 p-0">
        {ROSTER.map(([name, who, proof]) => (
          <li key={name} className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.07] px-4 py-3">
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
  ['id', 'On-device ID masking', 'The number is covered before the photo leaves your phone', IdMasking],
  ['family', 'Verified group and family roster', 'Adults 18+ and children aged 1 to 17', Roster],
  ['chat', 'Group route chat and UPI split', 'Plan stops together and split the cost', ChatAndSplit]
];

export default function AppPreview() {
  const [tab, setTab] = useState(TABS[0][0]);
  return (
    <section id="inside" aria-labelledby="cp-site-app" className="relative isolate scroll-mt-24 bg-[#0B1220] px-5 py-20 text-white sm:px-8 sm:py-28">
      <Terrain />
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 lg:grid-cols-12 lg:gap-12">
        <div data-reveal="" className="lg:col-span-6">
          <h2 id="cp-site-app" className="cp-display m-0 text-[32px] font-bold leading-[1.08] tracking-tight text-white sm:text-[48px]">Inside Caspian</h2>
          <p className="m-0 mt-3 max-w-md text-[17px] leading-relaxed text-white/65">Try the three screens. The people, numbers and prices are made up.</p>
          <div role="tablist" aria-label="Sample screens" className="mt-8 flex flex-col border-t border-white/12">
            {TABS.map(([key, label, line], index) => (
              <button key={key} id={`cp-tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls={`cp-panel-${key}`} data-site-tab={key} onClick={() => setTab(key)} className={`border-b border-white/12 py-4 pl-4 text-left transition-colors ${tab === key ? 'shadow-[inset_3px_0_0_#2563EB]' : 'text-white/55 hover:text-white'}`}>
                <span className="cp-display block text-[20px] font-bold">{index + 1}. {label}</span>
                <span className="block text-[14px] text-white/65">{line}</span>
              </button>
            ))}
          </div>
        </div>
        {TABS.map(([key, label, , Screen]) => (
          <div key={key} id={`cp-panel-${key}`} role="tabpanel" aria-labelledby={`cp-tab-${key}`} hidden={tab !== key} className="lg:col-span-5 lg:col-start-8 lg:row-start-1">
            <div data-tilt="4" className="flex min-h-[470px] flex-col gap-4 rounded-[36px] border border-white/15 bg-[#111A2C] p-5 shadow-[0_40px_80px_-40px_rgba(0,0,0,0.9)]" data-site-screen={key}>
              <div aria-hidden className="mx-auto h-1.5 w-20 rounded-full bg-white/15" />
              <p className="m-0 border-b border-white/10 pb-3 text-[14.5px] font-bold">{label}</p>
              <Screen />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
