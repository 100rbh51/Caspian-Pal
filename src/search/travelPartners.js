// "Find travel partner" in Search: trips to a destination around your dates, and the ID verified
// travellers hosting them. Everything runs with the viewer's own rights, so trips from people
// they blocked (or who blocked them) never come back (the trips policy).
import { addDays, cleanSearchTerm, spotsLeft, todayIST } from '../tripUtils';

// What the finder bar starts with: any destination, any dates.
export const EMPTY_FINDER = Object.freeze({ destination: '', from: '', to: '' });

// "Around the same dates": a trip that starts or ends within this many days of yours counts.
export const DATE_SLACK_DAYS = 3;
const LIMIT = 40;
const FIELDS = 'id,trip_code,creator_id,title,destination,origin_city,start_date,end_date,budget_per_person,max_companions,companions_count,status';
const PEOPLE = 'id,username,full_name,avatar_url,is_verified,travel_interests';

/** The date window a search covers, as [from, to] ISO dates (either may be ''). */
export function travelWindow({ from = '', to = '' } = {}) {
  const today = todayIST();
  if (!from && !to) return { from: today, to: '' };
  const start = from || to;
  const end = to && to >= start ? to : start;
  const lo = addDays(start, -DATE_SLACK_DAYS);
  return { from: lo < today ? today : lo, to: addDays(end, DATE_SLACK_DAYS) };
}

/**
 * Trips heading to `destination` (any part of the name) that overlap the window. `joinable` keeps
 * only trips still taking companions with a seat free; otherwise groups that are already set
 * (Companions locked) count too, since those travellers are still going.
 */
export async function findTrips(supabase, { destination = '', from = '', to = '', joinable = true } = {}) {
  const window = travelWindow({ from, to });
  let request = supabase.from('trips').select(FIELDS)
    .in('status', joinable ? ['Planning'] : ['Planning', 'Companions Locked'])
    .gte('end_date', window.from)
    .order('start_date', { ascending: true })
    .limit(LIMIT);
  if (window.to) request = request.lte('start_date', window.to);
  // Upcoming only: a trip that already started is not one to join or meet up on.
  request = request.gte('start_date', todayIST());
  const term = cleanSearchTerm(destination);
  if (term) request = request.ilike('destination', `%${term}%`);
  const { data, error } = await request;
  if (error) return { trips: [], hosts: new Map(), error };
  const trips = (data || []).filter((trip) => !joinable || spotsLeft(trip) > 0);
  const hostIds = [...new Set(trips.map((trip) => trip.creator_id))];
  const { data: people, error: peopleError } = hostIds.length
    ? await supabase.from('profiles').select(PEOPLE).in('id', hostIds)
    : { data: [], error: null };
  if (peopleError) return { trips: [], hosts: new Map(), error: peopleError };
  const hosts = new Map((people || []).map((person) => [person.id, person]));
  return {
    trips: trips.map((trip) => {
      const host = hosts.get(trip.creator_id);
      return { ...trip, host_username: host?.username || '', host_avatar_url: host?.avatar_url || '', host_is_verified: host?.is_verified === true };
    }),
    hosts,
    error: null
  };
}

/**
 * ID verified travellers heading to the destination around those dates (they host a trip there),
 * soonest first, each with the trips that matched. You are left out.
 */
export async function findTravelPartners(supabase, { destination = '', from = '', to = '', viewerId = '' } = {}) {
  const { trips, hosts, error } = await findTrips(supabase, { destination, from, to, joinable: false });
  if (error) return { partners: [], error };
  const byPerson = new Map();
  trips.forEach((trip) => {
    const person = hosts.get(trip.creator_id);
    if (!person || person.is_verified !== true || person.id === viewerId) return;
    const entry = byPerson.get(person.id) || { person, trips: [] };
    entry.trips.push(trip);
    byPerson.set(person.id, entry);
  });
  return { partners: [...byPerson.values()], error: null };
}
