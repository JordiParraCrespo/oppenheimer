import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { membershipAccessPolicyFake } from '../../../__tests__/organizations-collaborators.spec-support';
import {
  type OrganizationAnnouncementsFake,
  type OrganizationAuthFake,
  organizationAnnouncementsFake,
  organizationAuthFake,
  type WorkspaceAuthFake,
  workspaceAuthFake,
} from '../../../__tests__/organizations-ports.spec-support';
import { OrganizationCreatedDomainEvent } from '../../../domain/events/organization-created.domain-event';
import { CreateOrganizationCommand } from '../create-organization.command';
import { CreateOrganizationCommandHandler } from '../create-organization.command-handler';

const headers = { cookie: 'session=abc' };
const organization = {
  id: testId<OrganizationId>('org1'),
  name: 'Acme',
  slug: 'acme',
  logo: null,
  metadata: null,
  createdAt: '2024-01-01T00:00:00.000Z',
};

const workspace = {
  id: 'team1',
  name: 'General',
  organizationId: 'org1',
  createdAt: organization.createdAt,
  updatedAt: null,
};

describe('CreateOrganizationCommandHandler', () => {
  let organizations: OrganizationAuthFake;
  let workspaces: WorkspaceAuthFake;
  let membershipAccess: ReturnType<typeof membershipAccessPolicyFake>;
  const grant = vi.fn();
  let announcements: OrganizationAnnouncementsFake;
  let handler: CreateOrganizationCommandHandler;

  const create = (input: { name: string; slug?: string }, creatorId: UserId = testId('u1')) =>
    handler.execute(new CreateOrganizationCommand({ headers, input, creatorId }));

  beforeEach(() => {
    grant.mockReset().mockResolvedValue(undefined);
    organizations = organizationAuthFake({
      create: async () => organization,
      delete: async () => organization,
    });
    workspaces = workspaceAuthFake({
      create: async () => workspace,
      addMember: async () => ({
        id: 'tm1',
        teamId: 'team1',
        userId: 'u1',
        createdAt: organization.createdAt,
      }),
      setActive: async () => workspace,
    });
    membershipAccess = membershipAccessPolicyFake({
      // Behaves as `MembershipAccessPolicy.admit` does (its own spec holds it
      // to that): write, grant, and undo the write if the grant fails.
      admit: async (write, undo) => {
        const entry = await write();
        try {
          await grant(entry);
        } catch (error) {
          await undo(entry).catch(() => {});
          throw error;
        }
        return entry;
      },
    });
    vi.spyOn(membershipAccess, 'admit');
    announcements = organizationAnnouncementsFake({ announce: async () => undefined });
    handler = new CreateOrganizationCommandHandler(
      organizations,
      workspaces,
      membershipAccess,
      announcements,
    );
  });

  it('uses the provided slug', async () => {
    await create({ name: 'Acme', slug: 'custom-slug' });
    expect(organizations.create.mock.calls[0][1].slug).toBe('custom-slug');
  });

  it('generates a slug from the name when none is provided', async () => {
    await create({ name: 'My Great Org!' });
    expect(organizations.create.mock.calls[0][1].slug).toMatch(/^my-great-org-[0-9a-f]{8}$/);
  });

  /**
   * The bug this exists to stop: Better Auth's `owner` membership is not what
   * the app's routes check, so an organization created without the org-scoped
   * application role is one its creator owns and cannot read.
   */
  it('grants the creator the org-scoped role that opens the organization', async () => {
    await create({ name: 'Acme' });
    expect(grant).toHaveBeenCalledWith({ userId: 'u1', organizationId: 'org1', role: 'owner' });
  });

  it('always goes through admit, owned by the authenticated caller', async () => {
    await create({ name: 'Acme' }, testId('u9'));
    expect(membershipAccess.admit).toHaveBeenCalledOnce();
    expect(grant).toHaveBeenCalledWith({ userId: 'u9', organizationId: 'org1', role: 'owner' });
  });

  it('gives the organization a default workspace with its creator in it', async () => {
    await create({ name: 'Acme' });

    expect(workspaces.create).toHaveBeenCalledWith(headers, {
      name: 'General',
      organizationId: 'org1',
    });
    expect(workspaces.addMember).toHaveBeenCalledWith(headers, 'team1', 'u1');
    expect(workspaces.setActive).toHaveBeenCalledWith(headers, 'team1');
  });

  // Its own event, not sign-up's: an organization made from the console is
  // not a personal workspace, though both get an Unassigned project.
  it('announces the organization it created', async () => {
    await create({ name: 'Acme' });
    expect(announcements.announce.mock.calls).toEqual([
      [
        expect.objectContaining({
          aggregateId: 'org1',
          creatorId: 'u1',
          // What an operator reads on a delivery that keeps failing.
          reason: expect.stringContaining('Unassigned'),
        }),
      ],
    ]);
    expect(announcements.announce.mock.calls[0][0]).toBeInstanceOf(OrganizationCreatedDomainEvent);
  });

  it('discards the organization when the role that opens it cannot be written', async () => {
    const failure = new Error('role store unavailable');
    grant.mockRejectedValueOnce(failure);

    await expect(create({ name: 'Acme' })).rejects.toBe(failure);

    expect(organizations.delete).toHaveBeenCalledWith(headers, 'org1');
    // No half-built organization left behind for the caller to trip over.
    expect(workspaces.create).not.toHaveBeenCalled();
  });

  it('reports the original failure even when the cleanup itself fails', async () => {
    const failure = new Error('role store unavailable');
    grant.mockRejectedValueOnce(failure);
    organizations.delete.mockRejectedValueOnce(new Error('delete failed too'));

    await expect(create({ name: 'Acme' })).rejects.toBe(failure);
  });

  /**
   * The workspace is a convenience; the organization and the role that opens
   * it are not. Failing the request when the team could not be made would tell
   * the caller the organization does not exist when it does.
   */
  it('still returns the organization when the default workspace cannot be made', async () => {
    workspaces.create.mockRejectedValue(new Error('teams are unavailable'));

    expect(await create({ name: 'Acme' })).toBe('org1');
    expect(grant).toHaveBeenCalledOnce();
  });

  it('still returns the organization when it cannot be announced', async () => {
    announcements.announce.mockRejectedValue(new Error('outbox down'));
    expect(await create({ name: 'Acme' })).toBe('org1');
  });
});
