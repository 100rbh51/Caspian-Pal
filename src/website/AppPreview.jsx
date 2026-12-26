// The two phone screens in the website's hero: Trips (the tab the app opens on) and a trip chat.
// They are drawn with the app's own dark tokens and icons so they look like the app, and they show
// one sample trip, which the caption says. Screen readers get the caption, not the pretend screens.
import { BadgeCheck, ChevronLeft, Heart, Plus, Search } from 'lucide-react';
import { ExploreIcon, HomeIcon, ProfileIcon } from '../NavIcons.jsx';
import MessagesIcon from '../MessagesIcon.jsx';
import { getDestinationCoverUrl } from '../data/destinationCovers.js';
import { addDays, formatDateRange, todayIST } from '../tripUtils.js';

const DOCK = [
  ['Trips', ExploreIcon],
  ['Feed', HomeIcon],
  ['Chats', MessagesIcon],
  ['Profile', ProfileIcon]
];

function Frame({ children, className = '' }) {
  return (
    <div className={`cp-keep-dark w-[248px] overflow-hidden rounded-[38px] border-[7px] border-[#0B1220] bg-cp-bg text-cp-ink shadow-[0_40px_80px_-40px_rgba(11,18,32,0.55)] ${className}`}>
      <div className="flex h-[520px] flex-col">{children}</div>
    </div>
  );
}

function Dock({ active }) {
  return (
    <div className="mt-auto grid h-12 shrink-0 grid-cols-4 border-t border-white/[0.08]">
      {DOCK.map(([label, Icon]) => (
        <span key={label} className={`flex items-center justify-center ${label === active ? 'text-cp-link' : 'text-cp-ink-3'}`}>
          <Icon size={21} strokeWidth={1.75} filled={label === active} />
        </span>
      ))}
    </div>
  );
}

function TripsScreen({ dates }) {
  return (
    <Frame className="relative z-10">
      <div className="grid h-11 shrink-0 grid-cols-[40px_1fr_40px] items-center px-3 pt-1">
        <img src="/app-logo.png" alt="" width="26" height="26" className="size-[26px] rounded-full ring-1 ring-white/15" />
        <span className="text-center text-[15px] font-extrabold tracking-[-0.02em]">Caspian</span>
        <Heart size={19} strokeWidth={1.75} className="justify-self-end" />
      </div>
      <div className="flex shrink-0 gap-1.5 px-3 pb-2.5 pt-1">
        <span className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-cp-raised px-3 text-[11.5px] text-cp-sub">
          <Search size={13} strokeWidth={2} /> Where to?
        </span>
        <span className="flex h-8 shrink-0 items-center rounded-full bg-cp-raised px-3 text-[11.5px] font-semibold text-cp-ink-3">Any dates</span>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-hidden px-3">
        <div className="overflow-hidden rounded-2xl bg-cp-raised">
          <img src={getDestinationCoverUrl('Manali, Himachal Pradesh')} alt="" width="800" height="500" decoding="async" className="aspect-[16/9] w-full object-cover" />
          <div className="px-3 pb-3 pt-2.5">
            <p className="m-0 text-[13.5px] font-bold">Manali getaway</p>
            <p className="m-0 mt-0.5 text-[11px] text-cp-sub">{dates}, from Delhi</p>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[12px] font-semibold">₹8,500 / person</span>
              <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-semibold text-cp-ink-3">3 seats left</span>
            </div>
            <p className="m-0 mt-2 flex items-center gap-1 text-[10.5px] font-semibold text-cp-link"><BadgeCheck size={12} strokeWidth={2.2} /> ID-verified host</p>
          </div>
        </div>
        <div className="overflow-hidden rounded-2xl bg-cp-raised">
          <img src={getDestinationCoverUrl('Rishikesh, Uttarakhand')} alt="" width="800" height="500" decoding="async" className="aspect-[16/9] w-full object-cover" />
        </div>
      </div>
      <span className="absolute bottom-[60px] right-3 flex h-9 items-center gap-1 rounded-full bg-[#2563EB] px-3.5 text-[12px] font-semibold text-white shadow-[0_8px_20px_-8px_rgba(37,99,235,0.9)]">
        <Plus size={14} strokeWidth={2.4} /> Post a trip
      </span>
      <Dock active="Trips" />
    </Frame>
  );
}

const MESSAGES = [
  { from: 'Asha', text: 'Bus from Kashmere Gate at 9 pm. I booked mine.' },
  { mine: true, text: 'Same bus. I’ll bring the first-aid kit.' },
  { from: 'Rohan', text: 'Solang Valley on day 2?' },
  { mine: true, text: 'Yes, and Old Manali for dinner.' }
];

function ChatScreen() {
  return (
    <Frame>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.08] px-2.5 pt-1">
        <ChevronLeft size={20} strokeWidth={2} className="shrink-0" />
        <img src={getDestinationCoverUrl('Manali, Himachal Pradesh')} alt="" width="800" height="500" className="size-7 shrink-0 rounded-full object-cover" />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-bold leading-tight">Manali getaway</span>
          <span className="block text-[10.5px] leading-tight text-cp-sub">4 travellers</span>
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 px-3 pb-3">
        <p className="m-0 self-center rounded-full bg-white/[0.06] px-2.5 py-1 text-[10px] text-cp-sub">Rohan joined the trip</p>
        {MESSAGES.map((message) => (
          <div key={message.text} className={`max-w-[80%] ${message.mine ? 'self-end' : 'self-start'}`}>
            {message.from && <p className="m-0 mb-0.5 pl-1 text-[10px] font-semibold text-cp-sub">{message.from}</p>}
            <p className={`m-0 rounded-[16px] px-3 py-1.5 text-[11.5px] leading-snug ${message.mine ? 'rounded-br-[5px] bg-[#2563EB] text-white' : 'rounded-bl-[5px] bg-cp-raised'}`}>{message.text}</p>
          </div>
        ))}
      </div>
      <div className="shrink-0 px-3 pb-3">
        <span className="flex h-9 items-center rounded-full bg-cp-raised px-3.5 text-[11.5px] text-cp-sub">Message</span>
      </div>
    </Frame>
  );
}

export default function AppPreview() {
  const start = addDays(todayIST(), 10);
  const dates = formatDateRange({ start_date: start, end_date: addDays(start, 3) });
  return (
    <figure className="m-0" data-site-preview="">
      <div aria-hidden className="relative mx-auto h-[580px] w-[476px] [zoom:0.67] min-[400px]:[zoom:0.75] sm:[zoom:1]">
        <div className="absolute left-0 top-0"><TripsScreen dates={dates} /></div>
        <div className="absolute right-0 top-10 rotate-[2deg]"><ChatScreen /></div>
      </div>
      <figcaption className="mt-4 text-center text-[13px] text-[#526071]">Trips and a trip chat in the app, with a sample trip.</figcaption>
    </figure>
  );
}
