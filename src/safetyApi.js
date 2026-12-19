// Owner-only safety settings (emergency contact, safety check-in, location sharing).
// Stored in public.user_safety_settings; only the member can read or change their row.

export const SAFETY_COLUMNS = 'user_id,emergency_contact_name,emergency_contact_phone,safety_checkin,location_sharing,last_checkin_at';

export const emptySafetySettings = (userId) => ({
  user_id: userId,
  emergency_contact_name: '',
  emergency_contact_phone: '',
  safety_checkin: false,
  location_sharing: false,
  last_checkin_at: null
});

export const PHONE_PATTERN = /^\+?[0-9]{8,15}$/;

export const cleanPhone = (value = '') => String(value).replace(/[\s()-]/g, '');

/** Returns { data, error }. A member without a saved row gets the defaults (everything off). */
export async function fetchSafetySettings(supabase, userId) {
  const { data, error } = await supabase.from('user_safety_settings')
    .select(SAFETY_COLUMNS).eq('user_id', userId).maybeSingle();
  if (error) return { data: null, error };
  return { data: data || emptySafetySettings(userId), error: null };
}

/**
 * Updates the member's row, creating it on first save. Update-then-insert (rather than an
 * upsert) because members may change their settings but never the row's user_id.
 */
export async function saveSafetySettings(supabase, userId, patch) {
  const updated = await supabase.from('user_safety_settings')
    .update(patch).eq('user_id', userId).select(SAFETY_COLUMNS).maybeSingle();
  if (updated.error || updated.data) return updated;
  return supabase.from('user_safety_settings')
    .insert({ user_id: userId, ...patch }).select(SAFETY_COLUMNS).single();
}

/** Calendar day in India, used so the daily check-in resets at IST midnight. */
export const istDayKey = (value = Date.now()) => new Date(value)
  .toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
