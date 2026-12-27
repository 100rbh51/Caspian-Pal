// The kilometre stone from an Indian highway: yellow cap, white stone, the place and how far.
import React from 'react';

export default function Milestone({ place, km, className = '' }) {
  return (
    <div className={`cp-display w-[132px] shrink-0 select-none drop-shadow-[0_14px_22px_rgba(16,20,24,0.28)] ${className}`} data-site-milestone="">
      <div className="h-9 rounded-t-[66px] border-[3px] border-b-0 border-[#15181D] bg-[#F5B50A]" />
      <div className="border-[3px] border-[#15181D] bg-white px-2 pb-3 pt-2 text-center text-[#15181D]">
        <p className="m-0 truncate text-[15px] font-bold uppercase leading-tight">{place}</p>
        <p className="m-0 mt-1 text-[34px] font-extrabold leading-none tabular-nums">{km}</p>
        <p className="m-0 text-[12px] font-bold">KM</p>
      </div>
    </div>
  );
}
