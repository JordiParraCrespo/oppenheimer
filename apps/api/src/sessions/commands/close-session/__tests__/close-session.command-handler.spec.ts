import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { beforeEach, describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import {
  type SessionDispatchFake,
  sessionDispatchFake,
} from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { CloseSessionCommand } from '../close-session.command';
import { CloseSessionCommandHandler } from '../close-session.command-handler';

/**
 * Closing is idempotent: a session that is already resolved answers as if the
 * close had just gone through, and nothing is appended or sent.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const APPENDED = { accepted: [], rejected: [], appended: [] };

describe('CloseSessionCommandHandler', () => {
  let sessions: WorkSessionRepositoryFake;
  let dispatch: SessionDispatchFake;
  let handler: CloseSessionCommandHandler;
  let work: WorkSessionEntity;

  beforeEach(() => {
    work = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'bold-otter-3f9a7k',
      agent: 'claude-code',
    });
    sessions = workSessionRepositoryFake({
      findOneById: async () => Some(work),
      appendEvents: async () => APPENDED,
    });
    dispatch = sessionDispatchFake({ close: async () => ({ delivered: true, hints: [] }) });
    handler = new CloseSessionCommandHandler(
      new SessionLoaderResolver(sessions),
      sessions,
      dispatch,
    );
  });

  const command = () =>
    new CloseSessionCommand({ scope: SCOPE, sessionId: work.id, acceptUnpushedWork: true });

  it('records a request, not an outcome, and tells the host what the caller accepted', async () => {
    await expect(handler.execute(command())).resolves.toEqual({ sessionId: work.id, hints: [] });
    // Only the host can say the close happened.
    expect(sessions.appendEvents).toHaveBeenCalledWith(work, [
      expect.objectContaining({
        kind: SESSION_EVENT_KINDS.CLOSE_REQUESTED,
        payload: { acceptUnpushedWork: true },
      }),
    ]);
    expect(dispatch.close).toHaveBeenCalledWith(work, { acceptUnpushedWork: true });
    expect(work.isResolved).toBe(false);
  });

  it('closes a cloud session at once, with nothing sent to its host', async () => {
    const cloud = WorkSessionEntity.request({
      organizationId: testId('org-acme'),
      projectId: testId('project-1'),
      createdByUserId: testId('user-1'),
      hostId: testId('host-1'),
      slug: 'calm-heron-7c2b1d',
      agent: 'claude-code',
      place: 'cloud',
    });
    sessions.findOneById.mockResolvedValue(Some(cloud));
    sessions.appendEvents.mockImplementation(async (target, events) => {
      for (const [index, event] of events.entries()) {
        target.recordEvents([
          {
            seq: index + 1,
            kind: event.kind,
            payload: event.payload,
            occurredAt: new Date(),
          },
        ]);
      }
      return APPENDED;
    });

    await expect(
      handler.execute(
        new CloseSessionCommand({ scope: SCOPE, sessionId: cloud.id, acceptUnpushedWork: false }),
      ),
    ).resolves.toEqual({ sessionId: cloud.id, hints: [] });
    expect(sessions.appendEvents).toHaveBeenCalledWith(cloud, [
      expect.objectContaining({ kind: SESSION_EVENT_KINDS.CLOSE_REQUESTED }),
      expect.objectContaining({ kind: SESSION_EVENT_KINDS.CLOSED }),
    ]);
    expect(dispatch.close).not.toHaveBeenCalled();
    expect(cloud.isResolved).toBe(true);
  });

  it('is a no-op on a session that is already closed', async () => {
    work.recordEvents([
      {
        seq: 1,
        kind: SESSION_EVENT_KINDS.CLOSED,
        payload: {},
        occurredAt: new Date(),
      },
    ]);

    await expect(handler.execute(command())).resolves.toEqual({ sessionId: work.id, hints: [] });
    expect(sessions.appendEvents).not.toHaveBeenCalled();
    expect(dispatch.close).not.toHaveBeenCalled();
  });
});
