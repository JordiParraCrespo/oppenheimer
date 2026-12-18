import { type BotRuntime, botProviderRunsOnHost } from '@oppenheimer/shared';
import type { TurnReach } from './bot-turn-reach.policy';

/**
 * Whether a turn runs on the bot's home host, as Claude Code in its own
 * folder there, or in the API. Only the owner's turns go to the host: a run
 * there has the host's shell and files, which a contact's turn never
 * reaches (`turnReach`), whatever the bot's runtime. A turn on a provider
 * Claude Code cannot speak runs in the API too, rather than failing on the host.
 */
export function turnRunsOnHost(
  runtime: BotRuntime,
  provider: string,
  reach: Pick<TurnReach, 'contact'>,
): boolean {
  return runtime === 'host' && botProviderRunsOnHost(provider) && reach.contact === null;
}

/**
 * The bot's folder's name under the host's `bots/`: its
 * id, which never changes when the bot is renamed and never names another.
 */
export function botHomeFolder(botId: string): string {
  return botId.toLowerCase();
}
