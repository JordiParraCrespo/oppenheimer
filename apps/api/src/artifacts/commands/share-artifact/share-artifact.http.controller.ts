import {
  Controller,
  HttpCode,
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
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { RequireFlag } from '../../../feature-flags/decorators/require-flag.decorator';
import type { ArtifactEntity } from '../../domain/artifact.entity';
import { ArtifactResponseDto } from '../../dtos/artifact.response.dto';
import { ArtifactResponseMapper } from '../../dtos/artifact-response.mapper';
import { FindArtifactQuery } from '../../queries/find-artifact/find-artifact.query';
import { ShareArtifactCommand } from './share-artifact.command';

@ApiTags('Artifacts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('artifacts')
export class ShareArtifactHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ArtifactResponseMapper,
  ) {}

  @Post(':id/share')
  @Version('1')
  @HttpCode(200)
  @NoPolicy('shares an artifact of the workspace the credential acts in')
  @RequireScopes('artifacts:write')
  // One flag per route (the guard reads a single key); the handler checks `artifacts` too.
  @RequireFlag('artifact_sharing')
  @ApiOperation({
    summary: 'Share an artifact by link',
    description:
      'Opens a public link: anyone with `/a/<shareSlug>` reads the page, signed in or not, until it is stopped. Sharing a page that is already shared answers the link it has.',
  })
  @ApiResponse({ status: 200, type: ArtifactResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Artifact not found', code: 'ARTIFACTS_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'The page changed meanwhile',
    code: 'ARTIFACTS_004',
  })
  async share(
    @Req() request: ScopedRequest,
    @Param('id', new ParseUUIDPipe()) artifactId: string,
  ): Promise<ArtifactResponseDto> {
    const organizationId = tenantOrganizationIdOf(request);
    await this.commandBus.execute(
      new ShareArtifactCommand({
        organizationId,
        artifactId,
        botId: null,
        revision: null,
        approvalId: null,
      }),
    );
    const artifact = await this.queryBus.execute<FindArtifactQuery, ArtifactEntity>(
      new FindArtifactQuery(organizationId, artifactId),
    );
    return this.mapper.toResponse(artifact);
  }
}
