import { describe, expect, it, vi } from 'vitest';
import { OppenheimerClient } from '../client';
import { listAutomationsQuery } from '../tools/automations.tools';
import { listBotsQuery, waitForTurn } from '../tools/bots.tools';
import { hostTools, listProjectsQuery } from '../tools/hosts.tools';
import { promptInput, sessionBody, waitForSession } from '../tools/sessions.tools';
import { listTasksQuery } from '../tools/tasks.tools';

/**
 * What an agent on one host needs to hand work to another: a session started
 * in the right repository on the right host, and a wait that returns when the
 * helper is through or needs somebody rather than holding the call for ever.
 */

const PROJECT = {
  id: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
  defaultHostId: 'host-default',
  defaultAgent: 'codex',
  repositories: [
    {
      installationId: 'inst-1',
      githubRepoId: '11',
      repositoryFullName: 'acme/web',
      baseBranch: 'main',
      isDefault: false,
    },
    {
      installationId: 'inst-1',
      githubRepoId: '22',
      repositoryFullName: 'acme/api',
      baseBranch: 'trunk',
      isDefault: true,
    },
  ],
};

describe('sessionBody', () => {
  it('runs on the project’s default host, agent and repository when none is named', () => {
    expect(sessionBody({ task: 'fix it', project: PROJECT })).toEqual({
      hostId: 'host-default',
      agent: 'codex',
      projectId: PROJECT.id,
      name: undefined,
      prompt: 'fix it',
      checkouts: [{ installationId: 'inst-1', githubRepoId: 22, baseBranch: 'trunk' }],
      cwdGithubRepoId: 22,
    });
  });

  it('checks out the repository it names, whatever its case', () => {
    const body = sessionBody({ task: 'fix it', project: PROJECT, repository: 'ACME/web' });
    expect(body.checkouts).toEqual([
      { installationId: 'inst-1', githubRepoId: 11, baseBranch: 'main' },
    ]);
  });

  it('refuses a repository the project does not hold, saying where to look', () => {
    expect(() => sessionBody({ task: 't', project: PROJECT, repository: 'acme/docs' })).toThrow(
      /list_projects/,
    );
  });

  it('refuses to guess a host when neither the call nor the project names one', () => {
    expect(() => sessionBody({ task: 't', project: { ...PROJECT, defaultHostId: null } })).toThrow(
      /list_hosts/,
    );
  });

  it('runs in a folder on the host with no project at all', () => {
    expect(sessionBody({ task: 't', host_id: 'h-1', folder: '/srv/app' })).toMatchObject({
      hostId: 'h-1',
      folder: '/srv/app',
      agent: 'claude-code',
    });
  });
});

describe('promptInput', () => {
  it('holds a prompt to the API’s byte bound, not a character count', () => {
    const schema = promptInput('A task.');
    expect(schema.safeParse('a'.repeat(2048)).success).toBe(true);
    // 700 three-byte characters are 2100 bytes: fewer characters than the
    // bound, more bytes, which the API would refuse.
    expect(schema.safeParse('€'.repeat(700)).success).toBe(false);
  });
});

const clientAnswering = (answer: (path: string) => unknown) =>
  new OppenheimerClient({
    apiUrl: 'https://api.example.com',
    token: 't',
    fetchImpl: vi.fn<typeof fetch>(async (url) =>
      Response.json(
        answer(new URL(url instanceof Request ? url.url : url).pathname.replace('/api/v1', '')),
      ),
    ),
  });

describe('waitForSession', () => {
  it('returns the session once it settles', async () => {
    const states = ['working', 'ready-for-review'];
    const client = clientAnswering(() => ({ id: 's', lifecycle: 'open', state: states.shift() }));

    const result = await waitForSession(client, 's', 60, undefined, async () => {});

    expect(result).toEqual({
      settled: true,
      session: { id: 's', lifecycle: 'open', state: 'ready-for-review' },
    });
  });

  it('answers unsettled, without sleeping, when there is no time to wait', async () => {
    const client = clientAnswering(() => ({ id: 's', lifecycle: 'open', state: 'working' }));
    const sleep = vi.fn(async () => {});

    const result = await waitForSession(client, 's', 0, undefined, sleep);

    expect(result.settled).toBe(false);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe('waitForSession after a prompt', () => {
  it('keeps waiting on an idle session until the log shows the agent took the prompt', async () => {
    // Codex's review of #618: `send_to_session` leaves the session idle until
    // the agent is seen on it, and the wait used to answer "settled" there.
    const logs = [[], [{ seq: 8, kind: 'agent.observed', payload: { state: 'working' } }]];
    let sessionReads = 0;
    const client = clientAnswering((path) => {
      if (path.endsWith('/events')) return { data: logs.shift() ?? [], nextSeq: null };
      sessionReads += 1;
      return { id: 's', lifecycle: 'open', state: 'idle' };
    });

    const result = await waitForSession(client, 's', 60, 7, async () => {});

    expect(result).toMatchObject({ settled: true, tookWork: true });
    expect(sessionReads).toBe(2);
  });
});

describe('waitForTurn', () => {
  it('stops at an approval only the person can decide, and says what it is', async () => {
    const client = clientAnswering((path) =>
      path.endsWith('/approvals')
        ? {
            data: [{ turnId: 't-1', summary: 'Start a session on mac-studio', status: 'pending' }],
            meta: { limit: 50, nextCursor: null },
          }
        : { turns: [{ id: 't-1', status: 'running', error: null }], messages: [] },
    );

    const outcome = await waitForTurn(client, 'b-1', 't-1', 60, async () => {});

    expect(outcome.done).toBe(false);
    expect(outcome.waitingOnApproval).toEqual(['Start a session on mac-studio']);
  });

  it('returns only this turn’s replies once it completes', async () => {
    const client = clientAnswering((path) =>
      path.endsWith('/approvals')
        ? { data: [], meta: { limit: 50, nextCursor: null } }
        : {
            turns: [{ id: 't-1', status: 'completed', error: null }],
            messages: [
              { turnId: 't-0', role: 'assistant', content: 'older' },
              { turnId: 't-1', role: 'user', content: 'question' },
              { turnId: 't-1', role: 'assistant', content: 'Two runs failed.' },
            ],
          },
    );

    const outcome = await waitForTurn(client, 'b-1', 't-1', 60, async () => {});

    expect(outcome).toMatchObject({ done: true, replies: ['Two runs failed.'] });
  });
});

/**
 * `list_automations` returned the one answer `GET /automations` gave. The API
 * now answers a page at a time: what breaks this is a tool that can only
 * ever read the first page, so an agent never sees the rest.
 */
describe('listAutomationsQuery', () => {
  it('asks the API for the page, the size and the filters the agent named', () => {
    expect(
      listAutomationsQuery({
        project_id: 'p-1',
        status: 'paused',
        search: 'nightly',
        page: 3,
        limit: 50,
      }),
    ).toEqual({ projectId: 'p-1', status: 'paused', q: 'nightly', page: 3, limit: 50 });
  });

  it('starts on the first page at the API’s default size', () => {
    expect(listAutomationsQuery({})).toMatchObject({ page: 1, limit: 25 });
  });
});

/**
 * `list_tasks` returned every task in one answer. The API now answers a page
 * at a time: what breaks this is a tool that can only ever read the first
 * page, or that drops the columns the agent asked for.
 */
describe('listTasksQuery', () => {
  it('asks the API for the cursor, the size and the columns the agent named', () => {
    expect(
      listTasksQuery({
        project_id: 'p-1',
        status: ['review', 'done'],
        cursor: 'next-1',
        limit: 100,
      }),
    ).toEqual({ projectId: 'p-1', status: 'review,done', cursor: 'next-1', limit: 100 });
  });

  it('starts on the first page at the API’s default size', () => {
    expect(listTasksQuery({})).toEqual({
      projectId: undefined,
      status: undefined,
      cursor: undefined,
      limit: 50,
    });
  });
});

/**
 * `list_projects` returned every project in one answer. The API now answers a
 * page at a time and searches on its side: what breaks this is a tool that can
 * only read the first page, or that drops the agent's search.
 */
describe('listProjectsQuery', () => {
  it('asks the API for the search, the cursor and the size the agent named', () => {
    expect(listProjectsQuery({ query: ' 50%_off ', cursor: 'next-1', limit: 100 })).toEqual({
      q: '50%_off',
      cursor: 'next-1',
      limit: 100,
    });
  });

  it('sends no search for a blank one', () => {
    expect(listProjectsQuery({ query: '  ' })).toEqual({
      q: undefined,
      cursor: undefined,
      limit: 50,
    });
  });
});

/**
 * `list_hosts` answers one array, as it always has, until an agent asks for a
 * page. Regression: an agent written against the array handed a page object,
 * or a cursor that is dropped and reads the first page for ever.
 */
describe('list_hosts', () => {
  const listHosts = hostTools.find((tool) => tool.name === 'list_hosts');
  const asked = async (args: { cursor?: string; limit?: number }) => {
    const get = vi.fn(async () => []);
    await listHosts?.handler(args, { client: { get } as unknown as OppenheimerClient });
    return get.mock.calls[0];
  };

  it('reads the whole array until a page is asked for, then the page', async () => {
    expect(await asked({})).toEqual(['/hosts']);
    expect(await asked({ limit: 20 })).toEqual(['/hosts/page', { cursor: undefined, limit: 20 }]);
    expect(await asked({ cursor: 'next' })).toEqual([
      '/hosts/page',
      { cursor: 'next', limit: undefined },
    ]);
  });
});

/**
 * `list_bots` returned every bot in one answer. The API now answers a page at
 * a time and searches on its side: what breaks this is a tool that can only
 * read the first page, or that drops the agent's search.
 */
describe('listBotsQuery', () => {
  it('asks the API for the search, the page and the size the agent named', () => {
    expect(listBotsQuery({ query: ' 50%_off ', page: 3, limit: 100 })).toEqual({
      q: '50%_off',
      page: 3,
      limit: 100,
    });
  });

  it('starts on the first page at the API’s default size, with no search for a blank one', () => {
    expect(listBotsQuery({ query: ' ' })).toEqual({ q: undefined, page: undefined, limit: 50 });
  });
});
