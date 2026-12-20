import type { BotListPage } from '../database/bot.repository.port';
import type { BotGroupEntity } from '../domain/bot-group.entity';
import { comparableBotName } from '../domain/bot-list.policy';
import type { FindBotGroupsQuery } from '../queries/find-bot-groups/find-bot-groups.query';
import type { FindBotsQuery } from '../queries/find-bots/find-bots.query';

/** The parts of a bot the double below filters on. */
interface ListedBot {
  id: string;
  name: string;
  createdByUserId?: string | null;
}

/**
 * What the bots list answers `query` from `bots`, as the repository filters it
 * (a name holding `q`, ids, names, the maker), one page: a tool double that answered
 * the whole list whatever it was asked would hide a reader that forgot to narrow.
 */
export function botPageOf<B extends ListedBot>(
  bots: readonly B[],
  query: FindBotsQuery,
): BotListPage {
  const { filter } = query;
  const q = filter.q?.toLocaleLowerCase();
  const names = filter.names?.map(comparableBotName);
  const kept = bots.filter(
    (bot) =>
      (!q || bot.name.toLocaleLowerCase().includes(q)) &&
      (!filter.ids || filter.ids.includes(bot.id)) &&
      (!names || names.includes(comparableBotName(bot.name))) &&
      (!filter.createdByUserId || bot.createdByUserId === filter.createdByUserId),
  );
  const from = (query.page - 1) * query.limit;
  return {
    items: kept.slice(from, from + query.limit) as unknown as BotListPage['items'],
    total: kept.length,
  };
}

/** The groups list's answer to `query` from `groups`, one page. */
export function botGroupPageOf(
  groups: readonly BotGroupEntity[],
  query: FindBotGroupsQuery,
): { items: BotGroupEntity[]; total: number } {
  const q = query.q?.toLocaleLowerCase();
  const names = query.names?.map((name) => name.toLowerCase());
  const kept = groups.filter(
    (group) =>
      (!q || group.name.toLocaleLowerCase().includes(q)) &&
      (!query.ids || query.ids.includes(group.id)) &&
      (!names || names.includes(group.name.toLowerCase())),
  );
  const from = (query.page - 1) * query.limit;
  return { items: kept.slice(from, from + query.limit), total: kept.length };
}
