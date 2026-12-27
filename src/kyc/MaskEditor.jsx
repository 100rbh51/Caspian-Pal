// Full screen: drag over anything on the ID photo that should be blacked out before it uploads.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../backStack';

const style = ({ x, y, w, h }) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });

export default function MaskEditor({ blob, auto = [], initial = [], onCancel, onDone }) {
  const imageRef = useRef(null);
  const [boxes, setBoxes] = useState(initial);
  const [draft, setDraft] = useState(null);
  const startRef = useRef(null);
  useBackLayer(true, onCancel);
  useEffect(() => {
    const next = URL.createObjectURL(blob);
    if (imageRef.current) imageRef.current.src = next;
    return () => URL.revokeObjectURL(next);
  }, [blob]);

  const point = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const within = (value) => Math.min(1, Math.max(0, value));
    return { x: within((event.clientX - rect.left) / rect.width), y: within((event.clientY - rect.top) / rect.height) };
  };
  const boxTo = (to) => {
    const from = startRef.current;
    return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
  };
  const finish = (event) => {
    if (!startRef.current) return;
    const box = boxTo(point(event));
    startRef.current = null;
    setDraft(null);
    if (box.w > 0.02 && box.h > 0.01) setBoxes((current) => [...current, box]);
  };

  // Fixed colours: the light theme would turn black boxes white.
  const quiet = { background: '#26272B', color: '#FFFFFF' };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Cover the ID number" data-mask-editor="" className="fixed inset-0 z-[120] flex flex-col" style={{ background: '#000000', color: '#FFFFFF' }}>
      <p className="shrink-0 px-4 pb-2 pt-4 text-center text-sm font-semibold" style={{ color: '#FFFFFF' }}>Drag across the number to black it out. Leave the last 4 showing.</p>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <div
          data-mask-surface=""
          className="relative max-h-full max-w-full touch-none select-none"
          onPointerDown={(event) => { event.currentTarget.setPointerCapture?.(event.pointerId); startRef.current = point(event); }}
          onPointerMove={(event) => { if (startRef.current) setDraft(boxTo(point(event))); }}
          onPointerUp={finish}
          onPointerCancel={finish}
        >
          <img ref={imageRef} alt="Your ID" draggable={false} className="block max-h-[68vh] max-w-full" />
          {[...auto, ...boxes, ...(draft ? [draft] : [])].map((box, index) => <span key={index} aria-hidden data-mask-box="" className="pointer-events-none absolute" style={{ ...style(box), background: '#000000', boxShadow: '0 0 0 1px #FFFFFF' }} />)}
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-3 gap-2 px-4 pb-4">
        <button type="button" onClick={onCancel} className="h-12 rounded-xl text-sm font-semibold" style={quiet}>Cancel</button>
        <button type="button" data-mask-undo="" disabled={!boxes.length} onClick={() => setBoxes((current) => current.slice(0, -1))} className="h-12 rounded-xl text-sm font-semibold disabled:opacity-40" style={quiet}>Undo</button>
        <button type="button" data-mask-done="" onClick={() => onDone(boxes)} className="h-12 rounded-xl text-sm font-bold" style={{ background: '#2563EB', color: '#FFFFFF' }}>Done</button>
      </div>
    </div>,
    document.querySelector('[data-device-frame]') || document.body
  );
}
