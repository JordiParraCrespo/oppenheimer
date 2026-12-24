import { describe, expect, it } from 'vitest';
import { REDACTED, scrubEvent } from '../scrub-event';

const SECRET_TEXT = 'Summarise my divorce papers, key sk-live-123';

// Regression: a credential or a request body reaching Sentry, where everyone
// with access to the project can read it.
describe('scrubEvent', () => {
  it('drops credentials from the headers, cookies and query string, and the body whole', () => {
    const event = scrubEvent({
      request: {
        headers: { Authorization: 'Bearer abc', 'X-Api-Key': 'k', 'User-Agent': 'curl' },
        cookies: { 'better-auth.session_token': 'x' },
        data: { prompt: 'my secret plan' },
        query_string: 'page=2&token=abc&code=xyz',
        url: 'https://api.test/api/v1/oauth/callback?code=xyz&page=2',
      },
    });

    expect(event.request?.headers).toEqual({
      Authorization: REDACTED,
      'X-Api-Key': REDACTED,
      'User-Agent': 'curl',
    });
    expect(event.request?.cookies).toBeUndefined();
    expect(event.request?.data).toBe(REDACTED);
    expect(event.request?.query_string).toBe('page=2&token=%5Bredacted%5D&code=%5Bredacted%5D');
    expect(event.request?.url).toBe(
      'https://api.test/api/v1/oauth/callback?code=%5Bredacted%5D&page=2',
    );
  });

  it('keeps only the id of the user', () => {
    const event = scrubEvent({ user: { id: 'u1', email: 'a@b.c', ip_address: '1.2.3.4' } });
    expect(event.user).toEqual({ id: 'u1' });
  });

  it('redacts secret-named extras and breadcrumb data, and keeps the rest', () => {
    const event = scrubEvent({
      extra: { apiKey: 'k', client_secret: 's', jobId: '42', sessionId: 's1' },
      breadcrumbs: [{ data: { url: 'https://x.test/?access_token=t', status_code: 500 } }],
    });
    expect(event.extra).toEqual({
      apiKey: REDACTED,
      client_secret: REDACTED,
      jobId: '42',
      sessionId: 's1',
    });
    expect(event.breadcrumbs?.[0]?.data).toEqual({
      url: 'https://x.test/?access_token=%5Bredacted%5D',
      status_code: 500,
    });
  });

  it('redacts a credential that is the path itself, and an attach ticket', () => {
    const event = scrubEvent({
      request: { url: 'https://api.test/api/v1/cloud-files/abc.def?ticket=t1&page=2' },
      breadcrumbs: [{ data: { url: '/api/v1/cloud-files/abc.def' } }],
    });
    expect(event.request?.url).toBe(
      'https://api.test/api/v1/cloud-files/[redacted]?ticket=%5Bredacted%5D&page=2',
    );
    expect(event.breadcrumbs?.[0]?.data?.url).toBe('/api/v1/cloud-files/[redacted]');
  });

  // Regression: a prompt or a key quoted in an error's message, sent as it was.
  it("withholds every message: the event's, each exception's in the chain and a breadcrumb's", () => {
    const event = scrubEvent({
      message: SECRET_TEXT,
      logentry: { message: '%s', params: [SECRET_TEXT] },
      exception: {
        values: [
          { type: 'TypeError', value: SECRET_TEXT },
          { type: 'LlmError', value: `upstream said: ${SECRET_TEXT}` },
        ],
      },
      breadcrumbs: [
        { category: 'http', message: SECRET_TEXT, data: { status_code: 502 } },
        { category: 'console', message: SECRET_TEXT, data: { arguments: [SECRET_TEXT] } },
      ],
    });

    expect(JSON.stringify(event)).not.toContain('sk-live');
    expect(event.exception?.values).toEqual([
      { type: 'TypeError', value: REDACTED },
      { type: 'LlmError', value: REDACTED },
    ]);
    expect(event.breadcrumbs).toEqual([
      { category: 'http', message: REDACTED, data: { status_code: 502 } },
    ]);
  });

  it('keeps the frames that point at code and drops the ones read out of a message', () => {
    const real = [
      { filename: '/app/dist/main.js', function: 'run', lineno: 10, colno: 3 },
      { filename: 'node:internal/timers', function: 'listOnTimeout', lineno: 581, colno: 17 },
    ];
    const event = scrubEvent({
      exception: {
        values: [{ stacktrace: { frames: [...real, { filename: 'noon with the password' }] } }],
      },
    });
    expect(event.exception?.values?.[0]?.stacktrace?.frames).toEqual(real);
  });

  it('withholds free text and nested values in extras and breadcrumb data', () => {
    const event = scrubEvent({
      extra: { failedReason: SECRET_TEXT, __serialized__: { note: SECRET_TEXT }, attempts: 3 },
      breadcrumbs: [
        { data: { 'http.method': 'GET', 'http.query': '?q=private+search', reason: SECRET_TEXT } },
      ],
    });
    expect(event.extra).toEqual({ failedReason: REDACTED, __serialized__: REDACTED, attempts: 3 });
    expect(event.breadcrumbs?.[0]?.data).toEqual({
      'http.method': 'GET',
      'http.query': REDACTED,
      reason: REDACTED,
    });
  });

  it("keeps a system error's code, and none of the arguments of the command that failed", () => {
    const event = scrubEvent({
      contexts: {
        node_system_error: {
          errno: -2,
          code: 'ENOENT',
          syscall: 'spawn x',
          spawnargs: ['-p', 's'],
        },
      },
    });
    expect(event.contexts?.node_system_error).toEqual({
      errno: -2,
      code: 'ENOENT',
      syscall: 'spawn x',
    });
  });

  // Regression: a queued job's data sent as the arguments of the script that adds it.
  it("keeps a Redis span's command without its arguments, and SQL whole", () => {
    const evalsha = `evalsha 0fc4 1 bull:email:wait ${SECRET_TEXT}`;
    const event = scrubEvent({
      spans: [
        { data: { 'db.system.name': 'redis', 'db.query.text': evalsha } },
        { data: { 'db.system': 'redis', 'db.statement': evalsha } },
        { data: { 'db.system': 'postgresql', 'db.statement': 'SELECT $1' } },
      ],
    });
    expect(event.spans?.map(({ data }) => data)).toEqual([
      { 'db.system.name': 'redis', 'db.query.text': 'evalsha' },
      { 'db.system': 'redis', 'db.statement': 'evalsha' },
      { 'db.system': 'postgresql', 'db.statement': 'SELECT $1' },
    ]);
  });

  it("takes the query out of a trace's URLs, and the credential out of its path", () => {
    const event = scrubEvent({
      transaction: 'GET /api/v1/cloud-files/:token',
      contexts: { trace: { data: { 'http.url': 'https://api.test/oauth/callback?code=xyz' } } },
      spans: [
        {
          description: 'GET /api/v1/cloud-files/abc.def',
          data: {
            'url.full': 'https://api.test/api/v1/cloud-files/abc.def?q=private',
            'url.path': '/api/v1/cloud-files/abc.def',
            'http.query': 'q=private',
            'http.request.header.referer': ['https://app.test/?q=private'],
            'http.client_ip': '1.2.3.4',
            'db.system': 'postgresql',
          },
        },
      ],
    });
    expect(event.transaction).toBe('GET /api/v1/cloud-files/:token');
    expect(event.contexts?.trace?.data).toEqual({ 'http.url': 'https://api.test/oauth/callback' });
    expect(event.spans).toEqual([
      {
        description: 'GET /api/v1/cloud-files/[redacted]',
        data: {
          'url.full': 'https://api.test/api/v1/cloud-files/[redacted]',
          'url.path': '/api/v1/cloud-files/[redacted]',
          'http.query': REDACTED,
          'http.request.header.referer': REDACTED,
          'http.client_ip': REDACTED,
          'db.system': 'postgresql',
        },
      },
    ]);
  });
});
