import { describe, expect, it, vi } from 'vitest';
import type { AbilityPort } from '../../../../auth/application/ability.port';
import { GetMyPermissionsQuery } from '../get-my-permissions.query';
import { GetMyPermissionsQueryHandler } from '../get-my-permissions.query-handler';

/**
 * The console gates its navigation on this list. Asked without the active
 * organization it would answer the global roles alone and hide a workspace's
 * screens from its owner; asked with an undefined one, it must mean none.
 */
describe('GetMyPermissionsQueryHandler', () => {
  function setup() {
    const granted = [{ action: 'read', subject: 'Session' }];
    const abilities = {
      forRequest: vi.fn<AbilityPort['forRequest']>(),
      permissionsForUser: vi.fn<AbilityPort['permissionsForUser']>(async () => granted),
    } satisfies AbilityPort;
    return { granted, abilities, handler: new GetMyPermissionsQueryHandler(abilities) };
  }

  it('asks for the caller in their active organization', async () => {
    const { granted, abilities, handler } = setup();
    const query = new GetMyPermissionsQuery({ userId: 'u1', role: 'user', organizationId: 'o1' });
    await expect(handler.execute(query)).resolves.toEqual(granted);
    expect(abilities.permissionsForUser).toHaveBeenCalledWith(
      { id: 'u1', role: 'user' },
      { organizationId: 'o1' },
    );
  });

  it('asks for the global roles alone without an organization', async () => {
    const { abilities, handler } = setup();
    await handler.execute(new GetMyPermissionsQuery({ userId: 'u1' }));
    expect(abilities.permissionsForUser).toHaveBeenCalledWith(
      { id: 'u1', role: undefined },
      { organizationId: null },
    );
  });
});
