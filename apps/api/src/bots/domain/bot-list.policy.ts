/**
 * The most bots a read inside the API takes in one go: the owner's bots of
 * the names a GitHub ask could be naming. Far past any workspace's, and still
 * a bound: the lists a person or an agent reads are paged (`GET /bots`,
 * `list_bots`), and a bot or a group named by id or name is asked of the
 * database by it, never looked for in a capped list.
 */
export const BOTS_READ_MAX = 1000;

/**
 * A bot's name the way people write it to name the bot: trimmed, any case,
 * runs of spaces, `_` and `-` as one space ("Feynman 2", "feynman-2"). The
 * `names` filter of a bot list matches on it, so a tool or a channel finds
 * every bot of a name in the database, not among a capped list.
 */
export function comparableBotName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
}
