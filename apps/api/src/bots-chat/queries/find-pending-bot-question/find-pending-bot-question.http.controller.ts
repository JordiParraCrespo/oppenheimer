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
import type { BotId } from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import type { BotQuestionEntity } from '../../domain/questions/bot-question.entity';
import { BotPendingQuestionResponseDto } from '../../dtos/bot-question.response.dto';
import { BotQuestionResponseMapper } from '../../dtos/bot-question-response.mapper';
import { FindPendingBotQuestionQuery } from './find-pending-bot-question.query';

@ApiTags('Bots')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('bots')
export class FindPendingBotQuestionHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: BotQuestionResponseMapper,
  ) {}

  @Get(':id/question')
  @Version('1')
  @CheckPolicies({ action: 'read', subject: 'Bot' })
  @RequireScopes('bots:read')
  @ApiOperation({
    summary: "A bot's waiting questions",
    description:
      'The card of questions the bot asked with `ask_user` and is waiting on; null when none waits. A bot has one card up at a time, questions or an approval.',
  })
  @ApiResponse({ status: 200, type: BotPendingQuestionResponseDto })
  @ApiProblemResponse({ status: 404, description: 'Bot not found', code: 'BOTS_001' })
  async find(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', new ParseUUIDPipe()) botId: BotId,
  ): Promise<BotPendingQuestionResponseDto> {
    const question = await this.queryBus.execute<
      FindPendingBotQuestionQuery,
      BotQuestionEntity | null
    >(new FindPendingBotQuestionQuery(scope, botId));
    return this.mapper.toPendingResponse(question);
  }
}
