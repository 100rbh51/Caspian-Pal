// How often a traveller can change their username and display name. The database enforces the
// same rules (caspian_guard_profile_identity, 20261231190000); this file only explains them early.
//
// - Username: once every 15 days. Leaving your own member_<id> placeholder doesn't start the wait.
// - Display name: 2 changes in any rolling 90 days. Giving a name to a profile with no name is free.

export const USERNAME_COOLDOWN_DAYS = 15;
export const NAME_CHANGE_LIMIT = 2;
export const NAME_WINDOW_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

const timeOf = (value) => {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
};

const cleanName = (value) => String(value ?? '').trim();

// "12 March 2027"
export const formatLimitDate = (date) => (date
  ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  : '');

const dayWord = (days) => (days === 1 ? '1 day' : `${days} days`);

/** True for the member_<first 12 hex of the id> username every new account starts with. */
export const isOwnPlaceholderUsername = (username, userId) => Boolean(userId)
  && username === `member_${String(userId).replace(/-/g, '').slice(0, 12)}`;

/** Whether the username can change now, and if not, for how many more days. */
export function usernameStatus(profile, now = Date.now()) {
  const changedAt = timeOf(profile?.username_changed_at);
  const unlockTime = changedAt === null ? null : changedAt + USERNAME_COOLDOWN_DAYS * DAY_MS;
  if (unlockTime === null || unlockTime <= now) {
    const firstPick = isOwnPlaceholderUsername(profile?.username, profile?.id) && changedAt === null;
    return {
      locked: false,
      daysLeft: 0,
      unlockAt: null,
      hint: firstPick
        ? `Pick your username. After that you can change it once every ${USERNAME_COOLDOWN_DAYS} days.`
        : `You can change your username once every ${USERNAME_COOLDOWN_DAYS} days.`
    };
  }
  const daysLeft = Math.max(1, Math.ceil((unlockTime - now) / DAY_MS));
  return {
    locked: true,
    daysLeft,
    unlockAt: new Date(unlockTime),
    hint: `You can change your username again in ${dayWord(daysLeft)}.`
  };
}

/** Name changes used in the last 90 days, how many are left, and when the next one frees up. */
export function nameStatus(profile, now = Date.now()) {
  const recent = (Array.isArray(profile?.name_change_history) ? profile.name_change_history : [])
    .map(timeOf)
    .filter((time) => time !== null && time > now - NAME_WINDOW_DAYS * DAY_MS)
    .sort((a, b) => a - b);
  const used = Math.min(recent.length, NAME_CHANGE_LIMIT);
  const remaining = NAME_CHANGE_LIMIT - used;
  const nextFree = recent.length ? new Date(recent[0] + NAME_WINDOW_DAYS * DAY_MS) : null;
  const hasName = Boolean(cleanName(profile?.full_name));
  // With no name on the profile, adding one is always allowed.
  const locked = remaining === 0 && hasName;
  let hint;
  if (!hasName) hint = `Add the name travellers see. You can change it ${NAME_CHANGE_LIMIT} times in ${NAME_WINDOW_DAYS} days.`;
  else if (locked) hint = `You’ve changed your name ${NAME_CHANGE_LIMIT} times in ${NAME_WINDOW_DAYS} days. You can change it again on ${formatLimitDate(nextFree)}.`;
  else if (used === 0) hint = `You can change your name ${NAME_CHANGE_LIMIT} times in ${NAME_WINDOW_DAYS} days.`;
  else hint = `${remaining} of ${NAME_CHANGE_LIMIT} name changes left. You get another on ${formatLimitDate(nextFree)}.`;
  return { used, remaining, locked, unlockAt: nextFree, hint };
}

/** True when going from one display name to another uses one of the 2 changes. */
export const nameChangeCounts = (before, after) => {
  const from = cleanName(before);
  return Boolean(from) && from !== cleanName(after);
};

/**
 * Saves a new username and/or display name through update_profile_identity, which applies the
 * limits above. Pass null to keep a field. Older databases without the function fall back to a
 * plain update. Returns { data, error } with the saved profile row.
 */
export async function saveIdentity(db, userId, { username = null, fullName = null } = {}) {
  const { data, error } = await db.rpc('update_profile_identity', {
    p_username: username,
    p_full_name: fullName
  });
  if (!error) return { data: Array.isArray(data) ? data[0] || null : data, error: null };
  if (!['PGRST202', '42883'].includes(error.code)) return { data: null, error };
  const patch = {};
  if (username !== null) patch.username = username;
  if (fullName !== null) patch.full_name = cleanName(fullName).slice(0, 100) || null;
  return db.from('profiles').update(patch).eq('id', userId).select('*').single();
}

/** The database's own words when a limit stops a save, or '' for any other error. */
export const identityLimitError = (error) => (error?.code === 'P0001'
  && /change your (username|name)/i.test(error?.message || '') ? error.message : '');
