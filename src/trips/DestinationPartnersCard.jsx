import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { BedDouble, Bike, ExternalLink, MapPin, ShieldPlus } from 'lucide-react';
import { supabase } from '../supabase';
import { useMonetization } from '../monetization/AdSlotConfig';
import { destinationLandmarkKey } from '../data/destinationCovers';
import { placeNameOf } from '../tripUtils';

// "Destination essentials" on a trip: stays, bike and cab rentals and trip insurance for the trip's
// place. Picks the Caspian Pal team has added (destination_partners) are marked Partner; where there
// are none, stays and rentals fall back to a plain map search for the place. Insurance only ever
// shows a partner the team has added.

const KINDS = [
  { key: 'stay', label: 'Stays and hostels', icon: BedDouble, search: (place) => `hostels and homestays in ${place}`, find: (place) => `Find stays near ${place}` },
  { key: 'rental', label: 'Bike and cab rentals', icon: Bike, search: (place) => `bike and cab rental in ${place}`, find: (place) => `Find rentals in ${place}` },
  { key: 'insurance', label: 'Trip insurance', icon: ShieldPlus, partnerOnly: true }
];

const KEY_PATTERN = /^[a-z][a-z0-9 -]{1,40}$/;

/** The place keys a trip's partners can be filed under: its landmark key, its place name, and 'any'. */
function partnerPlaceKeys(destination) {
  const name = placeNameOf(destination).toLowerCase().replace(/\s+/g, ' ').trim();
  return [...new Set([destinationLandmarkKey(destination), name, 'any'])].filter((key) => KEY_PATTERN.test(key));
}

// The phone's own maps app on Android, a map search in the browser elsewhere.
const mapSearchHref = (query) => (Capacitor.isNativePlatform()
  ? `geo:0,0?q=${encodeURIComponent(query)}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`);

function usePartners(destination, enabled) {
  const keys = enabled ? partnerPlaceKeys(destination) : [];
  const keyText = keys.join('|');
  const [state, setState] = useState({ key: '', rows: [] });
  useEffect(() => {
    if (!keyText) return undefined;
    let cancelled = false;
    void supabase
      .from('destination_partners')
      .select('id, place_key, category, name, blurb, url, sort_order')
      .in('place_key', keyText.split('|'))
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .limit(30)
      .then(({ data, error }) => {
        if (!cancelled) setState({ key: keyText, rows: error ? [] : (data || []).filter((row) => /^https:\/\//i.test(row.url || '')) });
      }, () => { if (!cancelled) setState({ key: keyText, rows: [] }); });
    return () => { cancelled = true; };
  }, [keyText]);
  return state.key === keyText ? state.rows : [];
}

export default function DestinationPartnersCard({ trip }) {
  const settings = useMonetization();
  const place = placeNameOf(trip?.destination);
  const partners = usePartners(trip?.destination || '', settings.partnersEnabled && Boolean(place));
  if (!place) return null;
  const groups = KINDS
    .map((kind) => ({ ...kind, rows: partners.filter((row) => row.category === kind.key).slice(0, 3) }))
    .filter((kind) => kind.rows.length || !kind.partnerOnly);
  const hasPartners = groups.some((kind) => kind.rows.length);

  return (
    <section aria-label="Destination essentials" data-destination-essentials="">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cp-sub">Destination essentials</h3>
      <ul className="m-0 list-none divide-y divide-cp-line overflow-hidden rounded-2xl bg-cp-raised p-0">
        {groups.map((kind) => {
          const Icon = kind.icon;
          return (
            <li key={kind.key} className="px-3.5 py-3" data-essential={kind.key}>
              <p className="m-0 flex items-center gap-2 text-[13px] font-semibold text-cp-ink">
                <Icon size={15} aria-hidden className="shrink-0 text-cp-sub" />{kind.label}
              </p>
              {kind.rows.length ? (
                <ul className="m-0 mt-1.5 list-none space-y-1 p-0">
                  {kind.rows.map((row) => (
                    <li key={row.id}>
                      <a
                        href={row.url}
                        target="_blank"
                        rel="sponsored noopener noreferrer"
                        data-partner-link=""
                        className="-mx-1.5 flex min-w-0 items-center gap-2 rounded-xl px-1.5 py-1.5 transition active:scale-[0.98] active:bg-white/[0.04]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-cp-ink">{row.name}</span>
                          {row.blurb && <span className="block truncate text-[13px] text-cp-sub">{row.blurb}</span>}
                        </span>
                        <span className="shrink-0 rounded-full border border-cp-line px-2 py-0.5 text-[11px] font-semibold text-cp-sub">Partner</span>
                        <ExternalLink size={14} aria-hidden className="shrink-0 text-cp-faint" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <a
                  href={mapSearchHref(kind.search(place))}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-essential-search=""
                  className="mt-1 inline-flex min-h-[32px] max-w-full items-center gap-1.5 text-[13px] font-medium text-cp-link transition active:scale-[0.98] cp-hit"
                >
                  <MapPin size={13} aria-hidden className="shrink-0" />
                  <span className="truncate">{kind.find(place)}</span>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {hasPartners && (
        <p className="m-0 mt-2 text-xs leading-snug text-cp-faint" data-partner-disclosure="">
          Partner picks are added by the Caspian Pal team. We may earn a commission if you book through them. Bookings are between you and the partner, so check their terms before you pay.
        </p>
      )}
    </section>
  );
}
