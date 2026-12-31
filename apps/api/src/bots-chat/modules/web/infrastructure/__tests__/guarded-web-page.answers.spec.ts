import { lookup } from 'node:dns/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { GuardedWebPageAdapter } from '../guarded-web-page.adapter';

/**
 * Why a page or an image was not had, as the person reads it. What breaks
 * this: a PDF told as a private address, or a name mistyped told as a page
 * that timed out. Names resolve to a public address here, and the connection
 * to it goes to a server of the spec's own.
 */
const { local } = vi.hoisted(() => ({ local: { port: 0 } }));
vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }));
vi.mock('node:http', async (importOriginal) => {
  const http = await importOriginal<typeof import('node:http')>();
  const request = (url: URL, options: object, answered: RequestListener) =>
    http.request(
      { ...options, host: '127.0.0.1', port: local.port, path: url.pathname, lookup: undefined },
      answered as never,
    );
  return { ...http, request, default: { ...http, request } };
});

describe('why GuardedWebPageAdapter had nothing', () => {
  let server: Server;
  const resolves = vi.mocked(lookup) as unknown as ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    server = createServer((request, response) => {
      if (request.url === '/loop') response.writeHead(302, { location: '/loop' });
      if (request.url === '/report.pdf') response.setHeader('content-type', 'application/pdf');
      if (request.url === '/gone.png') response.statusCode = 404;
      if (request.url === '/reset') return request.socket.destroy();
      if (request.url === '/silent') return;
      response.end('12345');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    local.port = (server.address() as AddressInfo).port;
  });
  beforeEach(() => resolves.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]));
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const signal = new AbortController().signal;
  const page = (path: string, until = signal) =>
    new GuardedWebPageAdapter().fetch(`http://shop.example${path}`, until);
  const image = (path: string, max: number) =>
    new GuardedWebPageAdapter().fetchImage(`http://shop.example${path}`, max, signal);

  it.each([
    ['/report.pdf', 'refused', { code: 'pageNotText', values: { type: 'application/pdf' } }],
    ['/untyped', 'refused', { code: 'pageNoType', values: {} }],
    ['/loop', 'failed', { code: 'tooManyRedirects', values: { max: '5' } }],
    ['/reset', 'failed', { code: 'connectionFailedCode', values: { code: 'ECONNRESET' } }],
  ])('of the page %s', async (path, kind, cause) => {
    expect(await page(path)).toMatchObject({ kind, cause });
  });

  it('tells the model a page that names no type is unknown', async () => {
    expect(await page('/untyped')).toMatchObject({ reason: expect.stringContaining('(unknown)') });
  });

  it('when the page never answers', async () => {
    expect(await page('/silent', AbortSignal.timeout(50))).toMatchObject({
      kind: 'failed',
      reason: 'No answer within 15 seconds.',
      cause: { code: 'webNoAnswer', values: { seconds: '15' } },
    });
  });

  it('when the name does not resolve, or resolves to a private address', async () => {
    resolves.mockRejectedValueOnce(new Error('ENOTFOUND'));
    expect(await page('/')).toMatchObject({
      kind: 'refused',
      cause: { code: 'nameUnresolved', values: { host: 'shop.example' } },
    });
    resolves.mockResolvedValueOnce([{ address: '10.0.0.4', family: 4 }]);
    expect(await page('/')).toMatchObject({ kind: 'refused', cause: { code: 'addressPrivate' } });
  });

  it('of an image that is not there, or is a byte over the limit', async () => {
    expect(await image('/gone.png', 100)).toMatchObject({
      kind: 'failed',
      cause: { code: 'addressAnswered', values: { status: '404' } },
    });
    expect(await image('/a.png', 4)).toMatchObject({
      kind: 'refused',
      cause: { code: 'imageTooLarge' },
    });
    expect(await image('/a.png', 5)).toMatchObject({ kind: 'image' });
  });
});
