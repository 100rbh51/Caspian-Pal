// The rules behind the automatic ID checks, kept free of the browser so they can be tested on
// their own. kycEngine.js does the reading (faces, text, pixels) and hands the results here.
//
// What passes:
//   selfie   one clear face (large enough to be the person holding the phone), in a camera photo
//            rather than a screenshot or a blank frame.
//   ID card  a camera photo whose text reads as the chosen kind of government ID, with the number
//            and the name the member typed (small reading mistakes allowed).
// The server decides what a pass means (see 20261231220000_auto_smart_kyc.sql).
import { cleanIdNumber, idTypeLabel } from '../idVerification';

export const KYC_ENGINE = 'caspian-kyc-1';

/** Lower case, letters, digits and '<' (passport lines) only, single spaces. */
export const normalizeText = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9<]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Edit distance, giving up early once it is past `max`. */
export function editDistance(a, b, max = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      current.push(value);
      if (value < best) best = value;
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

// Words printed on each kind of ID (in English, which every one of them carries).
export const ID_KEYWORDS = {
  aadhaar: ['government of india', 'unique identification authority of india', 'unique identification', 'aadhaar', 'aadhar', 'uidai'],
  pan: ['income tax department', 'permanent account number', 'income tax', 'account number card'],
  passport: ['republic of india', 'passport', 'p<ind', 'place of issue', 'nationality'],
  driving_licence: ['driving licence', 'driving license', 'union of india', 'transport department', 'licence no', 'license no', 'dl no', 'motor vehicles'],
  voter_id: ['election commission of india', 'election commission', 'electors photo identity card', 'elector', 'epic no']
};
// Phrases that more than one kind of ID carries do not say which kind it is.
const SHARED_PHRASES = new Set(['government of india', 'union of india', 'republic of india', 'nationality']);

/** Whether a phrase appears in normalized text, allowing about one wrong letter in five. */
export function phraseFound(text, phrase) {
  const words = text.split(' ');
  const parts = phrase.split(' ');
  const allowed = Math.floor(phrase.length / 5);
  for (let start = 0; start + parts.length <= words.length; start += 1) {
    const window = words.slice(start, start + parts.length).join(' ');
    if (editDistance(window, phrase, allowed) <= allowed) return true;
  }
  // Words run together by the reader ("incometaxdepartment").
  const joined = phrase.replace(/ /g, '');
  return joined.length >= 6 && text.replace(/ /g, '').includes(joined);
}

/** { matched, found, likelyType }: the chosen kind's phrases found, and which kind the text looks like. */
export function documentMatch(type, rawText) {
  const text = normalizeText(rawText);
  const scores = {};
  for (const [key, phrases] of Object.entries(ID_KEYWORDS)) {
    scores[key] = phrases.filter((phrase) => phraseFound(text, phrase));
  }
  const found = scores[type] || [];
  const specific = (key) => (scores[key] || []).filter((phrase) => !SHARED_PHRASES.has(phrase)).length;
  const likelyType = Object.keys(ID_KEYWORDS)
    .filter((key) => key !== type && specific(key) > 0)
    .sort((a, b) => specific(b) - specific(a))[0] || '';
  // A phrase that names the kind of ID counts; a shared one counts only when nothing points elsewhere.
  const matched = specific(type) > 0 || (found.length > 0 && !likelyType);
  return { matched, found, likelyType: matched ? '' : likelyType };
}

// Characters a text reader often mistakes for each other.
const AS_DIGIT = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', J: '1', T: '7', Z: '2', S: '5', B: '8', G: '6' };
const AS_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 7: 'T', 8: 'B' };
const sameChar = (wanted, seen) => wanted === seen
  || (/\d/.test(wanted) && AS_DIGIT[seen] === wanted)
  || (/[A-Z]/.test(wanted) && AS_LETTER[seen] === wanted);

/** The fewest characters that differ between `target` and any same-length run of `text`. */
export function closestRun(text, target) {
  let best = Infinity;
  for (let start = 0; start + target.length <= text.length && best > 0; start += 1) {
    let misses = 0;
    for (let index = 0; index < target.length && misses < best; index += 1) {
      if (!sameChar(target[index], text[start + index])) misses += 1;
    }
    best = Math.min(best, misses);
  }
  return best;
}

/** { matched, masked }: whether the number the member typed is printed on the ID. */
export function idNumberMatch(type, number, rawText) {
  const target = cleanIdNumber(number);
  const compact = String(rawText || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!target || !compact) return { matched: false, masked: false };
  // One character may be misread on long numbers; short ones must be exact.
  const allowed = target.length >= 8 ? 1 : 0;
  if (closestRun(compact, target) <= allowed) return { matched: true, masked: false };
  // A masked Aadhaar shows only the last 4 digits ("XXXX XXXX 1234").
  if (type === 'aadhaar') {
    const last4 = target.slice(-4);
    for (const match of compact.matchAll(/X{4,8}([0-9OILSBZG]{4})/g)) {
      if (closestRun(match[1], last4) === 0) return { matched: true, masked: true };
    }
  }
  return { matched: false, masked: false };
}

/** The words of a name: lower case letters only, two letters or more (the server uses the same rule). */
export const nameWords = (name) => [...new Set(String(name || '').toLowerCase().replace(/[^a-z]+/g, ' ').split(' ').filter((word) => word.length >= 2))];

const nameTolerance = (word) => (word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0);

/** { matched, score }: how much of the typed name is printed on the ID. */
export function nameMatch(name, rawText) {
  const wanted = nameWords(name);
  if (!wanted.length) return { matched: false, score: 0 };
  const seen = normalizeText(rawText).split(' ').filter((word) => /[a-z]/.test(word));
  const hits = wanted.map((word) => seen.some((candidate) => editDistance(word, candidate, nameTolerance(word)) <= nameTolerance(word)));
  const score = hits.filter(Boolean).length / wanted.length;
  // Most of the name, including the first or the last word (initials and middle names vary).
  const matched = score >= 0.6 && (hits[0] || hits[hits.length - 1]);
  return { matched, score: Math.round(score * 100) / 100 };
}

/** Whether the name on the ID shares a word with the profile name (the server checks the same). */
export const profileNameMatch = (profileName, idName) => {
  const profile = new Set(nameWords(profileName));
  return nameWords(idName).some((word) => profile.has(word));
};

/**
 * Pixel statistics of a small copy of a photo (RGBA data). Camera photos have sensor noise, so
 * almost every pixel differs a little; screenshots, graphics and blank frames repeat exact colours.
 */
export function pixelStats(data, width, height) {
  const total = width * height;
  if (!total) return { total: 0, topShare: 1, distinctRatio: 0, meanLight: 0 };
  const counts = new Map();
  let light = 0;
  for (let index = 0; index < total * 4; index += 4) {
    const key = (data[index] << 16) | (data[index + 1] << 8) | data[index + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
    light += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
  }
  let top = 0;
  for (const count of counts.values()) if (count > top) top = count;
  return { total, topShare: top / total, distinctRatio: counts.size / total, meanLight: light / total };
}

/** A screenshot, a graphic or a blank frame rather than a camera photo. */
export const looksLikeScreen = (stats) => stats.distinctRatio < 0.035 || (stats.topShare > 0.3 && stats.distinctRatio < 0.15);

/**
 * The selfie verdict. faces: [{ width, height, score }] in pixels of an image of imageWidth x
 * imageHeight; null when no face detector could run on this phone.
 */
export function selfieVerdict({ stats, faces, imageWidth, imageHeight }) {
  const screen = looksLikeScreen(stats);
  const area = imageWidth * imageHeight || 1;
  const clear = (faces || [])
    .filter((face) => (face.score ?? 1) >= 0.55 && (face.width * face.height) / area >= 0.03)
    .sort((a, b) => b.width * b.height - a.width * a.height);
  // A second face counts when it is at least half the size of the first; the small photo on an ID
  // held up next to the face does not.
  const people = clear.filter((face) => face.width * face.height >= 0.5 * clear[0].width * clear[0].height).length;
  const checks = {
    face_verified: false,
    face_count: faces ? clear.length : 0,
    screenshot_suspect: screen,
    face_check_unavailable: faces === null
  };
  if (stats.meanLight < 22) return { ok: false, code: 'dark', message: 'This selfie is too dark. Face a light and try again.', checks };
  if (screen) return { ok: false, code: 'screen', message: 'This looks like a screenshot, not a camera photo. Take a live selfie.', checks };
  if (faces === null) return { ok: true, unavailable: true, message: 'We could not check the face on this phone, so a person will look at it.', checks };
  if (!clear.length) return { ok: false, code: 'no_face', message: 'We could not see a face. Hold the phone at eye level in good light.', checks };
  if (people > 1) return { ok: false, code: 'many_faces', message: 'Only you should be in the selfie.', checks };
  return { ok: true, message: 'Face found', checks: { ...checks, face_verified: true } };
}

// Problems a person can still look at when the reader keeps getting them wrong.
export const FALLBACK_CODES = new Set(['unreadable', 'not_id', 'wrong_type', 'number', 'name']);

/**
 * The ID photo verdict. text and confidence come from the text reader (null when it could not
 * run); screenshots are fine only for a document from the DigiLocker app.
 */
export function idPhotoVerdict({ stats, text, confidence, type, number, name, profileName = '', allowScreen = false }) {
  const label = idTypeLabel(type);
  const base = { ocr_doc_matched: false, id_number_matched: false, name_matched: false, profile_name_matched: profileNameMatch(profileName, name) };
  if (!allowScreen && looksLikeScreen(stats)) {
    return { ok: false, code: 'screen', message: 'This looks like a screenshot, not a photo of the card. Take a photo of the ID itself.', checks: { ...base, screenshot_suspect: true } };
  }
  if (text === null) return { ok: true, unavailable: true, message: 'We could not read the ID on this phone, so a person will look at it.', checks: base };
  const readable = normalizeText(text);
  const checks = { ...base, ocr_confidence: Math.round(Number(confidence) || 0) };
  if (readable.replace(/ /g, '').length < 20 || (Number(confidence) || 0) < 30) {
    return { ok: false, code: 'unreadable', message: 'We could not read this ID. Lay it flat in good light, fill the frame and try again.', checks };
  }
  const doc = documentMatch(type, text);
  if (!doc.matched) {
    return doc.likelyType
      ? { ok: false, code: 'wrong_type', message: `This looks like a ${idTypeLabel(doc.likelyType)}. Choose ${idTypeLabel(doc.likelyType)} as the type of ID, or use your ${label}.`, checks }
      : { ok: false, code: 'not_id', message: `This does not look like a ${label}. Take a photo of the card itself.`, checks };
  }
  const numberResult = idNumberMatch(type, number, text);
  const nameResult = nameMatch(name, text);
  const full = { ...checks, ocr_doc_matched: true, id_number_matched: numberResult.matched, name_matched: nameResult.matched, name_score: nameResult.score };
  if (!numberResult.matched) return { ok: false, code: 'number', message: `The number on this ${label} does not match the one you entered.`, checks: full };
  if (!nameResult.matched) return { ok: false, code: 'name', message: `The name on this ${label} does not match “${String(name).trim()}”. Enter it exactly as printed.`, checks: full };
  return { ok: true, message: `${label} read`, checks: full };
}

/** The results sent with the request: every photo's checks, merged. */
export function combineChecks(parts, { manualFallback = false } = {}) {
  const merged = { engine: KYC_ENGINE };
  for (const part of parts) Object.assign(merged, part || {});
  merged.manual_fallback = Boolean(manualFallback);
  return merged;
}
