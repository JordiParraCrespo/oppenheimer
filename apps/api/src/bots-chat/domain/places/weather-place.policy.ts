import { SPANISH_MUNICIPALITIES } from './spanish-municipalities.data';

/**
 * Where a `weather_forecast` call asks about. A Spanish municipality is
 * resolved here, with no network: the catalogue is every municipality
 * AEMET forecasts for, by its INE code, as AEMET's own municipality pages
 * list them (`spanish-municipalities.data.ts`, 8 124 of them). A place anywhere
 * else is looked up in a gazetteer, and {@link pickWorldPlace} decides what
 * it found. Either way, a name several places share is never guessed: the
 * call answers the candidates, and the model asks which.
 */

/** A province: its name, the AEMET warnings region (`AFAC<nn>`) it sits in, and its clock. */
interface Province {
  name: string;
  aliases?: readonly string[];
  region: string;
  timeZone: string;
}

const MAINLAND = 'Europe/Madrid';
const CANARY = 'Atlantic/Canary';
const CEUTA = 'Africa/Ceuta';

/**
 * By the INE province code, the first two digits of a municipality's. The
 * regions are the warnings feeds AEMET publishes per autonomous community
 * (`CAP_AFAC<nn>_RSS.xml`), whose warning zones are `<region><province><zone>`.
 */
const PROVINCES: Readonly<Record<string, Province>> = {
  '01': { name: 'Araba/Álava', aliases: ['alava', 'araba'], region: '75', timeZone: MAINLAND },
  '02': { name: 'Albacete', region: '68', timeZone: MAINLAND },
  '03': {
    name: 'Alacant/Alicante',
    aliases: ['alicante', 'alacant'],
    region: '77',
    timeZone: MAINLAND,
  },
  '04': { name: 'Almería', region: '61', timeZone: MAINLAND },
  '05': { name: 'Ávila', region: '67', timeZone: MAINLAND },
  '06': { name: 'Badajoz', region: '70', timeZone: MAINLAND },
  '07': {
    name: 'Illes Balears',
    aliases: ['baleares', 'islas baleares', 'balears'],
    region: '64',
    timeZone: MAINLAND,
  },
  '08': { name: 'Barcelona', region: '69', timeZone: MAINLAND },
  '09': { name: 'Burgos', region: '67', timeZone: MAINLAND },
  '10': { name: 'Cáceres', region: '70', timeZone: MAINLAND },
  '11': { name: 'Cádiz', region: '61', timeZone: MAINLAND },
  '12': {
    name: 'Castelló/Castellón',
    aliases: ['castellon', 'castello'],
    region: '77',
    timeZone: MAINLAND,
  },
  '13': { name: 'Ciudad Real', region: '68', timeZone: MAINLAND },
  '14': { name: 'Córdoba', region: '61', timeZone: MAINLAND },
  '15': { name: 'A Coruña', aliases: ['la coruna', 'coruna'], region: '71', timeZone: MAINLAND },
  '16': { name: 'Cuenca', region: '68', timeZone: MAINLAND },
  '17': { name: 'Girona', aliases: ['gerona'], region: '69', timeZone: MAINLAND },
  '18': { name: 'Granada', region: '61', timeZone: MAINLAND },
  '19': { name: 'Guadalajara', region: '68', timeZone: MAINLAND },
  '20': { name: 'Gipuzkoa', aliases: ['guipuzcoa'], region: '75', timeZone: MAINLAND },
  '21': { name: 'Huelva', region: '61', timeZone: MAINLAND },
  '22': { name: 'Huesca', region: '62', timeZone: MAINLAND },
  '23': { name: 'Jaén', region: '61', timeZone: MAINLAND },
  '24': { name: 'León', region: '67', timeZone: MAINLAND },
  '25': { name: 'Lleida', aliases: ['lerida'], region: '69', timeZone: MAINLAND },
  '26': { name: 'La Rioja', aliases: ['rioja'], region: '76', timeZone: MAINLAND },
  '27': { name: 'Lugo', region: '71', timeZone: MAINLAND },
  '28': { name: 'Madrid', region: '72', timeZone: MAINLAND },
  '29': { name: 'Málaga', region: '61', timeZone: MAINLAND },
  '30': { name: 'Murcia', region: '73', timeZone: MAINLAND },
  '31': { name: 'Navarra', aliases: ['nafarroa'], region: '74', timeZone: MAINLAND },
  '32': { name: 'Ourense', aliases: ['orense'], region: '71', timeZone: MAINLAND },
  '33': { name: 'Asturias', region: '63', timeZone: MAINLAND },
  '34': { name: 'Palencia', region: '67', timeZone: MAINLAND },
  '35': { name: 'Las Palmas', aliases: ['gran canaria'], region: '65', timeZone: CANARY },
  '36': { name: 'Pontevedra', region: '71', timeZone: MAINLAND },
  '37': { name: 'Salamanca', region: '67', timeZone: MAINLAND },
  '38': { name: 'Santa Cruz de Tenerife', aliases: ['tenerife'], region: '65', timeZone: CANARY },
  '39': { name: 'Cantabria', region: '66', timeZone: MAINLAND },
  '40': { name: 'Segovia', region: '67', timeZone: MAINLAND },
  '41': { name: 'Sevilla', region: '61', timeZone: MAINLAND },
  '42': { name: 'Soria', region: '67', timeZone: MAINLAND },
  '43': { name: 'Tarragona', region: '69', timeZone: MAINLAND },
  '44': { name: 'Teruel', region: '62', timeZone: MAINLAND },
  '45': { name: 'Toledo', region: '68', timeZone: MAINLAND },
  '46': { name: 'València/Valencia', aliases: ['valencia'], region: '77', timeZone: MAINLAND },
  '47': { name: 'Valladolid', region: '67', timeZone: MAINLAND },
  '48': { name: 'Bizkaia', aliases: ['vizcaya'], region: '75', timeZone: MAINLAND },
  '49': { name: 'Zamora', region: '67', timeZone: MAINLAND },
  '50': { name: 'Zaragoza', region: '62', timeZone: MAINLAND },
  '51': { name: 'Ceuta', region: '78', timeZone: CEUTA },
  '52': { name: 'Melilla', region: '79', timeZone: CEUTA },
};

/** One municipality AEMET forecasts for. */
export interface WeatherPlace {
  source: 'aemet';
  /** The INE code, five digits: AEMET's id for the municipality. */
  id: string;
  name: string;
  provinceCode: string;
  province: string;
  /** The AEMET warnings region the province sits in (`AFAC<region>`). */
  warningRegion: string;
  /** The IANA zone the municipality's clocks keep: the Canaries are an hour behind. */
  timeZone: string;
}

/** A place outside Spain, as a gazetteer found it: where it is, and the clock it keeps. */
export interface WorldWeatherPlace {
  source: 'world';
  /** The gazetteer's id for it (GeoNames). */
  id: string;
  name: string;
  /** Every name the lookup knew it by, one per language asked ("Lisbon", "Lisboa"). */
  names: readonly string[];
  /** Its postcodes, when the gazetteer gave them: in Spain the first two digits are the province. */
  postcodes: readonly string[];
  /** Its first-level region (a state, a district), when the gazetteer gave one. */
  area: string | null;
  country: string;
  /** ISO 3166-1 alpha-2, as the gazetteer gave it. */
  countryCode: string | null;
  latitude: number;
  longitude: number;
  timeZone: string;
  population: number | null;
}

export type AnyWeatherPlace = WeatherPlace | WorldWeatherPlace;

/** What a place's name resolved to: one place, the candidates to ask between, or nothing. */
export type PlaceResolution<P> =
  | { kind: 'place'; place: P }
  | { kind: 'ambiguous'; candidates: readonly P[] }
  | { kind: 'unknown'; suggestions: readonly P[] };

export type WeatherPlaceResolution = PlaceResolution<WeatherPlace>;

/** The most candidates or suggestions an answer lists. */
export const PLACE_CHOICES_MAX = 8;

/** Lower case, no accents, punctuation as spaces: "L'Hospitalet" and "l hospitalet" are one name. */
export function normalizePlaceName(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Every way a catalogue name is written: as AEMET writes it ("Coruña, A"),
 * with its article in front ("A Coruña"), and each side of a bilingual name
 * ("Alacant/Alicante").
 */
function spellingsOf(name: string): string[] {
  const spellings = new Set<string>();
  for (const side of [name, ...name.split('/')]) {
    spellings.add(normalizePlaceName(side));
    const article = /^(.*), ([^,]+)$/.exec(side);
    const rest = article?.[1];
    const lead = article?.[2];
    if (rest && lead) {
      const joiner = /'$/.test(lead) ? '' : ' ';
      spellings.add(normalizePlaceName(`${lead}${joiner}${rest}`));
    }
  }
  spellings.delete('');
  return [...spellings];
}

function placeOf(id: string, name: string): WeatherPlace | null {
  const provinceCode = id.slice(0, 2);
  const province = PROVINCES[provinceCode];
  if (!province) return null;
  return {
    source: 'aemet',
    id,
    name,
    provinceCode,
    province: province.name,
    warningRegion: province.region,
    timeZone: province.timeZone,
  };
}

interface Catalogue {
  byId: Map<string, WeatherPlace>;
  bySpelling: Map<string, WeatherPlace[]>;
  provinceBySpelling: Map<string, string>;
}

let catalogue: Catalogue | null = null;

/** Built once, on the first call: 8 124 names and their spellings. */
function catalogueOf(): Catalogue {
  if (catalogue) return catalogue;
  const byId = new Map<string, WeatherPlace>();
  const bySpelling = new Map<string, WeatherPlace[]>();
  for (const [id, name] of Object.entries(SPANISH_MUNICIPALITIES)) {
    const place = placeOf(id, name);
    if (!place) continue;
    byId.set(id, place);
    for (const spelling of spellingsOf(name)) {
      const list = bySpelling.get(spelling) ?? [];
      list.push(place);
      bySpelling.set(spelling, list);
    }
  }
  const provinceBySpelling = new Map<string, string>();
  for (const [code, province] of Object.entries(PROVINCES)) {
    for (const spelling of [...spellingsOf(province.name), ...(province.aliases ?? [])]) {
      provinceBySpelling.set(normalizePlaceName(spelling), code);
    }
  }
  catalogue = { byId, bySpelling, provinceBySpelling };
  return catalogue;
}

/** Splits "Mieres, Asturias" or "Mieres (Asturias)" into the name and a province code, when the tail is one. */
function withProvince(
  text: string,
  provinces: Map<string, string>,
): { name: string; provinceCode: string } | null {
  const match = /^(.+?)\s*(?:\(([^()]+)\)|,\s*([^,]+))\s*$/.exec(text);
  if (!match) return null;
  const [, name, inParens, afterComma] = match;
  const provinceCode = provinces.get(normalizePlaceName(inParens ?? afterComma ?? ''));
  return name && provinceCode ? { name, provinceCode } : null;
}

/** The places whose name starts with what was asked, for an answer that found nothing. */
function suggestionsFor(spelling: string, places: Catalogue): WeatherPlace[] {
  if (spelling.length < 3) return [];
  const found = new Map<string, WeatherPlace>();
  for (const [candidate, list] of places.bySpelling) {
    if (!candidate.startsWith(spelling)) continue;
    for (const place of list) found.set(place.id, place);
    if (found.size >= PLACE_CHOICES_MAX) break;
  }
  return [...found.values()].slice(0, PLACE_CHOICES_MAX);
}

/**
 * The municipality a call names: a five-digit INE code, or a name, with an
 * optional province after a comma or in brackets. The whole text is tried
 * as a name first, since AEMET's own names carry commas ("Zarza, La").
 */
export function resolveWeatherPlace(location: string): WeatherPlaceResolution {
  const places = catalogueOf();
  const text = location.trim().replace(/,?\s*(spain|espana|españa)$/i, '');
  if (/^\d{5}$/.test(text)) {
    const place = places.byId.get(text);
    return place ? { kind: 'place', place } : { kind: 'unknown', suggestions: [] };
  }
  const whole = places.bySpelling.get(normalizePlaceName(text)) ?? [];
  const qualified = withProvince(text, places.provinceBySpelling);
  const narrowed = qualified
    ? (places.bySpelling.get(normalizePlaceName(qualified.name)) ?? []).filter(
        (place) => place.provinceCode === qualified.provinceCode,
      )
    : [];
  const matches = whole.length === 1 ? whole : narrowed.length > 0 ? narrowed : whole;
  const [only] = matches;
  if (matches.length === 1 && only) return { kind: 'place', place: only };
  if (matches.length > 1) {
    return { kind: 'ambiguous', candidates: matches.slice(0, PLACE_CHOICES_MAX) };
  }
  return {
    kind: 'unknown',
    suggestions: suggestionsFor(normalizePlaceName(qualified?.name ?? text), places),
  };
}

/**
 * How much larger the best-known place of a name must be than the next for
 * the name alone to mean it: "Paris" is the one in France (2.1 million
 * against 25 000 in Texas), "Springfield" is several towns of a size.
 */
const DOMINANT_RATIO = 10;
const DOMINANT_MIN_POPULATION = 50_000;

/**
 * The place a name outside Spain means, among what the gazetteer found. A
 * name that is one place, or one place far larger than any other of the
 * name, is that place; otherwise the candidates are answered and the person
 * is asked. A qualifier after a comma ("Paris, Texas") was the gazetteer's
 * to apply; what it found for one is taken as the place when it is one.
 */
export function pickWorldPlace(
  location: string,
  found: readonly WorldWeatherPlace[],
): PlaceResolution<WorldWeatherPlace> {
  const name = normalizePlaceName(location.split(',')[0] ?? '');
  const exact = found.filter((place) => isNamed(place, name));
  const pool = [...new Map((exact.length > 0 ? exact : found).map((p) => [p.id, p])).values()];
  if (pool.length === 0) return { kind: 'unknown', suggestions: [] };
  const [only] = pool;
  if (pool.length === 1 && only) return { kind: 'place', place: only };
  const bySize = [...pool].sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
  const [largest, next] = bySize;
  const size = (place: WorldWeatherPlace | undefined) => place?.population ?? 0;
  if (
    largest &&
    size(largest) >= DOMINANT_MIN_POPULATION &&
    size(largest) >= DOMINANT_RATIO * size(next)
  ) {
    return { kind: 'place', place: largest };
  }
  return { kind: 'ambiguous', candidates: bySize.slice(0, PLACE_CHOICES_MAX) };
}

/**
 * The place a call means, from the Spanish catalogue and what the worldwide
 * lookup found (null when it failed or was not asked). A name with its
 * region or country, or an INE code, is taken as written. A bare name that
 * is one Spanish municipality is that municipality, unless a place of the
 * same name abroad is at least as large (Guadalajara, Mexico; Valencia,
 * Venezuela; Córdoba, Argentina): then both are answered and the person is
 * asked. A Spanish name several municipalities share is asked about as
 * before; a name Spain does not have is the world's.
 */
export function choosePlace(
  location: string,
  spanish: WeatherPlaceResolution,
  world: readonly WorldWeatherPlace[] | null,
): PlaceResolution<AnyWeatherPlace> {
  const qualified = /[,(]/.test(location) || /^\s*\d{5}\s*$/.test(location);
  if (spanish.kind === 'unknown') {
    if (!world) return spanish;
    const found = inSpainWhereItIs(pickWorldPlace(location, world));
    return found.kind === 'unknown' && spanish.suggestions.length > 0 ? spanish : found;
  }
  if (spanish.kind === 'ambiguous' || qualified || !world) return spanish;
  const name = normalizePlaceName(location);
  const namesakes = world.filter((place) => isNamed(place, name));
  const inSpain = Math.max(
    0,
    ...namesakes
      .filter((place) => place.countryCode === 'ES')
      .map((place) => place.population ?? 0),
  );
  const rivals = namesakes
    .filter((place) => place.countryCode !== 'ES')
    .filter((place) => (place.population ?? 0) >= Math.max(inSpain, DOMINANT_MIN_POPULATION))
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
  if (rivals.length === 0) return spanish;
  return { kind: 'ambiguous', candidates: [spanish.place, ...rivals].slice(0, PLACE_CHOICES_MAX) };
}

function isNamed(place: WorldWeatherPlace, normalized: string): boolean {
  return place.names.some((name) => normalizePlaceName(name) === normalized);
}

/** Edits (insert, delete, change) between two short names. */
function editsBetween(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = row;
  }
  return previous[b.length] ?? 0;
}

/** Near spellings of one name across languages: "Seville" and "Sevilla", not "Sevilleja". */
const SPELLING_EDITS_MAX = 2;

/**
 * A place the lookup found in Spain, as the municipality AEMET forecasts:
 * "Seville" is Sevilla, answered with its official forecast and warnings,
 * not a model's. Its province is its postcode's first two digits; within
 * it, the municipality of the same name, or the one name a near spelling
 * away. One that matches no single municipality is unknown, with the
 * province's closest names as suggestions: a place in Spain is never
 * answered as if no official source covered it.
 */
function municipalityOf(place: WorldWeatherPlace): PlaceResolution<AnyWeatherPlace> {
  const province = place.postcodes.find((code) => /^\d{5}$/.test(code))?.slice(0, 2);
  const inProvince = [...catalogueOf().byId.values()].filter(
    (municipality) => municipality.provinceCode === province,
  );
  const spellings = place.names.map(normalizePlaceName);
  const spelledAs = (municipality: WeatherPlace) => spellingsOf(municipality.name);
  const exact = inProvince.filter((m) => spelledAs(m).some((s) => spellings.includes(s)));
  const near = inProvince.filter((m) =>
    spelledAs(m).some((s) =>
      spellings.some(
        (asked) =>
          asked.slice(0, 3) === s.slice(0, 3) && editsBetween(asked, s) <= SPELLING_EDITS_MAX,
      ),
    ),
  );
  const [match] = exact.length === 1 ? exact : near.length === 1 ? near : [];
  if (match) return { kind: 'place', place: match };
  return {
    kind: 'unknown',
    suggestions: (exact.length > 0 ? exact : near).slice(0, PLACE_CHOICES_MAX),
  };
}

function inSpainWhereItIs(
  resolution: PlaceResolution<WorldWeatherPlace>,
): PlaceResolution<AnyWeatherPlace> {
  if (resolution.kind === 'place') {
    return resolution.place.countryCode === 'ES' ? municipalityOf(resolution.place) : resolution;
  }
  if (resolution.kind === 'ambiguous') {
    return {
      kind: 'ambiguous',
      candidates: resolution.candidates.map((candidate) => {
        if (candidate.countryCode !== 'ES') return candidate;
        const inSpain = municipalityOf(candidate);
        return inSpain.kind === 'place' ? inSpain.place : candidate;
      }),
    };
  }
  return resolution;
}
