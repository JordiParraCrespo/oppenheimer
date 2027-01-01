import {
  Body,
  Controller,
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
import type { UserId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { AdminProblemResponses } from '../../decorators/admin-problem-responses.decorator';
import { AdminUserResponseDto } from '../../dtos/admin-user.response.dto';
import { GetUserQuery } from '../../queries/get-user/get-user.query';
import { BanUserCommand } from './ban-user.command';
import { BanUserRequest } from './ban-user.request.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@AdminProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('admin')
export class BanUserHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post('users/:id/ban')
  @Version('1')
  @RequireScopes('admin:write')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @ApiOperation({
    summary: 'Ban a user',
    description:
      'Signs the account out everywhere and refuses its sign-ins until the ban ends. `banExpiresIn` is in seconds; without it a new ban stays until it is lifted, and one already timed keeps its end.',
  })
  @ApiResponse({ status: 201, type: AdminUserResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'The role is not assignable, or the request was otherwise rejected; or an invalid body',
    code: ['ADMIN_005', 'ADMIN_007', 'VALIDATION_FAILED'],
  })
  async ban(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: UserId,
    @Body() body: BanUserRequest,
  ): Promise<AdminUserResponseDto> {
    await this.commandBus.execute<BanUserCommand, UserId>(
      new BanUserCommand({
        headers: req.headers,
        userId: id,
        banReason: body.banReason,
        banExpiresIn: body.banExpiresIn,
      }),
    );
    return this.queryBus.execute<GetUserQuery, AdminUserResponseDto>(
      new GetUserQuery({ headers: req.headers, userId: id }),
    );
  }
}
