// Weekend routes, without pictures so the build can read them too (vite.config.js writes the
// pre-rendered page). Road distances are from the OSRM road router (December 2026); hill roads are
// timed at 45 km/h and others at 55 km/h.
const route = (to, km, days, photo, line, hill = false, alt = to) => ({ to, km, days, photo, line, hill, alt });

export const ROUTES = [
  {
    from: 'Delhi NCR',
    routes: [
      route('Kasol', 517, 3, 'kasol', 'Riverside cafés and the Parvati valley.', true, 'Buildings above the Parvati river at Manikaran, near Kasol'),
      route('Manali', 536, 4, 'manali', 'Snow views, Old Manali and a long mountain drive.', true, 'Snow peaks above a slope near Manali'),
      route('Rishikesh', 245, 2, 'rishikesh', 'Rafting and an evening by the Ganga.', false, 'A suspension bridge over the Ganga at Rishikesh'),
      route('Jaipur', 285, 2, 'jaipur', 'Old city lanes, forts and good food.', false, 'The Hawa Mahal in Jaipur')
    ]
  },
  {
    from: 'Prayagraj',
    routes: [
      route('Varanasi', 121, 2, 'varanasi', 'Ghats at sunrise and the evening aarti.', false, 'Boats along the ghats of Varanasi'),
      route('Ayodhya', 167, 2, 'plains', 'A temple town across the plains.', false, 'Mustard fields on the north Indian plains'),
      route('Khajuraho', 260, 2, 'plains', 'Stone temples a few hours south.', false, 'Mustard fields on the north Indian plains')
    ]
  },
  {
    from: 'Mumbai',
    routes: [
      route('Goa', 540, 3, 'goa', 'Beaches, shacks and a coast road.', false, 'Palm trees over the sea in Goa'),
      route('Udaipur', 700, 3, 'udaipur', 'Lake evenings and palace views.', false, 'Sunset behind a lake palace in Udaipur')
    ]
  },
  {
    from: 'Bengaluru',
    routes: [
      route('Coorg', 254, 2, 'coorg', 'Coffee estates and misty hills.', true, 'Green hills in Coorg'),
      route('Ooty', 296, 2, 'ooty', 'Tea gardens in the Nilgiris.', true, 'Tea gardens near Ooty'),
      route('Hampi', 338, 2, 'hampi', 'Boulders, temples and slow sunsets.', false, 'A temple gateway below a boulder hill at Hampi'),
      route('Pondicherry', 334, 2, 'pondicherry', 'Yellow streets and a sea-facing walk.', false, 'A yellow colonial house in Pondicherry')
    ]
  },
  {
    from: 'Pune',
    routes: [
      route('Goa', 472, 3, 'goa', 'Beaches, shacks and a coast road.', false, 'Palm trees over the sea in Goa'),
      route('Hampi', 531, 3, 'hampi', 'Boulders, temples and slow sunsets.', false, 'A temple gateway below a boulder hill at Hampi')
    ]
  },
  {
    from: 'Lucknow',
    routes: [
      route('Nainital', 389, 3, 'nainital', 'A lake town in the Kumaon hills.', true, 'A lake and village in the hills near Nainital'),
      route('Agra', 333, 2, 'agra', 'The Taj at first light.', false, 'The Taj Mahal and its long pool'),
      route('Ayodhya', 135, 1, 'plains', 'There and back in a day.', false, 'Mustard fields on the north Indian plains')
    ]
  }
];

export const driveHours = ({ km, hill }) => Math.max(1, Math.round((km / (hill ? 45 : 55)) * 2) / 2);

export const MAX_PEOPLE = 8;
// A rough budget estimate, not a quote: fuel for a shared car, a homestay or hostel twin room per
// night, and dhaba meals per person per day. The page shows these assumptions next to the number.
export const RATES = { car: 7, bigCar: 9.5, van: 13, room: 800, food: 235 };
export const perKm = (people) => (people > 6 ? RATES.van : people > 4 ? RATES.bigCar : RATES.car);
export const vehicleFor = (people) => (people > 6 ? 'traveller van' : people > 4 ? 'big car' : 'car');
const rupees = (value) => Math.round(value / 100) * 100;

export function splitEstimate({ km, days }, people) {
  const travel = (km * 2 * perKm(people)) / people;
  const stay = (Math.ceil(people / 2) * RATES.room * Math.max(0, days - 1)) / people;
  const food = RATES.food * days;
  return { travel: rupees(travel), stay: rupees(stay), food: rupees(food), total: rupees(travel) + rupees(stay) + rupees(food) };
}
