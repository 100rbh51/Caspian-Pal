// India as a field of lit points with weekend routes arcing over it. Plain WebGL (no library):
// a few thousand points and a handful of lines, so it stays at 60 frames a second on a phone.
// Drag to turn it; it drifts on its own and tips as the page scrolls. Without WebGL the photo
// behind it is what shows.
import React, { useEffect, useRef, useState } from 'react';

// A coarse outline (longitude, latitude), used only to place points: no border is drawn.
const OUTLINE = [
  [68.2, 23.7], [68.8, 24.3], [71.0, 24.7], [70.1, 27.9], [72.9, 29.0], [74.6, 31.1], [74.6, 32.8], [73.4, 34.3], [72.6, 36.2], [74.6, 37.0], [77.8, 35.5], [80.3, 35.6], [78.9, 34.3], [79.5, 32.6], [78.7, 31.3], [81.0, 30.2], [80.1, 28.8], [83.3, 27.4], [88.1, 26.4], [88.0, 27.9], [88.9, 27.3], [89.8, 26.7], [92.0, 26.9], [92.1, 27.8], [96.0, 29.4], [97.4, 28.2], [95.4, 26.6], [94.6, 24.7], [93.3, 24.0], [92.9, 22.0], [92.0, 23.6], [91.3, 23.1], [91.2, 24.1], [92.4, 24.9], [90.0, 25.3], [89.8, 25.7], [88.6, 25.8], [88.1, 24.5], [89.0, 22.1], [87.0, 21.5], [86.4, 20.0], [82.3, 16.7], [80.3, 15.7], [79.9, 10.3], [78.2, 8.9], [77.5, 8.1], [76.5, 9.0], [74.8, 12.9], [73.4, 16.0], [72.8, 19.2], [72.6, 21.4], [70.9, 20.7], [68.9, 22.2], [70.3, 23.0]
];

const inside = (lon, lat) => {
  let hit = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i, i += 1) {
    const [xi, yi] = OUTLINE[i];
    const [xj, yj] = OUTLINE[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
const noise = (lon, lat) => 0.5 + 0.25 * Math.sin(lon * 2.9 + lat * 1.7) + 0.25 * Math.sin(lat * 4.3 - lon * 1.9);
// A stylised relief: the Himalaya along the north, the Western Ghats down the west coast.
const heightAt = (lon, lat) => {
  const ridge = 34.5 - Math.max(0, lon - 74) * 0.5;
  const himalaya = Math.exp(-(((lat - Math.max(ridge, 27.6)) / 2.1) ** 2)) * (0.55 + 0.45 * noise(lon * 1.7, lat * 1.7));
  const ghatLon = 73.4 + Math.max(0, 20 - lat) * 0.33;
  const ghats = lat < 21 && lat > 8 ? Math.exp(-(((lon - ghatLon) / 0.75) ** 2)) * 0.28 : 0;
  return himalaya * 0.34 + ghats * 0.34 + noise(lon, lat) * 0.028;
};
const place = (lon, lat, lift = 0) => [(lon - 82) * 0.062, heightAt(lon, lat) + lift, -(lat - 22.5) * 0.068];

// name, longitude, latitude, label offset in pixels
const STOPS = [
  ['Delhi NCR', 77.21, 28.61, -46, 4], ['Kasol', 77.31, 32.01, 30, -20], ['Manali', 77.19, 32.24, -36, -30], ['Rishikesh', 78.27, 30.09, 46, -2],
  ['Jaipur', 75.79, 26.91, -38, 14], ['Prayagraj', 81.85, 25.44, 44, 8], ['Goa', 74.12, 15.3, -30, 0], ['Bengaluru', 77.59, 12.97, 48, 4]
];
const LINKS = [['Delhi NCR', 'Kasol'], ['Delhi NCR', 'Manali'], ['Delhi NCR', 'Rishikesh'], ['Delhi NCR', 'Jaipur'], ['Delhi NCR', 'Prayagraj'], ['Delhi NCR', 'Goa'], ['Goa', 'Bengaluru'], ['Prayagraj', 'Bengaluru']];

const VERTEX = `
attribute vec3 position; attribute float kind; attribute float along;
uniform mediump float isPoint;
uniform float yaw; uniform float pitch; uniform float aspect; uniform float zoom; uniform float ratio;
varying float vKind; varying float vAlong; varying float vHeight;
void main() {
  float cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
  vec3 a = vec3(position.x * cy + position.z * sy, position.y, -position.x * sy + position.z * cy);
  vec3 b = vec3(a.x, a.y * cp - a.z * sp, a.y * sp + a.z * cp);
  float depth = 4.0 - b.z;
  gl_Position = vec4(b.x * zoom / aspect, b.y * zoom, 0.0, depth);
  float size = isPoint < 0.5 ? 3.6 : kind > 1.5 ? 13.0 : 3.1 + position.y * 5.0;
  gl_PointSize = size * ratio * 3.6 / depth;
  vKind = kind; vAlong = along; vHeight = position.y;
}`;
const FRAGMENT = `
precision mediump float;
uniform float time; uniform mediump float isPoint;
varying float vKind; varying float vAlong; varying float vHeight;
void main() {
  if (isPoint > 0.5) {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    if (vKind > 1.5) {
      vec3 amber = vec3(0.96, 0.62, 0.04);
      gl_FragColor = vec4(d < 0.2 ? vec3(1.0, 0.92, 0.7) : amber, d < 0.24 ? 1.0 : (0.5 - d) * 2.0);
    } else {
      vec3 low = vec3(0.15, 0.30, 0.62), mid = vec3(0.23, 0.51, 0.96), top = vec3(0.93, 0.96, 1.0);
      vec3 colour = vHeight < 0.12 ? mix(low, mid, vHeight / 0.12) : mix(mid, top, clamp((vHeight - 0.12) / 0.2, 0.0, 1.0));
      gl_FragColor = vec4(colour, 0.9 * smoothstep(0.5, 0.25, d));
    }
  } else {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    float head = fract(time * 0.22 + vKind);
    float trail = fract(head - vAlong);
    float glow = trail < 0.35 ? 1.0 - trail / 0.35 : 0.0;
    gl_FragColor = vec4(mix(vec3(0.23, 0.51, 0.96), vec3(1.0, 0.68, 0.12), glow), 0.5 + 0.5 * glow);
  }
}`;

function geometry() {
  const points = [];
  for (let lat = 8; lat <= 37; lat += 0.36) {
    for (let lon = 68; lon <= 97.5; lon += 0.38) {
      const jitter = (noise(lon * 7, lat * 7) - 0.5) * 0.12;
      if (inside(lon + jitter, lat)) points.push(...place(lon + jitter, lat), 0, 0);
    }
  }
  const terrain = points.length / 5;
  STOPS.forEach(([, lon, lat]) => points.push(...place(lon, lat, 0.035), 2, 0));
  const lines = [];
  const arcs = LINKS.map(([from, to], index) => {
    const a = STOPS.find(([name]) => name === from);
    const b = STOPS.find(([name]) => name === to);
    const start = place(a[1], a[2], 0.035);
    const end = place(b[1], b[2], 0.035);
    const rise = 0.14 + Math.hypot(end[0] - start[0], end[2] - start[2]) * 0.42;
    const first = lines.length / 5;
    for (let step = 0; step <= 150; step += 1) {
      const t = step / 150;
      lines.push(start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t + Math.sin(Math.PI * t) * rise, start[2] + (end[2] - start[2]) * t, (index * 0.37) % 1, t);
    }
    return [first, 151];
  });
  return { points: new Float32Array(points), lines: new Float32Array(lines), arcs, terrain };
}

function compile(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export default function IndiaTerrain({ className = '' }) {
  const canvasRef = useRef(null);
  const labelsRef = useRef([]);
  const [failed, setFailed] = useState(false);
  // Building the map takes a while, so it waits until the page is loaded and the browser is free.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let timer = 0;
    let idle = 0;
    const start = () => {
      timer = window.setTimeout(() => {
        if (window.requestIdleCallback) idle = window.requestIdleCallback(() => setReady(true), { timeout: 2000 });
        else setReady(true);
      }, 600);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      window.removeEventListener('load', start);
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, []);

  useEffect(() => {
    if (!ready) return undefined;
    const canvas = canvasRef.current;
    const options = { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power' };
    // Without a graphics chip every frame is drawn by the processor, so the map stays still there.
    const fast = canvas?.getContext('webgl', { ...options, failIfMajorPerformanceCaveat: true });
    const gl = fast || canvas?.getContext('webgl', options);
    const program = gl && compile(gl);
    if (!program) {
      setFailed(true);
      return undefined;
    }
    const data = geometry();
    const buffer = (values) => {
      const id = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, id);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      return id;
    };
    const pointBuffer = buffer(data.points);
    const lineBuffer = buffer(data.lines);
    gl.useProgram(program);
    const at = Object.fromEntries(['position', 'kind', 'along'].map((name) => [name, gl.getAttribLocation(program, name)]));
    const uniform = Object.fromEntries(['yaw', 'pitch', 'aspect', 'zoom', 'ratio', 'time', 'isPoint'].map((name) => [name, gl.getUniformLocation(program, name)]));
    Object.values(at).forEach((index) => gl.enableVertexAttribArray(index));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    const bind = (id) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, id);
      gl.vertexAttribPointer(at.position, 3, gl.FLOAT, false, 20, 0);
      gl.vertexAttribPointer(at.kind, 1, gl.FLOAT, false, 20, 12);
      gl.vertexAttribPointer(at.along, 1, gl.FLOAT, false, 20, 16);
    };

    const still = !fast || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // One frame first; the turning starts once the page has settled.
    let settled = false;
    const view = { width: 1, height: 1, drag: 0, velocity: 0, scroll: 0, lastX: null };
    let frame = 0;
    let visible = true;
    const draw = (now) => {
      const time = still ? 1.4 : now / 1000;
      view.drag += view.velocity;
      view.velocity *= 0.92;
      const yaw = -0.08 + view.drag + (still ? 0 : Math.sin(time * 0.16) * 0.2);
      const pitch = 0.86 + view.scroll * 0.3;
      const aspect = view.width / view.height;
      // Fit the country's width on a narrow screen.
      const zoom = Math.min(4.3, 3.8 * aspect);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uniform.yaw, yaw);
      gl.uniform1f(uniform.pitch, pitch);
      gl.uniform1f(uniform.aspect, aspect);
      gl.uniform1f(uniform.zoom, zoom);
      gl.uniform1f(uniform.ratio, canvas.width / view.width);
      gl.uniform1f(uniform.time, time);
      gl.uniform1f(uniform.isPoint, 0);
      bind(lineBuffer);
      data.arcs.forEach(([first, count]) => gl.drawArrays(gl.POINTS, first, count));
      gl.uniform1f(uniform.isPoint, 1);
      bind(pointBuffer);
      gl.drawArrays(gl.POINTS, 0, data.points.length / 5);
      // The city names follow their points: the same turn and perspective as the shader.
      STOPS.forEach(([, lon, lat, dx, dy], index) => {
        const label = labelsRef.current[index];
        if (!label) return;
        const [x, y, z] = place(lon, lat, 0.035);
        const ax = x * Math.cos(yaw) + z * Math.sin(yaw);
        const az = -x * Math.sin(yaw) + z * Math.cos(yaw);
        const by = y * Math.cos(pitch) - az * Math.sin(pitch);
        const depth = 4 - (y * Math.sin(pitch) + az * Math.cos(pitch));
        const px = ((ax * zoom) / aspect / depth * 0.5 + 0.5) * view.width + dx;
        const py = (0.5 - (by * zoom) / depth * 0.5) * view.height + dy;
        label.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
        label.style.opacity = '1';
      });
    };
    const loop = (now) => {
      draw(now);
      frame = settled && visible && !still && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(loop); };
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      view.width = Math.max(1, rect.width);
      view.height = Math.max(1, rect.height);
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(view.width * ratio);
      canvas.height = Math.round(view.height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      wake();
    };
    const onScroll = () => { view.scroll = Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight))); wake(); };
    const down = (event) => { view.lastX = event.clientX; canvas.setPointerCapture?.(event.pointerId); };
    const move = (event) => {
      if (view.lastX === null) return;
      view.velocity = (event.clientX - view.lastX) * 0.0016;
      view.lastX = event.clientX;
      wake();
    };
    const up = () => { view.lastX = null; };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); });
    observer.observe(canvas);
    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    resize();
    const settle = window.setTimeout(() => { settled = true; wake(); }, 2500);
    const lost = (event) => { event.preventDefault(); cancelAnimationFrame(frame); setFailed(true); };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', wake);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      observer.disconnect();
      sizes.disconnect();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [ready]);

  if (failed) return null;
  return (
    <div className={`relative select-none overflow-hidden ${className}`} data-site-terrain="">
      <canvas ref={canvasRef} role="img" aria-label="A 3D map of India with routes joining Delhi NCR, Kasol, Manali, Rishikesh, Jaipur, Prayagraj, Goa and Bengaluru" className="absolute inset-0 h-full w-full cursor-grab touch-pan-y active:cursor-grabbing" />
      {STOPS.map(([name], index) => (
        <span key={name} aria-hidden ref={(node) => { labelsRef.current[index] = node; }} className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-full border border-white/10 bg-[#060911]/75 px-2 py-0.5 text-[11px] font-semibold text-white opacity-0">{name}</span>
      ))}
    </div>
  );
}
