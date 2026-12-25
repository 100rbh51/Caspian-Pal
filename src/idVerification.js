// Government ID checks that run on the phone before anything is uploaded.
//
// The full ID number never leaves the device. The app sends only its last 4 characters and a
// SHA-256 of the cleaned number; the server mixes that with a secret of its own (HMAC) before
// storing it, so the stored value can't be turned back into the number. The same ID always gives
// the same hash, which is how one ID is kept to one account.

export const ID_TYPES = [
  { key: 'aadhaar', label: 'Aadhaar', sides: 2, placeholder: '1234 5678 9012', hint: '12 digits on the front of your Aadhaar card.' },
  { key: 'pan', label: 'PAN card', sides: 1, placeholder: 'ABCPE1234F', hint: '10 characters: 5 letters, 4 digits, 1 letter.' },
  { key: 'passport', label: 'Passport', sides: 1, placeholder: 'K1234567', hint: '1 letter and 7 digits, on the photo page.' },
  { key: 'driving_licence', label: 'Driving licence', sides: 2, placeholder: 'MH14 20110062821', hint: 'State code, RTO code, year of issue and 7 digits.' },
  { key: 'voter_id', label: 'Voter ID', sides: 2, placeholder: 'ABC1234567', hint: '3 letters and 7 digits (EPIC number).' }
];
export const idTypeOf = (key) => ID_TYPES.find((type) => type.key === key) || null;
export const idTypeLabel = (key) => idTypeOf(key)?.label || 'Government ID';
export const needsBackPhoto = (key) => (idTypeOf(key)?.sides || 1) > 1;

// Verhoeff checksum, used by the last digit of every Aadhaar number.
const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export const verhoeffValid = (digits) => {
  if (!/^\d+$/.test(digits)) return false;
  let check = 0;
  [...digits].reverse().forEach((digit, index) => {
    check = VERHOEFF_D[check][VERHOEFF_P[index % 8][Number(digit)]];
  });
  return check === 0;
};
/** The Verhoeff check digit for `digits` (used by tests and sample data). */
export const verhoeffDigit = (digits) => {
  let check = 0;
  [...digits].reverse().forEach((digit, index) => {
    check = VERHOEFF_D[check][VERHOEFF_P[(index + 1) % 8][Number(digit)]];
  });
  return String(VERHOEFF_INV[check]);
};

// State and union territory codes at the start of a driving licence (old and new codes).
const DL_STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'CT', 'DD', 'DL', 'DN', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK', 'KA', 'KL',
  'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TG', 'TN', 'TR', 'TS', 'UA',
  'UK', 'UP', 'WB'
]);

/** Upper case without spaces, dots or dashes. */
export const cleanIdNumber = (value) => String(value || '').toUpperCase().replace(/[\s.\-/]/g, '');

/** { ok, normalized, error } for an ID number of this type. */
export const validateIdNumber = (type, raw, today = new Date()) => {
  const value = cleanIdNumber(raw);
  const fail = (error) => ({ ok: false, normalized: value, error });
  if (!value) return fail('Enter your ID number.');
  switch (type) {
    case 'aadhaar':
      if (!/^\d{12}$/.test(value)) return fail('An Aadhaar number has 12 digits.');
      if (/^[01]/.test(value)) return fail('An Aadhaar number never starts with 0 or 1. Check the number.');
      if (/^(\d)\1{11}$/.test(value) || !verhoeffValid(value)) return fail('This is not a valid Aadhaar number. Check each digit.');
      break;
    case 'pan':
      if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(value)) return fail('A PAN has 5 letters, 4 digits and 1 letter, like ABCPE1234F.');
      if (value[3] !== 'P') return fail('Use your personal PAN card. Its fourth letter is P.');
      if (value.slice(5, 9) === '0000') return fail('This is not a valid PAN. Check the number.');
      break;
    case 'passport':
      if (!/^[A-Z]\d{7}$/.test(value)) return fail('An Indian passport number is 1 letter and 7 digits, like K1234567.');
      if (/^.0{7}$/.test(value)) return fail('This is not a valid passport number. Check the number.');
      break;
    case 'driving_licence': {
      const match = /^([A-Z]{2})(\d{2})(\d{4})(\d{7})$/.exec(value);
      if (!match) return fail('Enter the 15-character licence number, like MH14 20110062821.');
      if (!DL_STATE_CODES.has(match[1])) return fail('The licence number should start with your state code, like MH or DL.');
      const year = Number(match[3]);
      if (year < 1950 || year > today.getFullYear()) return fail('Check the year of issue in your licence number.');
      if (match[4] === '0000000') return fail('This is not a valid licence number. Check the number.');
      break;
    }
    case 'voter_id':
      if (!/^[A-Z]{3}\d{7}$/.test(value)) return fail('A Voter ID (EPIC) number is 3 letters and 7 digits, like ABC1234567.');
      if (value.slice(3) === '0000000') return fail('This is not a valid Voter ID number. Check the number.');
      break;
    default:
      return fail('Choose the type of ID first.');
  }
  return { ok: true, normalized: value, error: '' };
};

export const idLast4 = (normalized) => cleanIdNumber(normalized).slice(-4);
/** "XXXX XXXX 9012" for Aadhaar, "XXXXXX234F" for the others. */
export const maskIdNumber = (type, normalized) => {
  const value = cleanIdNumber(normalized);
  if (!value) return '';
  if (type === 'aadhaar') return `XXXX XXXX ${value.slice(-4)}`;
  return `${'X'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`;
};
/** Grouped as it is printed on the card while typing: Aadhaar in 4s, licence as state+RTO then the rest. */
export const formatIdInput = (type, raw) => {
  const value = cleanIdNumber(raw);
  if (type === 'aadhaar') return value.replace(/\D/g, '').slice(0, 12).replace(/(\d{4})(?=\d)/g, '$1 ');
  if (type === 'driving_licence') return value.slice(0, 15).replace(/^([A-Z]{2}\d{2})(?=.)/, '$1 ');
  return value.slice(0, type === 'pan' || type === 'voter_id' ? 10 : 8);
};

const HASH_SALT = 'caspian-pal/govt-id/v1';
const toHex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
/** SHA-256 (hex) of the salted, cleaned ID number. */
export const hashIdNumber = async (type, normalized) => {
  if (!globalThis.crypto?.subtle) throw new Error('This phone cannot check IDs securely. Update the app or try another phone.');
  const data = new TextEncoder().encode(`${HASH_SALT}|${type}|${cleanIdNumber(normalized)}`);
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', data));
};

/** Whole years between a 'YYYY-MM-DD' date of birth and today. */
export const ageOn = (dob, today = new Date()) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
  if (!match) return NaN;
  const [year, month, day] = match.slice(1).map(Number);
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  return age;
};
export const validateDob = (dob, today = new Date()) => {
  const age = ageOn(dob, today);
  if (!Number.isFinite(age)) return 'Enter your date of birth as printed on the ID.';
  if (age < 18) return 'You must be 18 or older to host or join trips.';
  if (age > 110) return 'Check the date of birth on your ID.';
  return '';
};
/** The latest date of birth allowed (18 today), for the date picker. */
export const latestAdultDob = (today = new Date()) => {
  const date = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const cleanNameOnId = (value) => String(value || '').replace(/\s+/g, ' ').trim();
export const validateNameOnId = (value) => {
  const name = cleanNameOnId(value);
  if (name.length < 2) return 'Enter your full name exactly as it is printed on the ID.';
  if (name.length > 100) return 'Keep the name under 100 characters.';
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(name)) return 'Use the English name printed on the ID (letters, spaces, dots and apostrophes).';
  return '';
};

// ---------- Photos ----------

const MAX_PHOTO_EDGE = 1800;
const MIN_PHOTO_EDGE = 480;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

const decode = async (file) => {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Fall back to an image element below.
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This photo could not be read. Take it again.')); };
    image.src = url;
  });
};

/**
 * A sharp JPEG of the photo, at most 1800 px on its longest side. Drawing it again leaves out the
 * camera's hidden details (location, device), so they are never uploaded.
 */
export const prepareIdPhoto = async (file) => {
  if (!file?.type?.startsWith('image/')) throw new Error('Choose a photo (JPG, PNG or HEIC).');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('This photo is over 25 MB. Take it again with the camera.');
  const image = await decode(file);
  try {
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (!width || !height) throw new Error('This photo could not be read. Take it again.');
    if (Math.min(width, height) < MIN_PHOTO_EDGE) throw new Error('This photo is too small to read. Take it again, closer and in good light.');
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('This photo could not be prepared. Take it again.'))), 'image/jpeg', 0.88);
    });
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    image.close?.();
  }
};

// ---------- A document shared from DigiLocker ----------
// DigiLocker issues Aadhaar, PAN and driving licences as documents with a URI such as
// in.gov.uidai-ADHAR-…, in.gov.pan-PANCR-… or in.gov.transport-DRVLC-…. Only the issuer and the
// document type (the part before the number) ever leave the phone.
export const DIGILOCKER_ID_TYPES = ['aadhaar', 'pan', 'driving_licence'];
const DIGILOCKER_DOC_TYPES = { ADHAR: 'aadhaar', PANCR: 'pan', DRVLC: 'driving_licence' };

/** { ok, ref, error } for an optional DigiLocker URI; ref is "issuer-TYPE" or null when empty. */
export function digilockerDocRef(uri, idType) {
  const value = String(uri || '').trim();
  if (!value) return { ok: true, ref: null, error: '' };
  const match = value.match(/^([a-z0-9][a-z0-9.]{2,59})-([A-Z]{3,8})-([A-Za-z0-9]{4,40})$/);
  if (!match) return { ok: false, ref: null, error: 'That doesn’t look like a DigiLocker URI. Leave it empty if you can’t find it.' };
  const type = DIGILOCKER_DOC_TYPES[match[2]];
  if (type && idType && type !== idType) return { ok: false, ref: null, error: 'This URI is for a different kind of document.' };
  return { ok: true, ref: `${match[1]}-${match[2]}`, error: '' };
}
