import type { IncomingHttpHeaders } from 'node:http';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { membershipAccessPolicyFake } from '../../../__tests__/organizations-collaborators.spec-support';
import {
  type MemberRepositoryFake,
  memberRepositoryFake,
  type OrganizationAuthFake,
  organizationAuthFake,
} from '../../../__tests__/organizations-ports.spec-support';
import { UpdateMemberRoleCommand } from '../update-member-role.command';
import { UpdateMemberRoleCommandHandler } from '../update-member-role.command-handler';

const headers: IncomingHttpHeaders = { cookie: 'session=abc' };

const member = {
  id: 'm1',
  organizationId: testId<OrganizationId>('org1'),
  userId: testId<UserId>('u1'),
  role: 'member',
  createdAt: new Date('2024-01-01T00:00:00.000Z'),
  user: {
    id: 'u1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    image: null,
    firstName: 'Ada',
    lastName: 'Lovelace',
    isActive: true,
    emailVerified: true,
  },
};

describe('UpdateMemberRoleCommandHandler', () => {
  let organizations: OrganizationAuthFake;
  let members: MemberRepositoryFake;
  let membershipAccess: ReturnType<typeof membershipAccessPolicyFake>;
  let handler: UpdateMemberRoleCommandHandler;

  const change = (role: string) =>
    handler.execute(
      new UpdateMemberRoleCommand({
        headers,
        organizationId: testId('org1'),
        memberId: 'm1',
        role,
      }),
    );

  beforeEach(() => {
    members = memberRepositoryFake({ findMembershipById: async () => Some(member) });
    organizations = organizationAuthFake({
      updateMemberRole: async () => ({
        ...member,
        role: 'admin',
        createdAt: '2024-01-01T00:00:00.000Z',
      }),
    });
    membershipAccess = membershipAccessPolicyFake({ reassign: (_entry, write) => write() });
    vi.spyOn(membershipAccess, 'reassign');
    handler = new UpdateMemberRoleCommandHandler(organizations, members, membershipAccess);
  });

  it("reassigns the member named by the row, with Better Auth's change as the write", async () => {
    expect(await change('admin')).toBe('m1');

    expect(membershipAccess.reassign).toHaveBeenCalledWith(
      { userId: 'u1', organizationId: 'org1', role: 'admin' },
      expect.any(Function),
    );
    expect(organizations.updateMemberRole).toHaveBeenCalledWith(headers, 'org1', 'm1', 'admin');
  });

  it('refuses a member that is not in the organization before touching any role', async () => {
    members.findMembershipById.mockResolvedValue(None);

    await expect(change('admin')).rejects.toMatchObject({ code: 'ORG_005' });
    expect(membershipAccess.reassign).not.toHaveBeenCalled();
    expect(organizations.updateMemberRole).not.toHaveBeenCalled();
  });
});
