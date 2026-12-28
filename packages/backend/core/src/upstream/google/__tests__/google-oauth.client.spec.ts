import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GoogleOAuthClient, type GoogleQuota, googleBucketsOf, UpstreamLimiter } from '../../..';

/**
 * A Google grant end to end, against a local server standing in for Google and
 * once per integration that holds one: which refusals pause an account, which
 * pause the project, and what the integration is told of every other failure.
 * Google's own reading of a refusal is `google-quota.spec.ts`; what each
 * gateway builds on this client is held by its own spec in the API.
 */

const TIMEOUT_MS = 1_000;
const MAX_BYTES = 1_024;

const INTEGRATIONS = [
  {
    system: 'Gmail',
    configPrefix: 'mail',
    redirectPath: '/settings/mail/google',
    limited: 'MAIL_008',
  },
  {
    system: 'Google Calendar',
    configPrefix: 'calendar',
    redirectPath: '/plan/calendar/google',
    limited: 'CALENDAR_010',
  },
];

class RevokedError extends Error {}
class ProviderError extends Error {}

const ANA = googleBucketsOf('ana');
const BEN = googleBucketsOf('ben');

interface Received {
  method: string | undefined;
  path: string;
  body: URLSearchParams;
}

type Answer = (response: ServerResponse) => void;

let server: Server;
let origin: string;
let answers: Answer[];
let received: Received[];

async function bodyOf(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return body;
}

beforeEach(async () => {
  answers = [];
  received = [];
  server = createServer(async (request, response) => {
    const body = new URLSearchParams(await bodyOf(request));
    received.push({ method: request.method, path: request.url ?? '', body });
    const answer = answers.shift();
    if (answer) answer(response);
    else response.writeHead(599).end('unexpected call');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function json(status: number, body: unknown): Answer {
  return (response) => response.writeHead(status).end(JSON.stringify(body));
}

function refusal(reason: string): Answer {
  return json(403, { error: { code: 403, errors: [{ reason }], message: 'Quota exceeded' } });
}

describe.each(INTEGRATIONS)('GoogleOAuthClient for $system', (integration) => {
  function client(settings: Record<string, string> = {}): GoogleOAuthClient {
    const { configPrefix, redirectPath, system, limited } = integration;
    const config = new ConfigService({
      [`${configPrefix}.googleAuthUrl`]: 'https://accounts.example.test/auth',
      [`${configPrefix}.googleOauthBaseUrl`]: origin,
      'oauth.google.clientId': 'client',
      'oauth.google.clientSecret': 'secret',
      'app.frontendUrl': 'https://console.example.test',
      ...settings,
    });
    return new GoogleOAuthClient(config, {
      configPrefix,
      redirectPath,
      limiter: new UpstreamLimiter(
        system,
        { code: limited, message: 'Slow down', httpStatus: 429 },
        undefined,
        { maxInFlight: 1, maxQueued: 10, maxWaitMs: 5_000 },
      ),
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      unreachableMessage: `${system} unreachable`,
      errors: {
        grantRevoked: (message) => new RevokedError(message),
        provider: (message, cause) => new ProviderError(message, { cause }),
      },
    });
  }

  const read = (google: GoogleOAuthClient, buckets = ANA, quota?: GoogleQuota) =>
    google.fetch(new URL(`${origin}/read`), {}, buckets, quota);

  const paused = { code: integration.limited, title: 'Slow down' };

  describe('quota', () => {
    it('pauses only the account Google named, without asking again for it', async () => {
      answers = [refusal('userRateLimitExceeded'), json(200, {})];
      const google = client();

      await expect(read(google)).rejects.toMatchObject({
        ...paused,
        detail: expect.stringContaining('asked us to slow down'),
      });
      await expect(read(google)).rejects.toMatchObject(paused);
      await expect(read(google, BEN)).resolves.toMatchObject({ status: 200 });
      expect(received).toHaveLength(2);
    });

    it.each([
      ['rateLimitExceeded', refusal('rateLimitExceeded')],
      ['quotaExceeded', refusal('quotaExceeded')],
      ['dailyLimitExceeded', refusal('dailyLimitExceeded')],
      ['RESOURCE_EXHAUSTED', json(403, { error: { status: 'RESOURCE_EXHAUSTED' } })],
    ])('pauses every account for the project’s %s', async (_reason, answer) => {
      answers = [answer];
      const google = client();

      await expect(read(google)).rejects.toMatchObject(paused);
      await expect(read(google, BEN)).rejects.toMatchObject(paused);
      expect(received).toHaveLength(1);
    });

    it('pauses only the account for a project reason when the call counts against the person', async () => {
      answers = [refusal('rateLimitExceeded'), json(200, {})];
      const google = client();

      await expect(read(google, ANA, 'person')).rejects.toMatchObject(paused);
      await expect(read(google, BEN)).resolves.toMatchObject({ status: 200 });
      expect(received).toHaveLength(2);
    });

    it('hands back a refusal that is not about quota, and pauses nothing', async () => {
      const body = { error: { code: 403, errors: [{ reason: 'forbidden' }] } };
      answers = [json(403, body), json(200, { ok: true })];
      const google = client();

      await expect(read(google)).resolves.toEqual({
        status: 403,
        body: '',
        errorBody: JSON.stringify(body),
      });
      await expect(read(google)).resolves.toEqual({
        status: 200,
        body: '{"ok":true}',
        errorBody: null,
      });
    });

    it('pauses the account when the token endpoint answers 429 and names no quota', async () => {
      answers = [json(429, { error: 'rate_limit_exceeded' }), json(200, { access_token: 'ya29' })];
      const google = client();

      await expect(google.accessToken('1//ana', ANA)).rejects.toMatchObject(paused);
      await expect(google.accessToken('1//ana', ANA)).rejects.toMatchObject(paused);
      await expect(google.accessToken('1//ben', BEN)).resolves.toEqual({
        accessToken: 'ya29',
        idToken: undefined,
      });
      expect(received).toHaveLength(2);
    });
  });

  describe('the grant', () => {
    it('sends the person to the integration’s consent screen and its own redirect', () => {
      const url = new URL(client().authorizationUrl('scope.read', 'state-1', 'ana@example.test'));

      expect(url.origin + url.pathname).toBe('https://accounts.example.test/auth');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        client_id: 'client',
        redirect_uri: `https://console.example.test${integration.redirectPath}`,
        response_type: 'code',
        scope: 'openid email scope.read',
        access_type: 'offline',
        prompt: 'consent select_account',
        login_hint: 'ana@example.test',
        include_granted_scopes: 'true',
        state: 'state-1',
      });
    });

    it('is configured only with both the client id and its secret', () => {
      expect(client().isConfigured()).toBe(true);
      expect(client({ 'oauth.google.clientId': '' }).isConfigured()).toBe(false);
      expect(client({ 'oauth.google.clientSecret': '' }).isConfigured()).toBe(false);
    });

    it('spends a code for the refresh token, the account and the scopes granted', async () => {
      answers = [json(200, { refresh_token: '1//ana', id_token: 'id.token', scope: 'a b' })];

      await expect(client().exchangeCode('code-1')).resolves.toEqual({
        refreshToken: '1//ana',
        idToken: 'id.token',
        scopes: ['a', 'b'],
      });
      expect(received).toMatchObject([{ method: 'POST', path: '/token' }]);
      expect(Object.fromEntries(received[0].body)).toEqual({
        client_id: 'client',
        client_secret: 'secret',
        code: 'code-1',
        redirect_uri: `https://console.example.test${integration.redirectPath}`,
        grant_type: 'authorization_code',
      });
    });

    it('reads a code’s answer that holds none of them as a grant with none', async () => {
      answers = [json(200, { refresh_token: 7, scope: ['a'] })];

      await expect(client().exchangeCode('code-1')).resolves.toEqual({
        refreshToken: null,
        idToken: undefined,
        scopes: [],
      });
    });

    it('reads invalid_grant as a grant that is gone', async () => {
      answers = [json(400, { error: 'invalid_grant' })];

      const error = await client()
        .accessToken('1//ana', ANA)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(RevokedError);
      expect(error).toMatchObject({ message: 'invalid_grant' });
    });

    it.each([
      ['another OAuth error', json(401, { error: 'invalid_client' }), 401],
      ['a page that is not JSON', (response) => response.writeHead(503).end('<html>'), 503],
    ] satisfies [string, Answer, number][])(
      'reads %s as Google failing, not as a grant that is gone',
      async (_name, answer, status) => {
        answers = [answer];

        const error = await client()
          .accessToken('1//ana', ANA)
          .catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(ProviderError);
        expect(error).toMatchObject({ message: `Google token endpoint answered ${status}` });
      },
    );

    it.each([
      ['no token', json(200, {})],
      ['a body that is not JSON', (response) => response.end('ok')],
    ] satisfies [string, Answer][])('refuses an answer with %s', async (_name, answer) => {
      answers = [answer];

      const error = await client()
        .accessToken('1//ana', ANA)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ message: 'Google returned no access token' });
    });

    it('swallows a failed revocation, asked for once', async () => {
      answers = [(response) => response.destroy()];

      await expect(client().revoke('1//ana', ANA)).resolves.toBeUndefined();
      expect(received).toMatchObject([{ method: 'POST', path: '/revoke?token=1%2F%2Fana' }]);
    });
  });

  // What breaks these: a stalled or endless answer let through as a raw abort, or one sent again.
  describe('the bounds of a call', () => {
    it('answers its provider error, with the cause, for a body still coming at the deadline', async () => {
      answers = [(response) => response.write('{"half":'), json(200, {})];
      const google = client();

      const error = await read(google).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ProviderError);
      expect(error).toMatchObject({ cause: { name: 'TimeoutError' } });
      expect(received).toHaveLength(1);
      await expect(read(google)).resolves.toMatchObject({ status: 200 });
    });

    it('takes an answer of exactly the cap, and answers its provider error one byte over', async () => {
      answers = [
        (response) => response.end('x'.repeat(MAX_BYTES)),
        (response) => response.end('x'.repeat(MAX_BYTES + 1)),
      ];
      const google = client();

      await expect(read(google)).resolves.toMatchObject({ body: 'x'.repeat(MAX_BYTES) });
      const error = await read(google).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ProviderError);
      // What went wrong is the cause's alone: its words can quote the request.
      expect(error).toMatchObject({
        message: `${integration.system} unreachable`,
        cause: { message: expect.stringContaining(`over ${MAX_BYTES} bytes`) },
      });
      expect(received).toHaveLength(2);
    });

    it('answers its provider error when Google drops the call, and does not ask again', async () => {
      answers = [(response) => response.destroy()];

      await expect(read(client())).rejects.toBeInstanceOf(ProviderError);
      expect(received).toHaveLength(1);
    });
  });
});
