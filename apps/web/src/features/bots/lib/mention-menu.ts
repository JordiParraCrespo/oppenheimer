/** A bot the `@` menu can offer, as the menu reads it. */
export interface MentionableBot {
  id: string;
  name: string;
  description: string;
}

/** How many bots the menu shows at once; typing narrows past them. */
const MENTION_MENU_MAX = 8;

/**
 * What the person is typing after an `@` at the end of the draft (`@xr`, or
 * `@` alone), when the `@` starts the draft or follows a space or a line
 * break; null otherwise, so an email address (`me@host`) opens nothing.
 */
export function mentionQuery(draft: string): string | null {
  const match = /(?:^|\s)@([^\s@]*)$/u.exec(draft);
  return match ? (match[1] ?? '') : null;
}

/**
 * The bots a mention can pick: every bot but the one being written to, those
 * whose name starts with what was typed first, then those with a word that
 * does, then any other whose name holds it, each in the workspace's order.
 */
export function mentionRows<Bot extends MentionableBot>(
  bots: readonly Bot[],
  selfId: string,
  query: string,
): Bot[] {
  const typed = query.toLocaleLowerCase();
  const rank = (bot: Bot): number => {
    const name = bot.name.toLocaleLowerCase();
    if (name.startsWith(typed)) return 0;
    if (name.split(/\s+/u).some((word) => word.startsWith(typed))) return 1;
    return name.includes(typed) ? 2 : -1;
  };
  return bots
    .filter((bot) => bot.id !== selfId)
    .map((bot) => ({ bot, rank: rank(bot) }))
    .filter((row) => row.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MENTION_MENU_MAX)
    .map((row) => row.bot);
}

/**
 * The draft once a bot is picked: the `@` being typed becomes `@<name> `.
 * Names are not unique, so when another bot shares the picked one's, its id
 * follows the name (`@Foo (bot <id>) `): the id the person chose, not a
 * name the bot would have to guess between. `bots` proves a name unique only
 * when `complete`, every match of the search the pick came from: a namesake
 * matches it too, so it would be there. A page that left matches out proves
 * nothing, and the id is written.
 */
export function mentionedDraft(
  draft: string,
  bot: Pick<MentionableBot, 'id' | 'name'>,
  bots: readonly Pick<MentionableBot, 'id' | 'name'>[],
  complete: boolean,
): string {
  const shared = !complete || bots.some((other) => other.id !== bot.id && other.name === bot.name);
  const mention = shared ? `@${bot.name} (bot ${bot.id}) ` : `@${bot.name} `;
  // A function, so a `$&` or `$$` in a name is written as itself.
  return draft.replace(/@[^\s@]*$/u, () => mention);
}
