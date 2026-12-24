// One set of username rules for sign-up, Edit Profile and Settings.
// Usernames show as plain text everywhere (kabir_k, never @kabir_k); @ only marks a mention inside a caption or comment.
// The database enforces the same rule (profiles_username_check) and keeps every username unique (profiles_username_key).
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
// Placeholder usernames given at sign-up until the traveller picks one.
export const AUTO_USERNAME_RE = /^member_[0-9a-f]{12}$/;

export const USERNAME_RULE = 'Use 3 to 20 characters: lowercase letters, numbers and underscores.';
export const USERNAME_HINT = 'Lowercase letters, numbers and _ only. No spaces or dots.';
export const USERNAME_TAKEN = 'That username is already taken. Try another one.';

// Escapes LIKE wildcards so "raj_k" only matches the username "raj_k", never "rajak".
export const escapeLike = (value) => String(value ?? '').replace(/[\\%_]/g, (character) => `\\${character}`);

// What a typed username becomes: lowercase, no leading @, spaces, dots and dashes turn into _.
export const cleanUsername = (value) => String(value || '')
  .toLowerCase()
  .replace(/^@+/, '')
  .replace(/[\s.-]+/g, '_')
  .replace(/[^a-z0-9_]/g, '')
  .slice(0, USERNAME_MAX);

// A username built from a display name, e.g. "Asha Rao" gives "asha_rao".
// Only the part before any "@" is used, so an email address never becomes a public username.
export const usernameFromName = (name) => {
  const base = String(name || '')
    .split('@')[0]
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, USERNAME_MAX)
    .replace(/_+$/, '');
  return base.length >= USERNAME_MIN ? base : '';
};

// Free alternatives to offer when a username is taken, all within 20 characters, e.g. name_trips, name_01.
export const usernameSuggestions = (seed, fullName) => {
  const base = cleanUsername(seed).replace(/^_+|_+$/g, '') || usernameFromName(fullName) || 'traveller';
  const short = (base.split('_').find((part) => part.length >= USERNAME_MIN) || base).slice(0, 12);
  const fit = (stem, suffix) => `${stem.slice(0, USERNAME_MAX - suffix.length).replace(/_+$/, '')}${suffix}`;
  const year = String(new Date().getFullYear() % 100).padStart(2, '0');
  return [...new Set([
    fit(base, '_trips'),
    fit(base, '_01'),
    fit(short, '_travels'),
    fit(base, `_${year}`),
    fit(short, '_explores'),
    fit(base, `_${Math.floor(10 + Math.random() * 89)}`),
    fit(`the_${short}`, '')
  ])].filter((name) => USERNAME_RE.test(name) && name !== base);
};

// True when another account already uses this username (any letter case).
export async function usernameTaken(supabase, name, userId) {
  let query = supabase.from('profiles').select('id').ilike('username', escapeLike(name));
  if (userId) query = query.neq('id', userId);
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

// A clear message for the database's username errors, or '' for anything else.
export const usernameSaveError = (error) => {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.constraint || ''}`;
  if (!/username/i.test(text)) return '';
  if (error?.code === '23505') return USERNAME_TAKEN;
  if (error?.code === '23514') return USERNAME_RULE;
  return '';
};
