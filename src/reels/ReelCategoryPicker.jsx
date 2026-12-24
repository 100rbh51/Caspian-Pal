import React from 'react';
import { Backpack, Camera, Car, Coffee, Compass, Footprints, Landmark, Mountain, Plane, Sparkles, TreePalm, Trees } from 'lucide-react';
import { ui } from '../travelTheme';
import { categoryChoices, categoryLabel } from './reelCategories';

// One icon per category, shared by the Reel composer, Edit Reel and the Search category menu.
const CATEGORY_ICONS = {
  travel: Plane,
  mountains: Mountain,
  beach: TreePalm,
  trekking: Footprints,
  solo_trip: Backpack,
  road_trip: Car,
  food_cafes: Coffee,
  nature_wildlife: Trees,
  city_culture: Landmark,
  photography: Camera,
  lifestyle: Sparkles
};
export function CategoryIcon({ id, ...props }) {
  return React.createElement(CATEGORY_ICONS[id] || Compass, props);
}

/**
 * Pick exactly one Reel category. `keep` is the Reel's saved category: an older one (from before
 * the travel list) stays on offer so editing a caption never forces a new category.
 */
export default function ReelCategoryPicker({ value, onChange, keep = '' }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className={ui.label}>Category</legend>
      <div role="radiogroup" aria-label="Category" aria-required="true" className="mt-2 flex flex-wrap gap-x-2 gap-y-2.5">
        {categoryChoices(keep).map((item) => {
          const on = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(item.id)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full pl-3 pr-3.5 text-[13px] font-semibold ${on ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.06] text-cp-ink'} cp-hit`}
            >
              <CategoryIcon id={item.id} size={15} strokeWidth={2} aria-hidden />
              {item.label}
            </button>
          );
        })}
      </div>
      <p className="m-0 mt-2 text-[11px] text-cp-faint">Shows under {categoryLabel(value)} in Reels and Search.</p>
    </fieldset>
  );
}
