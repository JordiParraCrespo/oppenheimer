import { Controller, Delete, Param, ParseUUIDPipe, Req, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { OrganizationId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { OrganizationScoped } from '../../../auth/decorators/organization-scoped.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { OrganizationProblemResponses } from '../../decorators/organization-problem-responses.decorator';
import { OrganizationResponseDto } from '../../dtos/organization.response.dto';
import { DeleteOrganizationCommand } from './delete-organization.command';

@ApiTags('Organizations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@OrganizationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('organizations')
export class DeleteOrganizationHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Delete(':id')
  @Version('1')
  @RequireScopes('organizations:write')
  @OrganizationScoped('id')
  @CheckPolicies({ action: 'delete', subject: 'Organization' })
  @ApiOperation({
    summary: 'Delete an organization',
    description:
      'Deletes it for every member and answers with what was deleted. One that still holds sessions cannot be deleted. It cannot be undone.',
  })
  @ApiResponse({ status: 200, type: OrganizationResponseDto })
  @ApiProblemResponse({
    status: 409,
    description: 'It still holds sessions; nothing was deleted',
    code: 'ORG_017',
  })
  remove(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: OrganizationId,
  ): Promise<OrganizationResponseDto> {
    return this.commandBus.execute<DeleteOrganizationCommand, OrganizationResponseDto>(
      new DeleteOrganizationCommand({ headers: req.headers, organizationId: id }),
    );
  }
}
