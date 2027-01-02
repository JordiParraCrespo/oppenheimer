import {
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { RequireFlag } from '../../../feature-flags/decorators/require-flag.decorator';
import { DeleteArtifactCommand } from './delete-artifact.command';

@ApiTags('Artifacts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('artifacts')
export class DeleteArtifactHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Delete(':id')
  @Version('1')
  // A workspace keeps up to 200 artifacts and the gallery deletes the picked
  // ones side by side, so every one of them fits in one window.
  @Throttle({ default: { limit: 250, ttl: 60_000 } })
  @HttpCode(204)
  @NoPolicy('removes an artifact of the workspace the credential acts in')
  @RequireScopes('artifacts:write')
  @RequireFlag('artifacts')
  @ApiOperation({
    summary: 'Delete an artifact',
    description: 'Removes a page a bot published; it cannot be brought back.',
  })
  @ApiResponse({ status: 204, description: 'The artifact is gone.' })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Artifact not found', code: 'ARTIFACTS_001' })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  async remove(
    @Req() request: ScopedRequest,
    @Param('id', new ParseUUIDPipe()) artifactId: string,
  ): Promise<void> {
    await this.commandBus.execute(
      new DeleteArtifactCommand({ organizationId: tenantOrganizationIdOf(request), artifactId }),
    );
  }
}
