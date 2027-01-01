import {
  Body,
  Controller,
  HttpCode,
  Put,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type AccessScope, requireTenant } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { UpdateUtilityModelCommand } from './update-utility-model.command';
import { UpdateUtilityModelRequest } from './update-utility-model.request.dto';

@ApiTags('Model providers')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('utility-model')
export class UpdateUtilityModelHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Put()
  @Version('1')
  @HttpCode(204)
  @CheckPolicies({ action: 'update', subject: 'Bot' })
  // The choice decides where session prompts are sent, so a token that sets
  // it must already be able to read them.
  @RequireScopes('bots:write', 'sessions:read')
  @ApiOperation({
    summary: 'Choose what the workspace’s session titles run on',
    description:
      'Replaces the choice whole. A model is one its provider lists; null is automatic, or the provider’s default; `off` sends nothing anywhere.',
  })
  @ApiResponse({ status: 204 })
  @ApiProblemResponse({
    status: 400,
    description: 'No active workspace, or an invalid body',
    code: ['TENANT_001', 'VALIDATION_FAILED'],
  })
  async update(
    @CurrentAccessScope() scope: AccessScope,
    @Body() body: UpdateUtilityModelRequest,
  ): Promise<void> {
    requireTenant(scope);
    await this.commandBus.execute<UpdateUtilityModelCommand, void>(
      new UpdateUtilityModelCommand({ organizationId: scope.organizationId, settings: body }),
    );
  }
}
