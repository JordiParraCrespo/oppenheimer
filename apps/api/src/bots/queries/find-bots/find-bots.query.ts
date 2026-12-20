import type { AccessScope } from '@oppenheimer/backend-authz';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type { BotListFilter } from '../../database/bot.repository.port';

export class FindBotsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly filter: BotListFilter;
  /** 1-based. */
  readonly page: number;
  /** Bots per page. */
  readonly limit: number;

  constructor(props: { scope: AccessScope; filter?: BotListFilter; page?: number; limit: number }) {
    super();
    this.scope = props.scope;
    this.filter = props.filter ?? {};
    this.page = props.page ?? 1;
    this.limit = props.limit;
  }
}
