import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { loggedStack } from '@oppenheimer/backend-core';
import type { OrganizationRepositoryPort } from '../../database/organization.repository.port';
import { OrganizationDeletedDomainEvent } from '../../domain/events/organization-deleted.domain-event';
import type { OrganizationResponseDto } from '../../dtos/organization.response.dto';
import type { OrganizationAuthPort } from '../../infrastructure/organization-auth.port';
import { ORGANIZATION_AUTH, ORGANIZATION_REPOSITORY } from '../../organizations.di-tokens';
import { DeleteOrganizationCommand } from './delete-organization.command';

/**
 * Deletes an organization. Answers with the organization it deleted rather
 * than its id: the row is gone, so no query could read it back.
 *
 * Better Auth has committed the delete by the time it is announced, so an
 * announcement that fails is logged and not answered: the caller would be told
 * that an organization is still there. The tokens pinned to it are refused
 * either way (`ApiTokenCredentialResolver`); unannounced, they stay listed as
 * active until their owner revokes them.
 */
@CommandHandler(DeleteOrganizationCommand)
export class DeleteOrganizationCommandHandler
  implements ICommandHandler<DeleteOrganizationCommand, OrganizationResponseDto>
{
  private readonly logger = new Logger(DeleteOrganizationCommandHandler.name);

  constructor(
    @Inject(ORGANIZATION_AUTH)
    private readonly organizations: OrganizationAuthPort,
    @Inject(ORGANIZATION_REPOSITORY)
    private readonly organizationRows: OrganizationRepositoryPort,
  ) {}

  async execute(command: DeleteOrganizationCommand): Promise<OrganizationResponseDto> {
    const deleted = await this.organizations.delete(command.headers, command.organizationId);
    await this.announce(deleted.id);
    return deleted;
  }

  private async announce(organizationId: string): Promise<void> {
    try {
      await this.organizationRows.announce(
        new OrganizationDeletedDomainEvent({ aggregateId: organizationId }),
      );
    } catch (error) {
      this.logger.error(
        { message: 'Could not announce a deleted organization', organizationId },
        loggedStack(error),
      );
    }
  }
}
