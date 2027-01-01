// Travel interests as chips, each with an icon that fits it.
import React from 'react';
import { Backpack, Bike, Camera, Car, Coffee, Compass, Footprints, Landmark, Mountain, PiggyBank, Snowflake, Sparkles, Tent, TreePalm, Trees, UserRound } from 'lucide-react';

const ICONS = [
  [/bike|moto/i, Bike], [/road|drive/i, Car], [/trek|hik|walk/i, Footprints], [/camp/i, Tent],
  [/snow|winter/i, Snowflake], [/mountain|hill|himalaya/i, Mountain], [/beach|island|coast/i, TreePalm],
  [/solo/i, UserRound], [/budget/i, PiggyBank], [/backpack/i, Backpack],
  [/spirit|temple|pilgrim|darshan|yatra|dham|heritage|histor|fort/i, Landmark],
  [/food|cafe/i, Coffee], [/wild|forest|nature|safari/i, Trees], [/photo/i, Camera], [/adventure/i, Compass]
];
const iconFor = (name) => ICONS.find(([test]) => test.test(name))?.[1] || Sparkles;

export default function InterestChips({ items }) {
  return (
    <ul aria-label="Travel interests" className="m-0 flex list-none flex-wrap gap-2 p-0">
      {items.map((item) => (
        <li key={item} className="inline-flex h-9 max-w-full items-center gap-2 rounded-2xl border border-cp-line bg-cp-card pl-1.5 pr-3 text-[12.5px] font-semibold text-cp-ink shadow-[0_2px_0_var(--cp-line)]">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/15 text-cp-link">{React.createElement(iconFor(item), { size: 13, strokeWidth: 2.2, 'aria-hidden': true })}</span>
          <span className="truncate">{item}</span>
        </li>
      ))}
    </ul>
  );
}
