import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import { FlagSegmentPageResponseDto } from '../../dtos/flag-segment.response.dto';
import { FlagSegmentResponseMapper } from '../../dtos/flag-segment-response.mapper';
import type { FlagSegmentView } from '../find-flag-segments/find-flag-segments.query';
import { FindFlagSegmentsPageQuery } from './find-flag-segments-page.query';

@ApiTags('Feature flags')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('feature-flags')
export class FindFlagSegmentsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: FlagSegmentResponseMapper,
  ) {}

  @Get('segments/page')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'FeatureFlag' })
  @RequireScopes('flags:read')
  @ApiOperation({
    summary: 'Flag segments and the flags that target them, a page at a time',
    description:
      'By key. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: FlagSegmentPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(@Query() query: ListPageRequestDto): Promise<FlagSegmentPageResponseDto> {
    const page = await this.queryBus.execute<FindFlagSegmentsPageQuery, ListPage<FlagSegmentView>>(
      new FindFlagSegmentsPageQuery({ page: query }),
    );
    return this.mapper.toPageResponse(page, query.limit);
  }
}
