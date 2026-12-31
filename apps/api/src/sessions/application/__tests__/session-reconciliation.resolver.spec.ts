import type { HostId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';

/**
 * What a host's hello reconciles against the rows: a launch sent again, a lost
 * pane recorded stopped, an owed close sent again and the watches resent, and
 * what it leaves alone. The repositories are fresh fakes typed by their ports,
 * so a read or write the resolver did not make before fails here by name.
 */

import { Duration, systemClock, Time } from '@oppenheimer/backend-core';
import { None } from 'oxide.ts';
import { workspaceLookupFake } from '../../../organizations/__tests__/organizations-ports.spec-support';
import { userRepositoryFake } from '../../../users/__tests__/users-ports.spec-support';
import { sessionLaunchCredentialsFake } from '../../__tests__/sessions-collaborators.spec-support';
import { sessionDispatchFake } from '../../__tests__/sessions-ports.spec-support';
import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import {
  sessionTerminalWatchRepositoryFake,
  workSessionRepositoryFake,
} from '../../__tests__/session-repository.spec-support';
import type { HostSessionRow } from '../../database/work-session.repository.port';
import { SessionTerminalWatchEntity } from '../../domain/terminal/session-terminal-watch.entity';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import type { CloudFilesPort } from '../cloud/cloud-files.port';
import { CloudTaskFactory } from '../cloud/cloud-task.factory';
import { SessionLaunchSpecFactory } from '../launch/session-launch.factory';
import { SessionReconciliationResolver } from '../runner-events/session-reconciliation.resolver';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const EPOCH = 7;

function session(state: 'starting' | 'open', folder?: string, place?: 'cloud'): WorkSessionEntity {
  const entity = WorkSessionEntity.request({
    organizationId: testId('org'),
    projectId: testId('project'),
    createdByUserId: testId('user'),
    hostId: HOST,
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    ...(folder ? { place: 'folder' as const, folder } : {}),
    ...(place ? { place } : {}),
  });
  if (state === 'open') {
    entity.recordEvents([{ seq: 2, kind: 'session.started', payload: {}, occurredAt: new Date() }]);
  }
  return entity;
}

/** A session someone deleted: the close is on its log, folded as owed. */
function deleting(state: 'starting' | 'open', acceptUnpushedWork: boolean): WorkSessionEntity {
  const entity = session(state);
  entity.recordEvents([
    {
      seq: 3,
      kind: 'session.close_requested',
      payload: { acceptUnpushedWork },
      occurredAt: new Date(),
    },
  ]);
  return entity;
}

/** A session the API stopped `ago` milliseconds back, which its host has not been seen to do. */
function stopping(state: 'starting' | 'open', ago = 0, seen = false): WorkSessionEntity {
  const entity = session(state);
  if (seen) {
    entity.recordEvents([
      {
        seq: 2,
        kind: 'agent.observed',
        payload: { state: 'working' },
        occurredAt: Time.now().subtract(Duration.milliseconds(ago)).toDate(),
      },
    ]);
  }
  entity.recordEvents([
    {
      seq: 3,
      kind: 'session.stopped',
      payload: { requestedBy: 'api', owed: true },
      occurredAt: Time.now().subtract(Duration.milliseconds(ago)).toDate(),
    },
  ]);
  return entity;
}

function harness(rows: HostSessionRow[], watches: SessionTerminalWatchEntity[] = []) {
  let minted = 0;
  const cloudFiles = {
    keep: vi.fn(),
    link: vi.fn(async () => `https://api.test/f/link-${++minted}`),
    sampleLink: () => '',
    open: vi.fn(),
  } satisfies CloudFilesPort;
  // Reconciliation reads the host's rows and appends a stop only under the row
  // lock; any other read or write of the sessions is not its to make.
  const sessions = workSessionRepositoryFake({
    findUnresolvedForHostForMachine: async () => rows,
    findStoppedToSettleForMachine: async (_hostId, held) =>
      rows
        .map((row) => row.session)
        .filter((row) => row.stopOwedSince || (row.stoppedAt && held.includes(row.id))),
    // The row under the lock is the one the resolver read, unless a test says otherwise.
    appendEventsIf: async (row, _events, holds) =>
      holds(row.fold, null) ? { accepted: ['k'], rejected: [], appended: [] } : null,
    whileStopOwed: async (row, since, send) =>
      row.stopOwedSince?.getTime() === since.getTime() ? send() : false,
  });
  const dispatch = sessionDispatchFake({
    create: vi.fn().mockResolvedValue({ delivered: true, hints: [] }),
    close: vi.fn().mockResolvedValue({ delivered: true, hints: [] }),
    stop: vi.fn().mockResolvedValue({ delivered: true, hints: [] }),
    watchTerminal: vi.fn().mockResolvedValue({ delivered: true, hints: [] }),
  });
  const terminalWatches = sessionTerminalWatchRepositoryFake({
    findForSessions: async () => watches,
  });
  const launches = new SessionLaunchSpecFactory(
    workspaceLookupFake({ slugOf: async () => 'jordi' }),
    sessionLaunchCredentialsFake({ for: vi.fn().mockResolvedValue({}) }),
    new CloudTaskFactory(cloudFiles),
    userRepositoryFake({ findOneById: async () => None }),
  );
  return {
    sessions,
    dispatch,
    resolver: new SessionReconciliationResolver(
      sessions,
      dispatch,
      launches,
      terminalWatches,
      systemClock,
    ),
    terminalWatches,
  };
}

describe('SessionReconciliationResolver', () => {
  it('dispatches again a launch the host never carried out, with its prompt', async () => {
    const owed = session('starting');
    const h = harness([{ session: owed, prompt: 'fix it' }]);
    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);
    expect(outcome).toEqual({ redispatched: [owed.id], stopped: [], reclosed: [], restopped: [] });
    expect(h.dispatch.create).toHaveBeenCalledWith(owed, {
      organizationSlug: 'jordi',
      workspaceId: 'org',
      branch: 'oppenheimer/bold-otter-3f9a7k',
      prompt: 'fix it',
    });
    expect(h.sessions.appendEvents).not.toHaveBeenCalled();
  });

  it('dispatches a folder session again with no branch of ours', async () => {
    // A folder runs on whatever branch it is on; naming one would be a branch
    // the runner has nothing to do with.
    const owed = session('starting', '/home/jordi/notes');
    const h = harness([{ session: owed }]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(h.dispatch.create).toHaveBeenCalledWith(owed, {
      organizationSlug: 'jordi',
      workspaceId: 'org',
    });
  });

  it('sends the first task’s images again with it, by the ids the log recorded', async () => {
    const owed = session('starting');
    const images = [{ imageId: 'parked-1', mediaType: 'image/png' as const }];
    const h = harness([{ session: owed, prompt: 'match this', images }]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(h.dispatch.create).toHaveBeenCalledWith(owed, expect.objectContaining({ images }));
  });

  it('links a cloud session’s files afresh in its task, never sending them as images', async () => {
    const owed = session('starting', undefined, 'cloud');
    const images = [{ imageId: 'kept-1', mediaType: 'image/png' as const }];
    const h = harness([{ session: owed, prompt: 'match this', images }]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    const [, spec] = vi.mocked(h.dispatch.create).mock.calls[0];
    expect(spec.images).toBeUndefined();
    expect(spec.prompt).toContain("-o /tmp/attachments/1.png 'https://api.test/f/link-1'");
  });

  it('records stopped an open session the host no longer holds, keyed by the run and the link', async () => {
    const lost = session('open');
    const h = harness([{ session: lost }]);
    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);
    expect(outcome).toEqual({ redispatched: [], stopped: [lost.id], reclosed: [], restopped: [] });
    expect(h.sessions.appendEventsIf).toHaveBeenCalledWith(
      lost,
      [
        expect.objectContaining({
          kind: 'session.stopped',
          idempotencyKey: 'session.stopped:hello-run-1-7',
          source: 'api',
        }),
      ],
      expect.any(Function),
    );
  });

  it('records the same pane lost again on a later link of the same runner process', async () => {
    // Lost, restarted, lost again without the runner restarting: one key per
    // run made the second stop a duplicate of the first, and the session
    // stayed open on a pane that was gone.
    const lost = session('open');
    const h = harness([{ session: lost }]);
    await h.resolver.reconcile(HOST, 'run-1', 7, []);
    await h.resolver.reconcile(HOST, 'run-1', 8, []);
    const keys = h.sessions.appendEventsIf.mock.calls.map(
      ([, events]) => events[0]?.idempotencyKey,
    );
    expect(new Set(keys).size).toBe(2);
  });

  it('records nothing when the session was stopped after the rows were read', async () => {
    // The decision is taken again under the row lock: another link's hello, or
    // a person's stop, got there first.
    const lost = session('open');
    const h = harness([{ session: lost }]);
    const stoppedMeanwhile = session('open');
    stoppedMeanwhile.recordEvents([
      {
        seq: 3,
        kind: 'session.stopped',
        payload: {},
        occurredAt: new Date(),
      },
    ]);
    h.sessions.appendEventsIf.mockImplementation(async (_row, _events, holds) =>
      holds(stoppedMeanwhile.fold, null) ? { accepted: ['k'], rejected: [], appended: [] } : null,
    );

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(outcome.stopped).toEqual([]);
    expect(h.sessions.appendEvents).not.toHaveBeenCalled();
  });

  it('leaves alone what the host holds, and what is already stopped', async () => {
    const held = session('open');
    const stopped = session('open');
    stopped.recordEvents([
      { seq: 3, kind: 'session.stopped', payload: {}, occurredAt: new Date() },
    ]);
    const h = harness([{ session: held }, { session: stopped }]);
    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, [held.id]);
    expect(outcome).toEqual({ redispatched: [], stopped: [], reclosed: [], restopped: [] });
    expect(h.dispatch.create).not.toHaveBeenCalled();
    expect(h.sessions.appendEventsIf).not.toHaveBeenCalled();
  });

  it('sends a close still owed again with its acceptUnpushedWork, held or not, and records the lost pane stopped', async () => {
    // The close went out while the link was down, or on a link that dropped:
    // without this it is never sent again and the session sits stopped for good.
    const lost = deleting('open', true);
    const held = deleting('open', false);
    const h = harness([{ session: lost }, { session: held }]);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, [held.id]);

    expect(outcome).toEqual({
      redispatched: [],
      stopped: [lost.id],
      reclosed: [lost.id, held.id],
      restopped: [],
    });
    expect(h.dispatch.close).toHaveBeenCalledWith(lost, { acceptUnpushedWork: true });
    expect(h.dispatch.close).toHaveBeenCalledWith(held, { acceptUnpushedWork: false });
    expect(h.dispatch.create).not.toHaveBeenCalled();
  });

  it('closes a session deleted before its host built it, instead of building it', async () => {
    const owed = deleting('starting', false);
    const h = harness([{ session: owed, prompt: 'fix it' }]);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(outcome).toEqual({ redispatched: [], stopped: [], reclosed: [owed.id], restopped: [] });
    expect(h.dispatch.create).not.toHaveBeenCalled();
    expect(h.dispatch.close).toHaveBeenCalledWith(owed, { acceptUnpushedWork: false });
  });

  it('sends a failed session its owed close, and records nothing else about it', async () => {
    // A person may delete a failed session; its close is lost with the link
    // like any other, so the hello reads failed rows too.
    const failed = session('open');
    failed.recordEvents([{ seq: 3, kind: 'session.failed', payload: {}, occurredAt: new Date() }]);
    failed.recordEvents([
      {
        seq: 4,
        kind: 'session.close_requested',
        payload: { acceptUnpushedWork: false },
        occurredAt: new Date(),
      },
    ]);
    const h = harness([{ session: failed }]);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(outcome).toEqual({
      redispatched: [],
      stopped: [],
      reclosed: [failed.id],
      restopped: [],
    });
    expect(h.sessions.appendEventsIf).not.toHaveBeenCalled();
    expect(h.dispatch.create).not.toHaveBeenCalled();
  });

  it('sends nothing for a close the host refused or a restart superseded', async () => {
    const refused = deleting('open', false);
    refused.recordEvents([
      {
        seq: 4,
        kind: 'command.failed',
        payload: { command: 'session.close', code: 'GIT_003' },
        occurredAt: new Date(),
      },
    ]);
    const restarted = deleting('open', false);
    restarted.recordEvents([
      {
        seq: 4,
        kind: 'session.restart_requested',
        payload: {},
        occurredAt: new Date(),
      },
    ]);
    const h = harness([{ session: refused }, { session: restarted }]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, [refused.id, restarted.id]);

    expect(h.dispatch.close).not.toHaveBeenCalled();
  });

  it('counts a close that found no link as not sent again', async () => {
    const owed = deleting('open', false);
    const h = harness([{ session: owed }]);
    vi.mocked(h.dispatch.close).mockResolvedValue({ delivered: false, hints: ['host_offline'] });

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, [owed.id]);

    expect(outcome.reclosed).toEqual([]);
  });

  it('sends the watches of the live sessions a host holds again, with their counts, since a runner keeps them in memory', async () => {
    const held = session('open');
    const gone = session('open');
    const watch = SessionTerminalWatchEntity.watch({
      organizationId: testId('org'),
      sessionId: held.id,
      pattern: 'FAIL',
    });
    const h = harness([{ session: held }, { session: gone }], [watch]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, [held.id]);

    // Only the sessions the host holds: one it lost is recorded stopped, not watched.
    expect(h.terminalWatches.findForSessions).toHaveBeenCalledWith('org', [held.id]);
    // With the count already reported, so a runner that restarted counts on from it.
    expect(h.dispatch.watchTerminal).toHaveBeenCalledWith(held, {
      watchId: watch.id,
      pattern: 'FAIL',
      count: 0,
    });
  });
});

/**
 * A stop is sent once, on a link that may be gone or already dead. Before it was
 * kept as owed, a session stopped while its host was away was launched at the next
 * hello, and a running one worked on while the console said "Stopped".
 */
describe('a stop still owed to its host', () => {
  it('never launches a session that was stopped before its host had it', async () => {
    const calledOff = stopping('starting');
    const h = harness([{ session: calledOff, prompt: 'delete the old branches' }]);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);

    expect(outcome.redispatched).toEqual([]);
    expect(h.dispatch.create).not.toHaveBeenCalled();
    expect(h.sessions.appendEventsIf).not.toHaveBeenCalled();
  });

  it('is sent again at the hello of a host that still runs the session', async () => {
    const running = stopping('open');
    const h = harness([{ session: running }]);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, [running.id]);

    expect(outcome.restopped).toEqual([running.id]);
    expect(h.dispatch.stop).toHaveBeenCalledWith(running);
  });

  // What breaks this: the stop sent off the row as the hello read it, after a
  // restart asked for while the rows before it were dispatched, ends the agent
  // the restart started.
  it('is not sent once a restart took its place', async () => {
    const restarted = stopping('open', 60_000);
    const h = harness([{ session: restarted }]);
    h.sessions.whileStopOwed.mockResolvedValue(false);

    const outcome = await h.resolver.reconcile(HOST, 'run-1', EPOCH, [restarted.id]);
    await h.resolver.settleStops(HOST, [restarted.id]);

    expect(outcome.restopped).toEqual([]);
    expect(h.dispatch.stop).not.toHaveBeenCalled();
  });

  // What breaks this: a session's host lists it only once its repository is
  // cloned, minutes after it said it started, so its absence read as stopped
  // lets the agent start its task behind "Stopped".
  it('is not confirmed while the host may still be building the session', async () => {
    const building = stopping('open', Duration.minutes(10).toMilliseconds());
    const h = harness([{ session: building }]);

    await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);
    expect(h.dispatch.stop.mock.calls).toEqual([[building]]);
    await h.resolver.settleStops(HOST, []);
    expect(h.sessions.appendEventsIf).not.toHaveBeenCalled();
  });

  // What breaks this: a stop sent for a session that already stopped makes its
  // runner keep quiet about the session's next end, which then reads as running.
  it('is not sent for a session the host built and no longer lists', async () => {
    const h = harness([{ session: stopping('open', 5_000, true) }]);
    await h.resolver.reconcile(HOST, 'run-1', EPOCH, []);
    expect(h.dispatch.stop).not.toHaveBeenCalled();
  });

  it.each([
    ['whose agent was seen, soon after', 60_000, true],
    ['never seen, once no build could be going', Duration.hours(2).toMilliseconds(), false],
  ])('is confirmed for a session %s', async (_case, ago, seen) => {
    const h = harness([{ session: stopping('open', ago, seen) }]);

    await h.resolver.settleStops(HOST, []);

    expect(h.sessions.appendEventsIf).toHaveBeenCalledTimes(1);
    expect(h.sessions.appendEventsIf.mock.calls[0]?.[1]).toMatchObject([
      { kind: 'session.stop_confirmed', source: 'api' },
    ]);
    expect(h.dispatch.stop).not.toHaveBeenCalled();
  });

  // What breaks this: a restart asked for while the host was away takes the
  // owed stop's place, never arrives, and the agent works on behind "Stopped".
  it('that a restart replaced records the session its host still runs as running', async () => {
    const wanted = stopping('open', 60_000);
    const deleted = stopping('open', 60_000);
    for (const row of [wanted, deleted]) {
      row.recordEvents([
        {
          seq: 4,
          kind: 'session.restart_requested',
          payload: {},
          occurredAt: new Date(),
        },
      ]);
    }
    deleted.recordEvents([
      {
        seq: 5,
        kind: 'session.close_requested',
        payload: { acceptUnpushedWork: true },
        occurredAt: new Date(),
      },
    ]);
    const h = harness([{ session: wanted }, { session: deleted }]);

    await h.resolver.settleStops(HOST, [wanted.id, deleted.id]);

    expect(h.dispatch.stop).not.toHaveBeenCalled();
    expect(h.sessions.appendEventsIf).toHaveBeenCalledTimes(1);
    expect(h.sessions.appendEventsIf.mock.calls[0]?.[0]).toBe(wanted);
    expect(h.sessions.appendEventsIf.mock.calls[0]?.[1]).toMatchObject([
      { kind: 'session.restarted', source: 'api' },
    ]);
  });

  it('is sent again by a heartbeat only once the host has had time to act on it', async () => {
    const justNow = stopping('open', 5_000);
    const overdue = stopping('open', 60_000);
    const h = harness([{ session: justNow }, { session: overdue }]);

    await h.resolver.settleStops(HOST, [justNow.id, overdue.id]);

    expect(h.dispatch.stop.mock.calls).toEqual([[overdue]]);
    expect(h.sessions.appendEventsIf).not.toHaveBeenCalled();
  });

  // What breaks this: a session stopped a moment ago, still on its host's list
  // while the host carries the stop out, read as running again.
  it('is not taken back by a host that still lists a session stopped a moment ago', async () => {
    const h = harness([]);
    const stopped = (ago: number) => {
      const entity = session('open');
      entity.recordEvents([
        {
          seq: 3,
          kind: 'session.stopped',
          payload: { requestedBy: 'runner' },
          occurredAt: Time.now().subtract(Duration.milliseconds(ago)).toDate(),
        },
      ]);
      return entity;
    };
    const justNow = stopped(5_000);
    const longAgo = stopped(60_000);
    h.sessions.findStoppedToSettleForMachine.mockResolvedValue([justNow, longAgo]);

    await h.resolver.settleStops(HOST, [justNow.id, longAgo.id]);

    expect(h.sessions.appendEventsIf.mock.calls.map(([entity]) => entity)).toEqual([longAgo]);
  });
});
