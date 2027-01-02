import { Body, Controller, HttpCode, HttpStatus, Post, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiProblemResponse } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { AllowAnyScope } from '../../../auth/decorators/require-scopes.decorator';
import { SharedArtifactResponseDto } from '../../dtos/artifact.response.dto';
import { ArtifactResponseMapper } from '../../dtos/artifact-response.mapper';
import { FindSharedArtifactQuery, type SharedArtifactRead } from './find-shared-artifact.query';
import { FindSharedArtifactRequest } from './find-shared-artifact.request.dto';

/**
 * What a public link opens, for anyone: no credential is asked, the
 * unguessable address is the whole of it. A POST that reads, so the address
 * travels in the body rather than in a path an access log would keep. The
 * page comes back inside JSON and never as HTML: whoever draws it runs it in
 * the sandboxed visuals frame.
 */
@ApiTags('Shared artifacts')
@Controller('shared-artifacts')
export class FindSharedArtifactHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ArtifactResponseMapper,
  ) {}

  @Post('lookup')
  @Version('1')
  @HttpCode(HttpStatus.OK)
  @NoPolicy('a public link: the address admits whoever has it')
  @AllowAnyScope()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary: 'What an artifact’s public link opens',
    description:
      'The shared page: its title, format, content, when it last changed, and whether its workspace runs agents’ HTML. Nothing about its workspace or bot.',
  })
  @ApiResponse({ status: 200, type: SharedArtifactResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'This link opens nothing',
    code: 'ARTIFACTS_003',
  })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async lookup(@Body() body: FindSharedArtifactRequest): Promise<SharedArtifactResponseDto> {
    const { artifact, runsHtml } = await this.queryBus.execute<
      FindSharedArtifactQuery,
      SharedArtifactRead
    >(new FindSharedArtifactQuery(body.slug));
    return this.mapper.toSharedResponse(artifact, runsHtml);
  }
}
