import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { systemClock } from '@oppenheimer/backend-core';
import { OpenAiChatgptAuthAdapter } from '../bots/infrastructure/openai-chatgpt-auth.adapter';
import { AemetWeatherGateway } from '../bots-chat/modules/places/infrastructure/aemet-weather.gateway';
import { GooglePlacesGateway } from '../bots-chat/modules/places/infrastructure/google-places.gateway';
import { GoogleCalendarGateway } from '../calendar/infrastructure/google-calendar.gateway';
import { CursorCloudAgentsGateway } from '../cloud-agents/infrastructure/cursor-cloud-agents.gateway';
import { GithubErrors } from '../github/domain/github.errors';
import { GithubHttp } from '../github/infrastructure/github-http.adapter';
import { GmailGateway } from '../mail/infrastructure/gmail.gateway';
import { SlackWebApiGateway } from '../slack/infrastructure/slack-web-api.gateway';

/**
 * How every gateway carries an answer that starts well and then goes wrong,
 * against a real local server and the platform's own `fetch`: the deadline
 * covers the body, a dropped or oversized body is the gateway's own
 * "unavailable" and never a raw abort, the in-flight slot is held until the
 * body is in, and nothing is sent a second time. What an answer means stays
 * with each gateway's own spec; the speech gateways' is
 * `voice/infrastructure/__tests__/speech-transport.spec.ts`.
 */

type Mode = 'stalled' | 'cut' | 'oversized' | 'whole' | 'page' | 'limited';

let server: Server;
let base: string;
let mode: Mode;
/** What the server saw of the case. */
let seen: { calls: number; closed: number };

function answer(response: ServerResponse): void {
  // Held here, so a connection a failed case left open never counts for the next one.
  const mine = seen;
  mine.calls += 1;
  response.on('close', () => {
    mine.closed += 1;
  });
  if (mode === 'limited') {
    response.writeHead(429, { 'retry-after': '30' }).end();
    return;
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  // A terabyte announced: refused from the header, or read until the deadline.
  if (mode === 'oversized') headers['content-length'] = String(2 ** 40);
  response.writeHead(200, headers);
  if (mode === 'whole' || mode === 'page') {
    response.end(mode === 'page' ? '<html>' : '{}');
    return;
  }
  response.write('{"par');
  if (mode === 'cut') setTimeout(() => response.destroy(), 5);
}

// A server per case: a connection one case drops is never one the next reuses.
beforeEach(async () => {
  seen = { calls: 0, closed: 0 };
  server = createServer((request, response) => {
    // Google's token endpoint: every Google call mints a token first.
    if (request.url === '/token') {
      response.end(JSON.stringify({ access_token: 'ya29.token' }));
      return;
    }
    answer(response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The deadlines the calls asked for, fired by hand. */
let deadlines: AbortController[];
/** How long each of them was asked to be. */
let asked: number[];

beforeEach(() => {
  deadlines = [];
  asked = [];
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    asked.push(ms);
    const controller = new AbortController();
    deadlines.push(controller);
    return controller.signal;
  });
  // Some gateways name their vendor's host themselves; every call lands on the local server.
  const platformFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) =>
    platformFetch(`${base}${new URL(String(url)).pathname}`, init),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fireDeadlines(): void {
  for (const deadline of deadlines) {
    deadline.abort(new DOMException('The operation timed out.', 'TimeoutError'));
  }
}

const config = Object.assign(new ConfigService(), {
  get: () => 'https://vendor.test',
  getOrThrow: () => 'https://vendor.test',
});
const live = new AbortController().signal;
const GRANT = { connectionId: 'c-ana', refreshToken: '1//ana' };

interface Gateway {
  maxInFlight: number;
  timeoutMs: number;
  open: () => () => Promise<unknown>;
  /** What the call answers when its body never came whole. */
  unavailable: Record<string, unknown>;
}

const GATEWAYS: Record<string, Gateway> = {
  GitHub: {
    maxInFlight: 8,
    timeoutMs: 10_000,
    open: () => {
      const http = new GithubHttp(config);
      return () =>
        http.request('https://api.github.test/user', {
          bucket: 'app',
          method: 'POST',
          unauthorized: GithubErrors.APP_NOT_CONFIGURED,
        });
    },
    unavailable: { code: 'GITHUB_009', extensions: { upstreamStatus: null } },
  },
  'Google Calendar': {
    maxInFlight: 8,
    timeoutMs: 10_000,
    open: () => {
      const gateway = new GoogleCalendarGateway(config);
      const range = { from: '2026-10-01', to: '2026-10-31', timeZone: 'Europe/Madrid' };
      return () => gateway.listEvents(GRANT, range);
    },
    unavailable: { constructor: expect.objectContaining({ name: 'CalendarProviderError' }) },
  },
  Gmail: {
    maxInFlight: 8,
    timeoutMs: 15_000,
    open: () => {
      const gateway = new GmailGateway(config);
      return () => gateway.sendDraft(GRANT, 'draft-1');
    },
    unavailable: { constructor: expect.objectContaining({ name: 'GmailSendUnconfirmedError' }) },
  },
  Cursor: {
    maxInFlight: 8,
    timeoutMs: 30_000,
    open: () => {
      const gateway = new CursorCloudAgentsGateway(config);
      return () => gateway.followUp({ apiKey: 'crsr_key', bucket: 'user:42' }, 'bc-1', 'go on');
    },
    unavailable: { code: 'CLOUD_AGENTS_006' },
  },
  Slack: {
    maxInFlight: 8,
    timeoutMs: 15_000,
    open: () => {
      const gateway = new SlackWebApiGateway(config);
      const message = { channel: 'C1', text: 'hi', threadTs: null };
      return () => gateway.post({ botToken: 'xoxb-1', bucket: 'app:T1:U1' }, message);
    },
    unavailable: { code: 'SLACK_006', detail: expect.stringContaining('did not answer') },
  },
  'Google Places': {
    maxInFlight: 4,
    timeoutMs: 10_000,
    open: () => {
      const gateway = new GooglePlacesGateway(config);
      return () => gateway.search({ apiKey: 'key' }, { textQuery: 'bakery', near: null }, live);
    },
    unavailable: { message: expect.stringContaining('Google Places unreachable') },
  },
  'ChatGPT sign-in': {
    maxInFlight: 4,
    timeoutMs: 10_000,
    open: () => {
      const adapter = new OpenAiChatgptAuthAdapter(systemClock);
      return () => adapter.refresh('rt_1');
    },
    unavailable: { code: 'BOTS_020' },
  },
};

describe.each(Object.entries(GATEWAYS))('%s', (_name, gateway) => {
  // What breaks this: a body read outside the guarded call, so a stall past the deadline is a raw 500.
  it('answers its own unavailable error when the body stalls past the deadline', async () => {
    mode = 'stalled';
    const call = gateway.open()();
    const settled = expect(call).rejects.toMatchObject(gateway.unavailable);
    await vi.waitFor(() => expect(seen.calls).toBe(1));
    // The headers are in and the body has begun when the deadline fires.
    await new Promise((resolve) => setTimeout(resolve, 20));
    fireDeadlines();
    await settled;
    expect(seen.calls).toBe(1);
    expect(new Set(asked)).toEqual(new Set([gateway.timeoutMs]));
  });

  // What breaks this: the reason dropped on the way, so the log says only that the vendor did not answer.
  it('keeps what went wrong as the cause, a deadline apart from a dropped connection', async () => {
    mode = 'stalled';
    const stalled = gateway.open()();
    const timedOut = expect(stalled).rejects.toMatchObject({ cause: { name: 'TimeoutError' } });
    await vi.waitFor(() => expect(seen.calls).toBe(1));
    fireDeadlines();
    await timedOut;

    mode = 'cut';
    await expect(gateway.open()()).rejects.toMatchObject({ cause: expect.any(TypeError) });
  });

  // What breaks this: a write the vendor may have done being sent again when its answer is lost.
  it('answers it when the connection drops mid-body, and sends nothing twice', async () => {
    mode = 'cut';
    await expect(gateway.open()()).rejects.toMatchObject(gateway.unavailable);
    expect(seen.calls).toBe(1);
  });

  // What breaks this: a faulty or hostile endpoint filling the API's memory until the deadline.
  it('refuses a body over its cap without waiting for it, and drops the connection', async () => {
    mode = 'oversized';
    await expect(gateway.open()()).rejects.toMatchObject(gateway.unavailable);
    await vi.waitFor(() => expect(seen.closed).toBe(1));
    expect(seen.calls).toBe(1);
  });

  // What breaks this: the slot handed back at the headers, so slow bodies pile up past the cap.
  it('holds its in-flight slot until the body is in', async () => {
    mode = 'stalled';
    const call = gateway.open();
    const all = Promise.allSettled(Array.from({ length: gateway.maxInFlight + 1 }, () => call()));
    await vi.waitFor(() => expect(seen.calls).toBe(gateway.maxInFlight));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(seen.calls).toBe(gateway.maxInFlight);

    mode = 'whole';
    fireDeadlines();
    await all;
    expect(seen.calls).toBe(gateway.maxInFlight + 1);
  });
});

describe('AEMET', () => {
  const place = { id: '28079', timeZone: 'Europe/Madrid' } as Parameters<
    AemetWeatherGateway['forecast']
  >[0];

  // What breaks this: a turn the person stopped still waiting on a weather file.
  it('stops reading once the turn is cancelled, and says it could not be reached', async () => {
    mode = 'stalled';
    const turn = new AbortController();
    const read = new AemetWeatherGateway().forecast(place, turn.signal);
    await vi.waitFor(() => expect(seen.calls).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    turn.abort();
    await expect(read).resolves.toMatchObject({ kind: 'failed' });
    await vi.waitFor(() => expect(seen.closed).toBe(1));
  });

  it('refuses a file over its cap without waiting for it', async () => {
    mode = 'oversized';
    await expect(new AemetWeatherGateway().forecast(place, live)).resolves.toMatchObject({
      kind: 'failed',
    });
    await vi.waitFor(() => expect(seen.closed).toBe(1));
  });
});

describe('a turn the person stopped', () => {
  const place = { id: '28079', timeZone: 'Europe/Madrid' } as Parameters<
    AemetWeatherGateway['forecast']
  >[0];
  const places = new GooglePlacesGateway(config);
  const search = (signal: AbortSignal) =>
    places.search({ apiKey: 'key' }, { textQuery: 'bakery', near: null }, signal);
  const aemet = new AemetWeatherGateway();

  // What breaks this: the turn's signal left out of the call, which then runs on to its deadline.
  it('drops a Places call that is on the wire', async () => {
    mode = 'stalled';
    const turn = new AbortController();
    const stopped = expect(search(turn.signal)).rejects.toThrow('Google Places unreachable');
    await vi.waitFor(() => expect(seen.calls).toBe(1));
    turn.abort();
    await stopped;
    await vi.waitFor(() => expect(seen.closed).toBe(1));
  });

  // What breaks this: the turn's signal left out of the queue, where its call waits for a slot and is then sent.
  it.each([
    ['Places', (signal: AbortSignal) => search(signal)],
    ['AEMET', (signal: AbortSignal) => aemet.forecast(place, signal)],
  ])('takes a waiting %s call out of the queue, unsent', async (_name, call) => {
    mode = 'stalled';
    const running = Promise.allSettled(Array.from({ length: 4 }, () => call(live)));
    await vi.waitFor(() => expect(seen.calls).toBe(4));
    const turn = new AbortController();
    const waiting = Promise.allSettled([call(turn.signal)]);
    turn.abort();
    // Answered while every slot is still taken: it did not wait for one.
    await waiting;
    expect(seen.calls).toBe(4);
    fireDeadlines();
    await running;
    expect(seen.calls).toBe(4);
  });
});

// What breaks this: the caller's cap ignored, so a file it cannot keep is read into memory whole.
it('refuses a Slack file over the size its caller allows', async () => {
  mode = 'whole';
  const slack = new SlackWebApiGateway(config);
  const access = { botToken: 'xoxb-1', bucket: 'app:T1:U1' };
  const download = (maxBytes: number) =>
    slack.download(access, 'https://files.slack.com/files-pri/T1-F1/a.txt', maxBytes);
  await expect(download(2)).resolves.toHaveLength(2);
  await expect(download(1)).rejects.toMatchObject({ code: 'SLACK_006' });

  mode = 'cut';
  await expect(download(64)).rejects.toMatchObject({
    code: 'SLACK_006',
    cause: expect.any(TypeError),
  });
});

// What breaks this: a proxy's page under a 200 read as an empty answer, so a key looks accepted.
it('answers Cursor’s unavailable error for a 200 that is not JSON', async () => {
  mode = 'page';
  await expect(new CursorCloudAgentsGateway(config).me('crsr_key')).rejects.toMatchObject({
    code: 'CLOUD_AGENTS_006',
  });
});

// What breaks this: the limiter wired to the wrong error, so a wait reads as Slack being down.
it('answers Slack’s own rate limit error for a 429', async () => {
  mode = 'limited';
  await expect(GATEWAYS.Slack.open()()).rejects.toMatchObject({ code: 'SLACK_007' });
  expect(seen.calls).toBe(1);
});
