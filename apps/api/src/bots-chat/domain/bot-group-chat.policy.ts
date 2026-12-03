import { randomUUID } from 'node:crypto';
import {
  BOT_GROUP_CHAT_LINE_MAX,
  type BotGroupChatAuthor,
  type BotGroupChatLineKind,
  type Scope,
} from '@oppenheimer/shared';
import { attribute, enclose } from './bot-peer-message.policy';
import { promptText } from './bot-prompt-text.policy';
import { peelReplyMarks } from './bot-reply-mark.policy';

/**
 * A group chat's rules, pure: who answers next, what a member reads when the
 * room wakes it, and what its answer posts.
 *
 * The bots answer one at a time, so each reads what the ones before it said.
 * Who is next is worked out from the room as it stands, never from a queue
 * kept on the side: a member owes a turn when a line names it since its last
 * turn in the room (the earliest such line first), or when the person wrote
 * since then (the newest line of the person's names the order: the members
 * it names first, then the rest in the room's order). Any turn of a member,
 * however it ended, catches it up on everything before it was queued, so the
 * room always comes to rest.
 */

/** One line of a room, as stored. */
export interface BotGroupChatLine {
  id: string;
  organizationId: string;
  groupChatId: string;
  author: BotGroupChatAuthor;
  kind: BotGroupChatLineKind;
  /** The bot that wrote it; null on the person's, and once that bot is deleted. */
  authorBotId: string | null;
  authorUserId: string | null;
  content: string;
  /** The members it named, by id. */
  mentions: string[];
  /** The bot's turn that wrote it. */
  turnId: string | null;
  /**
   * What the credential that wrote the person's line may do, which the turns
   * it owes run within; null for a browser session, and on a bot's line.
   */
  credentialScopes: readonly Scope[] | null;
  createdAt: Date;
}

/** A member as the room names it. */
export interface GroupChatMember {
  id: string;
  name: string;
}

/** The key that makes one line's turn of a member happen once. */
export const GROUP_CHAT_SOURCE_PREFIX = 'group-chat:';

export function groupChatSourceKey(lineId: string): string {
  return `${GROUP_CHAT_SOURCE_PREFIX}${lineId}`;
}

/** How many lines a member reads when the room wakes it, at most; the newest are kept. */
export const GROUP_CHAT_OPENING_LINES = 30;
/** The most characters of the room's lines one opening carries; the oldest lines go first. */
export const GROUP_CHAT_OPENING_CHARS = 24_000;

/** A line of the person's, now. */
export function ownerLine(props: {
  organizationId: string;
  groupChatId: string;
  userId: string;
  content: string;
  mentions: readonly string[];
  credentialScopes: readonly Scope[] | null;
  now: Date;
}): BotGroupChatLine {
  return {
    id: randomUUID(),
    organizationId: props.organizationId,
    groupChatId: props.groupChatId,
    author: 'owner',
    kind: 'message',
    authorBotId: null,
    authorUserId: props.userId,
    content: props.content,
    mentions: [...props.mentions],
    turnId: null,
    credentialScopes: props.credentialScopes ? [...props.credentialScopes] : null,
    createdAt: props.now,
  };
}

/** A member's answer, or why it could not answer, posted by its turn. */
export function botLine(props: {
  organizationId: string;
  groupChatId: string;
  botId: string;
  turnId: string;
  kind: BotGroupChatLineKind;
  content: string;
  mentions: readonly string[];
  now: Date;
}): BotGroupChatLine {
  return {
    id: randomUUID(),
    organizationId: props.organizationId,
    groupChatId: props.groupChatId,
    author: 'bot',
    kind: props.kind,
    authorBotId: props.botId,
    authorUserId: null,
    content: props.content,
    mentions: props.kind === 'message' ? [...props.mentions] : [],
    turnId: props.turnId,
    credentialScopes: null,
    createdAt: props.now,
  };
}

/** The members in the order a line of the person's has them answer: the ones it names first. */
export function answerOrder(memberIds: readonly string[], mentions: readonly string[]): string[] {
  const named = memberIds.filter((id) => mentions.includes(id));
  return [...named, ...memberIds.filter((id) => !mentions.includes(id))];
}

/** What the room holds when the next speaker is chosen. */
export interface GroupChatRoom {
  memberIds: readonly string[];
  /** The room's newest lines, oldest first. */
  lines: readonly BotGroupChatLine[];
  /** When each member's last turn in the room was queued; absent for one that never had one. */
  lastTurnAt: ReadonlyMap<string, Date>;
}

/** Who answers next, and because of which line; null when nobody owes the room an answer. */
export type GroupChatNext = {
  botId: string;
  line: BotGroupChatLine;
  /** Named by a bot's line: a turn that bot's turn asked for, held to its chain. */
  namedByBot: boolean;
} | null;

/** Whether `line` came after the member last spoke, and is not its own. */
function newTo(line: BotGroupChatLine, botId: string, room: GroupChatRoom): boolean {
  if (line.authorBotId === botId) return false;
  const last = room.lastTurnAt.get(botId);
  return last === undefined || line.createdAt > last;
}

/**
 * Every member that owes the room an answer, in the order they answer: first
 * each one a line names since it last spoke, by the earliest such line; then,
 * when the person wrote since, the members who have not spoken since, in the
 * order the person's newest line gives. A bot's naming from before the
 * person's newest line is answered by answering that line, so a naming its
 * chain refused never keeps the member from the person. The caller queues
 * the first it may (a bot's naming is held to its chain, and may be refused).
 */
export function owedAnswers(room: GroupChatRoom): NonNullable<GroupChatNext>[] {
  const owed: NonNullable<GroupChatNext>[] = [];
  const taken = new Set<string>();
  const newest = [...room.lines].reverse().find((line) => line.author === 'owner');
  for (const line of room.lines) {
    if (line.kind !== 'message') continue;
    if (line.author === 'bot' && newest && line.createdAt < newest.createdAt) continue;
    for (const botId of room.memberIds) {
      if (taken.has(botId) || !line.mentions.includes(botId) || !newTo(line, botId, room)) continue;
      taken.add(botId);
      owed.push({ botId, line, namedByBot: line.author === 'bot' });
    }
  }
  if (!newest) return owed;
  for (const botId of answerOrder(room.memberIds, newest.mentions)) {
    if (taken.has(botId) || !newTo(newest, botId, room)) continue;
    taken.add(botId);
    owed.push({ botId, line: newest, namedByBot: false });
  }
  return owed;
}

/**
 * The members a bot's words name, by `@` and the member's name, whatever the
 * case, read when the words are posted and kept as ids from then on. A longer
 * name is matched before one it starts with ("@Ada Lovelace" before "@Ada"),
 * and a name must end where a word does. A bot never names itself.
 */
export function mentionsIn(
  content: string,
  members: readonly GroupChatMember[],
  selfId: string,
): string[] {
  const text = content.toLowerCase();
  const byLength = [...members].sort((a, b) => b.name.length - a.name.length);
  const found = new Set<string>();
  const claimed: [number, number][] = [];
  for (const member of byLength) {
    if (member.id === selfId || !member.name.trim()) continue;
    const handle = `@${member.name.toLowerCase()}`;
    for (let at = text.indexOf(handle); at !== -1; at = text.indexOf(handle, at + 1)) {
      const end = at + handle.length;
      if (/[\p{L}\p{N}_]/u.test(text.charAt(end))) continue;
      if (claimed.some(([from, to]) => at >= from && at < to)) continue;
      claimed.push([at, end]);
      found.add(member.id);
    }
  }
  return members.filter((member) => found.has(member.id)).map((member) => member.id);
}

/**
 * What a member's ended turn posts to the room: its last text, unless it
 * kept out (`[silent]`, or nothing written); why it could not answer when it
 * failed; nothing when it was stopped. A long answer is cut to what a line
 * holds, on a code point.
 */
export function groupChatReplyOf(
  turn: { status: string; error: string | null },
  texts: readonly string[],
): { kind: BotGroupChatLineKind; content: string } | null {
  if (turn.status === 'failed') {
    return { kind: 'failure', content: fit(turn.error?.trim() || 'failed') };
  }
  if (turn.status !== 'completed') return null;
  const last = [...texts].reverse().find((text) => text.trim()) ?? null;
  if (last === null) return null;
  const peeled = peelReplyMarks(last);
  if (peeled.silent || !peeled.text) return null;
  return { kind: 'message', content: fit(peeled.text) };
}

function fit(text: string): string {
  const points = Array.from(text);
  if (points.length <= BOT_GROUP_CHAT_LINE_MAX) return text;
  return `${points.slice(0, BOT_GROUP_CHAT_LINE_MAX - 1).join('')}…`;
}

/**
 * What a member reads when the room wakes it: the room and who is in it, the
 * lines since it last spoke (its own left out: it has them in its history),
 * the newest kept when they pass the opening's size, each in a tag its words
 * cannot close and named by Oppenheimer's record; then whether it was named
 * and must answer, or decides; and how to name another member.
 */
export function groupChatOpening(props: {
  room: string;
  you: GroupChatMember;
  members: readonly GroupChatMember[];
  /** The lines since it last spoke, oldest first. */
  lines: readonly BotGroupChatLine[];
}): string {
  const names = new Map(props.members.map((member) => [member.id, member.name]));
  const others = props.members.filter((member) => member.id !== props.you.id);
  const shown = fitLines(
    props.lines
      .filter((line) => line.authorBotId !== props.you.id)
      .map((line) => ({ line, text: lineText(line, names) })),
  );
  const namedBy = props.lines
    .filter((line) => line.kind === 'message' && line.mentions.includes(props.you.id))
    .map((line) =>
      line.author === 'owner'
        ? promptText('bots/wake-group-chat.the-person')
        : nameOf(line.authorBotId, names),
    );
  const ask = [
    namedBy.length > 0
      ? promptText('bots/wake-group-chat.named', { by: [...new Set(namedBy)].join(', ') })
      : promptText('bots/wake-group-chat.decide'),
    others.length > 0
      ? promptText('bots/wake-group-chat.how-to-name', {
          handles: others.map((member) => `@${attribute(member.name)}`).join(', '),
        })
      : null,
  ]
    .filter((part) => part !== null)
    .join('\n\n');
  return promptText('bots/wake-group-chat.opening', {
    room: attribute(props.room),
    members:
      others.map((member) => `"${attribute(member.name)}"`).join(', ') ||
      promptText('bots/wake-group-chat.no-other-bots'),
    you: `"${attribute(props.you.name)}"`,
    lines: shown.join('\n\n'),
    ask,
  });
}

function nameOf(botId: string | null, names: ReadonlyMap<string, string>): string {
  const name = botId ? names.get(botId) : undefined;
  return attribute(name ?? promptText('bots/wake-group-chat.gone-bot'));
}

function lineText(line: BotGroupChatLine, names: ReadonlyMap<string, string>): string {
  const content = enclose(line.content, 'line');
  if (line.author === 'owner') return promptText('bots/wake-group-chat.line-owner', { content });
  return promptText('bots/wake-group-chat.line-bot', {
    name: nameOf(line.authorBotId, names),
    content:
      line.kind === 'failure'
        ? promptText('bots/wake-group-chat.failed-line', { reason: content })
        : content,
  });
}

/** The newest lines that fit the opening, in their order. */
function fitLines(lines: readonly { text: string }[]): string[] {
  const kept: string[] = [];
  let chars = 0;
  for (const { text } of [...lines].reverse()) {
    if (kept.length >= GROUP_CHAT_OPENING_LINES) break;
    if (kept.length > 0 && chars + text.length > GROUP_CHAT_OPENING_CHARS) break;
    kept.push(text);
    chars += text.length;
  }
  return kept.reverse();
}
