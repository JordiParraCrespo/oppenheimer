import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { OrganizationResponseDto } from '../../dtos/organization.response.dto';
import type { OrganizationAuthPort } from '../../infrastructure/organization-auth.port';
import { ORGANIZATION_AUTH } from '../../organizations.di-tokens';
import { DeleteOrganizationCommand } from './delete-organization.command';

/**
 * Deletes an organization. Answers with the organization it deleted rather
 * than its id: the row is gone, so no query could read it back.
 *
 * Better Auth decides whether the caller may, and its hook hands the delete
 * back to `PersonalWorkspaceRepository.eraseUnlessHeld`, which stages the event
 * the delete owes other modules in the same transaction.
 */
@CommandHandler(DeleteOrganizationCommand)
export class DeleteOrganizationCommandHandler
  implements ICommandHandler<DeleteOrganizationCommand, OrganizationResponseDto>
{
  constructor(
    @Inject(ORGANIZATION_AUTH)
    private readonly organizations: OrganizationAuthPort,
  ) {}

  execute(command: DeleteOrganizationCommand): Promise<OrganizationResponseDto> {
    return this.organizations.delete(command.headers, command.organizationId);
  }
}
