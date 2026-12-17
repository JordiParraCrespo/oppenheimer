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

/**
 * The tools a turn on the bot's home host is not offered, because what they
 * write the home keeps as files the bot edits itself: its memory
 * (`MEMORY.md`), its documents (`SOUL.md`, `INSTRUCTIONS.md`) and its skills
 * (`skills/`). Offered there, they would write a copy the home's next backup
 * replaces, and an edit of a document would wait on the very turn that asked
 * for it (a write from Settings waits for the home to be free).
 */
export const HOME_OWNED_TOOLS: ReadonlySet<string> = new Set([
  'remember',
  'forget',
  'recall',
  'edit_soul',
  'edit_instructions',
  'save_skill',
  'patch_skill',
  'delete_skill',
]);

/** Whether a turn offers this tool where it runs: on the host, every tool but the home's own. */
export function offeredWhereTurnRuns(name: string, onHost: boolean): boolean {
  return !onHost || !HOME_OWNED_TOOLS.has(name);
}
