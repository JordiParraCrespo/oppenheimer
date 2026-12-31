import {
  Controller,
  Get,
  Headers,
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
import type { BotId, HostId } from '@oppenheimer/shared';
import type { Response } from 'express';
import { AllowAnyScope } from '../../../auth/decorators/require-scopes.decorator';
import { CurrentHost } from '../../../hosts/decorators/current-host.decorator';
import { HostPrincipalGuard } from '../../../hosts/guards/host-principal.guard';
import { FindBotHomeQuery, type FoundBotHome } from './find-bot-home.query';

/**
 * `GET /hosts/self/bots/{botId}/home`: a host that is to run a bot's home it
 * has no history for (the home moved there) fetching the bundle its last
 * host sent, or one that has checking it is still the newest. 204 when none
 * was kept: the home starts new. The `ETag` is the bundle's SHA-256, and a
 * host that sends it back in `If-None-Match` is answered 304 while it is
 * still the one kept.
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
  @ApiResponse({ status: 304, description: 'The kept home is the one the host has' })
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
    @CurrentHost() hostId: HostId,
    @Param('botId', ParseUUIDPipe) botId: BotId,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile | undefined> {
    const known = ifNoneMatch?.replace(/^W\//, '').replaceAll('"', '').trim() || undefined;
    const found = await this.queryBus.execute<FindBotHomeQuery, FoundBotHome>(
      new FindBotHomeQuery({ hostId, botId, ...(known ? { known } : {}) }),
    );
    if (found.kind !== 'bundle') {
      response.status(found.kind === 'none' ? 204 : 304);
      return undefined;
    }
    if (found.digest) response.setHeader('ETag', `"${found.digest}"`);
    return new StreamableFile(found.bundle, {
      type: 'application/octet-stream',
      length: found.bundle.length,
    });
  }
}
