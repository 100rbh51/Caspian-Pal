// Cover photos for trip cards. Trips don't carry a photo of their own, so a trip shows a photo of
// its destination's region (Himachal, Uttarakhand, Ladakh and Kashmir, Goa, Rajasthan, Kerala,
// Varanasi), or a Himalayan road when the place isn't one of those. The pictures ship with the app
// (800x500 WebP) and load only when a card scrolls near the screen.
//
// Photos from Pexels (free to use under the Pexels licence):
//   himachal     pexels.com/photo/29494184  Kunal Gautam, Manali
//   uttarakhand  pexels.com/photo/36123978  Rishikesh
//   ladakh       pexels.com/photo/ (the website hero) Simranpreet Singh, Pangong Lake
//   goa          pexels.com/photo/35916766  Ritesh Mitha
//   rajasthan    pexels.com/photo/17374445  Jaisalmer
//   kerala       pexels.com/photo/37646931  Kerala backwaters
//   varanasi     pexels.com/photo/34741303  Arto Suraj
//   road         pexels.com/photo/38315404  a road in the Himalayas
import { DESTINATION_REGIONS, matchesRegion } from '../tripUtils';
import goa from '../assets/covers/goa.webp';
import himachal from '../assets/covers/himachal.webp';
import kerala from '../assets/covers/kerala.webp';
import ladakh from '../assets/covers/ladakh.webp';
import rajasthan from '../assets/covers/rajasthan.webp';
import road from '../assets/covers/road.webp';
import uttarakhand from '../assets/covers/uttarakhand.webp';
import varanasi from '../assets/covers/varanasi.webp';

const REGION_COVERS = {
  Himachal: himachal,
  Uttarakhand: uttarakhand,
  'Ladakh & Kashmir': ladakh,
  Goa: goa,
  Rajasthan: rajasthan
};

// Places the Explore regions don't list (Spiti and Lahaul villages, Kerala, Varanasi) that still have
// a photo of their own.
const PLACE_COVERS = [
  [['kaza', 'chandratal', 'tabo', 'nako', 'kibber', 'lahaul', 'keylong', 'sissu'], himachal],
  [['kerala', 'munnar', 'alleppey', 'alappuzha', 'kochi', 'cochin', 'varkala', 'wayanad', 'kumarakom'], kerala],
  [['varanasi', 'banaras', 'benaras', 'kashi'], varanasi]
];

/** The cover photo for a trip to `destination`. */
export function tripCoverFor(destination) {
  const value = String(destination || '').toLowerCase();
  const region = Object.keys(DESTINATION_REGIONS).find((name) => matchesRegion(value, name));
  if (region && REGION_COVERS[region]) return REGION_COVERS[region];
  const place = PLACE_COVERS.find(([words]) => words.some((word) => value.includes(word)));
  return place ? place[1] : road;
}
