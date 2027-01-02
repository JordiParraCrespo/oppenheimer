import { systemClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import {
  sessionDispatchFake,
  sessionWakesFake,
} from '../../../__tests__/sessions-ports.spec-support';
import type { SessionWake } from '../../../application/activity/session-wakes.port';
import { SessionPromptTyperResolver } from '../../../application/terminal/session-prompt-typer.resolver';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { WorkSessionEventEntity } from '../../../domain/work-session-event.entity';
import { DeliverSessionWakeCommand } from '../deliver-session-wake.command';
import {
  DeliverSessionWakeCommandHandler,
  WAKE_MAX_ATTEMPTS,
} from '../deliver-session-wake.command-handler';

/**
 * A wake reaches the agent as a prompt from `{ kind: 'wake' }` once the agent
 * is at its prompt, keyed by the wake so a retry never types it twice; a busy
 * agent is asked again a minute later, until it has been asked for four
 * hours; a session that is no longer open drops it.
 */

function sessionAt(observed: string | null, stopped = false) {
  const session = WorkSessionEntity.request({
    organizationId: testId('org-acme'),
    projectId: testId('project-1'),
    createdByUserId: testId('user-1'),
    hostId: testId('host-1'),
    slug: 'swift-wren-7gyezw',
    agent: 'claude-code',
  });
  session.recordEvents([
    { seq: 1, kind: SESSION_EVENT_KINDS.STARTED, payload: {}, occurredAt: new Date() },
    ...(observed
      ? [
          {
            seq: 2,
            kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
            payload: { state: observed },
            occurredAt: new Date(),
          },
        ]
      : []),
    ...(stopped
      ? [{ seq: 3, kind: SESSION_EVENT_KINDS.STOPPED, payload: {}, occurredAt: new Date() }]
      : []),
  ]);
  return session;
}

function harness(
  found: WorkSessionEntity | null,
  { claimedBefore = false, delivered = true } = {},
) {
  const sessions = workSessionRepositoryFake({
    findOneByIdForMachine: async () => (found ? Some(found) : None),
    appendEvents: async () => ({ accepted: [], rejected: [], appended: [] }),
    appendEventsIf: async (session, _events, holds) =>
      holds(session.fold, session.latestTurn)
        ? {
            accepted: [],
            rejected: [],
            appended: claimedBefore
              ? []
              : [
                  WorkSessionEventEntity.createNew({
                    occurredAt: new Date(),
                    sessionId: session.id,
                    seq: 9,
                    idempotencyKey: 'claimed',
                    source: 'api',
                    kind: SESSION_EVENT_KINDS.PROMPT_SENT,
                  }),
                ],
          }
        : null,
  });
  const dispatch = sessionDispatchFake({
    typeKeys: vi.fn().mockResolvedValue({ delivered, hints: delivered ? [] : ['host_offline'] }),
  });
  const wakes = sessionWakesFake({ schedule: vi.fn().mockResolvedValue(undefined) });
  const handler = new DeliverSessionWakeCommandHandler(
    sessions,
    wakes,
    new SessionPromptTyperResolver(sessions, dispatch, systemClock),
    systemClock,
  );
  return { handler, sessions, dispatch, wakes };
}

const wake = (overrides: Partial<SessionWake> = {}): SessionWake => ({
  sessionId: testId('s-1'),
  wakeId: 'gh-evt-1',
  source: 'github',
  text: '<oppenheimer from="github">Pull request #12: checks passed.</oppenheimer>',
  attempt: 0,
  ...overrides,
});

describe('DeliverSessionWakeCommandHandler', () => {
  it('types the line as a prompt from the wake, claimed by the wake', async () => {
    const { handler, sessions, dispatch, wakes } = harness(sessionAt('idle'));
    await handler.execute(new DeliverSessionWakeCommand({ wake: wake() }));
    const [, events] = vi.mocked(sessions.appendEventsIf).mock.calls[0] ?? [];
    expect(events).toEqual([
      expect.objectContaining({
        idempotencyKey: 'prompt.sent:wake-gh-evt-1-0',
        payload: {
          text: wake().text,
          sender: { kind: 'wake', source: 'github', wakeId: 'gh-evt-1' },
        },
      }),
    ]);
    expect(dispatch.typeKeys).toHaveBeenCalledOnce();
    expect(wakes.schedule).not.toHaveBeenCalled();
  });

  // The regression: a retried job typing the same wake into the agent twice.
  it('types nothing when an earlier attempt already claimed the wake', async () => {
    const { handler, dispatch, wakes } = harness(sessionAt('idle'), { claimedBefore: true });
    await handler.execute(new DeliverSessionWakeCommand({ wake: wake() }));
    expect(dispatch.typeKeys).not.toHaveBeenCalled();
    expect(wakes.schedule).not.toHaveBeenCalled();
  });

  // The regression: an attempt whose keys never reached the host left its
  // claim behind, so every later attempt read it as delivered and the wake
  // was lost although the host came back within the four hours.
  it('claims afresh on the attempt after one whose keys never reached the host', async () => {
    const offline = harness(sessionAt('idle'), { delivered: false });
    await offline.handler.execute(new DeliverSessionWakeCommand({ wake: wake() }));
    const [again] = vi.mocked(offline.wakes.schedule).mock.calls[0] ?? [];
    expect(again).toMatchObject({ attempt: 1 });

    const back = harness(sessionAt('idle'));
    await back.handler.execute(new DeliverSessionWakeCommand({ wake: again as SessionWake }));
    const [, events] = vi.mocked(back.sessions.appendEventsIf).mock.calls[0] ?? [];
    expect(events).toEqual([
      expect.objectContaining({ idempotencyKey: 'prompt.sent:wake-gh-evt-1-1' }),
    ]);
    expect(back.dispatch.typeKeys).toHaveBeenCalledOnce();
  });

  it('asks a working agent again a minute later, and gives up after four hours', async () => {
    const busy = harness(sessionAt('working'));
    const before = Time.now();
    await busy.handler.execute(new DeliverSessionWakeCommand({ wake: wake({ attempt: 3 }) }));
    expect(busy.dispatch.typeKeys).not.toHaveBeenCalled();
    const [again, at] = vi.mocked(busy.wakes.schedule).mock.calls[0] ?? [];
    expect(again).toMatchObject({ wakeId: 'gh-evt-1', attempt: 4 });
    expect(
      Time.fromDate(at as Date)
        .since(before)
        .toSeconds(),
    ).toBeGreaterThanOrEqual(59);

    const tired = harness(sessionAt('working'));
    await tired.handler.execute(
      new DeliverSessionWakeCommand({ wake: wake({ attempt: WAKE_MAX_ATTEMPTS - 1 }) }),
    );
    expect(tired.wakes.schedule).not.toHaveBeenCalled();
  });

  it('drops a wake for a session that is gone or no longer open', async () => {
    for (const found of [null, sessionAt('idle', true)]) {
      const { handler, dispatch, wakes } = harness(found);
      await handler.execute(new DeliverSessionWakeCommand({ wake: wake() }));
      expect(dispatch.typeKeys).not.toHaveBeenCalled();
      expect(wakes.schedule).not.toHaveBeenCalled();
    }
  });
});
