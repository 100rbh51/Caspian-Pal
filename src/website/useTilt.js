// Anything marked data-tilt leans toward the pointer or finger, with a light sheen that follows it.
// The number is the largest angle in degrees.
import { useEffect } from 'react';

export default function useTilt() {
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let card = null;
    const rest = () => {
      if (!card) return;
      for (const name of ['--rx', '--ry', '--gx', '--gy']) card.style.removeProperty(name);
      delete card.dataset.tilting;
      card = null;
    };
    const move = (event) => {
      const next = event.target.closest?.('[data-tilt]') || null;
      if (next !== card) rest();
      if (!next) return;
      card = next;
      const box = card.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      const most = Number(card.dataset.tilt) || 4;
      card.style.setProperty('--rx', `${((0.5 - y) * most * 2).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${((x - 0.5) * most * 2).toFixed(2)}deg`);
      card.style.setProperty('--gx', `${Math.round(x * 100)}%`);
      card.style.setProperty('--gy', `${Math.round(y * 100)}%`);
      card.dataset.tilting = '';
    };
    const events = [['pointermove', move], ['pointerdown', move], ['pointercancel', rest], ['pointerup', (event) => { if (event.pointerType === 'touch') rest(); }]];
    for (const [type, handler] of events) document.addEventListener(type, handler, { passive: true });
    document.documentElement.addEventListener('pointerleave', rest);
    return () => {
      rest();
      for (const [type, handler] of events) document.removeEventListener(type, handler);
      document.documentElement.removeEventListener('pointerleave', rest);
    };
  }, []);
}
