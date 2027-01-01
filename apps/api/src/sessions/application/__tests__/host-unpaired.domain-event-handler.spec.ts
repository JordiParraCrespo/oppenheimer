import { Logger } from '@nestjs/common';
import type { HostId, SessionId } from '@oppenheimer/shared';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  sessionBatches,
  workSessionRepositoryFake,
} from '../../__tests__/session-repository.spec-support';
import { storedSession } from '../../__tests__/session-rows.spec-support';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { HostUnpairedStopsSessionsDomainEventHandler } from '../event-handlers/host-unpaired.domain-event-handler';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const EVENT = { id: 'e1f2a3b4-c5d6-4e7f-8a9b-0c1d2e3f4a5b', aggregateId: HOST, wipe: false };

function repository(found: WorkSessionEntity[]) {
  return workSessionRepositoryFake({
    findUnresolvedOnHostForSystem: () => sessionBatches(found),
    appendEvents: async () => ({ accepted: [], rejected: [], appended: [] }),
  });
}

const session = (id: SessionId) => storedSession(id, { hostId: HOST });

describe('HostUnpairedStopsSessionsDomainEventHandler', () => {
  it('stops every session running on the removed host, one stop entry each', async () => {
    const sessions = repository([session(testId('s1')), session(testId('s2'))]);
    await new HostUnpairedStopsSessionsDomainEventHandler(sessions).handle(EVENT);

    expect(sessions.findUnresolvedOnHostForSystem).toHaveBeenCalledWith(HOST);
    expect(sessions.appendEvents).toHaveBeenCalledTimes(2);
    const [target, entries] = sessions.appendEvents.mock.calls[0];
    expect(target.id).toBe('s1');
    // Stopped, never closed: a close pushes branches and removes worktrees,
    // which only the host could do, and the host is gone.
    expect(entries).toEqual([
      expect.objectContaining({
        kind: SESSION_EVENT_KINDS.STOPPED,
        source: 'api',
        payload: { requestedBy: 'host.unpaired' },
      }),
    ]);
  });

  // What breaks this: a delete that waited for the host left waiting for ever, which
  // keeps the session in the sidebar and its project from being archived.
  it('closes a session whose delete the host still owed, stopped or not, and leaves a stopped one', async () => {
    const at = new Date('2026-12-01T00:00:00Z');
    const closeRequest = { requestedAt: at, acceptUnpushedWork: false };
    const sessions = repository([
      storedSession(testId('s1'), { hostId: HOST, closeRequest }),
      storedSession(testId('s2'), { hostId: HOST, closeRequest, stoppedAt: at }),
      storedSession(testId('s3'), { hostId: HOST, stoppedAt: at }),
      session(testId('s4')),
      storedSession(testId('s5'), { hostId: HOST, state: 'failed' }),
    ]);
    const logged = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    onTestFinished(() => logged.mockRestore());
    await new HostUnpairedStopsSessionsDomainEventHandler(sessions).handle(EVENT);

    expect(sessions.appendEvents.mock.calls.map(([{ id }, [{ kind }]]) => [id, kind])).toEqual([
      ['s1', SESSION_EVENT_KINDS.CLOSED],
      ['s2', SESSION_EVENT_KINDS.CLOSED],
      ['s4', SESSION_EVENT_KINDS.STOPPED],
    ]);
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({ hostId: HOST, closed: 2, stopped: 1 }),
    );
  });

  it('keys each entry by the domain event, so a redelivery appends nothing new', async () => {
    const first = repository([session(testId('s1'))]);
    const second = repository([session(testId('s1'))]);
    await new HostUnpairedStopsSessionsDomainEventHandler(first).handle(EVENT);
    await new HostUnpairedStopsSessionsDomainEventHandler(second).handle(EVENT);

    const key = (sessions: typeof first) =>
      sessions.appendEvents.mock.calls[0][1][0].idempotencyKey;
    expect(key(first)).toBe(key(second));
    expect(key(first)).toContain(EVENT.id);
  });

  it('stops the sessions of a later batch when one of an earlier batch fails, then answers the failure', async () => {
    const sessions = workSessionRepositoryFake({
      findUnresolvedOnHostForSystem: () =>
        sessionBatches([session(testId('s1')), session(testId('s2'))], [session(testId('s3'))]),
      appendEvents: async ({ id }) => {
        if (id === 's1') throw new Error('the row is locked');
        return { accepted: [], rejected: [], appended: [] };
      },
    });

    // Thrown, so the outbox delivers the event again for the one that failed.
    await expect(
      new HostUnpairedStopsSessionsDomainEventHandler(sessions).handle(EVENT),
    ).rejects.toThrow('the row is locked');
    expect(sessions.appendEvents.mock.calls.map(([{ id }]) => id)).toEqual(['s1', 's2', 's3']);
  });

  it('leaves a removal with a clean-up to the closing handler', async () => {
    const sessions = repository([session(testId('s1'))]);
    await new HostUnpairedStopsSessionsDomainEventHandler(sessions).handle({
      ...EVENT,
      wipe: true,
    });

    expect(sessions.appendEvents).not.toHaveBeenCalled();
  });

  it('does nothing for a host with nothing running', async () => {
    const sessions = repository([]);
    await new HostUnpairedStopsSessionsDomainEventHandler(sessions).handle(EVENT);

    expect(sessions.appendEvents).not.toHaveBeenCalled();
  });
});
