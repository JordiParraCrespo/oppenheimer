import type { HostId, ProjectId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { scopeResolverFake } from '../../../__tests__/platform-fakes.spec-support';
import { workspaceLookupFake } from '../../../organizations/__tests__/organizations-ports.spec-support';
import 'reflect-metadata';

import { emptyScope } from '@oppenheimer/backend-authz';
import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { workSessionRepositoryFake } from '../../__tests__/session-repository.spec-support';
import type { CreateSessionCommand } from '../../commands/create-session/create-session.command';
import { SessionCheckoutEntity } from '../../domain/checkouts/session-checkout.entity';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionSpawnResolver } from '../launch/session-spawn.resolver';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const OTHER_HOST = testId<HostId>('a1b2c3d4-3041-4c5d-8e6f-70819203b4c5');
const PROJECT = testId<ProjectId>('9c8b7a6d-1b2d-4e5f-8a9b-0c1d2e3f4a5b');
const REQUEST = '6f0e3c4a-1b2d-4e5f-8a9b-0c1d2e3f4a5b';
const INSTALLATION = '2a3b4c5d-1b2d-4e5f-8a9b-0c1d2e3f4a5b';

/** A running session on HOST, the child of `parent` when one is named; in a folder unless `worktree`. */
function running(parent?: WorkSessionEntity, worktree = false): WorkSessionEntity {
  const entity = WorkSessionEntity.request({
    organizationId: testId('org'),
    projectId: PROJECT,
    createdByUserId: testId('owner'),
    hostId: HOST,
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    ...(worktree ? {} : { place: 'folder' as const, folder: '/home/jordi/app' }),
    ...(parent
      ? {
          child: { parentSessionId: parent.id, outliveParent: false, quiet: false, keep: false },
        }
      : {}),
  });
  entity.recordEvents([
    {
      seq: 1,
      kind: 'session.requested',
      payload: { agent: 'claude-code', launch: { permission: 'full' } },
      occurredAt: new Date(),
    },
  ]);
  entity.recordEvents([{ seq: 2, kind: 'session.started', payload: {}, occurredAt: new Date() }]);
  return entity;
}

function ask(overrides: Partial<SessionSpawnMessage> = {}): SessionSpawnMessage {
  return {
    type: 'session.spawn',
    requestId: REQUEST,
    parentSessionId: overrides.parentSessionId ?? testId(''),
    agent: 'claude-code',
    prompt: 'Review parse.go; report what you find.',
    folder: '/home/jordi/app',
    outliveParent: false,
    quiet: true,
    keep: false,
    ...overrides,
  };
}

function harness(rows: WorkSessionEntity[], runningChildren = 0, isMember = true) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const sessions = workSessionRepositoryFake({
    findOneByIdForMachine: async (id) => {
      const row = byId.get(testId(id));
      return row ? Some(row) : None;
    },
    countRunningChildrenForMachine: async () => runningChildren,
  });
  const scopes = scopeResolverFake({
    resolve: async () => emptyScope(testId('owner'), testId('org')),
  });
  const workspaces = workspaceLookupFake({ isMember: vi.fn(async () => isMember) });
  const execute = vi.fn(async (_command: CreateSessionCommand) => ({
    sessionId: 'child',
    hints: [],
  }));
  const bus = commandBusFake(execute);
  return {
    execute,
    sessions,
    workspaces,
    resolver: new SessionSpawnResolver(sessions, scopes, workspaces, bus),
  };
}

describe('SessionSpawnResolver', () => {
  it('starts the child as the parent’s owner, in its project, under it, at its permission level', async () => {
    // Regression: a child listed outside its parent, owned by nobody, or stopping
    // at every ask under a parent the person let work unattended.
    const parent = running();
    const { execute, resolver } = harness([parent]);

    await expect(resolver.spawn(HOST, ask({ parentSessionId: parent.id }))).resolves.toEqual({
      sessionId: 'child',
    });

    const command = execute.mock.calls[0]?.[0] as CreateSessionCommand;
    expect(command.userId).toBe('owner');
    expect(command.idempotencyKey).toBe(`spawn:${REQUEST}`);
    expect(command.child).toEqual({
      parentSessionId: parent.id,
      outliveParent: false,
      quiet: true,
      keep: false,
    });
    expect(command.input).toMatchObject({
      hostId: HOST,
      projectId: PROJECT,
      folder: '/home/jordi/app',
      checkouts: [],
      launch: { permission: 'full' },
    });
  });

  it('refuses a parent that runs on another host, starting nothing', async () => {
    // Regression: a host hanging children under someone else's session.
    const parent = running();
    const { execute, resolver } = harness([parent]);

    await expect(
      resolver.spawn(OTHER_HOST, ask({ parentSessionId: parent.id })),
    ).rejects.toMatchObject({ code: 'SESSIONS_001' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses a child below the third level', async () => {
    // Regression: agents that keep delegating fill the host one level at a time.
    const top = running();
    const child = running(top);
    const grandchild = running(child);
    const { execute, resolver } = harness([top, child, grandchild]);

    await expect(
      resolver.spawn(HOST, ask({ parentSessionId: grandchild.id })),
    ).rejects.toMatchObject({ code: 'SESSIONS_065' });
    await expect(resolver.spawn(HOST, ask({ parentSessionId: child.id }))).resolves.toBeDefined();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('names the depth first, then the children running, then the owner who left', async () => {
    // The parent's agent is told one reason; another order would tell it to
    // wait for a child to end where no child may ever start.
    const top = running();
    const child = running(top);
    const grandchild = running(child);
    const refusalOf = (parent: WorkSessionEntity, children: number) =>
      harness([top, child, grandchild], children, false).resolver.spawn(
        HOST,
        ask({ parentSessionId: parent.id }),
      );

    await expect(refusalOf(grandchild, 8)).rejects.toMatchObject({ code: 'SESSIONS_065' });
    await expect(refusalOf(child, 8)).rejects.toMatchObject({ code: 'SESSIONS_066' });
    await expect(refusalOf(child, 0)).rejects.toMatchObject({
      detail: 'the parent’s owner left the workspace',
    });
  });

  it('asks for the children and the owner’s membership at once', async () => {
    const parent = running();
    const { resolver, sessions, workspaces } = harness([parent]);
    // The count answers only once the membership is asked for.
    const membershipAsked = Promise.withResolvers<void>();
    sessions.countRunningChildrenForMachine.mockImplementation(async () => {
      await membershipAsked.promise;
      return 0;
    });
    workspaces.isMember.mockImplementation(async () => {
      membershipAsked.resolve();
      return true;
    });

    await expect(resolver.spawn(HOST, ask({ parentSessionId: parent.id }))).resolves.toBeDefined();
    expect(workspaces.isMember).toHaveBeenCalledExactlyOnceWith('org', 'owner');
  });

  it('refuses a parent that stopped, starting nothing', async () => {
    const parent = running();
    parent.recordEvents([{ seq: 3, kind: 'session.stopped', payload: {}, occurredAt: new Date() }]);
    const { execute, resolver } = harness([parent]);

    await expect(resolver.spawn(HOST, ask({ parentSessionId: parent.id }))).rejects.toMatchObject({
      code: 'SESSIONS_068',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses a ninth running child', async () => {
    const parent = running();
    const { execute, resolver } = harness([parent], 8);

    await expect(resolver.spawn(HOST, ask({ parentSessionId: parent.id }))).rejects.toMatchObject({
      code: 'SESSIONS_066',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('cuts a worktree child from the commit its parent is at, through the parent’s installation', async () => {
    // Regression: a child cut from the base's tip, without the parent's
    // commits it was asked to build on.
    const parent = running(undefined, true);
    parent.attachCheckout(
      SessionCheckoutEntity.createNew({
        organizationId: testId('org'),
        sessionId: parent.id,
        installationId: INSTALLATION,
        githubRepoId: '42',
        repositoryFullName: 'acme/app',
        directoryName: 'app',
        baseBranch: 'develop',
        branch: 'oppenheimer/bold-otter-3f9a7k',
      }),
    );
    const head = '0123456789abcdef0123456789abcdef01234567';
    const { execute, resolver } = harness([parent]);

    await resolver.spawn(
      HOST,
      ask({ parentSessionId: parent.id, folder: undefined, githubRepoId: 42, startCommit: head }),
    );

    const command = execute.mock.calls[0]?.[0] as CreateSessionCommand;
    expect(command.startCommit).toBe(head);
    expect(command.input.checkouts).toEqual([
      expect.objectContaining({
        installationId: INSTALLATION,
        githubRepoId: 42,
        baseBranch: 'develop',
      }),
    ]);
  });

  it('refuses a worktree of a repository the parent does not check out', async () => {
    // Regression: a host naming any repository of the installation for a child.
    const parent = running();
    const { execute, resolver } = harness([parent]);

    await expect(
      resolver.spawn(
        HOST,
        ask({ parentSessionId: parent.id, folder: undefined, githubRepoId: 42 }),
      ),
    ).rejects.toMatchObject({ code: 'SESSIONS_003' });
    expect(execute).not.toHaveBeenCalled();
  });
});
