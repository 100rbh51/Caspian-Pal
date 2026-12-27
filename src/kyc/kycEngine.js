// The automatic ID checks, on the phone. Nothing here sends a photo anywhere: faces are found by
// the phone's own face detector where it has one, otherwise by a small face model, and the ID's
// text is read by a text reader. Both are loaded from the app's own files (kyc/), only when a
// member starts an ID check. The rules themselves are in kycChecks.js.
import { idPhotoVerdict, looksLikeScreen, pixelStats, selfieVerdict } from './kycChecks';
import { numberBoxes, unturn } from './redactBoxes';

const READ_TIMEOUT_MS = 45_000;
const FACE_TIMEOUT_MS = 20_000;
// The test bytes for WebAssembly SIMD (the faster text reader build).
const SIMD_TEST = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** Whether this browser can show the in-app front camera (LiveSelfieCamera). */
export const liveCameraAvailable = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

const assetUrl = (name) => new URL(`${import.meta.env.BASE_URL}kyc/${name}`, document.baseURI).href;

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
  promise.then((value) => { window.clearTimeout(timer); resolve(value); }, (error) => { window.clearTimeout(timer); reject(error); });
});

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* fall back to an image element */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasOf(source, maxSide, { rotate = 0, gray = false } = {}) {
  const width = source.width || source.naturalWidth;
  const height = source.height || source.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  const turned = rotate % 180 !== 0;
  canvas.width = turned ? h : w;
  canvas.height = turned ? w : h;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((rotate * Math.PI) / 180);
  context.drawImage(source, -w / 2, -h / 2, w, h);
  if (gray) {
    // Grey with the contrast stretched: the text reader does best with dark text on light.
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    let low = 255;
    let high = 0;
    for (let index = 0; index < data.length; index += 4) {
      const value = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
      data[index] = value;
      if (value < low) low = value;
      if (value > high) high = value;
    }
    const range = Math.max(high - low, 1);
    for (let index = 0; index < data.length; index += 4) {
      const value = ((data[index] - low) * 255) / range;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.putImageData(image, 0, 0);
  }
  return canvas;
}

function statsOf(source) {
  const small = canvasOf(source, 160);
  const data = small.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, small.width, small.height).data;
  return pixelStats(data, small.width, small.height);
}

// ---------- Faces ----------
let mediapipeDetector = null;

async function mediapipeFaces(canvas) {
  if (!mediapipeDetector) {
    mediapipeDetector = (async () => {
      const { FaceDetector } = await import('@mediapipe/tasks-vision');
      return FaceDetector.createFromOptions(
        { wasmLoaderPath: assetUrl('vision_wasm_internal.js'), wasmBinaryPath: assetUrl('vision_wasm_internal.wasm') },
        { baseOptions: { modelAssetPath: assetUrl('blaze_face_short_range.tflite'), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: 0.5 }
      );
    })();
    mediapipeDetector.catch(() => { mediapipeDetector = null; });
  }
  const detector = await mediapipeDetector;
  const result = detector.detect(canvas);
  return (result?.detections || []).map((detection) => ({
    width: detection.boundingBox?.width || 0,
    height: detection.boundingBox?.height || 0,
    score: detection.categories?.[0]?.score ?? 0
  }));
}

/** Faces in a canvas: [{ width, height, score }], or null when no detector can run here. */
export async function detectFaces(canvas) {
  // The phone's own detector first, where the browser offers one.
  if (typeof window !== 'undefined' && typeof window.FaceDetector === 'function') {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 5 });
      const faces = await withTimeout(detector.detect(canvas), FACE_TIMEOUT_MS);
      return faces.map((face) => ({ width: face.boundingBox.width, height: face.boundingBox.height, score: 1 }));
    } catch { /* try the face model */ }
  }
  try {
    return await withTimeout(mediapipeFaces(canvas), FACE_TIMEOUT_MS);
  } catch (error) {
    console.warn('Face check unavailable:', error?.message || error);
    return null;
  }
}

/** The selfie check: { ok, code, message, checks }. */
export async function checkSelfie(blob) {
  const source = await decode(blob);
  const canvas = canvasOf(source, 640);
  const stats = statsOf(source);
  const faces = await detectFaces(canvas);
  return selfieVerdict({ stats, faces, imageWidth: canvas.width, imageHeight: canvas.height });
}

// ---------- Text ----------
let reader = null;

async function textReader() {
  if (!reader) {
    reader = (async () => {
      const { createWorker } = await import('tesseract.js');
      const simd = typeof WebAssembly === 'object' && WebAssembly.validate(SIMD_TEST);
      return createWorker('eng', 1, {
        workerPath: assetUrl('worker.min.js'),
        corePath: assetUrl(simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: assetUrl('').replace(/\/$/, ''),
        // The app ships the language file unpacked (eng.traineddata; see vite.config.js).
        gzip: false,
        // The language file is part of the app, so there is nothing to keep a copy of.
        cacheMethod: 'none'
      });
    })();
    reader.catch(() => { reader = null; });
  }
  return reader;
}

async function readText(canvas) {
  const worker = await textReader();
  const { data } = await worker.recognize(canvas);
  return { text: data?.text || '', confidence: Number(data?.confidence) || 0 };
}

/**
 * The ID photo check: { ok, code, message, checks }. form: { type, number, name }; profileName is
 * the name on the member's profile. allowScreen: a document from the DigiLocker app.
 */
export async function checkIdPhoto(blob, { type, number, name, profileName = '', allowScreen = false }) {
  const source = await decode(blob);
  const stats = statsOf(source);
  const verdict = (text, confidence) => idPhotoVerdict({ stats, text, confidence, type, number, name, profileName, allowScreen });
  const first = verdict('', 0);
  if (first.code === 'screen') return first;
  const width = source.width || source.naturalWidth;
  const height = source.height || source.naturalHeight;
  // A card photographed sideways: try it turned, both ways, when the first read finds no ID.
  const turns = height > width * 1.15 ? [0, 90, 270] : [0];
  let best = null;
  try {
    for (const rotate of turns) {
      const { text, confidence } = await withTimeout(readText(canvasOf(source, 1600, { rotate, gray: true })), READ_TIMEOUT_MS);
      const result = verdict(text, confidence);
      if (result.ok) return result;
      // Keep the most useful refusal: one that got past reading the document.
      if (!best || (['unreadable', 'not_id'].includes(best.code) && !['unreadable', 'not_id'].includes(result.code))) best = result;
      if (!['unreadable', 'not_id'].includes(result.code)) break;
    }
  } catch (error) {
    console.warn('ID text check unavailable:', error?.message || error);
    return verdict(null, 0);
  }
  return best;
}

/** The back of a card: only checked for being a camera photo rather than a screenshot. */
export async function checkBackPhoto(blob) {
  const source = await decode(blob);
  return looksLikeScreen(statsOf(source))
    ? { ok: false, code: 'screen', message: 'This looks like a screenshot, not a photo of the card. Take a photo of the ID itself.', checks: {} }
    : { ok: true, message: 'Photo added', checks: {} };
}

// ---------- Covering the number ----------
/** { boxes, found }: where the number is on a card photo. Nothing found means the member covers it. */
export async function findNumberBoxes(blob, { type, number }) {
  try {
    const source = await decode(blob);
    const worker = await textReader();
    let extra = [];
    for (const rotate of [0, 90, 270, 180]) {
      const canvas = canvasOf(source, 1600, { rotate, gray: true });
      const { data } = await withTimeout(worker.recognize(canvas, {}, { blocks: true }), READ_TIMEOUT_MS);
      const lines = (data?.blocks || []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines.map((line) => line.words)));
      const result = numberBoxes(lines, { type, number, width: canvas.width, height: canvas.height });
      const boxes = result.boxes.map((box) => unturn(box, rotate));
      if (result.found) return { boxes: [...extra, ...boxes], found: true };
      extra = [...extra, ...boxes];
    }
    return { boxes: extra, found: false };
  } catch (error) {
    console.warn('Number covering unavailable:', error?.message || error);
    return { boxes: [], found: false };
  }
}

/** The photo with the boxes painted solid black: the copy that is uploaded. */
export async function coverBoxes(blob, boxes) {
  if (!boxes.length) return blob;
  const canvas = canvasOf(await decode(blob), 1800);
  const context = canvas.getContext('2d');
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#000';
  boxes.forEach(({ x, y, w, h }) => context.fillRect(Math.floor(x * canvas.width), Math.floor(y * canvas.height), Math.ceil(w * canvas.width), Math.ceil(h * canvas.height)));
  return new Promise((resolve, reject) => {
    canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('This photo could not be prepared. Take it again.'))), 'image/jpeg', 0.88);
  });
}

/** Frees the text reader (it holds a few megabytes) once the ID check is closed. */
export async function releaseKycEngines() {
  const pending = reader;
  reader = null;
  if (pending) {
    try { await (await pending).terminate(); } catch { /* already gone */ }
  }
}
