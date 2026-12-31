import {
  defineAbilitiesFromPermissions,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import { EMPTY } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { AuthErrors } from '../../../../auth/domain/auth.errors';
import { credentialWith } from '../../../__tests__/credentials.spec-support';
import { StreamWorkspaceEventsHttpController } from '../stream-workspace-events.http.controller';

const SCOPE = {
  userId: testId<UserId>('user-1'),
  organizationId: testId<OrganizationId>('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

/**
 * `GET /v1/events` carries what the ability on the request may read, which the interceptor left
 * there, and of that only what the credential's scopes name.
 */
describe('StreamWorkspaceEventsHttpController', () => {
  const ability = defineAbilitiesFromPermissions([
    { action: 'read', subject: 'Project' },
    { action: 'read', subject: 'Session' },
  ]);

  function wiring() {
    const queryBus = queryBusFake(async () => EMPTY);
    return { queryBus, controller: new StreamWorkspaceEventsHttpController(queryBus) };
  }

  it.each([
    {
      caller: 'a person',
      credential: null,
      types: ['project.changed', 'session.changed', 'inboxMark.changed', 'inboxReport.changed'],
    },
    {
      caller: 'a credential of theirs',
      credential: credentialWith('projects:read'),
      types: ['project.changed'],
    },
  ])('asks for what $caller may read, and for nothing else', async ({ credential, types }) => {
    const { queryBus, controller } = wiring();

    await controller.stream({ ability }, SCOPE, credential);

    expect(queryBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        organizationId: 'org-acme',
        types: new Set(types),
      }),
    );
  });

  it.each([
    { caller: 'a request with no ability on it', request: {}, credential: null },
    {
      caller: 'a credential that may read none of it',
      request: { ability },
      credential: credentialWith('profile:read'),
    },
  ])('refuses $caller, and opens no stream', async ({ request, credential }) => {
    const { queryBus, controller } = wiring();

    await expect(controller.stream(request, SCOPE, credential)).rejects.toMatchObject({
      code: AuthErrors.FORBIDDEN.code,
    });
    expect(queryBus.execute).not.toHaveBeenCalled();
  });
});
