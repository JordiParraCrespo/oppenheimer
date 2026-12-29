import { AemetForecastMapper } from '../infrastructure/aemet-forecast.mapper';
import { decodeXmlBytes } from '../infrastructure/aemet-xml.util';
import { aemetFile } from './aemet-feeds.spec-support';

/**
 * AEMET's files as they were published on 2026-11-29, mapped onto absolute
 * intervals. What breaks these: reading an accumulated hour as the hour
 * before it, reading the hours as UTC (or the Canaries on the mainland's
 * clock), splitting a six-hour probability, or a trace read as zero.
 */
function fixture(name: string): string {
  const bytes = aemetFile(name);
  if (!bytes) throw new Error(`No fixture ${name}`);
  return decodeXmlBytes(bytes);
}

const iso = (date: Date) => date.toISOString();

describe('AemetForecastMapper.toForecast', () => {
  const barcelona = AemetForecastMapper.toForecast(
    fixture('localidad_h_08019.xml'),
    'Europe/Madrid',
  );

  it('reads the issue time as UTC, as the file’s Last-Modified says it is', () => {
    expect(iso(barcelona.issuedAt)).toBe('2026-11-29T07:05:10.000Z');
  });

  it('puts the 10:00 precipitation from 10:00 to 11:00 Barcelona time, not the hour before', () => {
    const tenOClock = barcelona.precipitation.find(
      (item) => iso(item.start) === '2026-11-30T09:00:00.000Z',
    );
    expect(tenOClock).toEqual({
      start: new Date('2026-11-30T09:00:00Z'),
      end: new Date('2026-11-30T10:00:00Z'),
      value: 0,
    });
    const gust = barcelona.gust.find((item) => iso(item.start) === '2026-11-30T11:00:00.000Z');
    expect(gust).toEqual({
      start: new Date('2026-11-30T11:00:00Z'),
      end: new Date('2026-11-30T12:00:00Z'),
      value: 23,
    });
  });

  it('keeps the temperature at its own hour', () => {
    expect(barcelona.temperature).toContainEqual({
      at: new Date('2026-11-30T09:00:00Z'),
      value: 12,
    });
  });

  it('keeps a six-hour probability as six hours, ending the next day when it wraps', () => {
    expect(barcelona.precipitationProbability).toContainEqual({
      start: new Date('2026-11-30T06:00:00Z'),
      end: new Date('2026-11-30T12:00:00Z'),
      value: 0,
    });
    expect(barcelona.precipitationProbability).toContainEqual({
      start: new Date('2026-11-30T18:00:00Z'),
      end: new Date('2026-12-01T00:00:00Z'),
      value: 5,
    });
  });

  it('covers from the first hour any value is given for to an hour past the last', () => {
    // The file's first hour (01:00) has precipitation but no temperature yet.
    expect(barcelona.temperature.some((item) => iso(item.at) === '2026-11-29T00:00:00.000Z')).toBe(
      false,
    );
    expect(barcelona.coverage).toEqual({
      start: new Date('2026-11-29T00:00:00Z'),
      end: new Date('2026-12-01T00:00:00Z'),
    });
  });

  it('reads the Canaries on their own clock, and a trace as a trace', () => {
    const tenerife = AemetForecastMapper.toForecast(
      fixture('localidad_h_38038.xml'),
      'Atlantic/Canary',
    );
    expect(tenerife.precipitation).toContainEqual({
      start: new Date('2026-11-30T06:00:00Z'),
      end: new Date('2026-11-30T07:00:00Z'),
      value: 'trace',
    });
    expect(tenerife.precipitationProbability).toContainEqual({
      start: new Date('2026-11-30T00:00:00Z'),
      end: new Date('2026-11-30T06:00:00Z'),
      value: expect.anything(),
    });
  });

  it('reads an empty value as unavailable, not zero', () => {
    const xml = `<root><elaborado>2026-11-29T07:05:10</elaborado><prediccion>
      <dia fecha="2026-11-30"><precipitacion periodo="10"></precipitacion><temperatura periodo="10">  </temperatura></dia>
    </prediccion></root>`;
    const forecast = AemetForecastMapper.toForecast(xml, 'Europe/Madrid');
    expect(forecast.precipitation[0]?.value).toBeNull();
    expect(forecast.temperature[0]?.value).toBeNull();
  });

  it('refuses a file that does not say when it was issued', () => {
    expect(() => AemetForecastMapper.toForecast('<root/>', 'Europe/Madrid')).toThrow(
      /when it was issued/,
    );
  });
});

describe('decodeXmlBytes', () => {
  it('reads the hourly files in the ISO-8859-15 they declare, where UTF-8 would garble them', () => {
    const bytes = Buffer.from([
      ...Buffer.from("<?xml version='1.0' encoding='ISO-8859-15'?><a>Meteorolog"),
      0xed,
      0x61,
      0x20,
      0xa4,
      ...Buffer.from('</a>'),
    ]);
    expect(decodeXmlBytes(bytes)).toContain('Meteorología €');
  });
});

describe('AemetForecastMapper warnings', () => {
  it('reads how far a region’s feed reaches, and each warning’s zone', () => {
    const feed = AemetForecastMapper.toWarningsFeed(fixture('CAP_AFAC72_RSS.xml'));
    expect(feed.coveredUntil).toEqual(new Date('2026-12-01T22:59:59Z'));
    expect(feed.items.map((item) => item.zone)).toEqual(['722802', '722803']);
  });

  it('reads a region with no warnings as no items, with its reach', () => {
    const feed = AemetForecastMapper.toWarningsFeed(fixture('CAP_AFAC69_RSS.xml'));
    expect(feed.items).toEqual([]);
    expect(feed.coveredUntil).toEqual(new Date('2026-12-01T22:59:59Z'));
  });

  it('reads the Canaries’ reach, written with no offset in winter ("WET (UTC)")', () => {
    const feed = AemetForecastMapper.toWarningsFeed(fixture('CAP_AFAC65_RSS.xml'));
    expect(feed.coveredUntil).toEqual(new Date('2026-12-01T23:59:59Z'));
  });

  it('refuses a body that is not a CAP alert rather than reading it as a warning not in force', () => {
    for (const body of ['', '<html><body>Servicio no disponible</body></html>']) {
      expect(() => AemetForecastMapper.toWarning(body)).toThrow();
    }
  });

  it('refuses a feed without its full-state item rather than reading it as no warnings', () => {
    expect(() => AemetForecastMapper.toWarningsFeed('<rss><channel/></rss>')).toThrow();
  });

  it('reads a CAP warning’s area, level, severity and exact validity', () => {
    const warning = AemetForecastMapper.toWarning(
      fixture('Z_CAP_C_LEMM_20261128172556_AFAZ722802NINI2909.xml'),
    );
    expect(warning).toMatchObject({
      area: 'Metropolitana y Henares',
      zone: '722802',
      level: 'amarillo',
      severity: 'Moderate',
      event: 'Moderate fog warning',
      onset: new Date('2026-11-28T23:00:00Z'),
      expires: new Date('2026-11-29T08:59:59Z'),
    });
  });
});
