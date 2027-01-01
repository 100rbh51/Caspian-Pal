// People tagged in a Reel and its linked trip (20261231280000). Until the database has them, both
// stay out of the app.
import { supabase } from '../supabase';

let support = null;
export const reelExtrasSupported = () => {
  support ||= supabase.from('reel_tags').select('reel_id').limit(1).then(({ error }) => {
    if (error) support = null;
    return !error;
  });
  return support;
};

// One at a time, so someone who doesn't allow tags doesn't stop the rest.
export async function addReelTags(reelId, people) {
  for (const person of people) {
    const { error } = await supabase.from('reel_tags').insert({ reel_id: reelId, tagged_user_id: person.id });
    if (error && error.code !== '23505') console.warn('Reel tag was refused:', error.message);
  }
}

/** Adds `tagged` and `trip` to Reel cards. A failed lookup leaves them out. */
export async function withReelExtras(reels) {
  if (!reels.length || !(await reelExtrasSupported())) return reels;
  const ids = reels.map((reel) => reel.id);
  const [tagRows, tripRows] = await Promise.all([
    supabase.from('reel_tags').select('reel_id,tagged_user_id').eq('status', 'accepted').in('reel_id', ids),
    supabase.from('reels').select('id,trip_id').in('id', ids).not('trip_id', 'is', null)
  ]);
  const people = [...new Set((tagRows.data || []).map((row) => row.tagged_user_id))];
  const tripIds = [...new Set((tripRows.data || []).map((row) => row.trip_id))];
  const [profiles, trips] = await Promise.all([
    people.length ? supabase.from('profiles').select('id,username').in('id', people) : { data: [] },
    tripIds.length ? supabase.from('trips').select('id,title,destination').in('id', tripIds) : { data: [] }
  ]);
  const names = new Map((profiles.data || []).map((row) => [row.id, row.username]));
  const tripById = new Map((trips.data || []).map((row) => [row.id, row]));
  const tripOf = new Map((tripRows.data || []).map((row) => [row.id, tripById.get(row.trip_id)]));
  return reels.map((reel) => ({
    ...reel,
    trip: tripOf.get(reel.id) || null,
    tagged: (tagRows.data || []).filter((row) => row.reel_id === reel.id && names.get(row.tagged_user_id))
      .map((row) => ({ id: row.tagged_user_id, username: names.get(row.tagged_user_id) }))
  }));
}
