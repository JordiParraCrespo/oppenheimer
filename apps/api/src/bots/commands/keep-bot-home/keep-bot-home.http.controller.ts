import {
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { NoPolicy } from '@oppenheimer/backend-authz';
import { ApiProblemResponse } from '@oppenheimer/backend-core';
import type { BotId, HostId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { AllowAnyScope } from '../../../auth/decorators/require-scopes.decorator';
import { rawBodyOf } from '../../../config/raw-body-parser';
import { CurrentHost } from '../../../hosts/decorators/current-host.decorator';
import { HostPrincipalGuard } from '../../../hosts/guards/host-principal.guard';
import { KeepBotHomeCommand } from './keep-bot-home.command';

/**
 * `PUT /hosts/self/bots/{botId}/home`: the runner sending the git bundle of a
 * bot's home after a commit, so the home can move to another host. The body
 * is the bundle's bytes, read raw up to `BOT_HOME_BUNDLE_MAX_BYTES`
 * (`BotsModule.configure`). The credential is the host's boot assertion.
 */
@ApiTags('Bots')
@ApiBearerAuth()
@UseGuards(HostPrincipalGuard)
@Controller('hosts')
export class KeepBotHomeHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Put('self/bots/:botId/home')
  @Version('1')
  @HttpCode(204)
  @NoPolicy('the caller is a host, not a user: it is identified by the assertion it signed')
  @AllowAnyScope()
  @ApiOperation({
    summary: 'Keep a bot’s home off its host',
    description:
      'Called by the runner after a commit in a bot’s home. Replaces the bundle kept before it. Only the bot’s home host may send it.',
  })
  @ApiConsumes('application/octet-stream')
  @ApiResponse({ status: 204, description: 'The bundle is kept' })
  @ApiProblemResponse({
    status: 401,
    description: 'No valid host assertion was presented',
    code: 'HOSTS_005',
  })
  @ApiProblemResponse({
    status: 404,
    description: 'No such bot works on this host',
    code: 'BOTS_001',
  })
  @ApiProblemResponse({
    status: 413,
    description: 'The bundle is over the size limit',
    code: 'GENERIC.PAYLOAD_TOO_LARGE',
  })
  async keep(
    @CurrentHost() hostId: HostId,
    @Param('botId', ParseUUIDPipe) botId: BotId,
    @Req() request: Request,
  ): Promise<void> {
    await this.commandBus.execute(
      new KeepBotHomeCommand({ hostId, botId, bundle: rawBodyOf(request) }),
    );
  }
}
