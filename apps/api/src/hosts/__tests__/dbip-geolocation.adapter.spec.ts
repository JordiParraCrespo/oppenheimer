import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DbipGeolocationAdapter } from '../infrastructure/dbip-geolocation.adapter';

/** Files under `/databases` open and answer this; any other path is opened for real, and fails. */
vi.mock('maxmind', async (importOriginal) => {
  const maxmind = await importOriginal<typeof import('maxmind')>();
  const place = {
    country: { iso_code: 'es' },
    subdivisions: [{ names: { en: 'r'.repeat(65) } }],
    city: { names: { en: 'c'.repeat(65) } },
  };
  const operator = {
    autonomous_system_number: 64_500,
    autonomous_system_organization: 'o'.repeat(129),
  };
  return {
    ...maxmind,
    open: async (path: string) => {
      if (!path.startsWith('/databases/')) return maxmind.open(path);
      return { get: () => (path.endsWith('city.mmdb') ? place : operator) };
    },
  };
});

/**
 * A database file that will not open costs a network its place, never the
 * connect, and says so once for each file, however many hosts connect after.
 */
describe('DbipGeolocationAdapter', () => {
  afterEach(() => vi.restoreAllMocks());

  // The columns hold 64 and 128: a longer name written whole fails the insert,
  // and with it the record of the network the host connected from.
  it('cuts a region, a city and an operator to what their columns hold', async () => {
    const adapter = new DbipGeolocationAdapter(
      new ConfigService({
        hosts: { geoipCityDb: '/databases/city.mmdb', geoipAsnDb: '/databases/asn.mmdb' },
      }),
    );

    expect(await adapter.lookup('203.0.113.7')).toEqual({
      countryCode: 'ES',
      region: 'r'.repeat(64),
      city: 'c'.repeat(64),
      asn: 64_500,
      asnOrg: 'o'.repeat(128),
    });
  });

  it('answers nothing when a file cannot be opened, and logs which one, once', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const adapter = new DbipGeolocationAdapter(
      new ConfigService({
        hosts: { geoipCityDb: '/nowhere/city.mmdb', geoipAsnDb: '/nowhere/asn.mmdb' },
      }),
    );

    for (const ip of ['203.0.113.7', '198.51.100.9']) {
      expect(await adapter.lookup(ip)).toMatchObject({ countryCode: null, asn: null });
    }

    // The two are opened at once, so either may fail first.
    const logged = warn.mock.calls
      .map(([entry]) => entry as { database: string })
      .sort((one, other) => one.database.localeCompare(other.database));
    expect(logged).toEqual(
      ['asn', 'city'].map((database) => ({
        message: 'An IP database could not be opened; networks are recorded without it',
        database,
        error: expect.anything(),
      })),
    );
  });
});
