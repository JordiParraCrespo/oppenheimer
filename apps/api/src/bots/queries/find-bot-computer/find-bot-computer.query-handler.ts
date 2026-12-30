import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { BotComputerResponse } from '@oppenheimer/shared';
import { BotComputerResolver } from '../../application/home/bot-computer.resolver';
import { FindBotComputerQuery } from './find-bot-computer.query';

/** Settings → Computer: what the bot keeps in its home and its jobs, asked of its host now. */
@QueryHandler(FindBotComputerQuery)
export class FindBotComputerQueryHandler
  implements IQueryHandler<FindBotComputerQuery, BotComputerResponse>
{
  constructor(private readonly computer: BotComputerResolver) {}

  execute({ scope, botId }: FindBotComputerQuery): Promise<BotComputerResponse> {
    return this.computer.look(scope, botId);
  }
}
