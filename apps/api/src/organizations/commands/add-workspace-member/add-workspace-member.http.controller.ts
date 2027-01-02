import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentScope } from '../../../auth/decorators/current-scope.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import type { ScopeContext } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { WorkspaceProblemResponses } from '../../decorators/workspace-problem-responses.decorator';
import { WorkspaceMemberResponseDto } from '../../dtos/workspace.response.dto';
import { FindWorkspaceMemberQuery } from '../../queries/find-workspace-member/find-workspace-member.query';
import { AddWorkspaceMemberCommand } from './add-workspace-member.command';
import { AddWorkspaceMemberRequest } from './add-workspace-member.request.dto';

@ApiTags('Workspaces')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@WorkspaceProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('workspaces')
export class AddWorkspaceMemberHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post(':id/members')
  @Version('1')
  @RequireScopes('workspaces:write')
  @CheckPolicies({ action: 'update', subject: 'Workspace' })
  @ApiOperation({
    summary: 'Add a user to a workspace',
    description: 'The person must already be a member of the organization.',
  })
  @ApiResponse({ status: 201, type: WorkspaceMemberResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'Invalid body, or the session has no active organization',
    code: ['VALIDATION_FAILED', 'ORG_015'],
  })
  async addMember(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentScope() scope: ScopeContext | null,
    @Body() body: AddWorkspaceMemberRequest,
  ): Promise<WorkspaceMemberResponseDto> {
    await this.commandBus.execute<AddWorkspaceMemberCommand, void>(
      new AddWorkspaceMemberCommand({
        headers: req.headers,
        workspaceId: id,
        resourceScope: scope?.resourceScope,
        userId: body.userId,
      }),
    );
    return this.queryBus.execute<FindWorkspaceMemberQuery, WorkspaceMemberResponseDto>(
      new FindWorkspaceMemberQuery({ workspaceId: id, userId: body.userId }),
    );
  }
}
