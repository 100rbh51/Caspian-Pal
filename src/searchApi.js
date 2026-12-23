// Data for the Search tab: the Explore grid (get_explore_grid) and typed search (search_caspian).
// Both run with the viewer's own rights, so blocked people, muted creators and private accounts
// they don't follow never show up.
import { POPULAR_DESTINATIONS, isMissingSchemaError } from './tripUtils';

export const POSTS_BUCKET = 'social-media';
export const REELS_BUCKET = 'reels';
export const EXPLORE_PAGE = 30;
export const EXPLORE_CHIPS = [
  'For You', 'Travel', 'Mountains', 'Beach', 'Trekking', 'Road Trips', 'Food & Culture', 'Solo Travel', 'Educational', 'Tech'
];
// Reel categories with an Explore chip of their own.
export const CATEGORY_CHIPS = { travel: 'Travel', educational: 'Educational', tech: 'Tech' };
export const SEARCH_TABS = ['Top', 'Accounts', 'Trips', 'Reels', 'Posts', 'Places', 'Tags', 'Audio'];

const publicUrl = (supabase, bucket, path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
};

/** A post or Reel row as a grid tile, with its media turned into links. */
export function toTile(supabase, row, kind = row.kind) {
  const isReel = kind === 'reel';
  const paths = row.media_paths?.length ? row.media_paths : row.video_path ? [row.video_path] : [];
  const mediaUrls = paths.map((path) => publicUrl(supabase, isReel ? REELS_BUCKET : POSTS_BUCKET, path));
  const coverUrl = isReel ? publicUrl(supabase, REELS_BUCKET, row.cover_path) : '';
  return {
    ...row,
    kind,
    isReel,
    isVideo: isReel && row.media_type !== 'slideshow',
    media_urls: mediaUrls,
    cover_url: coverUrl,
    tileUrl: coverUrl || mediaUrls[0] || '',
    hashtags: Array.isArray(row.hashtags) ? row.hashtags : [],
    likes_count: Number(row.likes_count) || 0,
    comments_count: Number(row.comments_count) || 0,
    views_count: Number(row.views_count) || 0,
    score: Number(row.score) || 0
  };
}

const missingNote = 'Search is being updated. Please try again in a few minutes.';

/** One page of the Explore grid for a chip. */
export async function fetchExploreGrid(supabase, { chip = 'For You', offset = 0, limit = EXPLORE_PAGE } = {}) {
  const { data, error } = await supabase.rpc('get_explore_grid', { p_chip: chip, p_limit: limit, p_offset: offset });
  if (error) return { items: [], error, note: isMissingSchemaError(error) ? missingNote : '' };
  return { items: (data || []).map((row) => toTile(supabase, row)), error: null, note: '' };
}

export const EMPTY_RESULTS = Object.freeze({
  query: '', kind: 'all', accounts: [], trips: [], places: [], reels: [], posts: [], tags: [], audio: [], counts: {},
  trendingDestinations: [], trendingTags: []
});

/**
 * Typed search. "@name" looks for accounts only, "#tag" for tagged Reels and posts, anything else
 * for accounts, trips (by code, destination or title), places, Reels, posts, tags and named audio.
 * An empty query returns trending destinations and hashtags instead.
 */
export async function searchCaspian(supabase, query, limit = 24) {
  const { data, error } = await supabase.rpc('search_caspian', { p_query: query, p_limit: limit });
  if (error) return { ...EMPTY_RESULTS, query, error, note: isMissingSchemaError(error) ? missingNote : '' };
  const result = data || {};
  return {
    query,
    kind: result.kind || 'all',
    accounts: result.accounts || [],
    trips: result.trips || [],
    places: result.places || [],
    reels: (result.reels || []).map((row) => toTile(supabase, row, 'reel')),
    posts: (result.posts || []).map((row) => toTile(supabase, row, 'post')),
    tags: result.tags || [],
    audio: result.audio || [],
    counts: result.counts || {},
    trendingDestinations: result.trending_destinations || [],
    trendingTags: result.trending_tags || [],
    error: null,
    note: ''
  };
}

/** Reels and posts in one grid, best match first. */
export const mixTiles = (reels, posts) => [...reels, ...posts].sort((first, second) => (
  second.score - first.score || new Date(second.created_at).getTime() - new Date(first.created_at).getTime()
));

const plain = (value) => String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();

/**
 * The destination a query names, for the Destination Hub: a place in the results with that name,
 * or a popular destination it starts (e.g. "spiti" for Spiti Valley).
 */
export function destinationFor(term, places = []) {
  const wanted = plain(term);
  if (wanted.length < 3) return '';
  const exact = places.find((place) => plain(place.name) === wanted || plain(place.name).split(',')[0].trim() === wanted);
  if (exact) return exact.name.split(',')[0].trim();
  const popular = POPULAR_DESTINATIONS.find((name) => plain(name) === wanted || plain(name).split(' ')[0] === wanted);
  return popular || '';
}
