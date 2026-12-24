import { describe, expect, it, vi } from 'vitest';
import type { Project } from '../lib/api-types';
import { ApiClient } from '../lib/client';
import { type CliError, ExitCode } from '../lib/errors';
import {
  everyBot,
  everyProject,
  findRepositoryInProjects,
  pickByNameOrId,
  resolveBot,
  resolveProject,
  resolveRepository,
} from '../lib/resolve';

/**
 * A person names a host, a project or a repository the way they think of it;
 * the API takes ids. Picking the wrong one starts an agent on the wrong
 * machine, so an ambiguous name is refused, never guessed.
 */

const HOST_A = { id: '0b5d0c7e-1111-4a5b-8c9d-000000000001', name: 'mac-studio' };
const HOST_B = { id: '0b5d0c7e-1111-4a5b-8c9d-000000000002', name: 'hetzner' };

function project(overrides: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    slug: overrides.name,
    repositories: [],
    defaultHostId: null,
    defaultAgent: null,
    isUnassigned: false,
    ...overrides,
  };
}

const APP = {
  installationId: 'inst-1',
  githubRepoId: '1234',
  repositoryFullName: 'acme/app',
  baseBranch: 'main',
  isDefault: true,
};

describe('pickByNameOrId', () => {
  it('finds by name regardless of case, and by id', () => {
    expect(pickByNameOrId([HOST_A, HOST_B], 'Mac-Studio', 'host', 'opp hosts list')).toBe(HOST_A);
    expect(pickByNameOrId([HOST_A, HOST_B], HOST_B.id, 'host', 'opp hosts list')).toBe(HOST_B);
  });

  it('refuses a name two items share instead of picking one', () => {
    const twin = { ...HOST_B, name: 'mac-studio' };
    try {
      pickByNameOrId([HOST_A, twin], 'mac-studio', 'host', 'opp hosts list');
      expect.unreachable();
    } catch (error) {
      expect((error as CliError).exitCode).toBe(ExitCode.USAGE);
      expect((error as CliError).hint).toContain('opp hosts list');
    }
  });

  it('answers not found, with where to look, for a name nothing has', () => {
    try {
      pickByNameOrId([HOST_A], 'laptop', 'host', 'opp hosts list');
      expect.unreachable();
    } catch (error) {
      expect((error as CliError).exitCode).toBe(ExitCode.NOT_FOUND);
    }
  });
});

describe('findRepositoryInProjects', () => {
  it('prefers a named project over Unassigned, and sends GitHub’s id as a number', () => {
    const unassigned = project({
      id: 'p-0',
      name: 'Unassigned',
      isUnassigned: true,
      repositories: [APP],
    });
    const named = project({ id: 'p-1', name: 'App', repositories: [APP] });

    const found = findRepositoryInProjects([unassigned, named], 'ACME/app');

    expect(found).toEqual({
      installationId: 'inst-1',
      githubRepoId: 1234,
      baseBranch: 'main',
      fullName: 'acme/app',
      projectId: 'p-1',
    });
  });

  it('answers null when no project holds the repository', () => {
    expect(findRepositoryInProjects([project({ id: 'p-1', name: 'App' })], 'acme/app')).toBeNull();
  });
});

describe('resolveRepository', () => {
  const respond = (routes: Record<string, unknown>) =>
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname.replace('/api/v1', '');
      if (!(path in routes)) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(routes[path]), { status: 200 });
    });

  it('falls back to the installations when no project holds it, asking the owner’s first', async () => {
    const fetchImpl = respond({
      '/projects': { data: [], meta: { total: 0, limit: 100, nextCursor: null } },
      '/installations/page': {
        data: [
          { id: 'inst-other', accountLogin: 'someone' },
          { id: 'inst-acme', accountLogin: 'acme' },
        ],
        meta: { total: 2, limit: 100, nextCursor: null },
      },
      '/installations/inst-acme/repositories': {
        data: [
          { githubRepoId: 98, fullName: 'acme/api-docs', defaultBranch: 'main' },
          { githubRepoId: 99, fullName: 'acme/api', defaultBranch: 'trunk' },
        ],
        meta: { total: 2, page: 1, limit: 100, totalPages: 1 },
      },
    });
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    const found = await resolveRepository(client, 'acme/api');

    expect(found).toEqual({
      installationId: 'inst-acme',
      githubRepoId: 99,
      baseBranch: 'trunk',
      fullName: 'acme/api',
    });
    const asked = fetchImpl.mock.calls.map(([url]) => new URL(url));
    expect(asked.map((url) => url.pathname)).not.toContain(
      '/api/v1/installations/inst-other/repositories',
    );
    // Searched on the API, not read whole.
    const read = asked.find((url) => url.pathname.endsWith('/repositories'));
    expect(read?.searchParams.get('q')).toBe('acme/api');
  });

  it('refuses something that is not owner/name before asking the API', async () => {
    const fetchImpl = respond({});
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    await expect(resolveRepository(client, 'just-a-name')).rejects.toMatchObject({
      exitCode: ExitCode.USAGE,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('the projects, read a page at a time', () => {
  const pageOf = (projects: Project[], nextCursor: string | null, total: number) =>
    new Response(JSON.stringify({ data: projects, meta: { total, limit: 100, nextCursor } }), {
      status: 200,
    });

  it('finds a project by name past the first page by searching for it on the API', async () => {
    const wanted = project({ id: 'p-9', name: 'Juno' });
    const fetchImpl = vi.fn(async (url: string) => {
      const query = new URL(url).searchParams;
      if (query.get('cursor') === 'c-1') return pageOf([wanted], null, 2);
      return pageOf([project({ id: 'p-1', name: 'Juno old' })], 'c-1', 2);
    });
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    await expect(resolveProject(client, 'juno')).resolves.toMatchObject({ id: 'p-9' });
    expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get('q')).toBe('juno');
  });

  it('reads an id by id, never by name', async () => {
    const id = '0b5d0c7e-1111-4a5b-8c9d-000000000009';
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(project({ id, name: 'Juno' })), { status: 200 }),
    );
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    await expect(resolveProject(client, id)).resolves.toMatchObject({ id });
    expect(new URL(fetchImpl.mock.calls[0][0]).pathname).toBe(`/api/v1/projects/${id}`);
  });

  it('stops at its bound and says how many the API holds, so a list can warn', async () => {
    let served = 0;
    const fetchImpl = vi.fn(async () => {
      served += 1;
      return pageOf([project({ id: `p-${served}`, name: `P${served}` })], `c-${served}`, 100_000);
    });
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    const walk = await everyProject(client);

    expect(fetchImpl).toHaveBeenCalledTimes(100);
    expect(walk.projects.length).toBeLessThan(walk.total);
  });
});

describe('the bots, read a page at a time', () => {
  const pageOf = (
    bots: { id: string; name: string }[],
    page: number,
    totalPages: number,
    total: number,
  ) =>
    new Response(JSON.stringify({ data: bots, meta: { total, page, limit: 100, totalPages } }), {
      status: 200,
    });

  it('finds a bot by name by searching for it on the API, past the first page', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return page === 2
        ? pageOf([{ id: 'b-2', name: 'Juno' }], 2, 2, 2)
        : pageOf([{ id: 'b-1', name: 'Juno old' }], 1, 2, 2);
    });
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    await expect(resolveBot(client, 'juno')).resolves.toMatchObject({ id: 'b-2' });
    expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get('q')).toBe('juno');
  });

  it('stops at its bound and says how many the API holds, so a list can warn', async () => {
    let served = 0;
    const fetchImpl = vi.fn(async () => {
      served += 1;
      return pageOf([{ id: `b-${served}`, name: `B${served}` }], served, 100_000, 100_000);
    });
    const client = new ApiClient({ apiUrl: 'https://api.example.com', token: 't', fetchImpl });

    const walk = await everyBot(client);

    expect(fetchImpl).toHaveBeenCalledTimes(100);
    expect(walk.bots.length).toBeLessThan(walk.total);
  });
});
