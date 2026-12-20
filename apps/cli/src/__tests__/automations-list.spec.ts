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

const automation = (id: string) => ({
  id,
  projectId: 'project-1',
  name: id,
  status: 'active',
  nextRunAt: null,
  runCount: 0,
  createdAt: '2026-12-01T00:00:00Z',
});

const page = (ids: string[], at: number, totalPages: number, total: number) =>
  new Response(
    JSON.stringify({
      data: ids.map(automation),
      meta: { total, page: at, limit: 100, totalPages },
      counts: { all: total, active: total, paused: 0 },
      facets: { owners: ['project-1'], sources: ['schedule'] },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

/**
 * `opp automations list` printed the one answer `GET /automations` gave. The
 * API now answers a page at a time: what breaks this is a list that prints
 * the first page alone, leaving the rest out without a word.
 */
describe('opp automations list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads every page at the largest size and lists each automation once', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(page(['a-1', 'a-2'], 1, 2, 3))
      // A delete elsewhere pushed a-2 onto the second page.
      .mockResolvedValueOnce(page(['a-2', 'a-3'], 2, 2, 3));
    vi.stubGlobal('fetch', fetch);
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    await run('--json', 'automations', 'list', '--status', 'paused', '--search', 'nightly');

    const urls = fetch.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(urls[0].searchParams.get('limit')).toBe('100');
    expect(urls[0].searchParams.get('status')).toBe('paused');
    expect(urls[0].searchParams.get('q')).toBe('nightly');
    const printed = JSON.parse(String(out.mock.calls[0][0])) as { id: string }[];
    expect(printed.map((row) => row.id)).toEqual(['a-1', 'a-2', 'a-3']);
  });
});
