import {
  Controller,
  Headers,
  HttpCode,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Version,
} from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { BotId } from '@oppenheimer/shared';
import type { Request } from 'express';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { rawBodyOf } from '../../../config/raw-body-parser';
import { type ReceivedSlackEvent, ReceiveSlackEventCommand } from './receive-slack-event.command';

/**
 * A bot's Slack app's events address. Public, since Slack sends no bearer
 * token, and unthrottled, since a throttled event is a retried one;
 * authenticity is the `X-Slack-Signature` HMAC, checked downstream against the
 * app's signing secret. Reads `req.body` as the raw bytes
 * `mountSlackEventsBodyParser` left there; a body past its limit is answered
 * 413, as a problem document, by `rawBodyOf`.
 */
@Controller('slack')
export class ReceiveSlackEventHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('events')
  @NoPolicy('authenticated by the Slack app’s request signature, not by a user')
  @Version('1')
  @HttpCode(200)
  @SkipThrottle()
  @ApiExcludeEndpoint()
  async receive(
    @Req() request: Request,
    @Query('bot', ParseUUIDPipe) botId: BotId,
    @Headers('x-slack-request-timestamp') timestamp: string | undefined,
    @Headers('x-slack-signature') signature: string | undefined,
  ): Promise<ReceivedSlackEvent> {
    return this.commandBus.execute<ReceiveSlackEventCommand, ReceivedSlackEvent>(
      new ReceiveSlackEventCommand({
        botId,
        timestamp: timestamp ?? '',
        signature: signature ?? '',
        body: rawBodyOf(request),
      }),
    );
  }
}
