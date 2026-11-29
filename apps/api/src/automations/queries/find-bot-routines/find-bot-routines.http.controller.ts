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
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { AutomationMapper } from '../../automation.mapper';
import type { AutomationListing } from '../../domain/automation-read.types';
import { BotRoutineResponseDto } from '../../dtos/bot-routine.response.dto';
import { FindBotRoutinesQuery } from './find-bot-routines.query';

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
      'The routines the bot runs on its own, oldest first, each with its triggers, whether it is on or running now, its next run, its latest run and its recent runs (skips included, each with how its turn ended and whether its Inbox notice was sent). A bot makes and changes them in chat; this is what its Routines tab reads.',
  })
  @ApiResponse({ status: 200, type: [BotRoutineResponseDto] })
  async list(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: string,
  ): Promise<BotRoutineResponseDto[]> {
    const listing = await this.queryBus.execute<FindBotRoutinesQuery, AutomationListing>(
      new FindBotRoutinesQuery({ scope, botId, withSkips: true }),
    );
    return listing.automations.map((routine) =>
      this.mapper.toRoutineResponse(
        routine,
        listing.digests.get(routine.id),
        listing.webhooks?.get(routine.id) ?? null,
      ),
    );
  }
}
