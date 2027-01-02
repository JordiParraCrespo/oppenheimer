import { Body, Controller, Put, UseGuards, Version } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { ProfileResponseMapper } from '../../dtos/profile-response.mapper';
import { UserSettingsResponseDto } from '../../dtos/user-settings.response.dto';
import { GetUserSettingsQuery } from '../../queries/get-user-settings/get-user-settings.query';
import { SetAttentionIdleCommand } from './set-attention-idle.command';
import { SetAttentionIdleRequest } from './set-attention-idle.request.dto';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class SetAttentionIdleHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
  ) {}

  @Put('attention-idle')
  @NoPolicy('the caller’s own preference')
  @Version('1')
  @RequireScopes('profile:write')
  @ApiOperation({
    summary: 'Set the idle threshold for attended time',
    description:
      'How many seconds without a key press, click or scroll before the console stops counting time on a session as attended. 15 to 600; every browser the account signs in with uses it.',
  })
  @ApiResponse({ status: 200, type: UserSettingsResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async setAttentionIdle(
    @CurrentUser('id') userId: UserId,
    @Body() body: SetAttentionIdleRequest,
  ): Promise<UserSettingsResponseDto> {
    await this.commandBus.execute(new SetAttentionIdleCommand({ userId, seconds: body.seconds }));
    const settings = await this.queryBus.execute(new GetUserSettingsQuery(userId));
    return this.mapper.toResponse(settings);
  }
}
