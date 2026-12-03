/** A member of a group chat, as its lines and its `@` menu read it. */
export interface GroupChatMember {
  id: string;
  name: string;
}

/** What follows a name that ends it: anything but a letter, a digit, `_` or `-`. */
const NAME_GOES_ON = /[\p{L}\p{N}_-]/u;
/** The id a picked mention carries when another member shares its name (`mentionedDraft`). */
const PICKED_ID = /^ \(bot ([0-9a-f-]{36})\)/iu;

function sameName(typed: string, name: string): boolean {
  return typed.localeCompare(name, undefined, { sensitivity: 'accent' }) === 0;
}

/**
 * The members a line names, by id, in the room's order: each `@<name>` that
 * starts the line or follows a space or a line break and ends where the name
 * does, its case aside, so `@ada` names Ada and `me@ada` and `@Adam` do not.
 * The longest name is tried first at each `@`, so `@Ada Lovelace` names her
 * and not a member called Ada. A name two members share names one only with
 * the id the `@` menu writes after it (`@Foo (bot <id>)`); typed bare, it
 * names neither, since an id is never guessed from a name. The names are
 * compared on the text as written, a slice at a time, so a letter whose
 * lower case is longer never moves what is read.
 */
export function groupChatMentions(text: string, members: readonly GroupChatMember[]): string[] {
  const byLength = [...members].sort((a, b) => b.name.length - a.name.length);
  const named = new Set<string>();
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    if (at > 0 && !/\s/u.test(text[at - 1] ?? '')) continue;
    const start = at + 1;
    const member = byLength.find((candidate) => {
      if (!candidate.name) return false;
      const end = start + candidate.name.length;
      return (
        sameName(text.slice(start, end), candidate.name) && !NAME_GOES_ON.test(text[end] ?? '')
      );
    });
    if (!member) continue;
    const sharers = members.filter((other) => sameName(other.name, member.name));
    if (sharers.length === 1) {
      named.add(member.id);
      continue;
    }
    const picked = PICKED_ID.exec(text.slice(start + member.name.length))?.[1];
    const chosen = sharers.find((other) => other.id === picked);
    if (chosen) named.add(chosen.id);
  }
  return members.filter((member) => named.has(member.id)).map((member) => member.id);
}

/** The room's members as bots, in its answer order; one deleted since is left out. */
export function groupChatMembers<Bot extends { id: string }>(
  botIds: readonly string[],
  bots: readonly Bot[],
): Bot[] {
  return botIds.flatMap((id) => {
    const bot = bots.find((candidate) => candidate.id === id);
    return bot ? [bot] : [];
  });
}

/** Who is answering now, as the room says it under its last line; null when nobody is. */
export function answeringLine(
  names: readonly string[],
):
  | { key: 'one'; values: { name: string } }
  | { key: 'two'; values: { first: string; second: string } }
  | { key: 'many'; values: { first: string; count: number } }
  | null {
  const [first, second] = names;
  if (first === undefined) return null;
  if (second === undefined) return { key: 'one', values: { name: first } };
  if (names.length === 2) return { key: 'two', values: { first, second } };
  return { key: 'many', values: { first, count: names.length - 1 } };
}

/** Two letters for a room's mark in the sidebar: the first of its first two words, or its first two. */
export function groupChatInitials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const letters =
    words.length > 1
      ? words.slice(0, 2).map((word) => Array.from(word)[0] ?? '')
      : Array.from(words[0] ?? '').slice(0, 2);
  return letters.join('').toLocaleUpperCase();
}
