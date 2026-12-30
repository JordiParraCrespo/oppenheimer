import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { BotComputerFileResponse } from '@oppenheimer/shared';
import { BotComputerResolver } from '../../application/home/bot-computer.resolver';
import { FindBotJobLogQuery } from './find-bot-job-log.query';

/** The end of one job's log, read off the bot's host now. */
@QueryHandler(FindBotJobLogQuery)
export class FindBotJobLogQueryHandler
  implements IQueryHandler<FindBotJobLogQuery, BotComputerFileResponse>
{
  constructor(private readonly computer: BotComputerResolver) {}

  execute({ scope, botId, jobId }: FindBotJobLogQuery): Promise<BotComputerFileResponse> {
    return this.computer.read(scope, botId, { job: jobId });
  }
}
