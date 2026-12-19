import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, toPageMeta } from '@oppenheimer/backend-core';
import { BOT_ROUTINE_ORDERS } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { AutomationMapper } from '../../automation.mapper';
import type { BotRoutineListing } from '../../domain/automation-read.types';
import { BotRoutinePageResponseDto } from '../../dtos/automation-page.response.dto';
import { FindBotRoutinesQuery } from './find-bot-routines.query';
import { FindBotRoutinesRequest } from './find-bot-routines.request.dto';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindBotRoutinesHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: AutomationMapper,
  ) {}

  @Get(':id/routines')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Automation' })
  @RequireScopes('automations:read')
  @ApiOperation({
    summary: 'List a bot’s routines',
    description:
      'One page of the routines the bot runs on its own, oldest first, each with its triggers, whether it is on or running now, its next run, its latest run and its recent runs (skips included, each with how its turn ended and whether its Inbox notice was sent). A bot makes and changes them in chat; this is what its Routines tab reads.',
  })
  @ApiQuery({
    name: 'order',
    required: false,
    enum: BOT_ROUTINE_ORDERS,
    description:
      '`created` (default): oldest first. `next`: only the ones with a run coming or paused, the soonest run first, the paused last',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'From 1' })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Default 25, at most 100',
  })
  @ApiResponse({ status: 200, type: BotRoutinePageResponseDto })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
    @Query() { page, limit, order }: FindBotRoutinesRequest,
  ): Promise<BotRoutinePageResponseDto> {
    const listing = await this.queryBus.execute<FindBotRoutinesQuery, BotRoutineListing>(
      new FindBotRoutinesQuery({ scope, botId, withSkips: true, page: { page, limit, order } }),
    );
    return {
      data: listing.automations.map((routine) =>
        this.mapper.toRoutineResponse(
          routine,
          listing.digests.get(routine.id),
          listing.webhooks?.get(routine.id) ?? null,
        ),
      ),
      meta: toPageMeta({ count: listing.total, page, limit }),
    };
  }
}
