import { Controller, Get, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import type { UserEntity } from '../../domain/user.entity';
import { UserResponseDto } from '../../dtos/user.response.dto';
import { UserResponseMapper } from '../../dtos/user-response.mapper';
import { FindUserByIdQuery } from '../find-user-by-id/find-user-by-id.query';

@ApiTags('Users')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('users')
export class GetMeHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: UserResponseMapper,
  ) {}

  @Get('me')
  @NoPolicy('returns the caller’s own profile')
  @Version('1')
  @RequireScopes('profile:read')
  @ApiOperation({
    summary: 'Get current user profile',
    description:
      'The account the credential acts as. `GET /v1/profile` answers the same person with the fields they can edit.',
  })
  @ApiResponse({ status: 200, type: UserResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'The account no longer exists',
    code: 'USER_001',
  })
  async me(@CurrentUser('id') userId: UserId): Promise<UserResponseDto> {
    const user = await this.queryBus.execute<FindUserByIdQuery, UserEntity>(
      new FindUserByIdQuery(userId),
    );
    return this.mapper.toResponse(user);
  }
}
