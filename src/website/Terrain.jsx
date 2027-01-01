// A quiet 3D backdrop for the light sections: a slowly rolling wireframe landscape with route pins
// orbiting above it. Drawn on a 2D canvas, so it adds no library. It only runs while on screen,
// and holds still for people who ask for less motion.
import React, { useEffect, useRef } from 'react';

const AMBER = '217, 119, 6';
const SLATE = '148, 163, 184';

// `horizon` is how far down the section the landscape starts, as a share of its height.
export default function Terrain({ horizon: start = 0.42 }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!context || !window.IntersectionObserver) return undefined;
    const section = canvas.parentElement;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const small = window.matchMedia?.('(max-width: 699px)').matches;
    // Phones get a coarser mesh at half the frame rate, for the battery.
    const columns = small ? 14 : 30;
    const rows = small ? 10 : 14;
    const gap = small ? 33 : 16;
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;
    let visible = false;
    const pointer = { x: 0, y: 0 };
    const eased = { x: 0, y: 0 };

    const draw = (time) => {
      if (!width || !height) return;
      const t = time / 1000;
      eased.x += (pointer.x - eased.x) * 0.06;
      eased.y += (pointer.y - eased.y) * 0.06;
      const scrolled = section.getBoundingClientRect().top / (window.innerHeight || 1);
      const horizon = height * start + eased.y * 18 + scrolled * 30;
      // A point in the landscape (x across, y up, z away) to a point on screen.
      const project = (x, y, z) => {
        const scale = 2.2 / (z + 2.2);
        return [width / 2 + (x + eased.x * 0.12 * z) * width * 0.62 * scale, horizon + (0.9 - y) * height * 0.5 * scale, scale];
      };
      const level = (x, z) => 0.16 * Math.sin(x * 3.1 + t * 0.35) * Math.cos(z * 1.7 - t * 0.25) + 0.08 * Math.sin((x + z) * 4.3 + scrolled * 2);

      context.clearRect(0, 0, width, height);
      context.lineWidth = 1;
      const points = [];
      for (let r = 0; r < rows; r += 1) {
        const z = (r / (rows - 1)) * 4;
        points.push(Array.from({ length: columns }, (_, c) => {
          const x = (c / (columns - 1)) * 3.2 - 1.6;
          return project(x, level(x, z), z);
        }));
      }
      const line = (list, alpha) => {
        context.beginPath();
        list.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
        context.strokeStyle = `rgba(${SLATE}, ${alpha})`;
        context.stroke();
      };
      points.forEach((row, r) => line(row, 0.42 * (1 - r / rows)));
      for (let c = 0; c < columns; c += 1) line(points.map((row) => row[c]), 0.18);

      // Route pins circling above the land, joined by a dashed route.
      const pins = [0, 1, 2, 3, 4].map((i) => {
        const angle = t * 0.12 + (i * Math.PI * 2) / 5;
        const x = Math.cos(angle) * 1.15;
        const z = 1.3 + Math.sin(angle) * 0.9;
        return { head: project(x, 0.5 + 0.08 * Math.sin(t + i), z), foot: project(x, level(x, z), z) };
      });
      context.setLineDash([5, 7]);
      context.strokeStyle = `rgba(${AMBER}, 0.28)`;
      context.beginPath();
      pins.forEach(({ head }, i) => (i ? context.lineTo(head[0], head[1]) : context.moveTo(head[0], head[1])));
      context.closePath();
      context.stroke();
      context.setLineDash([]);
      for (const { head, foot } of pins) {
        context.strokeStyle = `rgba(${AMBER}, 0.3)`;
        context.beginPath();
        context.moveTo(head[0], head[1]);
        context.lineTo(foot[0], foot[1]);
        context.stroke();
        context.fillStyle = `rgba(${AMBER}, 0.55)`;
        context.beginPath();
        context.arc(head[0], head[1], 6 * head[2] + 1.5, 0, Math.PI * 2);
        context.fill();
      }
    };

    const loop = (time) => {
      frame = window.requestAnimationFrame(loop);
      if (time - last < gap) return;
      last = time;
      draw(time);
    };
    const run = () => {
      window.cancelAnimationFrame(frame);
      frame = 0;
      if (visible && !still && !document.hidden) frame = window.requestAnimationFrame(loop);
    };
    const size = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(last);
    };
    const move = (event) => {
      const box = section.getBoundingClientRect();
      pointer.x = (event.clientX - box.left) / (box.width || 1) - 0.5;
      pointer.y = (event.clientY - box.top) / (box.height || 1) - 0.5;
    };

    const resizer = window.ResizeObserver ? new ResizeObserver(size) : null;
    resizer?.observe(canvas);
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      run();
    });
    watcher.observe(section);
    section.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('visibilitychange', run);
    size();
    return () => {
      window.cancelAnimationFrame(frame);
      resizer?.disconnect();
      watcher.disconnect();
      section.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', run);
    };
  }, [start]);

  return <canvas ref={ref} aria-hidden data-site-terrain="" className="pointer-events-none absolute inset-0 -z-10 h-full w-full" />;
}
