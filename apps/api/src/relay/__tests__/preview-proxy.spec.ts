/**
 * Sessions' previews through the relay, end to end inside one process: the
 * preview proxy's own HTTP server, a runner link
 * faked as a bridge that opens each port attachment as a real TCP connection,
 * and a real app behind that.
 *
 * What it holds: only a redeemed ticket gets a reader in; the app sees
 * `localhost:<port>` and never the preview's own cookie; a redirect to
 * localhost comes back on the preview; only the console may frame it; a
 * WebSocket (a dev server's hot reload) passes; and a host that is not a
 * preview gets nothing. The runner's half is `link_ports_test.go`.
 */

import { createServer, type IncomingMessage, request, type Server } from 'node:http';
import { connect, type Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import type { HostId, SessionId } from '@oppenheimer/shared';
import type { ProtocolMessage, RunnerCapability } from '@oppenheimer/shared/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { testId } from '../../__tests__/ids.spec-support';
import { scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { abilityFake, credentialOwnerFake } from '../../auth/__tests__/auth-ports.spec-support';
import { flagEvaluatorFake } from '../../feature-flags/__tests__/feature-flags-ports.spec-support';
import { hostAccessFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { linkRegistryFake } from '../../links/__tests__/links-ports.spec-support';
import type { AttachmentSink, RunnerLink } from '../../links/application/link-registry.port';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { sessionLookupFake } from '../../sessions/__tests__/sessions-ports.spec-support';
import type { AttachTicket } from '../../sessions/application/session-lookup.port';
import { previewOrigin } from '../../sessions/modules/previews/domain/session-preview.policy';
import { sessionShareAdmissionFake } from '../../sessions/modules/sharing/__tests__/sharing-ports.spec-support';
import { BrowserAttachGateway } from '../infrastructure/browser-attach.gateway';
import { previewCookieKey, verifyPreviewCookie } from '../infrastructure/preview-http.util';
import { PreviewProxyGateway } from '../infrastructure/preview-proxy.gateway';

const BASE = 'http://preview.localhost:3011';
const CONSOLE = 'http://localhost:3000';
const SESSION = testId<SessionId>('3f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40');
const SECRET = 'a-secret-for-the-preview-cookie';

/** A link whose port attachments are real TCP connections to this machine. */
function bridgeLink(): RunnerLink & { opened: number; drop(): void } {
  const sinks = new Map<number, AttachmentSink>();
  const sockets = new Map<number, Socket>();
  let next = 1;
  const link = {
    hostId: testId<HostId>('host-1'),
    runId: 'run-1',
    epoch: 1,
    capabilities: ['port.forward'] satisfies RunnerCapability[],
    attachmentCount: 0,
    opened: 0,
    send(message: ProtocolMessage): boolean {
      if (message.type === 'port.open') {
        link.opened += 1;
        const socket = connect(message.port, '127.0.0.1');
        sockets.set(message.attachmentId, socket);
        socket.on('connect', () => sinks.get(message.attachmentId)?.opened?.());
        socket.on('data', (bytes) => sinks.get(message.attachmentId)?.deliver(bytes));
        socket.on('close', () => sinks.get(message.attachmentId)?.closed('runner_closed'));
      }
      if (message.type === 'port.close') sockets.get(message.attachmentId)?.destroy();
      return true;
    },
    /** The host goes away: every attachment on the link closes at once. */
    drop(): void {
      const lost = [...sinks.values()];
      sinks.clear();
      for (const sink of lost) sink.closed('link_lost');
      for (const socket of sockets.values()) socket.destroy();
    },
    sendBinary(attachmentId: number, bytes: Uint8Array): boolean {
      sockets.get(attachmentId)?.write(bytes);
      sinks.get(attachmentId)?.credit?.(bytes.length);
      return true;
    },
    openAttachment(sink: AttachmentSink): number {
      const id = next++;
      sinks.set(id, sink);
      return id;
    },
    closeAttachment(attachmentId: number): void {
      sinks.delete(attachmentId);
    },
    attachment: (attachmentId: number) => sinks.get(attachmentId),
    takeSessionCommand: () => undefined,
    close: () => {},
  };
  return link;
}

/** What a request to the server came back with. */
interface Answer {
  status: number;
  headers: IncomingMessage['headers'];
  body: string;
}

function ask(
  port: number,
  host: string,
  path: string,
  headers: Record<string, string> = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { host, ...headers } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('preview proxy', () => {
  let app: Server;
  let appPort: number;
  let wss: WebSocketServer;
  let api: Server;
  let apiPort: number;
  let previewHost: string;
  let seen: IncomingMessage[];
  let tickets: Map<string, AttachTicket>;
  let link: ReturnType<typeof bridgeLink>;
  /** Whether the reader is still allowed, as the attach rule would answer now. */
  let allowed: boolean;
  let gateway: PreviewProxyGateway;

  beforeEach(async () => {
    seen = [];
    // The session's dev server: echoes what it was sent, redirects /login.
    app = createServer((req, res) => {
      seen.push(req);
      if (req.url === '/login') {
        res.writeHead(302, {
          location: `http://localhost:${appPort}/home`,
          'x-frame-options': 'DENY',
        });
        res.end();
        return;
      }
      // A page and a file still being sent: neither ends on its own.
      if (req.url === '/page') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.write('<p>half');
        return;
      }
      if (req.url === '/file') {
        res.writeHead(200, { 'content-length': '1000' });
        res.write('half');
        return;
      }
      // An answer whose end is its connection's: no length, no chunks.
      if (req.url === '/until-closed') {
        res.writeHead(200, { connection: 'close' });
        res.write('half');
        return;
      }
      if (req.url === '/policies') {
        res.setHeader('content-security-policy', ["img-src 'self'", "font-src 'self'"]);
        res.end();
        return;
      }
      if (req.url === '/policy') {
        res.writeHead(200, { 'content-security-policy': "img-src 'self'" });
        res.end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'application/json',
        // Two `Domain`s: the browser honours the last, so both must go.
        'set-cookie': 'sid=1; Domain=localhost; Path=/; Domain=localhost',
      });
      res.end(
        JSON.stringify({
          host: req.headers.host,
          cookie: req.headers.cookie ?? null,
          origin: req.headers.origin ?? null,
        }),
      );
    });
    wss = new WebSocketServer({ server: app });
    wss.on('connection', (ws) => ws.on('message', (data) => ws.send(`hmr:${data}`)));
    await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
    appPort = (app.address() as { port: number }).port;
    previewHost = new URL(previewOrigin(BASE, { sessionId: SESSION, port: appPort })).host;

    tickets = new Map();
    allowed = true;
    link = bridgeLink();
    const cache = memoryCacheFake();
    cache.take.mockImplementation(async (key) => {
      const claim = tickets.get(key.replace('attach:', ''));
      tickets.delete(key.replace('attach:', ''));
      return claim;
    });
    const attach = new BrowserAttachGateway(
      memoryCacheFake(),
      sessionShareAdmissionFake(),
      sessionLookupFake(),
      linkRegistryFake(),
      workspaceLookupFake(),
      new ConfigService({}),
      scopeResolverFake(),
      hostAccessFake(),
      credentialOwnerFake(),
      abilityFake(),
      flagEvaluatorFake(),
    );
    vi.spyOn(attach, 'authorize').mockImplementation(async () =>
      allowed
        ? { allowed: true, hostId: testId('host-1') }
        : { allowed: false, reason: 'forbidden', code: 4403 },
    );
    gateway = new PreviewProxyGateway(
      new ConfigService({
        'relay.previewBaseUrl': BASE,
        'app.frontendUrl': CONSOLE,
        'app.betterAuthSecret': SECRET,
      }),
      cache,
      linkRegistryFake({ find: () => link }),
      flagEvaluatorFake({ isEnabled: () => true }),
      attach,
      systemClock,
    );
    // Judged again every 50 ms here, rather than every minute.
    gateway.reauthorizeIntervalMs = 50;
    api = gateway.createServer();
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    apiPort = (api.address() as { port: number }).port;
  });

  afterEach(async () => {
    wss.close();
    // A browser left hanging fails its own test, not this hook.
    api.closeAllConnections();
    await new Promise((resolve) => api.close(resolve));
    await new Promise((resolve) => app.close(resolve));
  });

  function mint(port = appPort): string {
    const ticket = `t-${Math.random().toString(36).slice(2)}`;
    tickets.set(ticket, {
      sessionId: SESSION,
      organizationId: testId('org-1'),
      window: 0,
      userId: testId('user-1'),
      target: 'preview',
      port,
    });
    return ticket;
  }

  async function enter(): Promise<string> {
    const answer = await ask(
      apiPort,
      previewHost,
      `/__oppenheimer/enter?ticket=${mint()}&path=%2Fdocs&embed=1`,
    );
    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe('/docs');
    const cookie = (answer.headers['set-cookie'] ?? [])[0] ?? '';
    // Partitioned under the console's site, so another site framing it carries none.
    expect(cookie).toMatch(/SameSite=None; Secure; Partitioned/);
    // `__Host-`: a sibling preview cannot plant one, having no `Domain` to set it on.
    expect(cookie).toMatch(/^__Host-oppenheimer_preview=/);
    expect(cookie).toMatch(/; Path=\/;/);
    expect(cookie).not.toMatch(/domain=/i);
    return cookie.split(';')[0] as string;
  }

  it('serves no reader who did not come through a ticket, and no ticket twice', async () => {
    expect((await ask(apiPort, previewHost, '/')).status).toBe(401);
    const ticket = mint();
    expect((await ask(apiPort, previewHost, `/__oppenheimer/enter?ticket=${ticket}`)).status).toBe(
      302,
    );
    expect((await ask(apiPort, previewHost, `/__oppenheimer/enter?ticket=${ticket}`)).status).toBe(
      401,
    );
    // A ticket for another port is not this origin's.
    const other = mint(appPort + 1);
    expect((await ask(apiPort, previewHost, `/__oppenheimer/enter?ticket=${other}`)).status).toBe(
      401,
    );
    expect(link.opened).toBe(0);
  });

  it('shows the app localhost, never the preview cookie, and keeps its own cookies', async () => {
    const cookie = await enter();
    const answer = await ask(apiPort, previewHost, '/docs', {
      cookie: `${cookie}; theme=dark`,
      origin: `http://${previewHost}`,
      'x-forwarded-host': 'evil.test',
    });
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({
      host: `localhost:${appPort}`,
      cookie: 'theme=dark',
      origin: `http://localhost:${appPort}`,
    });
    expect(seen[0]?.headers['x-forwarded-host']).toBeUndefined();
    // Its cookie no longer names localhost, and is partitioned: kept inside
    // the console's frame on another site, and sent nowhere else.
    expect(answer.headers['set-cookie']).toEqual([
      'sid=1; Path=/; SameSite=None; Secure; Partitioned',
    ]);
    expect(answer.headers['content-security-policy']).toBe(`frame-ancestors ${CONSOLE}`);
  });

  it('serves the reader whose cookie verifies when another under the same name comes first', async () => {
    const cookie = await enter();
    const planted = '__Host-oppenheimer_preview=e30.forged';
    const answer = await ask(apiPort, previewHost, '/docs', { cookie: `${planted}; ${cookie}` });
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body).cookie).toBeNull();
  });

  it('no longer reads the cookie under its old name: the reader comes back through a ticket', async () => {
    const value = (await enter()).split('=').slice(1).join('=');
    const answer = await ask(apiPort, previewHost, '/docs', {
      cookie: `__oppenheimer_preview=${value}`,
    });
    expect(answer.status).toBe(401);
    expect(link.opened).toBe(0);
  });

  describe('the cookie’s twelve hours', () => {
    const NOW = Date.parse('2026-12-23T12:00:00.000Z');
    const EXPIRY = Time.fromEpochMilliseconds(NOW).add(Duration.hours(12));

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // What breaks this: an expiry written as an ISO string or in seconds,
    // which every cookie already in a browser would disagree with.
    it('are signed into it as epoch milliseconds', async () => {
      const value = (await enter()).split('=').slice(1).join('=');
      const claim = {
        sessionId: SESSION,
        port: appPort,
        userId: 'user-1',
        organizationId: 'org-1',
      };
      const body = JSON.parse(Buffer.from(value.split('.')[0] ?? '', 'base64url').toString('utf8'));
      expect(body).toEqual({
        s: SESSION,
        p: appPort,
        u: 'user-1',
        o: 'org-1',
        e: EXPIRY.toEpochMilliseconds(),
      });
      expect(verifyPreviewCookie(previewCookieKey(SECRET), value, NOW)).toEqual({
        ...claim,
        expiresAt: EXPIRY.toEpochMilliseconds(),
      });
    });

    it('serve the reader to the last millisecond, and end at the expiry', async () => {
      const cookie = await enter();
      vi.setSystemTime(EXPIRY.subtract(Duration.milliseconds(1)).toDate());
      expect((await ask(apiPort, previewHost, '/docs', { cookie })).status).toBe(200);
      vi.setSystemTime(EXPIRY.toDate());
      expect((await ask(apiPort, previewHost, '/docs', { cookie })).status).toBe(401);
    });
  });

  it('brings a redirect to localhost back to the preview, framable by the console alone', async () => {
    const cookie = await enter();
    const answer = await ask(apiPort, previewHost, '/login', { cookie });
    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe(`http://${previewHost}/home`);
    expect(answer.headers['x-frame-options']).toBeUndefined();
    expect(answer.headers['content-security-policy']).toBe(`frame-ancestors ${CONSOLE}`);
  });

  // Breaks when a page shown in the console's frame loses the policy its app set.
  it('keeps the app’s own policies beside the one that frames it', async () => {
    const cookie = await enter();
    const frame = `frame-ancestors ${CONSOLE}`;
    const one = await ask(apiPort, previewHost, '/policy', { cookie });
    expect(one.headers['content-security-policy']).toBe(`img-src 'self', ${frame}`);
    const two = await ask(apiPort, previewHost, '/policies', { cookie });
    expect(two.headers['content-security-policy']).toBe(
      `img-src 'self', font-src 'self', ${frame}`,
    );
  });

  it('passes a WebSocket, as a dev server’s hot reload uses', async () => {
    const cookie = await enter();
    const ws = new WebSocket(`ws://127.0.0.1:${apiPort}/`, {
      headers: { host: previewHost, cookie },
    });
    const reply = await new Promise<string>((resolve, reject) => {
      ws.on('open', () => ws.send('update'));
      ws.on('message', (data) => resolve(String(data)));
      ws.on('error', reject);
    });
    expect(reply).toBe('hmr:update');
    ws.close();
  });

  it('ends an open WebSocket once its reader is no longer allowed', async () => {
    const cookie = await enter();
    const ws = new WebSocket(`ws://127.0.0.1:${apiPort}/`, {
      headers: { host: previewHost, cookie },
    });
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });

    allowed = false;
    const closed = await new Promise<boolean>((resolve) => {
      ws.on('close', () => resolve(true));
      setTimeout(() => resolve(false), 2_000);
    });
    expect(closed).toBe(true);
  });

  // What breaks this: a verdict remembered past its interval, which goes on
  // serving someone who was taken off the workspace.
  it('refuses a request past the interval once its reader is no longer allowed', async () => {
    gateway.reauthorizeIntervalMs = 60_000;
    // A whole number: with the fraction of a real reading, 60 000 later can come out just under it.
    const start = Math.ceil(performance.now());
    const passed = vi.spyOn(performance, 'now').mockReturnValue(start);
    try {
      const cookie = await enter();
      expect((await ask(apiPort, previewHost, '/', { cookie })).status).toBe(200);
      const served = seen.length;

      allowed = false;
      passed.mockReturnValue(start + 60_000);
      expect((await ask(apiPort, previewHost, '/', { cookie })).status).toBe(401);
      expect(seen).toHaveLength(served);
    } finally {
      passed.mockRestore();
    }
  });

  // What breaks this: piping the app's answer without ending the browser's when
  // it is cut, which leaves the page loading forever; or a lost link read as the
  // app hanging up, which passes half a file off as whole.
  it.each(['/page', '/file', '/until-closed'])(
    'cuts the answer to %s when the host goes away while it is sent',
    async (path) => {
      const cookie = await enter();
      const outcome = await new Promise<string>((resolve, reject) => {
        const req = request(
          { host: '127.0.0.1', port: apiPort, path, headers: { host: previewHost, cookie } },
          (res) => {
            res.once('data', () => link.drop());
            res.on('end', () => resolve('ended as if whole'));
            res.on('error', () => resolve('cut'));
          },
        );
        req.on('error', reject);
        req.end();
      });
      expect(outcome).toBe('cut');
    },
  );

  // What breaks this: reading the path as a URL relative to a base, where `//`
  // starts a host name and throws, before the reader is even looked at.
  it('treats a path of // as any other: 401 with no cookie, the app’s own with one', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    expect((await ask(apiPort, previewHost, '//')).status).toBe(401);
    expect(link.opened).toBe(0);

    const cookie = await enter();
    expect((await ask(apiPort, previewHost, '//', { cookie })).status).toBe(200);
    expect(seen[0]?.url).toBe('//');
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  // What breaks this: a request line in absolute form whose URL does not parse, thrown as a failure of ours.
  it('refuses a target that is no URL as a bad request, without logging an error', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    expect((await ask(apiPort, previewHost, 'http://a:99999/')).status).toBe(400);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it('answers no host that is not a preview, and opens nothing for one', async () => {
    const answer = await ask(apiPort, 'localhost:3001', '/api/auth/session');
    expect(answer.status).toBe(404);
    expect(link.opened).toBe(0);
  });
});
