import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProgram } from '../program';

const run = (...args: string[]) =>
  createProgram().parseAsync([
    'node',
    'opp',
    '--api-url',
    'https://api.example.com',
    '--token',
    'oppenheimer_pat_test',
    ...args,
  ]);

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

/**
 * `opp sessions list` asked for `state=open`, the stored lifecycle, which
 * left out a session still starting and one that failed: the one that waits
 * on its owner. Open sessions are every one not closed (`resolved=false`).
 */
describe('opp sessions list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function sessionsUrl(...args: string[]): Promise<URL> {
    const fetch = vi.fn(async (url: string) =>
      String(url).includes('/hosts')
        ? json({ data: [], meta: { limit: 100, nextCursor: null, total: 0 } })
        : json({ data: [], meta: { limit: 25, nextCursor: null } }),
    );
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await run('--json', 'sessions', 'list', ...args);
    const url = fetch.mock.calls
      .map(([called]) => new URL(String(called)))
      .find((called) => called.pathname.endsWith('/sessions'));
    if (!url) throw new Error('the sessions list was not asked for');
    return url;
  }

  it('asks for every session not closed, starting and failed ones included', async () => {
    const url = await sessionsUrl();
    expect(url.searchParams.get('resolved')).toBe('false');
    expect(url.searchParams.has('state')).toBe(false);
  });

  it('asks for the closed ones too with --all', async () => {
    const url = await sessionsUrl('--all');
    expect(url.searchParams.has('resolved')).toBe(false);
  });
});
