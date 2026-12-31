// The host and anyone travelling on the same account (trip_host_party, 20261231260000).
export const RELATIONS = ['Friend', 'Partner', 'Family', 'Colleague'];
export const PARTY_GENDERS = [['Female', 'Woman'], ['Male', 'Man'], ['Other', 'Other']];
export const MAX_CO_TRAVELLERS = 5;

export const cleanPhone = (value) => String(value || '').replace(/[^0-9+]/g, '');

/** Errors keyed by form field, empty when everything is fine. */
export function partyErrors(form, genderPreference) {
  const errors = {};
  if (String(form.host_name || '').trim().length < 2) errors.host_name = 'Enter your full name.';
  const phone = cleanPhone(form.host_phone);
  if (phone && !/^\+?\d{10,15}$/.test(phone)) errors.host_phone = 'Enter 10 to 15 digits.';
  const list = form.co_travellers || [];
  const needed = genderPreference === 'Girls Only' ? 'Female' : genderPreference === 'Boys Only' ? 'Male' : '';
  if (list.some((person) => String(person.name || '').trim().length < 2 || !person.relation || !person.gender)) errors.co_travellers = 'Add a name, relation and gender for each person.';
  else if (needed && list.some((person) => person.gender !== needed)) errors.co_travellers = `Everyone on a ${genderPreference} trip must match it, co-travellers too.`;
  return errors;
}

export const saveParty = (supabase, tripId, form) => supabase.rpc('caspian_set_trip_party', {
  p_trip_id: tripId,
  p_host_name: form.host_name,
  p_phone: cleanPhone(form.host_phone),
  p_co_travellers: form.co_travellers || []
});
