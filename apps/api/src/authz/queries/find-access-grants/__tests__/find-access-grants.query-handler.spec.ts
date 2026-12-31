import { emptyScope } from '@oppenheimer/backend-authz';
import { Paginated } from '@oppenheimer/backend-ddd';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { accessGrantRepositoryFake } from '../../../__tests__/authz-ports.spec-support';
import { FindAccessGrantsQuery } from '../find-access-grants.query';
import { FindAccessGrantsQueryHandler } from '../find-access-grants.query-handler';

/** Listing grants: the caller's organization alone, and never every tenant's for a caller in none. */
describe('FindAccessGrantsQueryHandler', () => {
  it('reads the page asked for in the caller’s organization', async () => {
    const page = new Paginated({ count: 0, limit: 10, page: 2, data: [] });
    const grants = accessGrantRepositoryFake({ findPageInOrganization: async () => page });

    const found = await new FindAccessGrantsQueryHandler(grants).execute(
      new FindAccessGrantsQuery({
        scope: emptyScope(testId('reader'), testId('org-1')),
        page: 2,
        limit: 10,
      }),
    );

    expect(found).toBe(page);
    expect(grants.findPageInOrganization).toHaveBeenCalledWith('org-1', { page: 2, limit: 10 });
  });

  it('refuses a platform admin with no active organization', async () => {
    const grants = accessGrantRepositoryFake();
    const scope = { ...emptyScope(testId('admin')), bypass: true };

    await expect(
      new FindAccessGrantsQueryHandler(grants).execute(
        new FindAccessGrantsQuery({ scope, page: 1, limit: 10 }),
      ),
    ).rejects.toMatchObject({ code: 'TENANT_001' });
    expect(grants.findPageInOrganization).not.toHaveBeenCalled();
  });
});
