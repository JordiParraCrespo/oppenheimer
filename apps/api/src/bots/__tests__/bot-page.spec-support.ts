import type { BotId, UserId } from '@oppenheimer/shared';
import type { SoleBotsByName } from '../database/bot.repository.port';
import { comparableBotName } from '../domain/bot-list.policy';
import type { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import type { FindBotGroupsQuery } from '../queries/find-bot-groups/find-bot-groups.query';
import type { FindBotsQuery } from '../queries/find-bots/find-bots.query';
import type { FindSoleBotsByNameQuery } from '../queries/find-sole-bots-by-name/find-sole-bots-by-name.query';

/** The parts of a bot the double below filters on. */
interface ListedBot {
  id: BotId;
  name: string;
  createdByUserId?: UserId | null;
}

/**
 * What the bots list answers `query` from `bots`, as the repository filters it
 * (a name holding `q`, ids, names, the maker), one page: a tool double that answered
 * the whole list whatever it was asked would hide a reader that forgot to narrow.
 */
export function botPageOf<B extends ListedBot>(
  bots: readonly B[],
  query: FindBotsQuery,
): { items: B[]; total: number } {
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
    items: kept.slice(from, from + query.limit),
    total: kept.length,
  };
}

/** The one bot of its maker's each name of `query` names, as the repository keys and filters them. */
export function soleBotsOf(
  bots: readonly ListedBot[],
  query: FindSoleBotsByNameQuery,
): SoleBotsByName {
  const own = bots.filter((bot) => bot.createdByUserId === query.createdByUserId);
  return new Map(
    query.names.map(comparableBotName).flatMap((name) => {
      const [bot, ...others] = own.filter((each) => comparableBotName(each.name) === name);
      return bot && others.length === 0 ? [[name, { id: bot.id, name: bot.name }] as const] : [];
    }),
  );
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
