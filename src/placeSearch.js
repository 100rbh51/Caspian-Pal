// Finding places for trip routes.
//
// Suggestions while typing come from the list below, on the phone, so they are instant and work
// offline. A full search (the search button or Enter) and naming a pin dropped on the map ask
// OpenStreetMap's Nominatim service, at most once a second and never on every keystroke, as its
// usage policy asks. No account or key is needed.

const india = (name, lat, lng, extra = {}) => ({ name, country: 'India', lat, lng, ...extra });
const abroad = (name, country, lat, lng, extra = {}) => ({ name, country, lat, lng, ...extra });

export const PLACES = [
  // Cities
  india('Delhi', 28.6139, 77.209, { aliases: ['New Delhi', 'Delhi/NCR', 'NCR'] }),
  india('Mumbai', 19.076, 72.8777, { aliases: ['Bombay'] }),
  india('Bengaluru', 12.9716, 77.5946, { aliases: ['Bangalore'] }),
  india('Chennai', 13.0827, 80.2707, { aliases: ['Madras'] }),
  india('Kolkata', 22.5726, 88.3639, { aliases: ['Calcutta'] }),
  india('Hyderabad', 17.385, 78.4867),
  india('Pune', 18.5204, 73.8567),
  india('Ahmedabad', 23.0225, 72.5714),
  india('Jaipur', 26.9124, 75.7873),
  india('Lucknow', 26.8467, 80.9462),
  india('Chandigarh', 30.7333, 76.7794),
  india('Gurugram', 28.4595, 77.0266, { aliases: ['Gurgaon'] }),
  india('Noida', 28.5355, 77.391),
  india('Dehradun', 30.3165, 78.0322),
  india('Amritsar', 31.634, 74.8723),
  india('Varanasi', 25.3176, 82.9739, { aliases: ['Banaras', 'Kashi'] }),
  india('Agra', 27.1767, 78.0081),
  india('Prayagraj', 25.4358, 81.8463, { aliases: ['Allahabad', 'Sangam', 'Triveni Sangam'] }),
  india('Ayodhya', 26.7922, 82.1998),
  india('Mathura', 27.4924, 77.6737),
  india('Vrindavan', 27.565, 77.6593),
  india('Kanpur', 26.4499, 80.3319),
  india('Bhopal', 23.2599, 77.4126),
  india('Indore', 22.7196, 75.8577),
  india('Nagpur', 21.1458, 79.0882),
  india('Surat', 21.1702, 72.8311),
  india('Vadodara', 22.3072, 73.1812),
  india('Patna', 25.5941, 85.1376),
  india('Ranchi', 23.3441, 85.3096),
  india('Raipur', 21.2514, 81.6296),
  india('Bhubaneswar', 20.2961, 85.8245),
  india('Guwahati', 26.1445, 91.7362),
  india('Kochi', 9.9312, 76.2673, { aliases: ['Cochin'] }),
  india('Thiruvananthapuram', 8.5241, 76.9366, { aliases: ['Trivandrum'] }),
  india('Mysuru', 12.2958, 76.6394, { aliases: ['Mysore'] }),
  india('Visakhapatnam', 17.6868, 83.2185, { aliases: ['Vizag'] }),
  india('Madurai', 9.9252, 78.1198),
  india('Tirupati', 13.6288, 79.4192),
  // Towns and localities, with their district so trips can say "Sahson, Prayagraj, Uttar Pradesh"
  india('Sahson', 25.4884, 81.9838, { district: 'Prayagraj' }),
  india('Jhusi', 25.4281, 81.9138, { district: 'Prayagraj' }),
  india('Naini', 25.3927, 81.8591, { district: 'Prayagraj' }),
  india('Phaphamau', 25.5288, 81.8563, { district: 'Prayagraj' }),
  india('Phulpur', 25.5341, 82.0213, { district: 'Prayagraj' }),
  india('Handia', 25.4353, 82.1891, { district: 'Prayagraj' }),
  // More cities and travel hubs (Explore's "From" filter lists these too)
  india('Ghaziabad', 28.6692, 77.4538),
  india('Faridabad', 28.4089, 77.3178),
  india('Greater Noida', 28.4744, 77.504),
  india('Meerut', 28.9845, 77.7064),
  india('Sonipat', 28.9931, 77.0151),
  india('Panipat', 29.3909, 76.9635),
  india('Karnal', 29.6857, 76.9905),
  india('Ambala', 30.3782, 76.7767),
  india('Rohtak', 28.8955, 76.6066),
  india('Hisar', 29.1492, 75.7217),
  india('Panchkula', 30.6942, 76.8606),
  india('Mohali', 30.7046, 76.7179, { aliases: ['SAS Nagar'] }),
  india('Ludhiana', 30.901, 75.8573),
  india('Jalandhar', 31.326, 75.5762),
  india('Patiala', 30.3398, 76.3869),
  india('Jammu', 32.7266, 74.857),
  india('Haldwani', 29.2183, 79.513),
  india('Roorkee', 29.8543, 77.888),
  india('Solan', 30.9045, 77.0967),
  india('Mandi', 31.7084, 76.9319),
  india('Bareilly', 28.367, 79.4304),
  india('Aligarh', 27.8974, 78.088),
  india('Gorakhpur', 26.7606, 83.3732),
  india('Jhansi', 25.4484, 78.5685),
  india('Gwalior', 26.2183, 78.1828),
  india('Jabalpur', 23.1815, 79.9864),
  india('Ujjain', 23.1765, 75.7885),
  india('Kota', 25.2138, 75.8648),
  india('Ajmer', 26.4499, 74.6399),
  india('Bikaner', 28.0229, 73.3119),
  india('Rajkot', 22.3039, 70.8022),
  india('Gandhinagar', 23.2156, 72.6369),
  india('Thane', 19.2183, 72.9781),
  india('Navi Mumbai', 19.033, 73.0297),
  india('Nashik', 19.9975, 73.7898),
  india('Aurangabad', 19.8762, 75.3433, { aliases: ['Chhatrapati Sambhajinagar'] }),
  india('Kolhapur', 16.705, 74.2433),
  india('Panaji', 15.4909, 73.8278, { aliases: ['Panjim'] }),
  india('Mangaluru', 12.9141, 74.856, { aliases: ['Mangalore'] }),
  india('Udupi', 13.3409, 74.7421),
  india('Hubballi', 15.3647, 75.124, { aliases: ['Hubli'] }),
  india('Belagavi', 15.8497, 74.4977, { aliases: ['Belgaum'] }),
  india('Coimbatore', 11.0168, 76.9558, { aliases: ['Kovai'] }),
  india('Tiruchirappalli', 10.7905, 78.7047, { aliases: ['Trichy'] }),
  india('Salem', 11.6643, 78.146),
  india('Vellore', 12.9165, 79.1325),
  india('Kozhikode', 11.2588, 75.7804, { aliases: ['Calicut'] }),
  india('Thrissur', 10.5276, 76.2144),
  india('Vijayawada', 16.5062, 80.648),
  india('Guntur', 16.3067, 80.4365),
  india('Nellore', 14.4426, 79.9865),
  india('Warangal', 17.9689, 79.5941),
  india('Jamshedpur', 22.8046, 86.2029),
  india('Dhanbad', 23.7957, 86.4304),
  india('Gaya', 24.7955, 85.0002, { aliases: ['Bodh Gaya'] }),
  india('Bhagalpur', 25.2425, 86.9842),
  india('Muzaffarpur', 26.1209, 85.3647),
  india('Bhilai', 21.1938, 81.3509),
  india('Cuttack', 20.4625, 85.883),
  india('Siliguri', 26.7271, 88.3953),
  india('Dibrugarh', 27.4728, 94.912),
  india('Itanagar', 27.0844, 93.6053),
  india('Imphal', 24.817, 93.9368),
  india('Aizawl', 23.7271, 92.7176),
  india('Kohima', 25.6751, 94.1086),
  india('Agartala', 23.8315, 91.2868),
  india('Silvassa', 20.2766, 73.0083),
  india('Daman', 20.3974, 72.8328),
  india('Diu', 20.7144, 70.9874),
  // Himachal
  india('Manali', 32.2432, 77.1892),
  india('Kasol', 32.01, 77.315),
  india('Tosh', 32.0167, 77.45),
  india('Kullu', 31.9579, 77.1095),
  india('Shimla', 31.1048, 77.1734),
  india('Dharamshala', 32.219, 76.3234),
  india('McLeod Ganj', 32.2426, 76.3213),
  india('Bir Billing', 32.0444, 76.7194, { aliases: ['Bir'] }),
  india('Spiti Valley', 32.2276, 78.0716, { aliases: ['Kaza', 'Spiti'] }),
  india('Kasauli', 30.8984, 76.9655),
  india('Dalhousie', 32.5387, 75.971),
  india('Jibhi', 31.5931, 77.3567),
  india('Chitkul', 31.351, 78.437),
  india('Kinnaur', 31.6077, 78.4344, { aliases: ['Kalpa'] }),
  // Uttarakhand
  india('Rishikesh', 30.0869, 78.2676),
  india('Haridwar', 29.9457, 78.1642),
  india('Mussoorie', 30.4598, 78.0644),
  india('Nainital', 29.3919, 79.4542),
  india('Auli', 30.5286, 79.5673),
  india('Kedarnath', 30.7346, 79.0669),
  india('Badrinath', 30.7433, 79.4938),
  india('Chopta', 30.488, 79.214, { aliases: ['Tungnath'] }),
  india('Valley of Flowers', 30.728, 79.605),
  india('Kedarkantha', 31.0236, 78.172, { aliases: ['Sankri'] }),
  india('Jim Corbett', 29.53, 78.7747, { aliases: ['Corbett'] }),
  india('Lansdowne', 29.8377, 78.6871),
  // Ladakh and Kashmir
  india('Leh', 34.1526, 77.5771, { aliases: ['Ladakh'] }),
  india('Nubra Valley', 34.544, 77.559, { aliases: ['Diskit', 'Hunder'] }),
  india('Pangong Lake', 33.7595, 78.6674, { aliases: ['Pangong Tso'] }),
  india('Srinagar', 34.0837, 74.7973, { aliases: ['Kashmir'] }),
  india('Gulmarg', 34.0484, 74.3805),
  india('Pahalgam', 34.0161, 75.315),
  india('Sonmarg', 34.3036, 75.2932),
  // Rajasthan and Gujarat
  india('Udaipur', 24.5854, 73.7125),
  india('Jodhpur', 26.2389, 73.0243),
  india('Jaisalmer', 26.9157, 70.9083),
  india('Pushkar', 26.4897, 74.5511),
  india('Mount Abu', 24.5926, 72.7156),
  india('Ranthambore', 26.0173, 76.5026),
  india('Rann of Kutch', 23.8333, 69.6667, { aliases: ['Kutch', 'Dhordo'] }),
  india('Bhuj', 23.242, 69.6669),
  // West and South
  india('Goa', 15.4989, 73.8278, { aliases: ['Panaji', 'North Goa'] }),
  india('Gokarna', 14.5479, 74.3188),
  india('Hampi', 15.335, 76.46),
  india('Coorg', 12.4244, 75.7382, { aliases: ['Madikeri', 'Kodagu'] }),
  india('Ooty', 11.4102, 76.695, { aliases: ['Udhagamandalam'] }),
  india('Kodaikanal', 10.2381, 77.4892),
  india('Munnar', 10.0889, 77.0595),
  india('Alleppey', 9.4981, 76.3388, { aliases: ['Alappuzha'] }),
  india('Varkala', 8.7379, 76.7163),
  india('Pondicherry', 11.9416, 79.8083, { aliases: ['Puducherry'] }),
  india('Rameswaram', 9.2876, 79.3129),
  india('Kanyakumari', 8.0883, 77.5385),
  india('Mahabaleshwar', 17.9237, 73.6586),
  india('Lonavala', 18.7546, 73.4062),
  india('Araku Valley', 18.3273, 82.8775),
  // East and North East
  india('Darjeeling', 27.041, 88.2663),
  india('Gangtok', 27.3389, 88.6065, { aliases: ['Sikkim'] }),
  india('Shillong', 25.5788, 91.8933, { aliases: ['Meghalaya'] }),
  india('Cherrapunji', 25.2702, 91.7323, { aliases: ['Sohra'] }),
  india('Tawang', 27.586, 91.859),
  india('Ziro', 27.545, 93.829),
  india('Kaziranga', 26.5775, 93.1711),
  india('Puri', 19.8135, 85.8312),
  india('Khajuraho', 24.8318, 79.9199),
  // Islands
  india('Port Blair', 11.6234, 92.7265, { aliases: ['Andaman'] }),
  india('Havelock Island', 11.9761, 92.9876, { aliases: ['Swaraj Dweep'] }),
  india('Lakshadweep', 10.5667, 72.6417, { aliases: ['Kavaratti'] }),
  // Abroad
  abroad('Kathmandu', 'Nepal', 27.7172, 85.324, { aliases: ['Nepal'] }),
  abroad('Pokhara', 'Nepal', 28.2096, 83.9856),
  abroad('Thimphu', 'Bhutan', 27.4728, 89.639, { aliases: ['Bhutan'] }),
  abroad('Paro', 'Bhutan', 27.4305, 89.4133),
  abroad('Colombo', 'Sri Lanka', 6.9271, 79.8612, { aliases: ['Sri Lanka'] }),
  abroad('Malé', 'Maldives', 4.1755, 73.5093, { aliases: ['Male', 'Maldives'] }),
  abroad('Dubai', 'United Arab Emirates', 25.2048, 55.2708, { aliases: ['UAE'] }),
  abroad('Abu Dhabi', 'United Arab Emirates', 24.4539, 54.3773),
  abroad('Doha', 'Qatar', 25.2854, 51.531),
  abroad('Baku', 'Azerbaijan', 40.4093, 49.8671),
  abroad('Almaty', 'Kazakhstan', 43.222, 76.8512),
  abroad('Singapore', 'Singapore', 1.3521, 103.8198),
  abroad('Bangkok', 'Thailand', 13.7563, 100.5018, { aliases: ['Thailand'] }),
  abroad('Phuket', 'Thailand', 7.8804, 98.3923),
  abroad('Bali', 'Indonesia', -8.4095, 115.1889, { aliases: ['Ubud', 'Indonesia'] }),
  abroad('Kuala Lumpur', 'Malaysia', 3.139, 101.6869, { aliases: ['Malaysia'] }),
  abroad('Hanoi', 'Vietnam', 21.0278, 105.8342, { aliases: ['Vietnam'] }),
  abroad('Ho Chi Minh City', 'Vietnam', 10.8231, 106.6297, { aliases: ['Saigon'] }),
  abroad('Hong Kong', 'Hong Kong', 22.3193, 114.1694),
  abroad('Tokyo', 'Japan', 35.6762, 139.6503, { aliases: ['Japan'] }),
  abroad('Seoul', 'South Korea', 37.5665, 126.978, { aliases: ['Korea'] }),
  abroad('Sydney', 'Australia', -33.8688, 151.2093, { aliases: ['Australia'] }),
  abroad('Melbourne', 'Australia', -37.8136, 144.9631),
  abroad('Istanbul', 'Turkey', 41.0082, 28.9784, { aliases: ['Turkey', 'Türkiye'] }),
  abroad('London', 'United Kingdom', 51.5072, -0.1276, { aliases: ['UK', 'England'] }),
  abroad('Paris', 'France', 48.8566, 2.3522, { aliases: ['France'] }),
  abroad('Amsterdam', 'Netherlands', 52.3676, 4.9041),
  abroad('Interlaken', 'Switzerland', 46.6863, 7.8632, { aliases: ['Switzerland'] }),
  abroad('Zurich', 'Switzerland', 47.3769, 8.5417),
  abroad('Rome', 'Italy', 41.9028, 12.4964, { aliases: ['Italy'] }),
  abroad('Barcelona', 'Spain', 41.3874, 2.1686, { aliases: ['Spain'] }),
  abroad('Cairo', 'Egypt', 30.0444, 31.2357, { aliases: ['Egypt'] }),
  abroad('Nairobi', 'Kenya', -1.2921, 36.8219, { aliases: ['Kenya'] }),
  abroad('Cape Town', 'South Africa', -33.9249, 18.4241),
  abroad('New York', 'United States', 40.7128, -74.006, { aliases: ['NYC', 'America', 'USA', 'United States'] }),
  abroad('San Francisco', 'United States', 37.7749, -122.4194),
  abroad('Los Angeles', 'United States', 34.0522, -118.2437, { aliases: ['LA'] }),
  abroad('Toronto', 'Canada', 43.6532, -79.3832, { aliases: ['Canada'] }),
  abroad('Vancouver', 'Canada', 49.2827, -123.1207)
];

const fold = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const INDEX = PLACES.map((place) => ({ place, keys: [place.name, ...(place.aliases || [])].map(fold) }));

/** Up to `limit` places from the list for what's typed: names that start with it first. */
export const suggestPlaces = (query, limit = 6) => {
  const term = fold(query);
  if (!term) return [];
  const scored = [];
  INDEX.forEach(({ place, keys }) => {
    let score = 0;
    keys.forEach((key, index) => {
      const alias = index > 0;
      if (key === term) score = Math.max(score, alias ? 90 : 100);
      else if (key.startsWith(term)) score = Math.max(score, alias ? 60 : 70);
      else if (key.split(/[\s/-]+/).some((word) => word.startsWith(term))) score = Math.max(score, 40);
      else if (term.length > 2 && key.includes(term)) score = Math.max(score, 20);
    });
    if (score) scored.push({ place, score });
  });
  return scored
    .sort((first, second) => second.score - first.score || first.place.name.localeCompare(second.place.name))
    .slice(0, limit)
    .map(({ place }) => ({ place_name: place.name, country: place.country, district: place.district || '', lat: place.lat, lng: place.lng, source: 'list' }));
};

/**
 * The list entry for an exact name (or alias), so typed places get a pin without a search. A full
 * name ("Sahson, Prayagraj, Uttar Pradesh") is looked up by its first part.
 */
export const placeByName = (name) => {
  const find = (value) => {
    const term = fold(value);
    return term ? INDEX.find(({ keys }) => keys.includes(term)) : null;
  };
  const hit = find(name) || (String(name || '').includes(',') ? find(String(name).split(',')[0]) : null);
  return hit ? { place_name: hit.place.name, country: hit.place.country, district: hit.place.district || '', lat: hit.place.lat, lng: hit.place.lng, source: 'list' } : null;
};

// ---------- Nominatim ----------

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const MIN_GAP_MS = 1100;
let lastCall = 0;
let queue = Promise.resolve();
const cache = new Map();

// One request at a time, at least 1.1 s apart.
const politely = (task) => {
  const run = queue.then(async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => { window.setTimeout(resolve, wait); });
    lastCall = Date.now();
    return task();
  });
  queue = run.catch(() => {});
  return run;
};

const getJson = async (url, signal) => {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' }, referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!response.ok) throw new Error(response.status === 429 ? 'Map search is busy. Try again in a minute.' : 'Map search is not available right now.');
  return response.json();
};

const cityOf = (address = {}) => address.city || address.town || address.village || address.hamlet || address.suburb
  || address.county || address.state_district || address.state || '';

const fromResult = (result) => {
  const name = result.name || cityOf(result.address) || String(result.display_name || '').split(',')[0];
  return {
    place_name: String(name || 'Pinned place').trim().slice(0, 120),
    country: String(result.address?.country || '').slice(0, 60),
    lat: Number(Number(result.lat).toFixed(5)),
    lng: Number(Number(result.lon).toFixed(5)),
    detail: String(result.display_name || '').split(',').slice(1, 3).join(',').trim(),
    // What sort of place it is (city, town, state, country...) and its district and state, for the
    // "From" filter and full trip places.
    kind: String(result.addresstype || result.type || ''),
    district: String(result.address?.state_district || result.address?.county || '').replace(/\s+(district|tahsil|tehsil)$/i, '').slice(0, 60),
    state: String(result.address?.state || ''),
    source: 'map'
  };
};

/** Places matching `query` from OpenStreetMap (up to 6). `country` ("in") keeps to one country. */
export const searchPlacesOnline = async (query, { signal, country = '' } = {}) => {
  const term = String(query || '').trim().slice(0, 120);
  if (term.length < 2) return [];
  const key = `s:${country}:${fold(term)}`;
  if (cache.has(key)) return cache.get(key);
  const url = `${NOMINATIM}/search?format=jsonv2&addressdetails=1&limit=6&accept-language=en${country ? `&countrycodes=${country}` : ''}&q=${encodeURIComponent(term)}`;
  const rows = await politely(() => getJson(url, signal));
  const places = (Array.isArray(rows) ? rows : []).map(fromResult).filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng));
  cache.set(key, places);
  return places;
};

/** The town or area at a point on the map. */
export const nameForPoint = async (lat, lng, { signal } = {}) => {
  const key = `r:${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);
  const url = `${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&zoom=10&accept-language=en&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`;
  const result = await politely(() => getJson(url, signal));
  const place = result && !result.error
    ? { ...fromResult({ ...result, name: cityOf(result.address) || result.name }), lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) }
    : { place_name: 'Pinned place', country: '', lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)), source: 'map' };
  cache.set(key, place);
  return place;
};
