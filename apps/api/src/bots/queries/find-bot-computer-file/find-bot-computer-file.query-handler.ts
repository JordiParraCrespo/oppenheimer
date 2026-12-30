import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { BotComputerFileResponse } from '@oppenheimer/shared';
import { BotComputerResolver } from '../../application/home/bot-computer.resolver';
import { FindBotComputerFileQuery } from './find-bot-computer-file.query';

/** One file of the bot's home, from its start, read off its host now. */
@QueryHandler(FindBotComputerFileQuery)
export class FindBotComputerFileQueryHandler
  implements IQueryHandler<FindBotComputerFileQuery, BotComputerFileResponse>
{
  constructor(private readonly computer: BotComputerResolver) {}

  execute({ scope, botId, path }: FindBotComputerFileQuery): Promise<BotComputerFileResponse> {
    return this.computer.read(scope, botId, { path });
  }
}
