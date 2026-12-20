import { GithubSkillSourceGateway } from '../infrastructure/github-skill-source.gateway';

/**
 * Reading a skill's folder from a public GitHub repository: the ref pinned to
 * a commit, the listing checked against the limits before any download, a
 * symlink marked rather than fetched, and GitHub's refusals in the module's
 * words. A listing read loosely would download a folder past the limits, or
 * follow a link out of it.
 */
const SHA = 'a'.repeat(40);
const address = { owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' };

type Route = { status?: number; json?: unknown; text?: string; headers?: Record<string, string> };

function fake(routes: Record<string, Route>) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix))?.[1];
      if (!route) return new Response('not found', { status: 404 });
      const body = route.json !== undefined ? JSON.stringify(route.json) : (route.text ?? '');
      return new Response(body, { status: route.status ?? 200, headers: route.headers });
    }),
  );
  return calls;
}

const commit = {
  'https://api.github.com/repos/anthropics/skills/commits/main': { json: { sha: SHA } },
};
const tree = (items: unknown[], truncated = false) => ({
  [`https://api.github.com/repos/anthropics/skills/git/trees/${encodeURIComponent(`${SHA}:skills/pdf`)}`]:
    {
      json: { tree: items, truncated },
    },
});

describe('GithubSkillSourceGateway', () => {
  it('pins the ref to its commit and downloads each file at it', async () => {
    const calls = fake({
      ...commit,
      ...tree([
        { path: 'SKILL.md', mode: '100644', type: 'blob', size: 5 },
        { path: 'scripts', mode: '040000', type: 'tree' },
        { path: 'scripts/a.py', mode: '100644', type: 'blob', size: 1 },
      ]),
      [`https://raw.githubusercontent.com/anthropics/skills/${SHA}/skills/pdf/SKILL.md`]: {
        text: 'hello',
      },
      [`https://raw.githubusercontent.com/anthropics/skills/${SHA}/skills/pdf/scripts/a.py`]: {
        text: 'x',
      },
    });

    const read = await new GithubSkillSourceGateway().readFolder(address);

    expect(read.ok && read.revision).toBe(SHA);
    expect(
      read.ok && read.entries.map((entry) => [entry.path, new TextDecoder().decode(entry.bytes)]),
    ).toEqual([
      ['SKILL.md', 'hello'],
      ['scripts/a.py', 'x'],
    ]);
    expect(calls.filter((url) => url.startsWith('https://api.github.com'))).toHaveLength(2);
  });

  it('reads the commit it was given, never the ref again', async () => {
    const calls = fake({
      ...tree([{ path: 'SKILL.md', mode: '100644', type: 'blob', size: 1 }]),
      [`https://raw.githubusercontent.com/anthropics/skills/${SHA}/`]: { text: 'x' },
    });

    await new GithubSkillSourceGateway().readFolder(address, SHA);

    expect(calls.some((url) => url.includes('/commits/'))).toBe(false);
  });

  it('refuses a listing past a limit without downloading anything', async () => {
    const calls = fake({
      ...commit,
      ...tree(
        Array.from({ length: 51 }, (_, i) => ({
          path: `f${i}.md`,
          mode: '100644',
          type: 'blob',
          size: 1,
        })),
      ),
    });

    const read = await new GithubSkillSourceGateway().readFolder(address);

    expect(read).toMatchObject({ ok: false, refusal: { reason: 'too-many-files', count: 51 } });
    expect(calls.some((url) => url.startsWith('https://raw.githubusercontent.com'))).toBe(false);
  });

  it('marks a symlink and never fetches what it points at', async () => {
    const calls = fake({
      ...commit,
      ...tree([
        { path: 'SKILL.md', mode: '100644', type: 'blob', size: 1 },
        { path: 'link', mode: '120000', type: 'blob', size: 11 },
      ]),
      [`https://raw.githubusercontent.com/anthropics/skills/${SHA}/skills/pdf/SKILL.md`]: {
        text: 'x',
      },
    });

    const read = await new GithubSkillSourceGateway().readFolder(address);

    expect(read.ok && read.entries.find((entry) => entry.path === 'link')?.symlink).toBe(true);
    expect(calls.some((url) => url.endsWith('/link'))).toBe(false);
  });

  it('answers a missing or private folder as not found', async () => {
    fake({});

    await expect(new GithubSkillSourceGateway().readFolder(address)).rejects.toMatchObject({
      code: 'BOTS_058',
    });
  });

  it('answers GitHub’s rate limit with the module’s code', async () => {
    fake({
      'https://api.github.com': {
        status: 403,
        json: { message: 'API rate limit exceeded for 1.2.3.4.' },
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '9999999999' },
      },
    });

    await expect(new GithubSkillSourceGateway().readFolder(address)).rejects.toMatchObject({
      code: 'BOTS_060',
    });
  });
});
