import { describe, expect, it } from 'vitest';
import {
  organizationAuthFake,
  organizationRepositoryFake,
} from '../../../__tests__/organizations-ports.spec-support';
import { OrganizationDeletedDomainEvent } from '../../../domain/events/organization-deleted.domain-event';
import { DeleteOrganizationCommand } from '../delete-organization.command';
import { DeleteOrganizationCommandHandler } from '../delete-organization.command-handler';

/**
 * Better Auth deletes the organization; the announcement is what revokes the
 * tokens pinned to it. That they are is `organization-delete.integration.spec.ts`.
 */
describe('DeleteOrganizationCommandHandler', () => {
  const organization = {
    id: 'org1',
    name: 'Acme',
    slug: 'acme',
    logo: null,
    metadata: null,
    createdAt: '2024-01-01T00:00:00.000Z',
  };
  const command = new DeleteOrganizationCommand({ headers: {}, organizationId: 'org1' });

  it('announces the organization once it is gone', async () => {
    const rows = organizationRepositoryFake({ announce: async () => undefined });
    const auth = organizationAuthFake({ delete: async () => organization });

    await expect(new DeleteOrganizationCommandHandler(auth, rows).execute(command)).resolves.toBe(
      organization,
    );

    expect(auth.delete).toHaveBeenCalledWith({}, 'org1');
    expect(rows.announce.mock.calls).toEqual([
      [
        expect.objectContaining({
          aggregateId: 'org1',
          reason: expect.stringContaining('API tokens'),
        }),
      ],
    ]);
    expect(rows.announce.mock.calls[0][0]).toBeInstanceOf(OrganizationDeletedDomainEvent);
  });

  // The tokens of an organization that is still there would stop working.
  it('announces nothing when the delete is refused', async () => {
    const refusal = new Error('it still has sessions');
    const rows = organizationRepositoryFake({ announce: async () => undefined });
    const auth = organizationAuthFake({
      delete: async () => {
        throw refusal;
      },
    });

    await expect(new DeleteOrganizationCommandHandler(auth, rows).execute(command)).rejects.toBe(
      refusal,
    );

    expect(rows.announce).not.toHaveBeenCalled();
  });

  it('still answers the delete that happened when it cannot be announced', async () => {
    const rows = organizationRepositoryFake({
      announce: async () => {
        throw new Error('outbox down');
      },
    });
    const auth = organizationAuthFake({ delete: async () => organization });

    await expect(new DeleteOrganizationCommandHandler(auth, rows).execute(command)).resolves.toBe(
      organization,
    );
  });
});
