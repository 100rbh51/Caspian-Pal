// Under a trip chat's header: the trip it belongs to, its route and dates, and the expense split.
import React, { useEffect, useState } from 'react';
import { IndianRupee, MapPin, Route } from 'lucide-react';
import { formatDateRange, placeNameOf, tripTitleOf } from '../tripUtils';

const button = 'cp-hit flex h-8 min-w-0 flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-cp-raised px-2 text-[12px] font-semibold text-cp-ink';

export default function TripQuickBar({ supabase, groupId, onOpenTrip }) {
  const [found, setFound] = useState({ groupId: '', trip: null });
  useEffect(() => {
    let active = true;
    void supabase.from('trips').select('id,title,destination,origin_city,start_date,end_date').eq('group_chat_id', groupId).limit(1)
      .then(({ data }) => { if (active) setFound({ groupId, trip: data?.[0] || null }); });
    return () => { active = false; };
  }, [groupId, supabase]);
  const trip = found.groupId === groupId ? found.trip : null;
  if (!trip) return null;
  const route = [trip.origin_city, trip.destination].filter(Boolean).map(placeNameOf).join(' to ');
  return (
    <div data-trip-quickbar="" className="shrink-0 border-b border-cp-line bg-cp-card px-3 py-2">
      <p className="m-0 flex min-w-0 items-center gap-1.5 text-[12px] text-cp-sub">
        <MapPin size={12} aria-hidden className="shrink-0 text-cp-link" />
        <span className="truncate"><b className="text-cp-ink">{tripTitleOf(trip)}</b> · {route} · {formatDateRange(trip)}</span>
      </p>
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" onClick={() => onOpenTrip(trip.id)} className={button}>View trip</button>
        <button type="button" onClick={() => onOpenTrip(trip.id, 'route')} className={button}><Route size={13} aria-hidden className="shrink-0" /><span className="truncate">Route &amp; dates</span></button>
        <button type="button" onClick={() => onOpenTrip(trip.id, 'expenses')} className={button}><IndianRupee size={13} aria-hidden className="shrink-0" /><span className="truncate">Expense split</span></button>
      </div>
    </div>
  );
}
