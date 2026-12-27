// Three sample screens that work like the app: ask to join, the host reads the trust card and
// accepts, then the group chats and splits costs. Names and amounts are made up, and say so.
import React, { useState } from 'react';
import { BadgeCheck, Check, Star, Users } from 'lucide-react';
import kasol from '../assets/covers/kasol.webp';

const Screen = ({ title, caption, children, name }) => (
  <li className="flex min-w-0 flex-col">
    <div data-site-screen={name} className="flex min-h-[430px] flex-1 flex-col overflow-hidden rounded-[30px] border-[6px] border-[#15181D] bg-[#0D0F13] text-white shadow-[0_30px_60px_-30px_rgba(16,20,24,0.5)]">
      <p className="m-0 border-b border-white/10 px-4 py-3 text-[14px] font-bold">{title}</p>
      {children}
    </div>
    <p className="m-0 mt-4 text-[15px] leading-relaxed text-[#4A515C]">{caption}</p>
  </li>
);

const action = 'mt-auto flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#2563EB] text-[14px] font-semibold text-white disabled:bg-white/10 disabled:text-white/70';

export default function AppPreview() {
  const [asked, setAsked] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [paid, setPaid] = useState(false);

  return (
    <section id="app" aria-labelledby="cp-site-app" className="scroll-mt-20 bg-white px-5 py-20 sm:px-8 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <h2 id="cp-site-app" className="cp-display m-0 max-w-2xl text-[34px] font-extrabold leading-[1.05] tracking-[-0.02em] text-[#15181D] sm:text-[50px]">From “anyone going?” to seats filled.</h2>
        <p className="m-0 mt-3 max-w-xl text-[17px] leading-relaxed text-[#4A515C]">Try the buttons. These are sample screens with made-up people and prices.</p>
        <ul className="m-0 mt-10 grid list-none gap-8 p-0 md:grid-cols-3 md:gap-6">
          <Screen name="trips" title="Trips" caption="Find a trip on your dates, with the price per person and the seats left.">
            <img src={kasol} alt="" loading="lazy" decoding="async" className="h-36 w-full object-cover" />
            <div className="flex flex-1 flex-col p-4">
              <p className="m-0 text-[17px] font-bold">Delhi to Kasol, 3 days</p>
              <p className="m-0 mt-1 text-[13px] text-white/65">Fri 12 to Sun 14 March</p>
              <p className="m-0 mt-3 text-[14px]"><b>₹5,900</b> <span className="text-white/65">/ person · {accepted ? '1 seat left' : '2 seats left'}</span></p>
              <p className="m-0 mt-3 flex items-center gap-1.5 text-[13px] text-white/80">Hosted by riya <BadgeCheck size={14} className="text-[#60A5FA]" aria-label="ID verified" /></p>
              <button type="button" disabled={asked} onClick={() => setAsked(true)} data-site-ask="" className={action}>{accepted ? 'You’re going' : asked ? 'Request sent' : 'Ask to join'}</button>
            </div>
          </Screen>
          <Screen name="trust" title="Join request" caption="The host sees who is asking before saying yes: ID check, past trips and ratings.">
            <div className="flex flex-1 flex-col p-4">
              <div className="flex items-center gap-3">
                <span className="flex size-12 items-center justify-center rounded-full bg-[#2563EB] text-[17px] font-bold">A</span>
                <div className="min-w-0">
                  <p className="m-0 flex items-center gap-1 text-[16px] font-bold">aman <BadgeCheck size={15} className="text-[#60A5FA]" aria-hidden /></p>
                  <p className="m-0 text-[12.5px] text-white/65">Government ID verified</p>
                </div>
              </div>
              <ul className="m-0 mt-4 list-none space-y-2 p-0 text-[13.5px]">
                <li className="flex items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2.5"><Check size={15} className="text-emerald-400" aria-hidden />3 trips completed</li>
                <li className="flex items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2.5"><Star size={15} className="text-[#F5B50A]" aria-hidden />4.8 from 5 companion ratings</li>
                <li className="flex items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2.5"><Users size={15} className="text-[#60A5FA]" aria-hidden />1 person you have both travelled with</li>
              </ul>
              <p className="m-0 mt-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[13px] leading-relaxed text-white/80">“Free that weekend. Happy to share the cab.”</p>
              <button type="button" disabled={accepted} onClick={() => { setAsked(true); setAccepted(true); }} data-site-accept="" className={action}>{accepted ? 'Accepted' : 'Accept'}</button>
            </div>
          </Screen>
          <Screen name="chat" title="Delhi to Kasol" caption="One group chat for the plan, and a running tally of who owes whom.">
            <div className="flex flex-1 flex-col gap-2 p-4 text-[13.5px]">
              {accepted && <p className="m-0 self-center rounded-full bg-white/[0.06] px-3 py-1 text-[11.5px] text-white/65">aman joined the trip</p>}
              <p className="m-0 max-w-[85%] self-start rounded-2xl rounded-bl-md bg-white/10 px-3 py-2">Cab leaves Kashmere Gate at 9 pm</p>
              <p className="m-0 max-w-[85%] self-end rounded-2xl rounded-br-md bg-[#2563EB] px-3 py-2">Done. I’ll book the hostel</p>
              <div className="mt-2 rounded-2xl border border-white/10 p-3">
                <p className="m-0 flex justify-between text-white/65"><span>Cab, paid by riya</span><span className="tabular-nums">₹14,400</span></p>
                <p className="m-0 mt-1 flex justify-between font-semibold"><span>Your share</span><span className="tabular-nums">₹3,600</span></p>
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
