import React from 'react';
import { Backpack, Camera, Car, Coffee, Compass, Footprints, Landmark, Mountain, Plane, Sparkles, TreePalm, Trees } from 'lucide-react';

// One icon per category, shared by Search's topic list.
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
