import { Body, Controller, Patch, UseGuards, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { ProfileResponseDto } from '../../dtos/profile.response.dto';
import { ProfileResponseMapper } from '../../dtos/profile-response.mapper';
import { GetProfileQuery, type ProfileView } from '../../queries/get-profile/get-profile.query';
import { UpdateProfileCommand } from './update-profile.command';
import { UpdateProfileRequest } from './update-profile.request.dto';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class UpdateProfileHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
  ) {}

  @Patch()
  @NoPolicy('updates the caller’s own account')
  @Version('1')
  @RequireScopes('profile:write')
  @ApiOperation({
    summary: 'Update the current user’s profile',
    description:
      'Only the fields sent are written; the others keep their value. A username is unique across accounts.',
  })
  @ApiResponse({ status: 200, type: ProfileResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'Profile not found',
    code: 'PROFILE_001',
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async updateProfile(
    @CurrentUser('id') userId: UserId,
    @Body() body: UpdateProfileRequest,
  ): Promise<ProfileResponseDto> {
    await this.commandBus.execute(new UpdateProfileCommand({ userId, ...body }));
    const profile = await this.queryBus.execute<GetProfileQuery, ProfileView>(
      new GetProfileQuery(userId),
    );
    return this.mapper.toProfileResponse(profile);
  }
}
