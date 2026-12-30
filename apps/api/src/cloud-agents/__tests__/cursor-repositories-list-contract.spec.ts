import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CursorCloudAgentsGateway } from '../infrastructure/cursor-cloud-agents.gateway';

/**
 * What `GET /v1/cloud-agents/providers/cursor/repositories` reads from the
 * vendor today, pinned before the route is paged, so the change that pages
 * it shows what it changed. The list is the vendor's, not ours: one
 * `GET /v1/repositories`, every item that names a URL passed through in the
 * vendor's order with no cap, and no second request for a page the vendor
 * might offer. So nothing on our side bounds it, and a page we serve has to
 * cut the one answer the vendor gave (it is cached ten minutes per bucket in
 * production), not walk Cursor. Refusals, the rate limit and the other calls
 * are `cursor-cloud-agents.gateway.spec.ts`.
 */

const ACCESS = { apiKey: 'crsr_placeholder_key', bucket: 'user:42' };
const REPOSITORIES_URL = 'https://cursor.test/v1/repositories';

function gateway(): CursorCloudAgentsGateway {
  return new CursorCloudAgentsGateway(
    new ConfigService({ cloudAgents: { cursorApiUrl: 'https://cursor.test/' } }),
  );
}

/** Cursor answering the repository listing with `body`, and failing on any other request. */
function cursorAnswering(body: unknown) {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push(`${init?.method ?? 'GET'} ${url}`);
    if (url !== REPOSITORIES_URL || init?.method !== 'GET') {
      throw new Error(`unexpected request to Cursor: ${init?.method} ${url}`);
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return requests;
}

afterEach(() => vi.unstubAllGlobals());

describe('Cursor repositories list contract', () => {
  it('passes every repository through in the vendor’s order, with no cap of ours', async () => {
    const items = Array.from({ length: 1_500 }, (_, index) => ({
      owner: 'acme',
      name: `repo-${index}`,
      url: `https://github.com/acme/repo-${index}`,
    }));
    const requests = cursorAnswering({ items });

    const { urls } = await gateway().repositories(ACCESS);

    expect(urls).toHaveLength(1_500);
    expect(urls[0]).toBe('https://github.com/acme/repo-0');
    expect(urls[1_499]).toBe('https://github.com/acme/repo-1499');
    expect(requests).toEqual([`GET ${REPOSITORIES_URL}`]);
  });

  it('follows no page token the vendor might send, and says the list stopped short of it', async () => {
    const requests = cursorAnswering({
      items: [{ url: 'https://github.com/acme/api' }],
      nextCursor: 'page-2',
    });

    const listing = await gateway().repositories(ACCESS);

    expect(listing).toEqual({ urls: ['https://github.com/acme/api'], stoppedShort: true });
    expect(requests).toHaveLength(1);
  });

  it('keeps vendor duplicates and drops an item that names no URL', async () => {
    cursorAnswering({
      items: [
        { url: 'https://github.com/acme/api' },
        { name: 'no-url' },
        { url: '' },
        { url: 'https://github.com/acme/api' },
      ],
    });

    const { urls } = await gateway().repositories(ACCESS);

    expect(urls).toEqual(['https://github.com/acme/api', 'https://github.com/acme/api']);
  });

  it('answers an empty list when the vendor sends no items array', async () => {
    cursorAnswering({ repositories: [{ url: 'https://github.com/acme/api' }] });

    await expect(gateway().repositories(ACCESS)).resolves.toEqual({
      urls: [],
      stoppedShort: false,
    });
  });
});
