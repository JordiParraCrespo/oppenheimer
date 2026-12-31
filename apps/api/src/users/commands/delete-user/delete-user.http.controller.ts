import { Controller, Delete, Param, ParseUUIDPipe, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { DeleteUserCommand } from './delete-user.command';

@ApiTags('Users')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class DeleteUserHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Delete(':id')
  @Version('1')
  @CheckPolicies({ action: 'delete', subject: 'User' })
  @RequireScopes('users:write')
  @ApiOperation({
    summary: 'Delete user',
    description:
      'Deletes the account and what it holds elsewhere: its sessions’ work, hosts, projects, automations and workspace, unless somebody else owns that workspace too. The account itself goes last, so a delete that failed part way can be asked for again. It cannot be undone.',
  })
  @ApiResponse({ status: 200 })
  @ApiProblemResponse({ status: 404, description: 'User not found', code: 'USER_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'A workspace that stays still has sessions or a GitHub connection of theirs',
    code: 'USER_004',
  })
  @ApiProblemResponse({
    status: 403,
    description: 'The account is a superadmin’s and the caller is not one',
    code: 'USER_005',
  })
  async remove(
    @CurrentUser('id') actorId: UserId,
    @Param('id', ParseUUIDPipe) id: UserId,
  ): Promise<void> {
    // allow(undocumented-failure): the route sends no confirmation; `DELETE /profile` does
    await this.commandBus.execute<DeleteUserCommand, void>(
      new DeleteUserCommand({ userId: id, actorId }),
    );
  }
}
