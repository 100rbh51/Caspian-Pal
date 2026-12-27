// UPI IDs for settling trip expenses (20261231249000). The app never takes a payment: it builds a
// standard upi:// link that opens the payer's own UPI app, and the person paid confirms here.

export const UPI_ID_RE = /^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,63}$/;
export const cleanUpiId = (value) => String(value || '').trim().toLowerCase();

/** upi://pay link with the payee, amount in rupees and a short note. */
export function upiPayLink({ upiId, name, amount, note }) {
  const part = (value) => encodeURIComponent(String(value || '')).replace(/%40/g, '@');
  return `upi://pay?pa=${part(upiId)}&pn=${part(name)}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${part(note)}`;
}

/** The note on the payment, e.g. "Spiti Valley Loop split". Banks cut long notes short. */
export const upiNote = (tripTitle) => `${String(tripTitle || 'Trip').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)} split`;

export async function fetchMyUpiId(supabase) {
  const { data, error } = await supabase.rpc('caspian_my_upi_id');
  return { upiId: data || '', error };
}

export async function saveMyUpiId(supabase, value) {
  const { data, error } = await supabase.rpc('caspian_set_upi_id', { p_upi_id: cleanUpiId(value) });
  return { upiId: data || '', error };
}

/** The UPI ID of someone you owe on this trip, or ''. */
export async function fetchPayeeUpiId(supabase, tripId, payeeId) {
  const { data, error } = await supabase.rpc('caspian_trip_payee_upi', { p_trip_id: tripId, p_payee: payeeId });
  return { upiId: data || '', error };
}
