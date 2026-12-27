import { describe, expect, it } from 'vitest';
import { memberRepositoryFake } from '../../../__tests__/organizations-ports.spec-support';
import { ListMembersQuery } from '../list-members.query';
import { ListMembersQueryHandler } from '../list-members.query-handler';

describe('ListMembersQueryHandler', () => {
  it('asks the repository for the members the search and facet leave', async () => {
    const members = memberRepositoryFake({ findMembers: async () => [] });
    const handler = new ListMembersQueryHandler(members);

    await handler.execute(
      new ListMembersQuery({ organizationId: 'org1', search: 'ada', roleIds: ['r1'] }),
    );

    expect(members.findMembers).toHaveBeenCalledWith('org1', { search: 'ada', roleIds: ['r1'] });
  });
});
