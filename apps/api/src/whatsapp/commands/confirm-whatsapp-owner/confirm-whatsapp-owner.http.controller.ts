import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  WHATSAPP_OWNER_CODE_ATTEMPTS_MAX,
  WHATSAPP_OWNER_CODE_TTL_MINUTES,
} from '@oppenheimer/shared';
import { CheckPolicies } from '../../../auth/decorators/check-policies.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../auth/guards/policies.guard';
import { CurrentAccessScope } from '../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../authz/interceptors/access-scope.interceptor';
import { WhatsappAccountNotFoundError } from '../../application/whatsapp-errors.factory';
import { WhatsappAccountResponseDto } from '../../dtos/whatsapp-account.response.dto';
import { WhatsappAccountResponseMapper } from '../../dtos/whatsapp-account-response.mapper';
import {
  FindWhatsappAccountsQuery,
  type WhatsappAccountView,
} from '../../queries/find-whatsapp-accounts/find-whatsapp-accounts.query';
import { ConfirmWhatsappOwnerCommand } from './confirm-whatsapp-owner.command';
import { ConfirmWhatsappOwnerRequest } from './confirm-whatsapp-owner.request.dto';

@ApiTags('WhatsApp')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('whatsapp')
export class ConfirmWhatsappOwnerHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: WhatsappAccountResponseMapper,
  ) {}

  @Post('accounts/:id/owner/confirm')
  @Version('1')
  @HttpCode(200)
  @CheckPolicies({ action: 'update', subject: 'Whatsapp' })
  // Session-only: the owner's line starts turns with the bot's full tools and
  // memory, so no API token or OAuth grant may name it, whatever its scopes.
  @ApiOperation({
    summary: 'Confirm your own number with the code it received',
    description: `Enters the six-digit code the linked number sent to the caller’s own number. The right code, within ${WHATSAPP_OWNER_CODE_TTL_MINUTES} minutes, makes that number the owner: the only one this number answers, in its own chat. ${WHATSAPP_OWNER_CODE_ATTEMPTS_MAX} wrong codes lock it until a new one is asked for.`,
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'The linked number.' })
  @ApiResponse({ status: 200, type: WhatsappAccountResponseDto })
  @ApiProblemResponse({ status: 404, description: 'No such linked number', code: 'WHATSAPP_001' })
  @ApiProblemResponse({
    status: 422,
    description: 'The code is wrong or has expired',
    code: 'WHATSAPP_011',
  })
  @ApiProblemResponse({
    status: 409,
    description: 'No number is waiting for its code',
    code: 'WHATSAPP_012',
  })
  @ApiProblemResponse({
    status: 429,
    description: 'Too many wrong codes: ask for a new one',
    code: 'WHATSAPP_014',
  })
  @ApiProblemResponse({ status: 400, description: 'Invalid body', code: 'VALIDATION_FAILED' })
  async confirm(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ConfirmWhatsappOwnerRequest,
  ): Promise<WhatsappAccountResponseDto> {
    const accountId = await this.commandBus.execute<ConfirmWhatsappOwnerCommand, AggregateID>(
      new ConfirmWhatsappOwnerCommand({ scope, accountId: id, code: body.code }),
    );
    const [view] = await this.queryBus.execute<FindWhatsappAccountsQuery, WhatsappAccountView[]>(
      new FindWhatsappAccountsQuery({ scope, id: accountId }),
    );
    // Removed since it was written.
    if (!view) throw new WhatsappAccountNotFoundError({ extensions: { accountId } });
    return this.mapper.toResponse(view);
  }
}
