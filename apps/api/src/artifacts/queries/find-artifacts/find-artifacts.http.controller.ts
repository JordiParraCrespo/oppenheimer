import { Controller, Get, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { ARTIFACTS_PER_WORKSPACE_MAX } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { RequireFlag } from '../../../feature-flags/decorators/require-flag.decorator';
import type { ArtifactSummary } from '../../domain/artifact.entity';
import { ArtifactSummaryResponseDto } from '../../dtos/artifact.response.dto';
import { ArtifactResponseMapper } from '../../dtos/artifact-response.mapper';
import { FindArtifactsQuery } from './find-artifacts.query';

@ApiTags('Artifacts')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('artifacts')
export class FindArtifactsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ArtifactResponseMapper,
  ) {}

  @Get()
  @Version('1')
  @NoPolicy('lists the artifacts of the workspace the credential acts in')
  @RequireScopes('artifacts:read')
  @RequireFlag('artifacts')
  @ApiOperation({
    summary: 'List artifacts',
    description: `The pages the workspace’s bots published, last changed first, without their content. A workspace keeps at most ${ARTIFACTS_PER_WORKSPACE_MAX}, so this is all of them.`,
  })
  // Bounded: publishing refuses past ARTIFACTS_PER_WORKSPACE_MAX
  @ApiResponse({ status: 200, type: ArtifactSummaryResponseDto, isArray: true })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  async find(@Req() request: ScopedRequest): Promise<ArtifactSummaryResponseDto[]> {
    const artifacts = await this.queryBus.execute<FindArtifactsQuery, ArtifactSummary[]>(
      new FindArtifactsQuery(tenantOrganizationIdOf(request)),
    );
    return artifacts.map((artifact) => this.mapper.toSummaryResponse(artifact));
  }
}
