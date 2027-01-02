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
import { SetClaudeRemoteControlCommand } from './set-claude-remote-control.command';
import { SetClaudeRemoteControlRequest } from './set-claude-remote-control.request.dto';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class SetClaudeRemoteControlHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
  ) {}

  // Its own sensitive scope, not `profile:write` or `hosts:write`: turning it
  // on lets the claude.ai account each host is signed in to drive its sessions.
  @Put('claude-remote-control')
  @NoPolicy('changes the caller’s own hosts, which only their owner reaches')
  @Version('1')
  @RequireScopes('claude-app:write')
  @ApiOperation({
    summary: 'Turn Show sessions in the Claude app on or off',
    description:
      'Every host of the account starts its Claude Code sessions with Remote Control from their next start or restart. Hosts online now are sent it at once; the others when they next connect.',
  })
  @ApiResponse({ status: 200, type: UserSettingsResponseDto })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async setClaudeRemoteControl(
    @CurrentUser('id') userId: UserId,
    @Body() body: SetClaudeRemoteControlRequest,
  ): Promise<UserSettingsResponseDto> {
    await this.commandBus.execute(
      new SetClaudeRemoteControlCommand({ userId, enabled: body.enabled }),
    );
    const settings = await this.queryBus.execute(new GetUserSettingsQuery(userId));
    return this.mapper.toResponse(settings);
  }
}
