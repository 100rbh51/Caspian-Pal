// Three sample screens that work like the app: ask to join a trip, cover an ID number before it
// uploads, and split a cost in the group chat. Names, numbers and amounts are made up, and say so.
import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import kasol from '../assets/covers/kasol.webp';

const Screen = ({ title, caption, children, name, tilt }) => (
  <li className="flex min-w-0 flex-col">
    <div className={`cp-tilt ${tilt} flex flex-1 flex-col`}>
      <div data-site-screen={name} className="flex min-h-[440px] flex-1 flex-col overflow-hidden rounded-[32px] border border-white/12 bg-white/[0.06] text-white shadow-[0_50px_80px_-40px_rgba(37,99,235,0.55)] backdrop-blur-xl">
        <p className="m-0 border-b border-white/10 px-5 py-3.5 text-[14px] font-bold">{title}</p>
        {children}
      </div>
    </div>
    <p className="m-0 mt-6 text-[15px] leading-relaxed text-white/65">{caption}</p>
  </li>
);

const action = 'mt-auto flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] text-[14px] font-semibold text-white disabled:bg-white/10 disabled:text-white/70';

export default function AppPreview() {
  const [asked, setAsked] = useState(false);
  const [covered, setCovered] = useState(false);
  const [paid, setPaid] = useState(false);

  return (
    <section id="app" aria-labelledby="cp-site-app" className="scroll-mt-20 overflow-hidden bg-[#060911] px-5 py-20 text-white sm:px-8 sm:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 id="cp-site-app" className="cp-display m-0 max-w-2xl text-[36px] font-extrabold leading-[1.02] tracking-[-0.03em] text-white sm:text-[56px]">From “anyone going?” to seats filled.</h2>
        <p className="m-0 mt-3 max-w-xl text-[17px] leading-relaxed text-white/65">Try the buttons. These are sample screens with made-up people, numbers and prices.</p>
        <ul className="m-0 mt-12 grid list-none gap-10 p-0 md:grid-cols-3 md:gap-6">
          <Screen name="trips" tilt="cp-tilt-left" title="Verified trips" caption="Hosts show a government ID before their trip takes companions. You see the price per person and the seats left.">
            <img src={kasol} alt="" width="800" height="500" loading="lazy" decoding="async" className="h-40 w-full object-cover" />
            <div className="flex flex-1 flex-col p-5">
              <p className="m-0 text-[18px] font-bold">Delhi to Kasol, 3 days</p>
              <p className="m-0 mt-1 text-[13px] text-white/65">Fri 12 to Sun 14 March</p>
              <p className="m-0 mt-3 text-[14px]"><b>₹5,900</b> <span className="text-white/65">/ person · 2 seats left</span></p>
              <p className="m-0 mt-3 flex items-center gap-1.5 text-[13px] text-white/80">Hosted by riya <BadgeCheck size={14} className="text-[#60A5FA]" aria-label="ID verified" /></p>
              <button type="button" disabled={asked} onClick={() => setAsked(true)} data-site-ask="" className={action}>{asked ? 'Request sent' : 'Ask to join'}</button>
            </div>
          </Screen>
          <Screen name="mask" tilt="cp-tilt-mid" title="ID number covered on your phone" caption="Your phone finds the number on your ID photo and blacks out all but the last 4 before it uploads. If it misses, you cover it yourself.">
            <div className="flex flex-1 flex-col p-5">
              <div className="rounded-2xl bg-[#E9E4D6] p-4 text-[#1B1D24]">
                <p className="m-0 text-[11px] font-bold">SAMPLE DRIVING LICENCE</p>
                <div className="mt-3 flex gap-3">
                  <span aria-hidden className="h-20 w-16 shrink-0 rounded-md bg-[#A79F8E]" />
                  <p className="m-0 text-[12.5px] leading-relaxed">Riya Sharma<br />DOB 00/00/0000<br />Maharashtra</p>
                </div>
                <p className="m-0 mt-4 flex items-center gap-1.5 font-mono text-[17px] font-bold tracking-wider" data-site-number="">
                  {covered ? <><span className="inline-block h-5 w-[9.5rem] rounded-sm bg-black" aria-label="covered" /><span>0000</span></> : <span>XX00 00000000000</span>}
                </p>
              </div>
              <p className="m-0 mt-4 text-[13px] leading-relaxed text-white/65">{covered ? 'Number covered. Check the photo, then send it.' : 'The number you type is never sent in full either.'}</p>
              <button type="button" disabled={covered} onClick={() => setCovered(true)} data-site-cover="" className={action}>{covered ? 'Covered' : 'Cover the number'}</button>
            </div>
          </Screen>
          <Screen name="chat" tilt="cp-tilt-right" title="Group chat and UPI split" caption="One group chat for the plan, and a running tally of who owes whom.">
            <div className="flex flex-1 flex-col gap-2 p-5 text-[13.5px]">
              <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white/10 px-3 py-2">Cab leaves Kashmere Gate at 9 pm</p>
              <p className="m-0 max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#2563EB] px-3 py-2">Done. I’ll book the hostel</p>
              <div className="mt-2 rounded-2xl border border-white/10 p-3">
                <p className="m-0 flex justify-between text-white/65"><span>Cab, paid by riya</span><span className="tabular-nums">₹14,400</span></p>
                <p className="m-0 mt-1 flex justify-between font-semibold"><span>Your share</span><span className="tabular-nums text-[#F59E0B]">₹3,600</span></p>
              </div>
              <button type="button" disabled={paid} onClick={() => setPaid(true)} data-site-pay="" className={action}>{paid ? 'Waiting for riya to mark it received' : 'Pay ₹3,600 by UPI'}</button>
              <p className="m-0 text-center text-[11px] text-white/50">Money moves between your banks, never through Caspian Pal.</p>
            </div>
          </Screen>
        </ul>
      </div>
    </section>
  );
}
