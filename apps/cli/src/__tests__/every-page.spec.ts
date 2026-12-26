import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../lib/client';
import { everyToken } from '../lib/every-page';
import { resolveHost } from '../lib/resolve';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const page = (data: unknown[], nextCursor: string | null) =>
  json({ data, meta: { limit: 100, nextCursor, total: 101 } });

function clientAnswering(answer: (url: URL) => Response) {
  const fetchImpl = vi.fn(async (url: string) => answer(new URL(url)));
  const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });
  return { client, asked: () => fetchImpl.mock.calls.map(([url]) => new URL(url)) };
}

/**
 * The lists `opp` looks a name up in are paged by the API. Regression: a
 * lookup that read one page called a host on the next one unknown, and one
 * whose second page failed did the same.
 */
describe('the lists opp reads whole', () => {
  it('finds a host past the first page', async () => {
    const { client, asked } = clientAnswering((url) =>
      url.searchParams.get('cursor') === 'next'
        ? page([{ id: 'h-101', name: 'old-box' }], null)
        : page([{ id: 'h-1', name: 'mac-studio' }], 'next'),
    );

    expect(await resolveHost(client, 'old-box')).toMatchObject({ id: 'h-101' });
    expect(asked().map((url) => url.pathname)).toEqual([
      '/api/v1/hosts/page',
      '/api/v1/hosts/page',
    ]);
  });

  it('fails when a page does, rather than calling the host unknown', async () => {
    const { client } = clientAnswering((url) =>
      url.searchParams.has('cursor')
        ? json({ title: 'Forbidden', status: 403, detail: 'taken back' }, 403)
        : page([{ id: 'h-1', name: 'mac-studio' }], 'next'),
    );

    await expect(resolveHost(client, 'old-box')).rejects.toThrow('taken back');
  });

  it('asks the API for the tokens that still work, and for the spent ones only with --all', async () => {
    const { client, asked } = clientAnswering(() => page([], null));

    await everyToken(client, { spent: false });
    await everyToken(client, { spent: true });

    expect(asked().map((url) => url.searchParams.get('state'))).toEqual(['usable', null]);
  });
});
