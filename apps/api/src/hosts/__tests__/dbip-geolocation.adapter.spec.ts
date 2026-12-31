import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DbipGeolocationAdapter } from '../infrastructure/dbip-geolocation.adapter';

/**
 * A database file that will not open costs a network its place, never the
 * connect, and says so once for each file, however many hosts connect after.
 */
describe('DbipGeolocationAdapter', () => {
  afterEach(() => vi.restoreAllMocks());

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
