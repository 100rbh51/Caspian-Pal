// The routes with their photos (bundled; Pexels licence, ids in src/data/destinationCovers.js).
import agra from '../assets/covers/agra.webp';
import coorg from '../assets/covers/coorg.webp';
import goa from '../assets/covers/goa.webp';
import hampi from '../assets/covers/hampi.webp';
import jaipur from '../assets/covers/jaipur.webp';
import kasol from '../assets/covers/kasol.webp';
import manali from '../assets/covers/manali.webp';
import nainital from '../assets/covers/nainital.webp';
import ooty from '../assets/covers/ooty.webp';
import pondicherry from '../assets/covers/pondicherry.webp';
import rishikesh from '../assets/covers/rishikesh.webp';
import udaipur from '../assets/covers/udaipur.webp';
import varanasi from '../assets/covers/varanasi.webp';
import plains from '../assets/covers/plains-mustard.webp';
import { ROUTES } from './routeData';

export * from './routeData';

const PHOTOS = { agra, coorg, goa, hampi, jaipur, kasol, manali, nainital, ooty, pondicherry, rishikesh, udaipur, varanasi, plains };

export const CITIES = ROUTES.map((city) => ({ ...city, routes: city.routes.map((item) => ({ ...item, photo: PHOTOS[item.photo] })) }));
