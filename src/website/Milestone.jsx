// The kilometre stone from an Indian highway: yellow cap, white stone, the place and how far.
import React from 'react';

export default function Milestone({ place, km, className = '' }) {
  return (
    <div className={`cp-display w-[118px] shrink-0 select-none drop-shadow-[0_14px_22px_rgba(6,9,17,0.45)] ${className}`} data-site-milestone="">
      <div className="h-8 rounded-t-[59px] border-[3px] border-b-0 border-[#060911] bg-[#F59E0B]" />
      <div className="border-[3px] border-[#060911] bg-[#FAF8F5] px-2 pb-2.5 pt-1.5 text-center text-[#060911]">
        <p className="m-0 truncate text-[14px] font-bold uppercase leading-tight">{place}</p>
        <p className="m-0 mt-0.5 text-[30px] font-extrabold leading-none tabular-nums">{km}</p>
        <p className="m-0 text-[11px] font-bold">KM</p>
      </div>
    </div>
  );
}
