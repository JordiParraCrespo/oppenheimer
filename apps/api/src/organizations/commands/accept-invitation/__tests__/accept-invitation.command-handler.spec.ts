import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { membershipAccessPolicyFake } from '../../../__tests__/organizations-collaborators.spec-support';
import {
  type InvitationAuthFake,
  type InvitationRepositoryFake,
  invitationAuthFake,
  invitationRepositoryFake,
  type MemberRepositoryFake,
  memberRepositoryFake,
  type OrganizationAuthFake,
  organizationAuthFake,
  organizationRepositoryFake,
} from '../../../__tests__/organizations-ports.spec-support';
import { CredentialReachPolicy } from '../../../application/credential-reach.policy';
import { AcceptInvitationCommand } from '../accept-invitation.command';
import { AcceptInvitationCommandHandler } from '../accept-invitation.command-handler';

const headers = { cookie: 'session=abc' };
const invitation = {
  id: 'inv1',
  organizationId: testId<OrganizationId>('org1'),
  email: 'invitee@x.com',
  role: 'member',
  status: 'pending',
  teamId: null,
  inviterId: testId<UserId>('u1'),
  expiresAt: new Date('2024-02-01T00:00:00.000Z'),
  createdAt: new Date('2024-01-01T00:00:00.000Z'),
};

describe('AcceptInvitationCommandHandler', () => {
  let invitationAuth: InvitationAuthFake;
  let organizations: OrganizationAuthFake;
  let invitations: InvitationRepositoryFake;
  let members: MemberRepositoryFake;
  const membership = (role: string) =>
    Some({
      id: 'm2',
      organizationId: testId<OrganizationId>('org1'),
      userId: testId<UserId>('u2'),
      role,
      createdAt: new Date('2024-01-02T00:00:00.000Z'),
      user: {
        id: testId<UserId>('u2'),
        name: 'Invited Person',
        email: invitation.email,
        image: null,
        firstName: 'Invited',
        lastName: 'Person',
        isActive: true,
        emailVerified: true,
      },
    });
  const grant = vi.fn();
  let handler: AcceptInvitationCommandHandler;

  const accept = (caller: { id: UserId; email: string } | null) =>
    handler.execute(
      new AcceptInvitationCommand({
        headers,
        invitationId: 'inv1',
        resourceScope: undefined,
        caller,
      }),
    );

  beforeEach(() => {
    grant.mockReset().mockResolvedValue(undefined);
    invitationAuth = invitationAuthFake();
    organizations = organizationAuthFake({
      setActive: async () => null,
      leave: async () => ({
        ...membership('member').unwrap(),
        createdAt: '2024-01-02T00:00:00.000Z',
      }),
    });
    invitations = invitationRepositoryFake({
      findOneById: async () => None,
      reopen: async () => undefined,
      markAccepted: async () => undefined,
    });
    members = memberRepositoryFake({ findMembership: async () => None });
    handler = new AcceptInvitationCommandHandler(
      invitationAuth,
      organizations,
      invitations,
      members,
      membershipAccessPolicyFake({
        // Behaves as `MembershipAccessPolicy.admit` does: write, grant, undo on failure.
        admit: async (write, undo) => {
          const entry = await write();
          try {
            await grant(entry);
          } catch (error) {
            await undo(entry);
            throw error;
          }
          return entry;
        },
      }),
      new CredentialReachPolicy(organizationRepositoryFake(), invitations),
    );
  });

  it('accepts through Better Auth, grants the role the invitation carries, answers its id', async () => {
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });

    expect(await accept(null)).toBe('inv1');
    expect(invitationAuth.accept).toHaveBeenCalledWith(headers, 'inv1');
    expect(grant).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u2', organizationId: 'org1', role: 'member' }),
    );
  });

  // The fixture above carries the default role, so only this row catches a
  // handler that stops reading the invitation's role.
  it('passes an invited admin’s organization role for the policy to scope', async () => {
    invitationAuth.accept.mockResolvedValue({
      invitation: { ...invitation, role: 'admin' },
      userId: testId('u2'),
    });

    await accept(null);

    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }));
  });

  // Not a membership the UI did not expect plus a 4xx: the caller leaves again.
  it('leaves the organization when the role that opens it cannot be granted', async () => {
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });
    grant.mockRejectedValue(Object.assign(new Error('x'), { code: 'ROLE_007' }));

    await expect(accept(null)).rejects.toMatchObject({ code: 'ROLE_007' });
    expect(organizations.leave).toHaveBeenCalledWith(headers, 'org1');
  });

  // Better Auth accepts a pending invitation only: without the reopen a
  // passing failure would use the invitation up.
  it('reopens the invitation before leaving, so a retry can accept it again', async () => {
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });
    grant.mockRejectedValue(new Error('grant failed'));

    await expect(accept(null)).rejects.toThrow('grant failed');

    expect(invitations.reopen).toHaveBeenCalledWith('inv1');
    expect(invitations.reopen.mock.invocationCallOrder[0]).toBeLessThan(
      organizations.leave.mock.invocationCallOrder[0],
    );
    expect(invitations.markAccepted).not.toHaveBeenCalled();
  });

  it('keeps the membership and the accepted invitation when the reopen fails', async () => {
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });
    grant.mockRejectedValue(new Error('grant failed'));
    invitations.reopen.mockRejectedValue(new Error('reopen failed'));

    await expect(accept(null)).rejects.toThrow('reopen failed');

    // The replay path repairs this on retry; leaving would strand the invitation.
    expect(organizations.leave).not.toHaveBeenCalled();
    expect(invitations.markAccepted).not.toHaveBeenCalled();
  });

  it('puts the invitation back to accepted when the membership cannot be left', async () => {
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });
    grant.mockRejectedValue(new Error('grant failed'));
    organizations.leave.mockRejectedValue(new Error('leave failed'));

    await expect(accept(null)).rejects.toThrow('leave failed');

    expect(invitations.markAccepted).toHaveBeenCalledWith('inv1');
  });

  it('finishes an already-accepted invitation for the same member', async () => {
    invitations.findOneById.mockResolvedValue(Some({ ...invitation, status: 'accepted' }));
    members.findMembership.mockResolvedValue(membership('member'));

    expect(await accept({ id: testId('u2'), email: 'INVITEE@x.com' })).toBe('inv1');
    expect(invitationAuth.accept).not.toHaveBeenCalled();
    expect(organizations.setActive).toHaveBeenCalledWith(headers, 'org1');
    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u2' }));
  });

  // A demoted admin replaying the invitation that made them one: the replay
  // grants what the roster says now, never what the invitation once said, or
  // re-accepting would hand back the `owner` role the demotion took.
  it('re-grants the member’s current organization role on a replay, not the invitation’s', async () => {
    invitations.findOneById.mockResolvedValue(
      Some({ ...invitation, role: 'admin', status: 'accepted' }),
    );
    members.findMembership.mockResolvedValue(membership('member'));

    await accept({ id: testId('u2'), email: invitation.email });

    expect(grant).toHaveBeenCalledTimes(1);
    expect(grant).toHaveBeenCalledWith(expect.objectContaining({ role: 'member' }));
  });

  it('does not leave a membership that predates the request', async () => {
    invitations.findOneById.mockResolvedValue(Some({ ...invitation, status: 'accepted' }));
    members.findMembership.mockResolvedValue(membership('member'));
    grant.mockRejectedValue(new Error('grant failed'));

    await expect(accept({ id: testId('u2'), email: invitation.email })).rejects.toThrow(
      'grant failed',
    );
    expect(organizations.leave).not.toHaveBeenCalled();
  });

  it('does not recover an accepted invitation for a different account', async () => {
    invitations.findOneById.mockResolvedValue(Some({ ...invitation, status: 'accepted' }));
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u3') });

    await accept({ id: testId('u3'), email: 'other@x.com' });

    expect(organizations.setActive).not.toHaveBeenCalled();
    expect(invitationAuth.accept).toHaveBeenCalled();
  });

  it('does not recover an accepted invitation that made no membership', async () => {
    invitations.findOneById.mockResolvedValue(Some({ ...invitation, status: 'accepted' }));
    invitationAuth.accept.mockResolvedValue({ invitation, userId: testId('u2') });

    await accept({ id: testId('u2'), email: invitation.email });

    expect(members.findMembership).toHaveBeenCalledWith('org1', 'u2');
    expect(invitationAuth.accept).toHaveBeenCalled();
  });
});
