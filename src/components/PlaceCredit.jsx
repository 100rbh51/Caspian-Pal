// The credit shown under places that come from the live search.
import React from 'react';

export default function PlaceCredit({ className = '' }) {
  return (
    <p data-place-credit="" className={`text-[10px] text-cp-faint ${className}`}>
      Place names: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">Open-Meteo</a>, GeoNames and OpenStreetMap
    </p>
  );
}
