// A place field for posts and Reels: free text, with places from the built-in list suggested as you
// type. Picking one fills in its full name ("Sahson, Prayagraj, Uttar Pradesh"), so the tag reads
// the same everywhere and opens the right place on the map. It never searches online.
import React, { useId, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { suggestPlaces } from '../placeSearch';
import { fullPlaceLabel, placeDetailLine } from '../placeLabels';

const MAX_SUGGESTIONS = 4;

export default function PlaceInput({ value, onChange, maxLength = 120, placeholder = 'Add a place', className = '', label = 'Place' }) {
  const [focused, setFocused] = useState(false);
  const listId = useId();
  const typed = value.split(',')[0].trim();
  const suggestions = useMemo(() => {
    if (!focused || typed.length < 2) return [];
    return suggestPlaces(typed, MAX_SUGGESTIONS)
      .map((place) => ({ ...place, label: fullPlaceLabel(place) }))
      .filter((place) => place.label && place.label !== value.trim());
  }, [focused, typed, value]);
  return (
    <div className="min-w-0">
      <input
        value={value}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        // Long enough for a tap on a suggestion to land before the list goes.
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
        placeholder={placeholder}
        aria-label={label}
        role="combobox"
        aria-expanded={suggestions.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className={className}
      />
      {suggestions.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Places" data-place-suggestions="" className="m-0 mt-1.5 list-none overflow-hidden rounded-xl border border-cp-line bg-cp-card p-0">
          {suggestions.map((place) => (
            <li key={`${place.place_name}-${place.lat}`} role="option" aria-selected="false">
              <button
                type="button"
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => { onChange(place.label.slice(0, maxLength)); setFocused(false); }}
                className="flex min-h-11 w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left active:bg-white/[0.06]"
              >
                <MapPin size={15} aria-hidden className="shrink-0 text-cp-faint" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-cp-ink">{place.place_name}</span>
                  <span className="block truncate text-[12px] text-cp-sub">{placeDetailLine(place) || place.country}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
