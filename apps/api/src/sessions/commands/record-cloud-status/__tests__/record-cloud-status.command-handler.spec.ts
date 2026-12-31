import { beforeEach, describe, expect, it } from 'vitest';
import {
  type WorkSessionRepositoryFake,
  workSessionRepositoryFake,
} from '../../../__tests__/session-repository.spec-support';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import { WorkSessionEntity } from '../../../domain/work-session.entity';
import { RecordCloudStatusCommand } from '../record-cloud-status.command';
import { RecordCloudStatusCommandHandler } from '../record-cloud-status.command-handler';

/**
 * The extension reports every minute; the log takes what is new. A cloud
 * session's state is drawn by the same observed vocabulary as any other.
 */

const SCOPE = {
  userId: 'user-1',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};
const CLOUD_ID = 'session_014a8EH8DJs95X1iK8ZH9Y82';

function startedCloudSession(cloudId = CLOUD_ID): WorkSessionEntity {
  const session = WorkSessionEntity.request({
    organizationId: 'org-acme',
    projectId: 'project-1',
    createdByUserId: 'user-1',
    hostId: 'host-1',
    slug: 'bold-otter-3f9a7k',
    agent: 'claude-code',
    place: 'cloud',
  });
  session.recordEvent({
    seq: 1,
    kind: SESSION_EVENT_KINDS.STARTED,
    payload: { agentSessionId: cloudId, checkouts: [] },
    occurredAt: new Date(),
  });
  return session;
}

describe('RecordCloudStatusCommandHandler', () => {
  let session: WorkSessionEntity;
  let sessions: WorkSessionRepositoryFake;
  let handler: RecordCloudStatusCommandHandler;

  beforeEach(() => {
    session = startedCloudSession();
    sessions = workSessionRepositoryFake({
      findCloudByCloudIds: async () => [session],
      appendEventsIf: async (target, events) => {
        for (const [index, event] of events.entries()) {
          target.recordEvent({
            seq: 10 + index,
            kind: event.kind,
            payload: event.payload,
            occurredAt: new Date(),
          });
        }
        return { accepted: [], rejected: [], appended: [] };
      },
    });
    handler = new RecordCloudStatusCommandHandler(sessions);
  });

  const report = (state: 'running' | 'needs-input' | 'failed' | 'done' | 'stopped') =>
    handler.execute(
      new RecordCloudStatusCommand({
        scope: SCOPE,
        report: { sessions: [{ cloudSessionId: CLOUD_ID, state }] },
      }),
    );

  it('records what the extension saw as the agent observed', async () => {
    await expect(report('running')).resolves.toEqual({ matched: 1 });
    expect(sessions.findCloudByCloudIds).toHaveBeenCalledWith(SCOPE, [CLOUD_ID]);
    expect(sessions.appendEventsIf).toHaveBeenCalledWith(
      session,
      [
        expect.objectContaining({
          kind: SESSION_EVENT_KINDS.AGENT_OBSERVED,
          payload: { state: 'working', cloudState: 'running' },
        }),
      ],
      expect.any(Function),
    );
  });

  // What breaks this: an append that refuses the deleted session with a 404, so
  // the sessions after it in the report are never written.
  it('goes on with the report past a session deleted since it was read', async () => {
    const deleted = startedCloudSession('session_deleted');
    const recordAppend = sessions.appendEventsIf.getMockImplementation();
    sessions.findCloudByCloudIds.mockResolvedValue([deleted, session]);
    sessions.appendEventsIf.mockImplementation(async (target, events, holds) =>
      target === deleted ? null : (recordAppend?.(target, events, holds) ?? null),
    );

    await handler.execute(
      new RecordCloudStatusCommand({
        scope: SCOPE,
        report: {
          sessions: [
            { cloudSessionId: 'session_deleted', state: 'running' },
            { cloudSessionId: CLOUD_ID, state: 'running' },
          ],
        },
      }),
    );

    expect(deleted.lastObservedState).toBeNull();
    expect(session.lastObservedState).toBe('working');
  });

  it('writes nothing for a repeat, but takes the second report of waiting on you', async () => {
    await report('running');
    await report('running');
    expect(sessions.appendEventsIf).toHaveBeenCalledTimes(1);

    await report('needs-input');
    await report('needs-input');
    await report('needs-input');
    // The change, then the confirmation that starts the clock; then nothing.
    expect(sessions.appendEventsIf).toHaveBeenCalledTimes(3);
    expect(session.lastObservedState).toBe('blocked');
    expect(session.observedSince).not.toBeNull();
  });

  it('reads a failed turn as waiting on you, and a finished one as done', async () => {
    await report('failed');
    expect(session.lastObservedState).toBe('blocked');
    await report('done');
    expect(session.lastObservedState).toBe('done');
  });

  it('touches nothing it was not asked about', async () => {
    sessions.findCloudByCloudIds.mockResolvedValue([]);
    await expect(report('running')).resolves.toEqual({ matched: 0 });
    expect(sessions.appendEventsIf).not.toHaveBeenCalled();
  });
});
