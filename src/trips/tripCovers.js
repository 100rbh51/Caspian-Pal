// Cover photos for trip cards: the host's own photo when they added one (trips.cover_url, in the
// trip-covers folder of the post media bucket), otherwise a photo of the destination's landmark
// (src/data/destinationCovers.js).
import { getDestinationCoverUrl } from '../data/destinationCovers';

// Only a photo uploaded through Post a trip counts: <member id>/trip-covers/<file> in social-media,
// on our own storage server. The database checks the folder; the server is checked here, so a link
// to another site shaped like ours never loads in anyone's Explore (it would see their IP address).
const HOST_COVER = /^https?:\/\/[^/\s]+\/storage\/v1\/object\/public\/social-media\/[0-9a-f-]{36}\/trip-covers\/[\w.-]{1,120}$/i;
const STORAGE_ORIGIN = (() => {
  try { return new URL(import.meta.env?.VITE_SUPABASE_URL || '').origin; } catch { return ''; }
})();
export const isHostCover = (url) => typeof url === 'string' && url.length <= 600 && HOST_COVER.test(url)
  && (!STORAGE_ORIGIN || url.startsWith(`${STORAGE_ORIGIN}/`));

/** The storage path of a host's cover photo ("<id>/trip-covers/<file>"), from its public link. */
export const hostCoverPath = (url) => (isHostCover(url) ? decodeURIComponent(url.split('/social-media/')[1] || '') : '');

/** Deletes a host's cover photo from storage (a replaced cover, or a cancelled trip's). */
export function removeHostCover(client, url) {
  const path = hostCoverPath(url);
  if (path && client) void client.storage.from('social-media').remove([path]).catch(() => {});
}

/**
 * The cover photo for a trip to `destination`. `origin` only counts when there is no destination;
 * `coverUrl` is the host's own photo, used when it is one.
 */
export function tripCoverFor(destination, origin = '', coverUrl = '') {
  return isHostCover(coverUrl) ? coverUrl : getDestinationCoverUrl(destination, origin);
}
