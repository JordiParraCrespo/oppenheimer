import { resolveWeatherPlace } from '../domain/weather-place.policy';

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
