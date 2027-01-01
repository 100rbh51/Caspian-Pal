// The lead traveller and everyone travelling on the same account. Names and seats live in
// trip_host_party (20261231260000); ages and documents in trip_co_travellers (20261231270000).
import { ageOn } from '../idVerification';

export const ADULT_RELATIONS = ['Friend', 'Spouse', 'Partner', 'Family', 'Colleague'];
export const CHILD_RELATIONS = ['Child', 'Family'];
export const CHILD_DOCS = [['birth_certificate', 'Birth certificate'], ['school_id', 'School ID'], ['parent', 'My verified account (I am the parent or guardian)']];
export const PARTY_GENDERS = [['Female', 'Woman'], ['Male', 'Man'], ['Other', 'Other']];
export const MAX_CO_TRAVELLERS = 5;
const BUCKET = 'verification-docs';

export const cleanPhone = (value) => String(value || '').replace(/[^0-9+]/g, '');
export const newCoTraveller = (kind) => ({
  id: crypto.randomUUID(), kind, name: '', dob: '', gender: '',
  relation: kind === 'child' ? 'Child' : '', doc_type: kind === 'child' ? '' : 'government_id'
});
const stamp = (person) => [String(person.name || '').trim().replace(/\s+/g, ' '), person.dob, person.doc_type].join('|');

/** A co-traveller as the database returns it, ready for the form. */
export const savedCoTraveller = (row) => {
  const person = { ...row, kind: row.doc_type === 'government_id' ? 'adult' : 'child' };
  return { ...person, saved: stamp(person) };
};
/** Whether the document already sent still counts, so a new one isn't needed. */
export const keepsDocument = (person) => Boolean(person.saved) && person.saved === stamp(person) && person.status !== 'rejected';

/** Errors keyed by form field, empty when everything is fine. */
export function partyErrors(form, genderPreference, docs = {}, verified = false) {
  const errors = {};
  if (String(form.host_name || '').trim().length < 2) errors.host_name = 'Enter your full name.';
  const age = ageOn(form.host_dob);
  if (!Number.isFinite(age)) errors.host_dob = 'Add your date of birth.';
  else if (age < 18) errors.host_dob = 'The lead traveller must be 18 or older.';
  if (String(form.home_city || '').trim().length < 2) errors.home_city = 'Add your home city.';
  const phone = cleanPhone(form.host_phone);
  if (phone && !/^\+?\d{10,15}$/.test(phone)) errors.host_phone = 'Enter 10 to 15 digits.';

  const list = form.co_travellers || [];
  const needed = genderPreference === 'Girls Only' ? 'Female' : genderPreference === 'Boys Only' ? 'Male' : '';
  list.forEach((person) => {
    const years = ageOn(person.dob);
    let problem = '';
    if (String(person.name || '').trim().length < 2) problem = 'Add their full name.';
    else if (!Number.isFinite(years)) problem = 'Add their date of birth.';
    else if (person.kind === 'child' && (years < 1 || years > 17)) problem = 'A child is 1 to 17 years old.';
    else if (person.kind === 'adult' && years < 18) problem = 'Under 18: remove this card and add them as a child.';
    else if (!person.relation || !person.gender) problem = 'Choose a relation and gender.';
    else if (!person.doc_type) problem = 'Choose how to confirm this child.';
    else if (person.doc_type === 'parent') problem = verified ? '' : 'Verify your own ID first, or upload a document.';
    else if (!docs[person.id] && !keepsDocument(person)) problem = person.kind === 'adult' ? 'Add their government ID.' : 'Add the document.';
    if (problem) errors[`co_${person.id}`] = problem;
  });
  if (needed && list.some((person) => person.gender && person.gender !== needed)) errors.co_travellers = `Everyone on a ${genderPreference} trip must match it, co-travellers too.`;
  if (list.length && !form.party_consent) errors.party_consent = 'Confirm this before adding other people.';
  return errors;
}

// The public seat list knows four relations.
const seatRelation = (relation) => (relation === 'Spouse' ? 'Partner' : relation === 'Child' ? 'Family' : relation);

/** Saves the seats, then the documents and ages. Replaced and removed documents are deleted. */
export async function saveParty(supabase, userId, tripId, form, docs = {}) {
  const list = form.co_travellers || [];
  const seats = await supabase.rpc('caspian_set_trip_party', {
    p_trip_id: tripId,
    p_host_name: form.host_name,
    p_phone: cleanPhone(form.host_phone),
    p_co_travellers: list.map((person) => ({ name: person.name, relation: seatRelation(person.relation), gender: person.gender }))
  });
  if (seats.error) return { error: seats.error };
  const uploaded = [];
  const travellers = [];
  for (const person of list) {
    let path = '';
    if (docs[person.id] && person.doc_type !== 'parent') {
      path = `${userId}/co/${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, docs[person.id], { contentType: 'image/jpeg', upsert: false, cacheControl: '0' });
      if (error) {
        if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded);
        return { error };
      }
      uploaded.push(path);
    }
    travellers.push({ id: person.id, name: person.name, dob: person.dob, relation: person.relation, gender: person.gender, doc_type: person.doc_type, doc_path: path });
  }
  const { data: replaced, error } = await supabase.rpc('caspian_set_trip_travellers', {
    p_trip_id: tripId, p_host_dob: form.host_dob, p_home_city: form.home_city, p_travellers: travellers, p_consent: Boolean(form.party_consent)
  });
  const unused = error ? uploaded : replaced || [];
  if (unused.length) await supabase.storage.from(BUCKET).remove(unused);
  return { error };
}
