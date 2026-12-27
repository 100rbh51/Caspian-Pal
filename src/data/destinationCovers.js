// Landmark cover photos for trips, places and destination tiles, used when a host hasn't added a
// photo of their own. Each place gets a photo of its best known landmark: Sukhna Lake for
// Chandigarh, Christ Church for Shimla, the Taj Mahal for Agra, the Sangam for Prayagraj and its
// towns. A place we don't know falls back to a photo that fits its ground: its region's, its
// state's (from the built-in place list), or the plains. Snow and mountain photos are only for hill
// places, so a town on the Gangetic plain like Sahson never gets a Himalayan peak. The photo is
// picked from the name, so the same place always shows the same one.
//
// Every picture ships with the app (800x500 WebP) and loads only when a card scrolls near the
// screen. Photos from Pexels, free to use under the Pexels licence (pexels.com/photo/<id>):
//   agra 3881104 · amritsar 16448130 · andaman 37949751 · auli 13001517 · bali 2166559
//   bangkok 28969346 · bhutan 17898806 · chandigarh 31103717 · chopta 19877300 · coorg 38573596
//   darjeeling 33736751 · delhi 18296157 · dubai 1537493 · gangtok 30733687 · goa 35916766
//   gulmarg 11024977 · hampi 14721497 · himachal 29494184 · hyderabad 34083889 · jaipur 19149591
//   jaisalmer 17374445 · kasol 29494585 · kathmandu 34457744 · kedarnath 15031440 · kerala 37646931
//   kolkata 39219236 · kutch 19220904 · ladakh 32909865 · london 32690491 · madurai 14179203
//   maldives 28408499 · manali 36721862 · meghalaya 34182421 · mumbai 37147538 · munnar 22644810
//   mussoorie 35187291 · mysore 5480518 · nainital 16829036 · ooty 16442049 · paris 1461974
//   pondicherry 33836391 · rajasthan 33689320 · rishikesh 36123978 · road 38315404
//   shimla 5238342 · singapore 777059 · spiti 31346709 · srilanka 13391116 · srinagar 41016017
//   switzerland 14699769 · udaipur 15828300 · varanasi 34741303 · prayagraj 30218191
//   plains-mustard 40436652 · plains-fields 30328188
import agra from '../assets/covers/agra.webp';
import amritsar from '../assets/covers/amritsar.webp';
import andaman from '../assets/covers/andaman.webp';
import auli from '../assets/covers/auli.webp';
import bali from '../assets/covers/bali.webp';
import bangkok from '../assets/covers/bangkok.webp';
import bhutan from '../assets/covers/bhutan.webp';
import chandigarh from '../assets/covers/chandigarh.webp';
import chopta from '../assets/covers/chopta.webp';
import coorg from '../assets/covers/coorg.webp';
import darjeeling from '../assets/covers/darjeeling.webp';
import delhi from '../assets/covers/delhi.webp';
import dubai from '../assets/covers/dubai.webp';
import gangtok from '../assets/covers/gangtok.webp';
import goa from '../assets/covers/goa.webp';
import gulmarg from '../assets/covers/gulmarg.webp';
import hampi from '../assets/covers/hampi.webp';
import himachal from '../assets/covers/himachal.webp';
import hyderabad from '../assets/covers/hyderabad.webp';
import jaipur from '../assets/covers/jaipur.webp';
import jaisalmer from '../assets/covers/jaisalmer.webp';
import kasol from '../assets/covers/kasol.webp';
import kathmandu from '../assets/covers/kathmandu.webp';
import kedarnath from '../assets/covers/kedarnath.webp';
import kerala from '../assets/covers/kerala.webp';
import kolkata from '../assets/covers/kolkata.webp';
import kutch from '../assets/covers/kutch.webp';
import ladakh from '../assets/covers/ladakh.webp';
import london from '../assets/covers/london.webp';
import madurai from '../assets/covers/madurai.webp';
import maldives from '../assets/covers/maldives.webp';
import manali from '../assets/covers/manali.webp';
import meghalaya from '../assets/covers/meghalaya.webp';
import mumbai from '../assets/covers/mumbai.webp';
import munnar from '../assets/covers/munnar.webp';
import mussoorie from '../assets/covers/mussoorie.webp';
import mysore from '../assets/covers/mysore.webp';
import nainital from '../assets/covers/nainital.webp';
import ooty from '../assets/covers/ooty.webp';
import paris from '../assets/covers/paris.webp';
import plainsFields from '../assets/covers/plains-fields.webp';
import plainsMustard from '../assets/covers/plains-mustard.webp';
import pondicherry from '../assets/covers/pondicherry.webp';
import prayagraj from '../assets/covers/prayagraj.webp';
import rajasthan from '../assets/covers/rajasthan.webp';
import rishikesh from '../assets/covers/rishikesh.webp';
import road from '../assets/covers/road.webp';
import shimla from '../assets/covers/shimla.webp';
import singapore from '../assets/covers/singapore.webp';
import spiti from '../assets/covers/spiti.webp';
import srilanka from '../assets/covers/srilanka.webp';
import srinagar from '../assets/covers/srinagar.webp';
import switzerland from '../assets/covers/switzerland.webp';
import udaipur from '../assets/covers/udaipur.webp';
import varanasi from '../assets/covers/varanasi.webp';
import { placeByName } from '../placeSearch';
import { stateOf } from '../originFilter';

// Places with a landmark of their own. Checked against the place name (before the first comma)
// first, then against the whole destination, so "Manali, Himachal Pradesh" is Manali.
const LANDMARKS = [
  ['chandigarh', chandigarh, ['chandigarh', 'sukhna', 'rock garden', 'चंडीगढ़']],
  ['shimla', shimla, ['shimla', 'simla', 'kufri', 'mashobra', 'शिमला']],
  ['manali', manali, ['manali', 'solang', 'rohtang', 'atal tunnel', 'old manali', 'मनाली']],
  ['kasol', kasol, ['kasol', 'parvati valley', 'manikaran', 'tosh', 'malana', 'kheerganga', 'कसोल']],
  ['spiti', spiti, ['spiti', 'kaza', 'key monastery', 'kibber', 'tabo', 'nako', 'chandratal', 'langza', 'dhankar', 'स्पीति']],
  ['rishikesh', rishikesh, ['rishikesh', 'laxman jhula', 'lakshman jhula', 'ram jhula', 'shivpuri', 'ऋषिकेश']],
  ['nainital', nainital, ['nainital', 'naini tal', 'bhimtal', 'sattal', 'नैनीताल']],
  ['mussoorie', mussoorie, ['mussoorie', 'landour', 'मसूरी']],
  ['kedarnath', kedarnath, ['kedarnath', 'badrinath', 'char dham', 'chardham', 'kedar', 'केदारनाथ']],
  ['auli', auli, ['auli', 'joshimath', 'औली']],
  ['chopta', chopta, ['chopta', 'tungnath', 'chandrashila', 'kedarkantha', 'valley of flowers', 'har ki dun']],
  ['ladakh', ladakh, ['ladakh', 'leh', 'pangong', 'nubra', 'zanskar', 'tso moriri', 'turtuk', 'hanle', 'kargil', 'लद्दाख', 'लेह']],
  ['srinagar', srinagar, ['srinagar', 'dal lake', 'श्रीनगर']],
  ['gulmarg', gulmarg, ['gulmarg', 'sonmarg', 'pahalgam', 'गुलमर्ग']],
  ['delhi', delhi, ['delhi', 'new delhi', 'india gate', 'दिल्ली']],
  ['agra', agra, ['agra', 'taj mahal', 'आगरा']],
  ['jaipur', jaipur, ['jaipur', 'hawa mahal', 'amer', 'amber fort', 'जयपुर']],
  ['udaipur', udaipur, ['udaipur', 'pichola', 'उदयपुर']],
  ['jaisalmer', jaisalmer, ['jaisalmer', 'sam sand dunes', 'जैसलमेर']],
  ['varanasi', varanasi, ['varanasi', 'banaras', 'benaras', 'kashi', 'वाराणसी', 'बनारस']],
  ['prayagraj', prayagraj, ['prayagraj', 'allahabad', 'sangam', 'triveni', 'jhusi', 'naini', 'phaphamau', 'प्रयागराज', 'इलाहाबाद']],
  ['amritsar', amritsar, ['amritsar', 'golden temple', 'wagah', 'अमृतसर']],
  ['mumbai', mumbai, ['mumbai', 'bombay', 'marine drive', 'मुंबई']],
  ['goa', goa, ['goa', 'palolem', 'baga', 'anjuna', 'calangute', 'vagator', 'arambol', 'morjim', 'panaji', 'गोवा']],
  ['munnar', munnar, ['munnar', 'मुन्नार']],
  ['kerala', kerala, ['alleppey', 'alappuzha', 'kumarakom', 'backwaters', 'kerala', 'केरल']],
  ['kolkata', kolkata, ['kolkata', 'calcutta', 'howrah', 'कोलकाता']],
  ['darjeeling', darjeeling, ['darjeeling', 'दार्जिलिंग']],
  ['gangtok', gangtok, ['gangtok', 'sikkim', 'tsomgo', 'nathula', 'lachung', 'zuluk', 'गंगटोक']],
  ['meghalaya', meghalaya, ['meghalaya', 'shillong', 'cherrapunji', 'sohra', 'mawlynnong', 'dawki', 'nongriat']],
  ['hampi', hampi, ['hampi', 'हम्पी']],
  ['mysore', mysore, ['mysore', 'mysuru', 'मैसूर']],
  ['pondicherry', pondicherry, ['pondicherry', 'puducherry', 'pondy', 'auroville']],
  ['ooty', ooty, ['ooty', 'udhagamandalam', 'nilgiri', 'coonoor', 'ऊटी']],
  ['coorg', coorg, ['coorg', 'kodagu', 'madikeri', 'chikmagalur']],
  ['madurai', madurai, ['madurai', 'meenakshi']],
  ['andaman', andaman, ['andaman', 'havelock', 'swaraj dweep', 'neil island', 'port blair', 'radhanagar']],
  ['hyderabad', hyderabad, ['hyderabad', 'charminar', 'हैदराबाद']],
  ['kutch', kutch, ['kutch', 'rann', 'bhuj', 'dholavira']],
  ['dubai', dubai, ['dubai', 'abu dhabi', 'uae', 'दुबई']],
  ['bali', bali, ['bali', 'ubud', 'indonesia']],
  ['bangkok', bangkok, ['bangkok', 'thailand', 'phuket', 'pattaya', 'krabi', 'chiang mai']],
  ['singapore', singapore, ['singapore', 'सिंगापुर']],
  ['kathmandu', kathmandu, ['kathmandu', 'nepal', 'pokhara', 'boudhanath', 'नेपाल']],
  ['bhutan', bhutan, ['bhutan', 'paro', 'thimphu', 'punakha', 'भूटान']],
  ['maldives', maldives, ['maldives', 'male atoll', 'मालदीव']],
  ['srilanka', srilanka, ['sri lanka', 'srilanka', 'sigiriya', 'colombo', 'kandy', 'ella']],
  ['paris', paris, ['paris', 'france', 'पेरिस']],
  ['london', london, ['london', 'england', 'united kingdom', 'लंदन']],
  ['switzerland', switzerland, ['switzerland', 'swiss', 'interlaken', 'zurich', 'lucerne', 'zermatt', 'geneva']]
];

// Regions, for places that have no landmark photo yet. Each lists photos of the region only, and
// a place always gets the same one.
const REGIONS = [
  [['himachal', 'kullu', 'kinnaur', 'chitkul', 'sangla', 'kalpa', 'bir', 'billing', 'dalhousie', 'kasauli', 'jibhi', 'dharamshala', 'mcleod', 'dharamkot', 'triund', 'palampur', 'lahaul', 'keylong', 'sissu', 'mandi', 'chamba'], [himachal, manali]],
  // Uttarakhand's towns on the plains come before the hills.
  [['haridwar', 'roorkee', 'haldwani', 'rudrapur', 'kashipur'], [rishikesh, plainsFields]],
  [['uttarakhand', 'dehradun', 'lansdowne', 'corbett', 'almora', 'ranikhet', 'munsiyari', 'gangotri', 'yamunotri', 'harsil', 'binsar', 'kausani', 'chakrata', 'uttarkashi'], [chopta, mussoorie]],
  [['kashmir', 'jammu', 'doodhpathri', 'yusmarg', 'gurez', 'kishtwar'], [srinagar, gulmarg]],
  [['rajasthan', 'jodhpur', 'pushkar', 'bikaner', 'mount abu', 'chittorgarh', 'ranthambore', 'ajmer', 'bundi', 'kumbhalgarh'], [rajasthan, jaisalmer]],
  [['kochi', 'cochin', 'varkala', 'kovalam', 'wayanad', 'thekkady', 'trivandrum', 'thiruvananthapuram', 'kozhikode', 'vagamon'], [kerala, munnar]],
  [['tamil nadu', 'chennai', 'kanyakumari', 'rameswaram', 'kodaikanal', 'yercaud', 'thanjavur', 'tirupati', 'mahabalipuram'], [madurai, ooty]],
  [['karnataka', 'bengaluru', 'bangalore', 'gokarna', 'udupi', 'badami'], [coorg, hampi]],
  [['assam', 'guwahati', 'kaziranga', 'arunachal', 'tawang', 'ziro', 'nagaland', 'manipur', 'mizoram', 'tripura'], [meghalaya, gangtok, darjeeling]],
  [['beach', 'island', 'coast', 'puri', 'digha', 'diu', 'daman', 'lakshadweep', 'alibaug'], [goa, andaman]],
  [['uttar pradesh', 'mathura', 'vrindavan', 'ayodhya', 'lucknow', 'kanpur', 'gorakhpur', 'meerut', 'bareilly', 'aligarh', 'jhansi', 'bihar', 'patna', 'gaya'], [plainsMustard, plainsFields, varanasi]],
  [['gujarat', 'ahmedabad', 'dwarka', 'somnath', 'gir', 'statue of unity'], [kutch]],
  [['punjab', 'ludhiana', 'jalandhar', 'patiala'], [amritsar]]
];

// The plains: fields and the riverside, for places in plains states and places we know nothing about.
const PLAINS = [plainsMustard, plainsFields, varanasi];

// A state's photos, for listed places that have no landmark or region words of their own. Hill
// states get hills; everything else gets its own region's photos or the plains, never snow.
const STATE_POOLS = {
  'Himachal Pradesh': [himachal, manali],
  Uttarakhand: [chopta, mussoorie, rishikesh],
  'Jammu and Kashmir': [srinagar, gulmarg],
  Ladakh: [ladakh, road],
  Sikkim: [gangtok],
  'Arunachal Pradesh': [meghalaya, gangtok],
  Meghalaya: [meghalaya],
  Rajasthan: [rajasthan, jaisalmer],
  Gujarat: [kutch],
  Punjab: [amritsar],
  Kerala: [kerala, munnar],
  'Tamil Nadu': [madurai],
  Karnataka: [hampi, coorg],
  Goa: [goa],
  Maharashtra: [mumbai],
  'West Bengal': [kolkata],
  'Andaman and Nicobar Islands': [andaman]
};

const normalise = (value) => String(value || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();

// Whole words for Latin names ("leh" must not match "lehenga"); a plain search for other scripts.
const hasWord = (text, word) => {
  if (!/^[a-z0-9 .'-]+$/.test(word)) return text.includes(word);
  let from = text.indexOf(word);
  while (from !== -1) {
    const before = from === 0 ? '' : text[from - 1];
    const after = text[from + word.length] || '';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    from = text.indexOf(word, from + 1);
  }
  return false;
};

// FNV-1a, so the same name always picks the same photo.
const hashOf = (text) => {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const landmarkIn = (text) => LANDMARKS.find(([, , words]) => words.some((word) => hasWord(text, word)));

/**
 * The cover photo for a trip to `destination` ("Manali, Himachal Pradesh"). `origin` is used only
 * when there is no destination. Returns a bundled image URL.
 */
export function getDestinationCoverUrl(destination, origin = '') {
  const full = normalise(destination) || normalise(origin);
  if (!full) return PLAINS[0];
  const place = full.split(',')[0].trim();
  // A listed town counts as its district too: Sahson is in Prayagraj.
  const listed = placeByName(place);
  const district = normalise(listed?.district);
  const landmark = landmarkIn(place) || landmarkIn(full) || (district ? landmarkIn(district) : null);
  if (landmark) return landmark[1];
  const region = REGIONS.find(([words]) => words.some((word) => hasWord(full, word)));
  const state = listed ? stateOf({ name: listed.place_name })?.name : '';
  const pool = region ? region[1] : (STATE_POOLS[state] || PLAINS);
  return pool[hashOf(place || full) % pool.length];
}

/** The landmark key for a destination, or '' when it falls back to a region or landscape. */
export function destinationLandmarkKey(destination) {
  const full = normalise(destination);
  if (!full) return '';
  const place = full.split(',')[0].trim();
  const district = normalise(placeByName(place)?.district);
  return (landmarkIn(place) || landmarkIn(full) || (district ? landmarkIn(district) : null))?.[0] || '';
}
