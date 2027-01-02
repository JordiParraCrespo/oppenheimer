import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import type { ListPage } from '../../../config/list-page';
import { ApiListPageQuery, ListPageRequestDto } from '../../../config/list-page.dto';
import type { AccountSession } from '../../database/account-session.repository.port';
import { AdminProblemResponses } from '../../decorators/admin-problem-responses.decorator';
import { AdminSessionResponseMapper } from '../../dtos/admin-session-response.mapper';
import { AdminSessionPageResponseDto } from '../../dtos/admin-user.response.dto';
import { ListUserSessionsPageQuery } from './list-user-sessions-page.query';

@ApiTags('Admin')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@AdminProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('admin')
export class ListUserSessionsPageHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('users/:id/sessions/page')
  @Version('1')
  @RequireScopes('admin:read')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @ApiOperation({
    summary: "A user's sessions, a page at a time",
    description:
      'The live sign-in sessions, newest first. Never their tokens: revoke one by its id. Send `meta.nextCursor` back as `cursor` until it is null to read every one.',
  })
  @ApiListPageQuery()
  @ApiResponse({ status: 200, type: AdminSessionPageResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'The limit is out of range, or this list issued no such cursor. An id that is not a UUID is a 400 with no code',
    code: ['VALIDATION_FAILED', 'GENERIC.ARGUMENT_INVALID'],
  })
  async find(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: UserId,
    @Query() query: ListPageRequestDto,
  ): Promise<AdminSessionPageResponseDto> {
    const page = await this.queryBus.execute<ListUserSessionsPageQuery, ListPage<AccountSession>>(
      new ListUserSessionsPageQuery({ headers: req.headers, userId: id, page: query }),
    );
    return AdminSessionResponseMapper.toPageResponse(page, query.limit);
  }
}
