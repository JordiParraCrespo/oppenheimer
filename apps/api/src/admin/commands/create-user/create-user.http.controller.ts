import { Body, Controller, Post, Req, UseGuards, Version } from '@nestjs/common';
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
import { CreateUserCommand } from './create-user.command';
import { AdminCreateUserRequest } from './create-user.request.dto';

@ApiTags('Admin')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@AdminProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UsesBetterAuthSession()
@Controller('admin')
export class CreateUserHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Post('users')
  @Version('1')
  @RequireScopes('admin:write')
  @CheckPolicies({ action: 'manage', subject: 'User' })
  @ApiOperation({
    summary: 'Create a user',
    description:
      'The account exists at once. Without a `password` the person cannot sign in with one until it is set.',
  })
  @ApiResponse({ status: 201, type: AdminUserResponseDto })
  @ApiProblemResponse({
    status: 400,
    description:
      'The role is not assignable, or the request was otherwise rejected; or an invalid body',
    code: ['ADMIN_005', 'ADMIN_007', 'VALIDATION_FAILED'],
  })
  async createUser(
    @Req() req: Request,
    @Body() body: AdminCreateUserRequest,
  ): Promise<AdminUserResponseDto> {
    const userId = await this.commandBus.execute<CreateUserCommand, UserId>(
      new CreateUserCommand({ headers: req.headers, input: body }),
    );
    return this.queryBus.execute<GetUserQuery, AdminUserResponseDto>(
      new GetUserQuery({ headers: req.headers, userId }),
    );
  }
}
