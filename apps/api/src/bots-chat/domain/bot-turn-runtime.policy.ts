import { type BotRuntime, botProviderRunsOnHost } from '@oppenheimer/shared';
import type { TurnReach } from './bot-turn-reach.policy';

/**
 * Where a turn runs: in the API, in the bot's home on its host (Claude Code
 * with the home's shell and files), or on its host as a guest. The owner's turns of a `host` bot run in the home; anyone else's
 * (a contact, a group) run on the host too, outside the home, with no shell,
 * files or tools, so a stranger's message never reaches what the owner keeps
 * there. A turn on a provider Claude Code cannot speak runs in the API,
 * rather than failing on the host. So does a guest's turn that carries
 * images: the host passes none yet, and the API reads them to the model.
 */
export type TurnPlace = 'api' | 'home' | 'guest';

export function turnPlace(
  runtime: BotRuntime,
  provider: string,
  reach: Pick<TurnReach, 'contact'>,
  images: number,
): TurnPlace {
  if (runtime !== 'host' || !botProviderRunsOnHost(provider)) return 'api';
  if (reach.contact === null) return 'home';
  return images > 0 ? 'api' : 'guest';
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
