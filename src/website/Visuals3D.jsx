// Two decorative 3D pieces built from CSS layers: a route globe with a compass needle, and a
// safety shield.
import React from 'react';
import { Check } from 'lucide-react';

const SHIELD = 'M60 4 112 22v40c0 36-22 60-52 74C30 122 8 98 8 62V22Z';

export function CompassGlobe() {
  return (
    <div aria-hidden className="cp-3d-stage" data-tilt="12" data-site-globe="">
      <div className="cp-globe">
        {[0, 30, 60, 90, 120, 150].map((turn) => <span key={turn} className="cp-ring" style={{ transform: `rotateY(${turn}deg)` }} />)}
        {[-55, 0, 55].map((lift) => <span key={lift} className="cp-ring cp-ring-flat" style={{ transform: `translateY(${lift}px) rotateX(90deg) scale(${lift ? 0.76 : 1})` }} />)}
        {[[20, -30], [140, 15], [255, -5], [320, 40]].map(([turn, lift]) => (
          <span key={turn} className="cp-globe-pin" style={{ transform: `rotateY(${turn}deg) rotateX(${lift}deg) translateZ(112px)` }} />
        ))}
      </div>
      <svg viewBox="0 0 40 120" className="cp-needle">
        <path d="M20 4 30 60H10Z" fill="#D97706" />
        <path d="M20 116 10 60h20Z" fill="#475569" />
        <circle cx="20" cy="60" r="6" fill="#fff" stroke="#0B1220" strokeWidth="3" />
      </svg>
    </div>
  );
}

export function SafetyShield() {
  return (
    <div aria-hidden className="cp-3d-stage" data-tilt="14" data-site-shield="">
      <div className="cp-shield">
        {[-36, -18, 0].map((depth, i) => (
          <svg key={depth} viewBox="0 0 120 140" style={{ transform: `translateZ(${depth}px)` }}>
            <path d={SHIELD} fill={['#CBD5E1', '#93C5FD', '#2563EB'][i]} opacity={[0.6, 0.75, 1][i]} />
          </svg>
        ))}
        <span className="cp-shield-mark"><Check size={58} strokeWidth={3} /></span>
      </div>
    </div>
  );
}
