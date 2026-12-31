import { Controller, Get, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { ProfileResponseDto } from '../../dtos/profile.response.dto';
import { ProfileResponseMapper } from '../../dtos/profile-response.mapper';
import { GetProfileQuery, type ProfileView } from './get-profile.query';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class GetProfileHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
  ) {}

  @Get()
  @NoPolicy('reads the caller’s own account')
  @Version('1')
  @RequireScopes('profile:read')
  @ApiOperation({
    summary: 'Get the current user’s profile',
    description: 'The caller’s own account: name, username, phone, job title and picture.',
  })
  @ApiResponse({ status: 200, type: ProfileResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'Profile not found',
    code: 'PROFILE_001',
  })
  async getProfile(@CurrentUser('id') userId: UserId): Promise<ProfileResponseDto> {
    const profile = await this.queryBus.execute<GetProfileQuery, ProfileView>(
      new GetProfileQuery(userId),
    );
    return this.mapper.toProfileResponse(profile);
  }
}
