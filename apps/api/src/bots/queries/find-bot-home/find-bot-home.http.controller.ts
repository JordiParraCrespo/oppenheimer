import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Res,
  StreamableFile,
  UseGuards,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import { NoPolicy } from '@oppenheimer/backend-authz';
import { ApiProblemResponse } from '@oppenheimer/backend-core';
import type { Response } from 'express';
import { AllowAnyScope } from '../../../auth/decorators/require-scopes.decorator';
import { CurrentHost } from '../../../hosts/decorators/current-host.decorator';
import { HostPrincipalGuard } from '../../../hosts/guards/host-principal.guard';
import { FindBotHomeQuery } from './find-bot-home.query';

/**
 * `GET /hosts/self/bots/{botId}/home`: a host that is to run a bot's home it
 * has no history for (the home moved there) fetching the bundle its last
 * host sent. 204 when none was kept: the home starts new.
 */
@ApiTags('Bots')
@ApiBearerAuth()
@UseGuards(HostPrincipalGuard)
@Controller('hosts')
export class FindBotHomeHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get('self/bots/:botId/home')
  @Version('1')
  @NoPolicy('the caller is a host, not a user: it is identified by the assertion it signed')
  @AllowAnyScope()
  @ApiOperation({
    summary: 'Fetch a bot’s home kept off its host',
    description:
      'Called by the runner before a bot’s first turn on a host that has no history for its home. Only the bot’s home host may fetch it.',
  })
  @ApiProduces('application/octet-stream')
  @ApiResponse({ status: 200, description: 'The git bundle of the home' })
  @ApiResponse({ status: 204, description: 'No home was kept for the bot' })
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
  async find(
    @CurrentHost() hostId: string,
    @Param('botId', ParseUUIDPipe) botId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    const bundle = await this.queryBus.execute<FindBotHomeQuery, Buffer | undefined>(
      new FindBotHomeQuery({ hostId, botId }),
    );
    if (!bundle) {
      response.status(204);
      return undefined;
    }
    return new StreamableFile(bundle, { type: 'application/octet-stream', length: bundle.length });
  }
}
