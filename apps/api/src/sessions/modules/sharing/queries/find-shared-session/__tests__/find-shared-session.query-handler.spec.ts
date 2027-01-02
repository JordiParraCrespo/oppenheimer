import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { expect, it } from 'vitest';
import { testId } from '../../../../../../__tests__/ids.spec-support';
import { credentialOwnerFake } from '../../../../../../auth/__tests__/auth-ports.spec-support';
import { workSessionRepositoryFake } from '../../../../../__tests__/session-repository.spec-support';
import { SessionLoaderResolver } from '../../../../../application/session-loader.resolver';
import { sessionShareRepositoryFake } from '../../../__tests__/sharing-ports.spec-support';
import { SessionShareAccessResolver } from '../../../application/session-share-access.resolver';
import { SessionShareEntity } from '../../../domain/session-share.entity';
import { SessionShareResponseMapper } from '../../../dtos/session-share-response.mapper';
import { FindSharedSessionQuery } from '../find-shared-session.query';
import { FindSharedSessionQueryHandler } from '../find-shared-session.query-handler';

// Breaks if a token kept to one organization reads the name, the state and the
// owner of a session shared from another. Neither the session nor its owner is
// read for it: the fakes throw when they are.
it('answers "not shared" to a credential pinned to another organization', async () => {
  const share = SessionShareEntity.share({
    now: new Date(),
    organizationId: testId('org-1'),
    sessionId: testId('session-1'),
    sharedByUserId: testId('u-owner'),
    settings: { audience: 'link', access: 'read', lifetime: '24h' },
  });
  const handler = new FindSharedSessionQueryHandler(
    new SessionShareAccessResolver(
      sessionShareRepositoryFake({ findOneBySlug: async () => Some(share) }),
      new SessionLoaderResolver(workSessionRepositoryFake()),
      new FakeClock(Time.now()),
    ),
    credentialOwnerFake(),
    new SessionShareResponseMapper(),
  );
  const viewer = {
    userId: testId<UserId>('u-guest'),
    email: 'ada@example.com',
    emailVerified: true,
  };
  await expect(
    handler.execute(
      new FindSharedSessionQuery({
        slug: share.slug,
        viewer,
        resourceScope: { organizationIds: [testId<OrganizationId>('org-2')] },
      }),
    ),
  ).rejects.toMatchObject({ code: 'SESSIONS_021' });
});
