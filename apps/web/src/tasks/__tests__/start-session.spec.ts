import { ProjectEntity, RepositoryEntity } from '@oppenheimer/frontend-consumer';
import { HOST_HOME } from '@oppenheimer/frontend-consumer/react';
import { DEFAULT_SESSION_PERMISSION } from '@oppenheimer/shared/agents';
import { describe, expect, it } from 'vitest';
import {
  parseWhere,
  repositoriesStatusOf,
  type StartSessionValues,
  startReadiness,
  startRepositories,
  toStartSession,
  whereChipOptions,
  whereValue,
} from '../lib/start-session';

/**
 * What Start session sends for each place: New session's body on a host, the
 * same body with `cloud: true` from a host into Claude Code's cloud, and a
 * vendor's launch with no host. A cloud session starts on a task.
 */
const project = new ProjectEntity(
  'p-1',
  'Mobile',
  'mobile',
  false,
  'h-1',
  'codex',
  [
    {
      id: 'r-1',
      installationId: 'i-1',
      githubRepoId: '101',
      fullName: 'acme/mobile',
      isDefault: true,
      baseBranch: 'main',
    },
  ],
  new Date(),
  new Date(),
);

const repositories = startRepositories(project, []);

function values(overrides: Partial<StartSessionValues> = {}): StartSessionValues {
  return {
    prompt: 'Fix the login',
    repository: 'i-1:101',
    place: 'host',
    hostId: 'h-1',
    agent: 'codex',
    model: null,
    permission: 'auto',
    effort: null,
    branch: null,
    folder: null,
    ...overrides,
  };
}

const checkout = { installationId: 'i-1', githubRepoId: 101, baseBranch: 'main' };

describe('the body Start session sends', () => {
  it('starts the picked agent on the host in auto mode, never bypassing permissions', () => {
    expect(DEFAULT_SESSION_PERMISSION).toBe('auto');
    expect(toStartSession(values(), repositories)).toEqual({
      session: {
        hostId: 'h-1',
        agent: 'codex',
        checkouts: [checkout],
        cwdGithubRepoId: 101,
        launch: { model: null, permission: DEFAULT_SESSION_PERMISSION },
        prompt: 'Fix the login',
      },
    });
  });

  it('sends the permission level, effort and branch picked, as New session does', () => {
    const body = toStartSession(
      values({
        agent: 'claude-code',
        model: 'claude-opus-5-5',
        permission: 'ask',
        effort: 'high',
        branch: 'release/2.1',
      }),
      repositories,
    );
    expect(body).toMatchObject({
      session: {
        checkouts: [{ ...checkout, baseBranch: 'release/2.1' }],
        launch: { model: 'claude-opus-5-5', permission: 'ask', effort: 'high' },
      },
    });
  });

  it('never sends an effort the model lacks, nor a permission level to an agent that takes none', () => {
    // Haiku under Claude Code takes no effort; a pick left from Opus is dropped.
    expect(
      toStartSession(
        values({ agent: 'claude-code', model: 'claude-haiku-4-5', effort: 'high' }),
        repositories,
      ),
    ).not.toHaveProperty('session.launch.effort');
    expect(
      toStartSession(values({ agent: 'shell', permission: 'full' }), repositories),
    ).not.toHaveProperty('session.launch.permission');
  });

  it('starts Claude Code in its cloud from the host, with no permission level', () => {
    const body = toStartSession(values({ place: 'claude-cloud' }), repositories);
    expect(body).toMatchObject({ session: { agent: 'claude-code', cloud: true, hostId: 'h-1' } });
    expect(body).not.toHaveProperty('session.launch.permission');
  });

  it('launches Cursor with no host, on the repository’s base branch', () => {
    expect(toStartSession(values({ place: 'cursor', model: 'gpt-5' }), repositories)).toEqual({
      cloud: { provider: 'cursor', checkout, prompt: 'Fix the login', model: 'gpt-5' },
    });
  });

  it('sends nothing to the cloud without a task, and a host session with none', () => {
    expect(toStartSession(values({ place: 'cursor', prompt: ' ' }), repositories)).toBeNull();
    expect(toStartSession(values({ place: 'claude-cloud', prompt: '' }), repositories)).toBeNull();
    expect(toStartSession(values({ prompt: '' }), repositories)).toMatchObject({
      session: { prompt: undefined },
    });
  });

  it('opens a session with no repository in the host’s home, never in the cloud', () => {
    const none = values({ repository: null });
    expect(toStartSession(none, repositories)).toEqual({
      session: {
        hostId: 'h-1',
        agent: 'codex',
        folder: HOST_HOME,
        launch: { model: null, permission: DEFAULT_SESSION_PERMISSION },
        prompt: 'Fix the login',
      },
    });
    expect(toStartSession({ ...none, place: 'claude-cloud' }, repositories)).toBeNull();
    expect(toStartSession({ ...none, place: 'cursor' }, repositories)).toBeNull();
  });

  it('opens a session with no repository in the folder picked on the host', () => {
    expect(
      toStartSession(values({ repository: null, folder: '/home/me/code/atlas' }), repositories),
    ).toMatchObject({ session: { hostId: 'h-1', folder: '/home/me/code/atlas' } });
  });
});

describe('the repositories Start session offers', () => {
  const reachable = [
    {
      installationId: 'i-1',
      repository: new RepositoryEntity(101, 'mobile', 'acme/mobile', 'develop', true, false, null),
    },
    {
      installationId: 'i-1',
      repository: new RepositoryEntity(202, 'web', 'acme/web', 'trunk', true, false, null),
    },
    {
      installationId: 'i-2',
      repository: new RepositoryEntity(303, 'api', 'beta/api', 'main', true, false, null),
    },
  ];

  it('lists the project’s repositories first, then every other one the workspace reaches, once', () => {
    expect(startRepositories(project, reachable).map((row) => [row.key, row.baseBranch])).toEqual([
      ['i-1:101', 'main'],
      ['i-1:202', 'trunk'],
      ['i-2:303', 'main'],
    ]);
  });

  it('starts from a repository outside the project, on its default branch', () => {
    const bare = new ProjectEntity(
      'p-2',
      'Bare',
      'bare',
      false,
      null,
      'codex',
      [],
      new Date(),
      new Date(),
    );
    expect(
      toStartSession(values({ repository: 'i-2:303' }), startRepositories(bare, reachable)),
    ).toMatchObject({
      session: {
        checkouts: [{ installationId: 'i-2', githubRepoId: 303, baseBranch: 'main' }],
        cwdGithubRepoId: 303,
      },
    });
  });
});

describe('what the repository chip says of the rest', () => {
  it('says a failed read even while another is pending, so a partial list is never shown as whole', () => {
    const pending = { error: null, isPending: true };
    const done = { error: null, isPending: false };
    expect(repositoriesStatusOf([pending, { error: new Error('502'), isPending: false }])).toBe(
      'failed',
    );
    expect(repositoriesStatusOf([done, pending])).toBe('loading');
    expect(repositoriesStatusOf([done, done])).toBeNull();
  });
});

describe('whether Start session can start', () => {
  const ready = {
    place: 'host' as const,
    promptEmpty: false,
    noRepository: false,
    hasHosts: true,
    hostOnline: true,
  };

  it('queues a session for an offline host, but holds one with no repository, whose home only the host can say', () => {
    expect(startReadiness({ ...ready, hostOnline: false })).toEqual({ hold: null, queues: true });
    expect(startReadiness({ ...ready, hostOnline: false, noRepository: true })).toEqual({
      hold: 'home',
      queues: false,
    });
    expect(startReadiness({ ...ready, noRepository: true })).toEqual({ hold: null, queues: false });
    // A folder picked needs no word from the host about home: it is queued.
    expect(
      startReadiness({ ...ready, hostOnline: false, noRepository: true, folderPicked: true }),
    ).toEqual({ hold: null, queues: true });
  });

  it('holds a cloud start without a task or a repository, and any start with no host to run it', () => {
    expect(startReadiness({ ...ready, place: 'cursor', promptEmpty: true }).hold).toBe('task');
    expect(startReadiness({ ...ready, place: 'claude-cloud', noRepository: true }).hold).toBe(
      'repository',
    );
    expect(startReadiness({ ...ready, hasHosts: false }).hold).toBe('host');
    expect(startReadiness({ ...ready, place: 'cursor', hasHosts: false }).hold).toBeNull();
  });
});

describe('the place chip', () => {
  const places = [
    { value: 'host', label: 'On a host' },
    { value: 'claude-cloud', label: 'Claude Code cloud' },
    { value: 'cursor', label: 'Cursor', disabled: true },
  ];
  const hosts = [
    { value: 'h-1', label: 'Mac-Studio', description: 'macOS' },
    { value: 'h-2', label: 'Pop-os', description: 'Offline' },
  ];
  const cloudHosts = [
    { value: 'h-1', label: 'Mac-Studio', description: 'me@acme.dev' },
    { value: 'h-2', label: 'Pop-os', disabled: true },
  ];

  it('offers a row per host for each place that needs one, and one row for a place that needs none', () => {
    const rows = whereChipOptions({ places, hosts, cloudHosts });
    expect(rows.map((row) => [row.value, row.label, Boolean(row.disabled)])).toEqual([
      ['host:h-1', 'Mac-Studio', false],
      ['host:h-2', 'Pop-os', false],
      ['claude-cloud:h-1', 'Mac-Studio · Claude Code cloud', false],
      // The host cannot start Claude Code's cloud, and Cursor has no key yet.
      ['claude-cloud:h-2', 'Pop-os · Claude Code cloud', true],
      ['cursor', 'Cursor', true],
    ]);
  });

  it('reads back the place and host a row names, and names none for a stray value', () => {
    expect(parseWhere(whereValue('host', 'h-1'))).toEqual({ place: 'host', hostId: 'h-1' });
    // Cursor's cloud runs with no host, whatever host the draft still holds.
    expect(whereValue('cursor', 'h-1')).toBe('cursor');
    expect(parseWhere('cursor')).toEqual({ place: 'cursor', hostId: null });
    expect(parseWhere('elsewhere:h-1')).toBeNull();
  });
});
