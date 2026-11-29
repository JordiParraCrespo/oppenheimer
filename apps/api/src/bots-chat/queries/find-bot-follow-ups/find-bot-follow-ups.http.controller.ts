import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { BotFollowUpMapper } from '../../bot-follow-up.mapper';
import type { BotFollowUpEntity } from '../../domain/bot-follow-up.entity';
import { BotFollowUpListResponseDto } from '../../dtos/bot-follow-up.response.dto';
import { FindBotFollowUpsQuery } from './find-bot-follow-ups.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotFollowUpsHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotFollowUpMapper,
  ) {}

  @Get(':id/follow-ups')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "A bot's follow-ups",
    description:
      'What the bot promised to check back on: the active follow-ups first, then the 50 newest in all, each with its status (active, completed, cancelled, expired), the last state a check verified, and when the next check is due.',
  })
  @ApiResponse({ status: 200, type: BotFollowUpListResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
  ): Promise<BotFollowUpListResponseDto> {
    const followUps = await this.queryBus.execute<FindBotFollowUpsQuery, BotFollowUpEntity[]>(
      new FindBotFollowUpsQuery(scope, botId),
    );
    const dto = new BotFollowUpListResponseDto();
    dto.items = followUps.map((followUp) => this.mapper.toResponse(followUp));
    return dto;
  }
}
