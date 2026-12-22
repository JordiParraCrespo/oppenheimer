import { describe, expect, it } from 'vitest';
import { membershipAccessPolicyFake } from '../../../__tests__/organizations-collaborators.spec-support';
import {
  memberRepositoryFake,
  organizationAuthFake,
} from '../../../__tests__/organizations-ports.spec-support';
import { RemoveMemberCommand } from '../remove-member.command';
import { RemoveMemberCommandHandler } from '../remove-member.command-handler';

describe('RemoveMemberCommandHandler', () => {
  it('removes the member and revokes what the organization gave them', async () => {
    const headers = { cookie: 'session=abc' };
    const member = {
      id: 'm1',
      organizationId: 'org1',
      userId: 'u1',
      role: 'member',
      createdAt: new Date('2024-01-01T00:00:00.000Z'),
      user: null,
    };
    const organizations = organizationAuthFake({ removeMember: async () => member });
    const members = memberRepositoryFake({ findAccounts: async () => [] });
    const membershipAccess = membershipAccessPolicyFake({ revoke: async () => undefined });
    const handler = new RemoveMemberCommandHandler(organizations, members, membershipAccess);

    const result = await handler.execute(
      new RemoveMemberCommand({ headers, organizationId: 'org1', memberIdOrEmail: 'm1' }),
    );

    expect(result.id).toBe('m1');
    expect(organizations.removeMember).toHaveBeenCalledWith(headers, 'org1', 'm1');
    expect(membershipAccess.revoke).toHaveBeenCalledWith('u1', 'org1');
  });
});
