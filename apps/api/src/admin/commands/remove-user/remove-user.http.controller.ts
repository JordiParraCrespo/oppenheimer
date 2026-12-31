import { Controller, Delete, Param, ParseUUIDPipe, Req, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { AdminProblemResponses } from '../../decorators/admin-problem-responses.decorator';
import { AdminSuccessResponseDto } from '../../dtos/admin-user.response.dto';
import { RemoveUserCommand } from './remove-user.command';

@ApiTags('Admin')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@AdminProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('admin')
export class RemoveUserHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Delete('users/:id')
  @Version('1')
  @RequireScopes('admin:write')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @ApiOperation({
    summary: 'Delete a user',
    description:
      'The same deletion as `DELETE /v1/users/{id}`: the account and what it holds elsewhere, its sessions’ work, hosts, projects, automations and workspace, unless somebody else owns that workspace too. The account itself goes last, so a delete that failed part way can be asked for again. An administrator cannot delete their own account here. It cannot be undone.',
  })
  @ApiResponse({ status: 200, type: AdminSuccessResponseDto })
  @ApiProblemResponse({
    status: 409,
    description: 'A workspace that stays still has sessions or a GitHub connection of theirs',
    code: 'USER_004',
  })
  removeUser(
    @Req() req: Request,
    @CurrentUser('id') actorId: UserId,
    @Param('id', ParseUUIDPipe) id: UserId,
  ): Promise<AdminSuccessResponseDto> {
    return this.commandBus.execute<RemoveUserCommand, AdminSuccessResponseDto>(
      new RemoveUserCommand({ headers: req.headers, actorId, userId: id }),
    );
  }
}
