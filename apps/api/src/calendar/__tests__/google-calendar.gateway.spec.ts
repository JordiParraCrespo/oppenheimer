import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarProviderError } from '../infrastructure/calendar-provider.port';
import { GoogleCalendarGateway } from '../infrastructure/google-calendar.gateway';

/**
 * Google refuses for quota with a 403 as often as a 429, and says which quota
 * only in the body: a person's own, or the project's that every connected
 * account shares. Read as an ordinary failure, the month view keeps asking and
 * keeps being refused; these pin that the right bucket is paused instead.
 */

const CONFIG: Record<string, string> = {
  'calendar.googleAuthUrl': 'https://accounts.example.test/o/oauth2/v2/auth',
  'calendar.googleOauthBaseUrl': 'https://oauth2.example.test',
  'calendar.googleApiBaseUrl': 'https://calendar.example.test',
  'oauth.google.clientId': 'client',
  'oauth.google.clientSecret': 'secret',
  'app.frontendUrl': 'https://console.example.test',
};

const config = new ConfigService(CONFIG);

const RANGE = { from: '2026-10-01', to: '2026-10-31', timeZone: 'Europe/Madrid' };
const ANA = { connectionId: 'c-ana', refreshToken: '1//ana' };
const BEN = { connectionId: 'c-ben', refreshToken: '1//ben' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const TOKEN = () => json(200, { access_token: 'ya29.token' });
const refusal = (reason: string) =>
  json(403, { error: { code: 403, errors: [{ reason }], message: 'Quota exceeded' } });

afterEach(() => vi.unstubAllGlobals());

describe('GoogleCalendarGateway and Google’s quota', () => {
  it('pauses an account Google refused for its own quota, and only that account', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(refusal('userRateLimitExceeded'))
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(json(200, { items: [] }));
    vi.stubGlobal('fetch', fetch);
    const gateway = new GoogleCalendarGateway(config);

    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    await expect(gateway.listEvents(BEN, RANGE)).resolves.toEqual({
      events: [],
      stoppedShort: false,
      account: null,
    });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('pauses every person when Google refused for the project’s quota', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(refusal('rateLimitExceeded'));
    vi.stubGlobal('fetch', fetch);
    const gateway = new GoogleCalendarGateway(config);

    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    // Ben's token refresh draws on the same project quota: not sent either.
    await expect(gateway.listEvents(BEN, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('guards the token endpoint too, not only the events read', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json(429, { error: 'rate_limit_exceeded' }));
    vi.stubGlobal('fetch', fetch);
    const gateway = new GoogleCalendarGateway(config);

    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({
      code: 'CALENDAR_010',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('leaves a 403 that is not about quota an ordinary provider failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(TOKEN()).mockResolvedValueOnce(refusal('forbidden')),
    );

    await expect(new GoogleCalendarGateway(config).listEvents(ANA, RANGE)).rejects.toThrow(
      'Google answered 403',
    );
  });

  it('gives each of one person’s accounts its own bucket: a paused account leaves the next', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(refusal('userRateLimitExceeded'))
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(json(200, { items: [] }));
    vi.stubGlobal('fetch', fetch);
    const gateway = new GoogleCalendarGateway(config);
    const work = { connectionId: 'c-ana-work', refreshToken: '1//ana-work' };

    await expect(gateway.listEvents(ANA, RANGE)).rejects.toMatchObject({ code: 'CALENDAR_010' });
    await expect(gateway.listEvents(work, RANGE)).resolves.toEqual({
      events: [],
      stoppedShort: false,
      account: null,
    });
  });
});

describe('GoogleCalendarGateway and the account chooser', () => {
  it('always offers the chooser, and opens it on the account a reconnect names', () => {
    const gateway = new GoogleCalendarGateway(config);
    const added = new URL(gateway.authorizationUrl('state-1'));
    const reconnect = new URL(gateway.authorizationUrl('state-2', 'ana@example.com'));

    expect(added.searchParams.get('prompt')).toBe('consent select_account');
    expect(added.searchParams.get('scope')?.split(' ')).toEqual(
      expect.arrayContaining(['openid', 'email']),
    );
    expect(added.searchParams.has('login_hint')).toBe(false);
    expect(reconnect.searchParams.get('login_hint')).toBe('ana@example.com');
  });

  // What breaks this: a page that is not events read as an empty month, or as this API's own 500.
  it('answers its provider error for a page of events that is not JSON', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(new Response('<html>proxy</html>'));
    vi.stubGlobal('fetch', fetch);

    await expect(new GoogleCalendarGateway(config).listEvents(ANA, RANGE)).rejects.toBeInstanceOf(
      CalendarProviderError,
    );
  });
});

/**
 * A month is read at most four pages of 2,500. What breaks if this regresses:
 * a calendar with more shows a month whose last days look free.
 */
describe('GoogleCalendarGateway and a calendar larger than it reads', () => {
  const busy = (day: string, nextPageToken?: string) =>
    json(200, {
      items: [
        { id: day, start: { dateTime: `${day}T09:00:00Z` }, end: { dateTime: `${day}T10:00:00Z` } },
      ],
      nextPageToken,
    });

  it.each([
    ['one page past the last it reads', 'p5', true],
    ['exactly the pages it reads', undefined, false],
  ])('says so of %s', async (_case, last, stoppedShort) => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(TOKEN())
      .mockResolvedValueOnce(busy('2026-10-01', 'p2'))
      .mockResolvedValueOnce(busy('2026-10-02', 'p3'))
      .mockResolvedValueOnce(busy('2026-10-03', 'p4'))
      .mockResolvedValueOnce(busy('2026-10-04', last));
    vi.stubGlobal('fetch', fetch);

    const read = await new GoogleCalendarGateway(config).listEvents(ANA, RANGE);

    expect(read.stoppedShort).toBe(stoppedShort);
    expect(read.events).toHaveLength(4);
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});

describe('GoogleCalendarGateway and who consented', () => {
  const idToken = `header.${Buffer.from(JSON.stringify({ sub: '1098', email: 'ana@example.test' })).toString('base64url')}.signature`;
  const account = { subject: '1098', email: 'ana@example.test' };

  // What breaks this: a grant with no account, which the connect refuses, so nobody can connect a calendar.
  it('answers the account the ID token of the exchange names', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json(200, { access_token: 'ya29.token', refresh_token: '1//ana', id_token: idToken }),
      ),
    );
    await expect(new GoogleCalendarGateway(config).exchange('code')).resolves.toMatchObject({
      refreshToken: '1//ana',
      account,
    });
  });

  // What breaks this: a connection stored without Google's own id for the account never gets it.
  it('answers the account with the events when the refreshed token names it', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json(200, { access_token: 'ya29.token', id_token: idToken }))
        .mockResolvedValueOnce(json(200, { items: [] })),
    );
    await expect(new GoogleCalendarGateway(config).listEvents(ANA, RANGE)).resolves.toMatchObject({
      account,
    });
  });
});
