// Reel categories. The same keys are saved on reels.category, filter the Reels feed and pick a
// Search chip, so a Reel posted as Mountains shows under Mountains everywhere.
// Server side: supabase/migrations/20261231180000_reel_travel_categories.sql.

// What a creator picks when posting or editing a Reel, in this order.
export const CATEGORIES = [
  { id: 'travel', label: 'Travel' },
  { id: 'mountains', label: 'Mountains' },
  { id: 'beach', label: 'Beach' },
  { id: 'trekking', label: 'Trekking' },
  { id: 'solo_trip', label: 'Solo Trip' },
  { id: 'road_trip', label: 'Road Trip' },
  { id: 'food_cafes', label: 'Food & Cafes' },
  { id: 'nature_wildlife', label: 'Nature & Wildlife' },
  { id: 'city_culture', label: 'City & Culture' },
  { id: 'photography', label: 'Photography' },
  { id: 'lifestyle', label: 'Lifestyle' }
];
export const DEFAULT_CATEGORY = 'travel';

// Categories from before the travel list. Older Reels and saved feed settings can still carry them.
const OLDER_CATEGORIES = [
  { id: 'educational', label: 'Educational' },
  { id: 'tech', label: 'Tech' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'music', label: 'Music' },
  { id: 'gaming', label: 'Gaming' }
];

export const CATEGORY_IDS = CATEGORIES.map((item) => item.id);
export const isCategory = (id) => CATEGORY_IDS.includes(id);
export const categoryLabel = (id) => [...CATEGORIES, ...OLDER_CATEGORIES].find((item) => item.id === id)?.label || 'Lifestyle';

/** The list, plus any older category among `keep` (a Reel's own, or one saved in feed settings). */
export const categoryChoices = (...keep) => {
  const wanted = new Set(keep.flat().filter(Boolean));
  return [...CATEGORIES, ...OLDER_CATEGORIES.filter((item) => wanted.has(item.id))];
};

// Search: For You, then one chip per category. The chip name is what get_explore_grid matches.
export const FOR_YOU_CHIP = 'For You';
export const SEARCH_CATEGORY_CHIPS = CATEGORIES.map((item) => item.label);
export const searchChipFor = (id) => (isCategory(id) ? categoryLabel(id) : '');
