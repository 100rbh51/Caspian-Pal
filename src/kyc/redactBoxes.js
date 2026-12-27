// Where the ID number is printed, from the words the text reader found. Boxes are fractions of the
// photo ({ x, y, w, h }), covering every character of the number except the last 4.

// Characters the text reader mixes up are compared as one.
const LOOKALIKES = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', G: '6', B: '8' };
const clean = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9<]/g, '');
const fold = (text) => text.replace(/[OQDILZSGB]/g, (char) => LOOKALIKES[char]);

const KEEP = 4;

/** lines: [[{ text, bbox: { x0, y0, x1, y1 } }]] in pixels of a width × height image. */
export function numberBoxes(lines, { type, number, width, height }) {
  const target = fold(clean(number));
  const boxes = [];
  let found = false;
  const boxOf = (x0, y0, x1, y1) => {
    const pad = (y1 - y0) * 0.18;
    const left = Math.max(0, x0 - pad);
    const top = Math.max(0, y0 - pad);
    boxes.push({ x: left / width, y: top / height, w: (Math.min(width, x1 + pad) - left) / width, h: (Math.min(height, y1 + pad) - top) / height });
  };
  for (const words of lines) {
    // The line as one run of characters, remembering which word each came from.
    const chars = [];
    words.forEach((word) => {
      const text = clean(word.text);
      [...text].forEach((char, at) => chars.push({ char, word, at, of: text.length }));
    });
    const run = chars.map((item) => item.char).join('');
    // A passport's two machine-readable lines carry the number again.
    if (type === 'passport' && /<<|<.*<.*</.test(run)) {
      words.forEach(({ bbox }) => boxOf(bbox.x0, bbox.y0, bbox.x1, bbox.y1));
    }
    if (target.length <= KEEP) continue;
    const folded = fold(run);
    const allowed = target.length >= 10 ? 2 : 1;
    for (let start = 0; start + target.length <= folded.length; start += 1) {
      let misses = 0;
      for (let index = 0; index < target.length && misses <= allowed; index += 1) if (folded[start + index] !== target[index]) misses += 1;
      // Any 12 digits on an Aadhaar card are covered, even if they read differently from what was typed.
      const aadhaarRun = type === 'aadhaar' && /^\d{12}$/.test(run.slice(start, start + 12));
      if (misses > allowed && !aadhaarRun) continue;
      found = true;
      const hidden = chars.slice(start, start + target.length - KEEP);
      for (const word of new Set(hidden.map((item) => item.word))) {
        const own = hidden.filter((item) => item.word === word);
        const { x0, x1, y0, y1 } = word.bbox;
        const step = (x1 - x0) / own[0].of;
        boxOf(x0 + step * own[0].at, y0, x0 + step * (own[own.length - 1].at + 1), y1);
      }
      start += target.length - 1;
    }
  }
  return { boxes, found };
}

// A box found on a turned copy of the photo, put back on the photo as it is.
export function unturn({ x, y, w, h }, rotate) {
  if (rotate === 90) return { x: y, y: 1 - x - w, w: h, h: w };
  if (rotate === 180) return { x: 1 - x - w, y: 1 - y - h, w, h };
  if (rotate === 270) return { x: 1 - y - h, y: x, w: h, h: w };
  return { x, y, w, h };
}
