// Open trips listed on the website, read from the live database.
import { useEffect, useState } from 'react';

const URL_BASE = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** The trips, or null while unknown (loading, offline or not configured). */
export default function useOpenTrips() {
  const [trips, setTrips] = useState(null);
  // Checked again every 30 seconds while the tab is open, so a newly hosted trip shows up by itself.
  useEffect(() => {
    if (!URL_BASE || !KEY) return undefined;
    let current = true;
    const read = () => {
      if (document.hidden) return;
      fetch(`${URL_BASE}/rest/v1/rpc/caspian_public_open_trips`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: '{}' })
        .then((response) => (response.ok ? response.json() : null))
        .then((rows) => { if (current && Array.isArray(rows)) setTrips(rows); })
        .catch(() => { /* The estimator below still works. */ });
    };
    read();
    document.addEventListener('visibilitychange', read);
    const timer = window.setInterval(read, 30000);
    return () => { current = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', read); };
  }, []);
  return trips;
}
