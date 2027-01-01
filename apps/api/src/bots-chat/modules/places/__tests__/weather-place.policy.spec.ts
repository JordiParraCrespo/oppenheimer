import {
  choosePlace,
  pickWorldPlace,
  resolveWeatherPlace,
  type WorldWeatherPlace,
} from '../domain/weather-place.policy';
import { WorldWeatherMapper } from '../infrastructure/world-weather.mapper';
import { GEOCODING_ANSWERS } from './world-weather-feeds.spec-support';

/**
 * Which municipality a forecast is for. What breaks these: a shared name
 * resolved to the first match (a forecast for the wrong town, said
 * confidently), AEMET's "Coruña, A" spelling not found as "A Coruña", or the
 * Canaries given the mainland's clock.
 */
describe('resolveWeatherPlace', () => {
  it('finds Barcelona, on the mainland clock, in Catalonia’s warnings region', () => {
    expect(resolveWeatherPlace('Barcelona')).toEqual({
      kind: 'place',
      place: {
        source: 'aemet',
        id: '08019',
        name: 'Barcelona',
        provinceCode: '08',
        province: 'Barcelona',
        warningRegion: '69',
        timeZone: 'Europe/Madrid',
      },
    });
  });

  it('finds a name AEMET writes with its article last, written either way, accents or not', () => {
    for (const asked of ['A Coruña', 'Coruña, A', 'a coruna']) {
      expect(resolveWeatherPlace(asked)).toMatchObject({ kind: 'place', place: { id: '15030' } });
    }
  });

  it('finds a bilingual name by either side', () => {
    for (const asked of ['Alicante', 'Alacant', 'Alicante/Alacant']) {
      expect(resolveWeatherPlace(asked)).toMatchObject({ kind: 'place', place: { id: '03014' } });
    }
  });

  it('gives the Canaries their own clock', () => {
    expect(resolveWeatherPlace('Santa Cruz de Tenerife')).toMatchObject({
      kind: 'place',
      place: { id: '38038', timeZone: 'Atlantic/Canary', warningRegion: '65' },
    });
  });

  it('answers the candidates for a name two municipalities share, and never picks one', () => {
    const resolved = resolveWeatherPlace('Sada');
    expect(resolved.kind).toBe('ambiguous');
    expect(resolved.kind === 'ambiguous' && resolved.candidates.map((p) => p.province)).toEqual(
      expect.arrayContaining(['A Coruña', 'Navarra']),
    );
  });

  it('narrows a shared name by its province, after a comma or in brackets', () => {
    expect(resolveWeatherPlace('Sada, Navarra')).toMatchObject({
      kind: 'place',
      place: { provinceCode: '31' },
    });
    expect(resolveWeatherPlace('Sada (A Coruña)')).toMatchObject({
      kind: 'place',
      place: { provinceCode: '15' },
    });
  });

  it('takes an INE code', () => {
    expect(resolveWeatherPlace('28079')).toMatchObject({
      kind: 'place',
      place: { name: 'Madrid' },
    });
  });

  it('answers unknown for a place outside Spain', () => {
    expect(resolveWeatherPlace('Toulouse')).toEqual({ kind: 'unknown', suggestions: [] });
  });
});

/**
 * A place outside Spain, among what Open-Meteo's geocoding found for its
 * name (that day's real answers). What breaks these: "Lisbon" read as the
 * town in Maine, "Springfield" picked as whichever came first, or a
 * qualified name ("Paris, Texas") asked about again.
 */
describe('pickWorldPlace', () => {
  const found = (name: string) =>
    WorldWeatherMapper.toPlaces(JSON.parse(GEOCODING_ANSWERS[`en:${name}`] ?? '{}'));

  it('takes the place a name plainly means, with its own clock', () => {
    expect(pickWorldPlace('Lisbon', found('Lisbon'))).toMatchObject({
      kind: 'place',
      place: { name: 'Lisbon', country: 'Portugal', timeZone: 'Europe/Lisbon' },
    });
    expect(pickWorldPlace('Paris', found('Paris'))).toMatchObject({
      kind: 'place',
      place: { country: 'France', timeZone: 'Europe/Paris' },
    });
  });

  it('asks between towns of a size that share a name', () => {
    const resolved = pickWorldPlace('Springfield', found('Springfield'));
    expect(resolved.kind).toBe('ambiguous');
    expect(resolved.kind === 'ambiguous' && resolved.candidates.length).toBeGreaterThan(2);
  });

  it('takes the place a qualified name found', () => {
    expect(pickWorldPlace('Paris, Texas', found('Paris, Texas'))).toMatchObject({
      kind: 'place',
      place: { area: 'Texas', timeZone: 'America/Chicago' },
    });
  });

  it('answers unknown when nothing was found', () => {
    expect(pickWorldPlace('Xyzzyqqq', found('Xyzzyqqq'))).toEqual({
      kind: 'unknown',
      suggestions: [],
    });
  });
});

/**
 * A bare name, from both sides: Spain's catalogue and the world's lookup
 * (in English and Spanish, merged as the gateway merges them). What breaks
 * these: "Guadalajara" sent to Spain when the person flies to Mexico,
 * "Barcelona" asked about when it plainly means Spain's, and "Burdeos"
 * forecast for a village in the Philippines rather than Bordeaux.
 */
describe('choosePlace', () => {
  const lookedUp = (name: string) => {
    const places = ['en', 'es'].flatMap((language) =>
      WorldWeatherMapper.toPlaces(JSON.parse(GEOCODING_ANSWERS[`${language}:${name}`] ?? '{}')),
    );
    return places.filter((place, index) => places.findIndex((p) => p.id === place.id) === index);
  };
  const choose = (name: string) => choosePlace(name, resolveWeatherPlace(name), lookedUp(name));

  it('asks between a Spanish town and a larger namesake abroad', () => {
    const chosen = choose('Guadalajara');
    expect(chosen.kind).toBe('ambiguous');
    expect(chosen.kind === 'ambiguous' && chosen.candidates.map((place) => place.source)).toEqual([
      'aemet',
      'world',
    ]);
    expect(chosen.kind === 'ambiguous' && chosen.candidates[1]).toMatchObject({
      country: 'Mexico',
    });
  });

  it('keeps a Spanish city that is the largest of its name in Spain', () => {
    expect(choose('Barcelona')).toMatchObject({
      kind: 'place',
      place: { source: 'aemet', id: '08019' },
    });
    expect(choose('Madrid')).toMatchObject({
      kind: 'place',
      place: { source: 'aemet', id: '28079' },
    });
  });

  it('answers a Spanish city found by its English name from AEMET, as its municipality', () => {
    expect(choose('Seville')).toMatchObject({
      kind: 'place',
      place: { source: 'aemet', id: '41091' },
    });
  });

  // Irura, in the same province, is a near spelling of Irun too.
  it('takes the municipality of the very name over others a near spelling away', () => {
    const irun: WorldWeatherPlace = {
      source: 'world',
      id: '2516479',
      name: 'Irun',
      names: ['Irun', 'Irún'],
      postcodes: ['20300'],
      area: 'Basque Country',
      country: 'Spain',
      countryCode: 'ES',
      latitude: 43.34,
      longitude: -1.79,
      timeZone: 'Europe/Madrid',
      population: 61_000,
    };
    const asked = 'Irun, Basque Country';
    expect(choosePlace(asked, resolveWeatherPlace(asked), [irun])).toMatchObject({
      kind: 'place',
      place: { source: 'aemet', id: '20045' },
    });
  });

  it('finds a foreign city by its Spanish name', () => {
    expect(choose('Burdeos')).toMatchObject({
      kind: 'place',
      place: { countryCode: 'FR', timeZone: 'Europe/Paris' },
    });
  });

  it('takes a qualified Spanish name as written, without asking abroad', () => {
    const asked = 'Guadalajara, Guadalajara';
    expect(choosePlace(asked, resolveWeatherPlace(asked), [])).toMatchObject({
      kind: 'place',
      place: { source: 'aemet' },
    });
  });

  it('keeps the Spanish municipality when the world lookup could not answer', () => {
    expect(choosePlace('Guadalajara', resolveWeatherPlace('Guadalajara'), null)).toMatchObject({
      kind: 'place',
      place: { source: 'aemet' },
    });
  });
});
