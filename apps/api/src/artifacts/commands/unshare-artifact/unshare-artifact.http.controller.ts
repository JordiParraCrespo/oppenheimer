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
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { RequireFlag } from '../../../feature-flags/decorators/require-flag.decorator';
import { UnshareArtifactCommand } from './unshare-artifact.command';

/** Not behind `artifact_sharing`: a link must close even while sharing is off. */
@ApiTags('Artifacts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('artifacts')
export class UnshareArtifactHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Delete(':id/share')
  @Version('1')
  @HttpCode(204)
  @NoPolicy('stops sharing an artifact of the workspace the credential acts in')
  @RequireScopes('artifacts:write')
  @RequireFlag('artifacts')
  @ApiOperation({
    summary: 'Stop sharing an artifact',
    description:
      'Closes its public link: the address opens nothing from now on, and sharing it again gives a new one. Stopping a page that is not shared succeeds.',
  })
  @ApiResponse({ status: 204, description: 'The page has no public link.' })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Artifact not found', code: 'ARTIFACTS_001' })
  async unshare(
    @Req() request: ScopedRequest,
    @Param('id', new ParseUUIDPipe()) artifactId: string,
  ): Promise<void> {
    await this.commandBus.execute(
      new UnshareArtifactCommand({
        organizationId: tenantOrganizationIdOf(request),
        artifactId,
        botId: null,
      }),
    );
  }
}
