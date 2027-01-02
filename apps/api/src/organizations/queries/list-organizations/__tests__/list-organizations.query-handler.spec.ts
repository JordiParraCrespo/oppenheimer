import type { OrganizationId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { organizationAuthFake } from '../../../__tests__/organizations-ports.spec-support';
import { ListOrganizationsQuery } from '../list-organizations.query';
import { ListOrganizationsQueryHandler } from '../list-organizations.query-handler';

const headers = { cookie: 'session=abc' };
const org = (id: string) => ({
  id: testId<OrganizationId>(id),
  name: id,
  slug: id,
  logo: null,
  metadata: null,
  createdAt: '2026-01-01T00:00:00.000Z',
});

function handlerListing(ids: string[]) {
  return new ListOrganizationsQueryHandler(
    organizationAuthFake({ list: async () => ids.map(org) }),
  );
}

describe('ListOrganizationsQueryHandler', () => {
  it('keeps Better Auth’s order when the session has no selection', async () => {
    const result = await handlerListing(['org1', 'org2']).execute(
      new ListOrganizationsQuery({ headers, activeOrganizationId: null, resourceScope: null }),
    );
    expect(result.map((o) => o.id)).toEqual(['org1', 'org2']);
  });

  it('puts the session active organization first for organization-aware screens', async () => {
    const result = await handlerListing(['org1', 'org2', 'org3']).execute(
      new ListOrganizationsQuery({
        headers,
        activeOrganizationId: testId('org2'),
        resourceScope: null,
      }),
    );
    expect(result.map((o) => o.id)).toEqual(['org2', 'org1', 'org3']);
  });

  it('shows a credential pinned to one organization only that one', async () => {
    const result = await handlerListing(['org1', 'org2']).execute(
      new ListOrganizationsQuery({
        headers,
        activeOrganizationId: null,
        resourceScope: { organizationIds: [testId('org2')] },
      }),
    );
    expect(result.map((o) => o.id)).toEqual(['org2']);
  });
});
