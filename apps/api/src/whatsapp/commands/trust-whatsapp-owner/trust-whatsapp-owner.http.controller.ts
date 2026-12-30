import {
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
import { TrustWhatsappOwnerCommand } from './trust-whatsapp-owner.command';

@ApiTags('WhatsApp')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard, PoliciesGuard)
@UseInterceptors(AccessScopeInterceptor)
@Controller('whatsapp')
export class TrustWhatsappOwnerHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: WhatsappAccountResponseMapper,
  ) {}

  @Post('accounts/:id/owner/trust')
  @Version('1')
  @HttpCode(200)
  @CheckPolicies({ action: 'update', subject: 'Whatsapp' })
  // Session-only, as confirming is: it lets the owner's line start turns with
  // the bot's full tools and memory again.
  @ApiOperation({
    summary: 'Say your number that moved to a new phone is still you',
    description:
      'WhatsApp said the owner’s number moved to another phone (a new phone, or the SIM in someone else’s) after it was confirmed, so its messages are held and nothing is sent to it. This says it is still the owner: its messages are answered again. A number that is not held is left as it is.',
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'The linked number.' })
  @ApiResponse({ status: 200, type: WhatsappAccountResponseDto })
  @ApiProblemResponse({ status: 404, description: 'No such linked number', code: 'WHATSAPP_001' })
  @ApiProblemResponse({
    status: 409,
    description: 'No owner is confirmed on this number',
    code: 'WHATSAPP_015',
  })
  async trust(
    @CurrentAccessScope() scope: AccessScope,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WhatsappAccountResponseDto> {
    const accountId = await this.commandBus.execute<TrustWhatsappOwnerCommand, AggregateID>(
      new TrustWhatsappOwnerCommand({ scope, accountId: id }),
    );
    const [view] = await this.queryBus.execute<FindWhatsappAccountsQuery, WhatsappAccountView[]>(
      new FindWhatsappAccountsQuery({ scope, id: accountId }),
    );
    // Removed since it was written.
    if (!view) throw new WhatsappAccountNotFoundError({ extensions: { accountId } });
    return this.mapper.toResponse(view.account, view.hostOnline, new Date());
  }
}
