import 'reflect-metadata';
import type { CommandBus } from '@nestjs/cqrs';
import type { ScopeResolverPort } from '@oppenheimer/backend-authz';

import type { SessionSpawnMessage } from '@oppenheimer/shared/protocol';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import type { WorkspaceLookupPort } from '../../../organizations/application/workspace-lookup.port';
import type { CreateSessionCommand } from '../../commands/create-session/create-session.command';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SessionSpawnResolver } from '../session-spawn.resolver';

const HOST = 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c5';
const OTHER_HOST = 'a1b2c3d4-3041-4c5d-8e6f-70819203b4c5';
const PROJECT = '9c8b7a6d-1b2d-4e5f-8a9b-0c1d2e3f4a5b';
const REQUEST = '6f0e3c4a-1b2d-4e5f-8a9b-0c1d2e3f4a5b';

/** A running session on HOST, the child of `parent` when one is named. */
function running(parent?: WorkSessionEntity): WorkSessionEntity {
  const entity = WorkSessionEntity.request({
    organizationId: 'org',
    projectId: PROJECT,
    createdByUserId: 'owner',
    hostId: HOST,
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    place: 'folder',
    folder: '/home/jordi/app',
    ...(parent
      ? {
          child: { parentSessionId: parent.id, outliveParent: false, quiet: false, keep: false },
        }
      : {}),
  });
  entity.recordEvent({
    seq: 1,
    kind: 'session.requested',
    payload: { agent: 'claude-code', launch: { permission: 'full' } },
    occurredAt: new Date(),
  });
  entity.recordEvent({ seq: 2, kind: 'session.started', payload: {}, occurredAt: new Date() });
  return entity;
}

function ask(overrides: Partial<SessionSpawnMessage> = {}): SessionSpawnMessage {
  return {
    type: 'session.spawn',
    requestId: REQUEST,
    parentSessionId: overrides.parentSessionId ?? '',
    agent: 'claude-code',
    prompt: 'Review parse.go; report what you find.',
    folder: '/home/jordi/app',
    outliveParent: false,
    quiet: true,
    keep: false,
    ...overrides,
  };
}

function harness(rows: WorkSessionEntity[], runningChildren = 0) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const sessions = {
    findOneByIdForMachine: vi.fn(async (id: string) => {
      const row = byId.get(id);
      return row ? Some(row) : None;
    }),
    countRunningChildrenForMachine: vi.fn(async () => runningChildren),
  } as unknown as WorkSessionRepositoryPort;
  const scopes = {
    resolve: vi.fn(async () => ({ userId: 'owner', organizationId: 'org' })),
  } as unknown as ScopeResolverPort;
  const workspaces = { isMember: vi.fn(async () => true) } as unknown as WorkspaceLookupPort;
  const execute = vi.fn(async (_command: CreateSessionCommand) => ({
    sessionId: 'child',
    hints: [],
  }));
  const bus = { execute } as unknown as CommandBus;
  return { execute, resolver: new SessionSpawnResolver(sessions, scopes, workspaces, bus) };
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

  it('refuses a ninth running child', async () => {
    const parent = running();
    const { execute, resolver } = harness([parent], 8);

    await expect(resolver.spawn(HOST, ask({ parentSessionId: parent.id }))).rejects.toMatchObject({
      code: 'SESSIONS_066',
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it('lets only one of two spawns racing for the last slot through', async () => {
    const parent = running();
    let runningChildren = 7;
    const sessions = {
      findOneByIdForMachine: vi.fn(async (id: string) => (id === parent.id ? Some(parent) : None)),
      countRunningChildrenForMachine: vi.fn(async () => runningChildren),
    } as unknown as WorkSessionRepositoryPort;
    const scopes = { resolve: vi.fn(async () => ({})) } as unknown as ScopeResolverPort;
    const workspaces = { isMember: vi.fn(async () => true) } as unknown as WorkspaceLookupPort;
    const execute = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      runningChildren += 1;
      return { sessionId: `child-${runningChildren}`, hints: [] };
    });
    const resolver = new SessionSpawnResolver(sessions, scopes, workspaces, {
      execute,
    } as unknown as CommandBus);

    const results = await Promise.allSettled([
      resolver.spawn(HOST, ask({ parentSessionId: parent.id })),
      resolver.spawn(HOST, ask({ parentSessionId: parent.id })),
    ]);

    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect(results[1]).toMatchObject({ reason: { code: 'SESSIONS_066' } });
    expect(execute).toHaveBeenCalledTimes(1);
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
