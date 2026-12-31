import { Controller, Get, Query, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentSession } from '../../../auth/decorators/current-session.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import type { OwnedSession } from '../../database/session.repository.port';
import { ProfileResponseMapper } from '../../dtos/profile-response.mapper';
import { UserSessionPageResponseDto } from '../../dtos/user-session.response.dto';
import { FindSessionsPageQuery } from './find-sessions-page.query';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class FindProfileSessionsPageHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
  ) {}

  @Get('sessions/page')
  @NoPolicy('lists the caller’s own sessions')
  @Version('1')
  @RequireScopes('profile:read')
  @ApiOperation({
    summary: 'Your active sessions, a page at a time',
    description:
      'Devices signed in to this account, newest sign-in first; read `updatedAt` for when each was last seen. Internal sessions minted for API tokens and OAuth clients are not devices and are not listed. Never a token: revoke by session id. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: UserSessionPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description: 'The limit is out of range, or this list issued no such cursor',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @CurrentUser('id') userId: UserId,
    @CurrentSession('id') currentSessionId: string | undefined,
    @Query() query: ListPageRequestDto,
  ): Promise<UserSessionPageResponseDto> {
    const page = await this.queryBus.execute<FindSessionsPageQuery, ListPage<OwnedSession>>(
      new FindSessionsPageQuery({ userId, page: query }),
    );
    return this.mapper.toSessionPageResponse(page, query.limit, currentSessionId ?? null);
  }
}
