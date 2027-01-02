import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { membershipAccessPolicyFake } from '../../../__tests__/organizations-collaborators.spec-support';
import { organizationAuthFake } from '../../../__tests__/organizations-ports.spec-support';
import type { MembershipAccessPolicy } from '../../../application/membership-access.policy';
import { AddMemberCommand } from '../add-member.command';
import { AddMemberCommandHandler } from '../add-member.command-handler';

describe('AddMemberCommandHandler', () => {
  const headers = { cookie: 'session=abc' };
  const member = {
    id: 'm1',
    organizationId: testId<OrganizationId>('org1'),
    userId: testId<UserId>('u1'),
    role: 'member',
    createdAt: '2024-01-01T00:00:00.000Z',
    user: null,
  };
  const input = { userId: testId<UserId>('u1'), role: 'member' as const, teamId: 'team1' };

  function handlerWith(admit: MembershipAccessPolicy['admit']) {
    const organizations = organizationAuthFake({
      addMember: async () => member,
      removeMember: async () => member,
    });
    const handler = new AddMemberCommandHandler(
      organizations,
      membershipAccessPolicyFake({ admit }),
    );
    return { handler, organizations };
  }

  it('adds the member through the policy and answers the member id', async () => {
    const { handler, organizations } = handlerWith(async (write) => write());

    const id = await handler.execute(
      new AddMemberCommand({ headers, organizationId: testId('org1'), input }),
    );

    expect(id).toBe('m1');
    expect(organizations.addMember).toHaveBeenCalledWith(headers, 'org1', input);
  });

  it('takes the member back off the roster as the undo', async () => {
    const { handler, organizations } = handlerWith(async (write, undo) => {
      const entry = await write();
      await undo(entry);
      throw new Error('grant failed');
    });

    await expect(
      handler.execute(new AddMemberCommand({ headers, organizationId: testId('org1'), input })),
    ).rejects.toThrow('grant failed');
    expect(organizations.removeMember).toHaveBeenCalledWith(headers, 'org1', 'm1');
  });
});
