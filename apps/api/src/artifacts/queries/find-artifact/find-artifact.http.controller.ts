import { Controller, Get, Param, ParseUUIDPipe, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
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
import { FindArtifactQuery } from './find-artifact.query';

@ApiTags('Artifacts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('artifacts')
export class FindArtifactHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ArtifactResponseMapper,
  ) {}

  /**
   * JSON only, never the page as `text/html`: the API's origin carries the
   * console's credentials, so a bot's HTML served from it could act as the person.
   */
  @Get(':id')
  @Version('1')
  @NoPolicy('reads an artifact of the workspace the credential acts in')
  @RequireScopes('artifacts:read')
  @RequireFlag('artifacts')
  @ApiOperation({
    summary: 'Read an artifact',
    description:
      'One artifact with its page, as the bot wrote it. The content is untrusted HTML or Markdown, returned as a JSON string.',
  })
  @ApiResponse({ status: 200, type: ArtifactResponseDto })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  @ApiProblemResponse({ status: 404, description: 'Artifact not found', code: 'ARTIFACTS_001' })
  async find(
    @Req() request: ScopedRequest,
    @Param('id', new ParseUUIDPipe()) artifactId: string,
  ): Promise<ArtifactResponseDto> {
    const artifact = await this.queryBus.execute<FindArtifactQuery, ArtifactEntity>(
      new FindArtifactQuery(tenantOrganizationIdOf(request), artifactId),
    );
    return this.mapper.toResponse(artifact);
  }
}
