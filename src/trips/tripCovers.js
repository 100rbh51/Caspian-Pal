// Cover photos for trip cards: a photo of the destination's landmark (src/data/destinationCovers.js).
// Trips don't carry a photo of their own.
import { getDestinationCoverUrl } from '../data/destinationCovers';

/** The cover photo for a trip to `destination`; `origin` only counts when there is no destination. */
export function tripCoverFor(destination, origin = '') {
  return getDestinationCoverUrl(destination, origin);
}
