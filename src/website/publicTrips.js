// The open trips the website shows, from caspian_public_open_trips() (see OpenTrips.jsx). One plain
// request with the public key: the website doesn't load the app's Supabase client or use a saved
// sign-in, so every visitor gets the same public list.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const JOIN_LABEL = { 'Girls Only': 'Girls only', 'Boys Only': 'Boys only' };

/** The rows the website can show, cleaned up; anything malformed is dropped. */
export function openTripsFrom(rows) {
  if (!Array.isArray(rows)) return { trips: [], total: 0 };
  const trips = rows
    .filter((row) => row && typeof row.destination === 'string' && row.destination.trim()
      && DATE.test(String(row.start_date)) && DATE.test(String(row.end_date)) && Number(row.seats_left) > 0)
    .map((row) => {
      const [place, ...region] = row.destination.split(',').map((part) => part.trim()).filter(Boolean);
      return {
        destination: row.destination.trim(),
        place: place || row.destination.trim(),
        region: region.join(', '),
        origin: typeof row.origin_city === 'string' && row.origin_city.trim() ? row.origin_city.trim() : '',
        start_date: row.start_date,
        end_date: row.end_date,
        seats: Number(row.seats_left),
        price: Number(row.budget_per_person) > 0 ? Number(row.budget_per_person) : null,
        join: JOIN_LABEL[row.gender_preference] || '',
        verified: row.host_verified === true
      };
    });
  const total = Math.max(trips.length, ...rows.map((row) => Number(row?.total_open) || 0));
  return { trips, total };
}

export async function fetchOpenTrips(signal) {
  const base = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) throw new Error('The trips service is not set up.');
  const response = await fetch(`${base}/rest/v1/rpc/caspian_public_open_trips`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: '{}',
    signal
  });
  if (!response.ok) throw new Error(`Trips request failed (${response.status}).`);
  return openTripsFrom(await response.json());
}
