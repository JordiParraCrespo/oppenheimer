import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { workSessionRepositoryFake } from '../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../__tests__/session-rows.spec-support';
import { sessionDispatchFake } from '../../../__tests__/sessions-ports.spec-support';
import { SessionLoaderResolver } from '../../../application/session-loader.resolver';
import { SESSION_EVENT_KINDS } from '../../../domain/session-state.policy';
import type { WorkSessionEntity } from '../../../domain/work-session.entity';
import { StopSessionCommand } from '../stop-session.command';
import { StopSessionCommandHandler } from '../stop-session.command-handler';

/** Stop is the control plane's own decision: recorded first, then sent to the host. */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function harness(work: WorkSessionEntity | null) {
  const order: string[] = [];
  const sessions = workSessionRepositoryFake({
    findOneById: async () => (work ? Some(work) : None),
    appendEvents: async () => {
      order.push('recorded');
      return { accepted: [], rejected: [], appended: [] };
    },
  });
  const dispatch = sessionDispatchFake({
    stop: async () => {
      order.push('sent');
      return { delivered: false, hints: ['host_offline'] };
    },
  });
  return {
    handler: new StopSessionCommandHandler(new SessionLoaderResolver(sessions), sessions, dispatch),
    sessions,
    dispatch,
    order,
  };
}

const command = () => new StopSessionCommand({ scope: SCOPE, sessionId: testId('s1') });

describe('StopSessionCommandHandler', () => {
  it('records the stop before the host hears of it, and answers even when the host is offline', async () => {
    const { handler, sessions, order } = harness(storedSession(testId('s1')));
    await expect(handler.execute(command())).resolves.toEqual({
      sessionId: 's1',
      hints: ['host_offline'],
    });

    expect(order).toEqual(['recorded', 'sent']);
    expect(sessions.appendEvents.mock.calls[0][1]).toEqual([
      expect.objectContaining({ kind: SESSION_EVENT_KINDS.STOPPED, source: 'api' }),
    ]);
  });

  it.each([
    ['a session outside the caller’s scope', null, 'SESSIONS_001'],
    ['a closed session', storedSession(testId('s1'), { state: 'resolved' }), 'SESSIONS_005'],
  ])('stops nothing for %s', async (_what, work, code) => {
    const { handler, sessions, dispatch } = harness(work);
    await expect(handler.execute(command())).rejects.toMatchObject({ code });
    expect(sessions.appendEvents).not.toHaveBeenCalled();
    expect(dispatch.stop).not.toHaveBeenCalled();
  });
});
