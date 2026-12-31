import { Time } from '@oppenheimer/backend-core';
import { WorldWeatherMapper } from '../infrastructure/world-weather.mapper';
import { MET_NORWAY_LISBON } from './world-weather-feeds.spec-support';

/**
 * MET Norway's forecast for Lisbon on 2026-11-29, mapped onto absolute
 * intervals. What breaks these: an hour's precipitation read as the hour
 * before its time (MET's `next_1_hours` is the hour after), the six-hourly
 * tail read as hours, or a value MET did not give (gusts, a probability)
 * read as zero.
 */
describe('WorldWeatherMapper.toForecast', () => {
  const forecast = WorldWeatherMapper.toForecast(JSON.parse(MET_NORWAY_LISBON));

  it('reads when MET made the forecast', () => {
    expect(forecast.issuedAt).toEqual(new Date('2026-11-29T11:20:42Z'));
  });

  it('puts the 10:00 precipitation from 10:00 to 11:00, and the temperature at 10:00', () => {
    expect(forecast.precipitation).toContainEqual({
      start: new Date('2026-11-30T10:00:00Z'),
      end: new Date('2026-11-30T11:00:00Z'),
      value: 0,
    });
    expect(forecast.temperature).toContainEqual({
      at: new Date('2026-11-30T10:00:00Z'),
      value: 11.8,
    });
  });

  it('covers only the hourly part, not the six-hourly tail', () => {
    expect(forecast.coverage).toEqual({
      start: new Date('2026-11-29T12:00:00Z'),
      end: new Date('2026-12-02T00:00:00Z'),
    });
    expect(
      forecast.precipitation.every(
        (item) => Time.fromDate(item.end).since(Time.fromDate(item.start)).toHours() === 1,
      ),
    ).toBe(true);
  });

  it('gives no gusts or probabilities where MET has none, rather than zeros', () => {
    expect(forecast.gust).toEqual([]);
    expect(forecast.precipitationProbability).toEqual([]);
  });

  it('refuses an answer with no issue time', () => {
    expect(() => WorldWeatherMapper.toForecast({ properties: { timeseries: [] } })).toThrow();
  });
});

describe('WorldWeatherMapper.toPlaces', () => {
  it('drops a result with no clock, which no window can be read on', () => {
    const places = WorldWeatherMapper.toPlaces({
      results: [
        { id: 1, name: 'Nowhere', country: 'X', latitude: 1, longitude: 2 },
        { id: 2, name: 'Somewhere', country: 'Y', latitude: 1, longitude: 2, timezone: 'UTC' },
      ],
    });
    expect(places.map((place) => place.name)).toEqual(['Somewhere']);
  });
});
