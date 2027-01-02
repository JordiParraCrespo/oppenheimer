import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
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
import { FindOrganizationQuery } from '../../queries/find-organization/find-organization.query';
import { UpdateOrganizationCommand } from './update-organization.command';
import { UpdateOrganizationRequest } from './update-organization.request.dto';

@ApiTags('Organizations')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@OrganizationProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('organizations')
export class UpdateOrganizationHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Patch(':id')
  @Version('1')
  @RequireScopes('organizations:write')
  @OrganizationScoped('id')
  @CheckPolicies({ action: 'update', subject: 'Organization' })
  @ApiOperation({
    summary: 'Update an organization',
    description:
      'Only the fields sent are written. The provider decides whether the caller’s role in the organization allows it.',
  })
  @ApiResponse({ status: 200, type: OrganizationResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async update(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: OrganizationId,
    @Body() body: UpdateOrganizationRequest,
  ): Promise<OrganizationResponseDto> {
    await this.commandBus.execute<UpdateOrganizationCommand, OrganizationId>(
      new UpdateOrganizationCommand({ headers: req.headers, organizationId: id, data: body }),
    );
    return this.queryBus.execute<FindOrganizationQuery, OrganizationResponseDto>(
      new FindOrganizationQuery({ organizationId: id }),
    );
  }
}
