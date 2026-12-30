import type { AccessScope } from '@oppenheimer/backend-authz';
import { type KeysetPage, QueryBase } from '@oppenheimer/backend-ddd';
import type { BotMemoryFactEntity } from '../../domain/memory/bot-memory-fact.entity';

/** One page of the facts about the person, and how many their bots keep in all. */
export interface PersonFactPage extends KeysetPage<BotMemoryFactEntity> {
  total: number;
}

export class FindPersonFactsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly limit: number;
  /** The previous page's `meta.nextCursor`, as the client sent it. */
  readonly cursor: string | undefined;

  constructor(props: { scope: AccessScope; limit: number; cursor?: string }) {
    super();
    this.scope = props.scope;
    this.limit = props.limit;
    this.cursor = props.cursor;
  }
}
