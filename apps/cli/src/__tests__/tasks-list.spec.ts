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

const task = (id: string) => ({
  id,
  projectId: 'project-1',
  status: 'doing',
  title: id,
  notes: '',
  version: 1,
  sessions: [],
  createdAt: '2026-12-01T00:00:00Z',
});

const page = (ids: string[], total: number, nextCursor: string | null) =>
  new Response(JSON.stringify({ data: ids.map(task), meta: { total, limit: 200, nextCursor } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

/**
 * `opp tasks list` printed the one answer `GET /tasks` gave, every task. The
 * API now answers a page at a time: what breaks this is a list that prints
 * the first page alone, filters the column after reading, or walks without
 * end and without saying it stopped.
 */
describe('opp tasks list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('follows the cursor at the largest page, asks for the column, and lists each task once', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(page(['t-1', 't-2'], 3, 'next-1'))
      // A move elsewhere pushed t-2 onto the second page.
      .mockResolvedValueOnce(page(['t-2', 't-3'], 3, null));
    vi.stubGlobal('fetch', fetch);
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    await run('--json', 'tasks', 'list', '--status', 'doing');

    const urls = fetch.mock.calls.map(([url]) => new URL(String(url)));
    expect(urls.map((url) => url.searchParams.get('cursor'))).toEqual([null, 'next-1']);
    expect(urls[0].searchParams.get('limit')).toBe('200');
    expect(urls[0].searchParams.get('status')).toBe('doing');
    const printed = JSON.parse(String(out.mock.calls[0][0])) as { id: string }[];
    expect(printed.map((row) => row.id)).toEqual(['t-1', 't-2', 't-3']);
  });

  it('stops at its bound and says how many of the total it listed', async () => {
    const fetch = vi.fn();
    for (let at = 0; at < 10; at += 1) {
      fetch.mockResolvedValueOnce(page([`t-${at}`], 50, `next-${at}`));
    }
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    await run('--json', 'tasks', 'list');

    expect(fetch).toHaveBeenCalledTimes(10);
    expect(err.mock.calls.map(([text]) => String(text)).join('')).toContain(
      'Listed 10 of 50 tasks',
    );
  });

  it('keeps and prints what it read when a later page fails, and says it stopped there', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(page(['t-1', 't-2'], 5, 'next-1'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ title: 'Server error', status: 500 }), {
          status: 500,
          headers: { 'content-type': 'application/problem+json' },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    await run('--json', 'tasks', 'list');

    const printed = JSON.parse(String(out.mock.calls[0][0])) as { id: string }[];
    expect(printed.map((row) => row.id)).toEqual(['t-1', 't-2']);
    expect(err.mock.calls.map(([text]) => String(text)).join('')).toContain(
      'Listed 2 of 5 tasks; reading the next page failed',
    );
  });
});
