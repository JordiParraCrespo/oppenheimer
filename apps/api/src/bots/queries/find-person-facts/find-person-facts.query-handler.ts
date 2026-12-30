import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_MEMORY_FACT_REPOSITORY } from '../../bots.di-tokens';
import type { BotMemoryFactRepositoryPort } from '../../database/bot-memory-fact.repository.port';
import { decodePersonFactCursor } from '../../domain/memory/person-fact-cursor.policy';
import { FindPersonFactsQuery, type PersonFactPage } from './find-person-facts.query';

/**
 * Settings → Memory, What your bots learned: one page of the facts about the
 * caller that any bot of theirs keeps, newest first, walked by key from the
 * cursor, with how many there are in all.
 */
@QueryHandler(FindPersonFactsQuery)
export class FindPersonFactsQueryHandler
  implements IQueryHandler<FindPersonFactsQuery, PersonFactPage>
{
  constructor(
    @Inject(BOT_MEMORY_FACT_REPOSITORY) private readonly memory: BotMemoryFactRepositoryPort,
  ) {}

  async execute({ scope, limit, cursor }: FindPersonFactsQuery): Promise<PersonFactPage> {
    const after = cursor ? decodePersonFactCursor(cursor) : undefined;
    const [page, total] = await Promise.all([
      this.memory.findAboutPerson(scope, limit, after),
      this.memory.countAboutPerson(scope),
    ]);
    return { ...page, total };
  }
}
