import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { AbilityRequest } from '../../../auth/application/ability.port';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { assertCanAccessUser } from '../../application/user-access.policy';
import type { UserEntity } from '../../domain/user.entity';
import { UserResponseDto } from '../../dtos/user.response.dto';
import { UserResponseMapper } from '../../dtos/user-response.mapper';
import { FindUserByIdQuery } from '../../queries/find-user-by-id/find-user-by-id.query';
import { UpdateUserCommand } from './update-user.command';
import { UpdateUserRequest } from './update-user.request.dto';

@ApiTags('Users')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@Controller('users')
export class UpdateUserHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: UserResponseMapper,
  ) {}

  @Patch(':id')
  @Version('1')
  @CheckPolicies({ action: 'update', subject: 'User' })
  @RequireScopes('users:write')
  @ApiOperation({
    summary: 'Update user',
    description: 'Changes the first and last name. Only the fields sent are written.',
  })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'User not found',
    code: 'USER_001',
  })
  @ApiProblemResponse({
    status: 403,
    description: 'The account is a superadmin’s and the caller is not one',
    code: 'USER_005',
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async update(
    @Req() request: AbilityRequest,
    @CurrentUser('id') actorId: UserId,
    @Param('id', ParseUUIDPipe) id: UserId,
    @Body() body: UpdateUserRequest,
  ): Promise<UserResponseDto> {
    // Load before writing: checking after the command would authorize a write
    // that had already happened.
    const target = await this.queryBus.execute<FindUserByIdQuery, UserEntity>(
      new FindUserByIdQuery(id),
    );
    assertCanAccessUser(request, 'update', target);

    const userId = await this.commandBus.execute<UpdateUserCommand, UserId>(
      new UpdateUserCommand({ ...body, userId: id, actorId }),
    );
    const user = await this.queryBus.execute<FindUserByIdQuery, UserEntity>(
      new FindUserByIdQuery(userId),
    );
    return this.mapper.toResponse(user);
  }
}
