// Topic suggestions. A topic is saved as a #hashtag in the caption, so any creator can add their
// own and Search finds it; no fixed list limits them. `category` is the Reels feed category a
// suggestion belongs to (reels/reelCategories.js).
const LISTS = {
  travel: 'Travel WeekendTrip Backpacking BudgetTravel LongWeekend FirstSoloTrip GroupTrip TravelTips PackingList HostelLife Homestay TrainJourney BusJourney AirportDiaries TravelStory HiddenGems OffbeatIndia IncredibleIndia NorthEastDiaries Workation Honeymoon FamilyTrip CollegeTrip MonsoonTravel WinterTravel SummerBreak',
  mountains: 'Mountains Himalayas Manali Kasol SpitiValley Ladakh LehLadakh Kashmir Gulmarg Shimla Kinnaur DharamshalaMcleodganj Tirthan Mussoorie Nainital Auli Sikkim Tawang Munnar Darjeeling SnowTrip Valleys',
  beach: 'Beach Goa Gokarna Varkala Andaman Lakshadweep Pondicherry Konkan Sunsets Surfing ScubaDiving IslandLife',
  trekking: 'Trekking KedarnathTrek TriundTrek HamptaPass Kheerganga ValleyOfFlowers RoopkundTrek SandakphuTrek KudremukhTrek RajmachiTrek NightTrek Camping Bonfire Stargazing HighAltitude TrekGear',
  solo_trip: 'SoloTravel SoloFemaleTravel SlowTravel DigitalNomad',
  road_trip: 'RoadTrip BikeRoadtrip Motorcycling RoyalRide ManaliLehHighway SpitiByRoad CoastalDrive SelfDrive NightDrive HighwayFood ZojiLa KhardungLa CarCamping Cycling',
  food_cafes: 'FoodTrail StreetFood CafeHopping ChaiStops Dhaba LocalCuisine Thali Momos SeafoodTrail Sweets VegetarianTravel FilterCoffee',
  nature_wildlife: 'NatureWalk Wildlife Safari JimCorbett Ranthambore Kaziranga Waterfalls Forests Lakes RiverSide BirdWatching Rafting',
  city_culture: 'CityWalk Heritage Temples Forts Ghats PrayagrajGhats Varanasi Ayodhya Jaipur Udaipur Hampi Khajuraho Delhi Mumbai Bengaluru Lucknow Kolkata Festivals KumbhMela Diwali Holi Pilgrimage CharDham Museums Markets Architecture',
  photography: 'Photography MobilePhotography Astrophotography DroneViews GoldenHour PortraitsOnTheRoad TravelFilm',
  lifestyle: 'Lifestyle Fitness Yoga Wellness Minimalism Journaling Friends CampfireMusic PetsOnTour SustainableTravel'
};

export const TOPICS = Object.entries(LISTS).flatMap(([category, list]) => list.split(' ').map((tag) => ({ tag, category })));

/** "bike road trip" or "#Bike Roadtrip!" as a hashtag's words: BikeRoadTrip. Letters, marks, digits, _. */
export const toTag = (text) => String(text || '').split(/\s+/)
  .map((word) => word.replace(/[^\p{L}\p{M}\p{N}_]/gu, ''))
  .filter(Boolean)
  .map((word, index, words) => (words.length > 1 || index ? word[0].toUpperCase() + word.slice(1) : word))
  .join('')
  .slice(0, 40);

export const findTopics = (text, limit = 12) => {
  const term = toTag(text).toLowerCase();
  if (!term) return TOPICS.slice(0, limit);
  const starts = TOPICS.filter((item) => item.tag.toLowerCase().startsWith(term));
  const holds = TOPICS.filter((item) => !starts.includes(item) && item.tag.toLowerCase().includes(term));
  return [...starts, ...holds].slice(0, limit);
};

const TAG = /(^|\s)#([\p{L}\p{M}\p{N}_]+)/gu;
export const topicsIn = (caption) => [...String(caption || '').matchAll(TAG)].map((match) => match[2]);
export const addTopic = (caption, tag) => {
  if (topicsIn(caption).some((item) => item.toLowerCase() === tag.toLowerCase())) return caption;
  return `${String(caption || '').trimEnd()}${caption?.trim() ? ' ' : ''}#${tag}`;
};
export const removeTopic = (caption, tag) => String(caption || '')
  .replace(TAG, (all, lead, found) => (found.toLowerCase() === tag.toLowerCase() ? lead : all))
  .replace(/[ \t]{2,}/g, ' ').trim();
