import { AppError, systemClock } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { hostAccessFake } from '../../../../../../hosts/__tests__/hosts-ports.spec-support';
import { HostErrors } from '../../../../../../hosts/domain/hosts.errors';
import { workSessionRepositoryFake } from '../../../../../__tests__/session-repository.spec-support';
import { storedSession } from '../../../../../__tests__/session-rows.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import type { WorkSessionEntity } from '../../../../../domain/work-session.entity';
import { sessionShareRepositoryFake } from '../../../__tests__/sharing-ports.spec-support';
import { PutSessionShareCommand } from '../put-session-share.command';
import { PutSessionShareCommandHandler } from '../put-session-share.command-handler';

/**
 * Sharing opens somebody's machine to other people, so it asks what opening a
 * terminal asks, and the share acts as whoever shared last.
 */

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-1'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function harness(work: WorkSessionEntity | null = storedSession(testId('s1'))) {
  const sessions = workSessionRepositoryFake({
    findOneById: async () => (work ? Some(work) : None),
  });
  const hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });
  const shares = sessionShareRepositoryFake({ upsert: async (share) => share });
  return {
    handler: new PutSessionShareCommandHandler(
      new SessionLoaderResolver(sessions),
      hosts,
      shares,
      systemClock,
    ),
    hosts,
    shares,
  };
}

const command = () =>
  new PutSessionShareCommand({
    scope: SCOPE,
    sessionId: testId('s1'),
    userId: testId('user-1'),
    share: { audience: 'people', access: 'write', people: ['Ada@Example.com'], lifetime: '1h' },
  });

describe('PutSessionShareCommandHandler', () => {
  it('shares the session as the caller, at an address never used before', async () => {
    const { handler, shares } = harness();
    await handler.execute(command());
    await handler.execute(command());

    const [[first], [second]] = shares.upsert.mock.calls;
    expect(first).toMatchObject({
      organizationId: 'org-1',
      sessionId: 's1',
      sharedByUserId: 'user-1',
      access: 'write',
      people: ['ada@example.com'],
    });
    // A share stopped in between must not come back where its guests know it.
    expect(second.slug).not.toBe(first.slug);
  });

  it.each([
    ['a session outside the caller’s scope', null, 'SESSIONS_001'],
    ['a closed session', storedSession(testId('s1'), { state: 'resolved' }), 'SESSIONS_005'],
  ])('shares nothing for %s', async (_what, work, code) => {
    const { handler, shares } = harness(work);
    await expect(handler.execute(command())).rejects.toMatchObject({ code });
    expect(shares.upsert).not.toHaveBeenCalled();
  });

  it('shares nothing on a host the caller may no longer use', async () => {
    const { handler, hosts, shares } = harness();
    hosts.assertUsable.mockRejectedValue(new AppError(HostErrors.NOT_FOUND));
    await expect(handler.execute(command())).rejects.toMatchObject({ code: 'HOSTS_001' });
    expect(shares.upsert).not.toHaveBeenCalled();
  });
});
