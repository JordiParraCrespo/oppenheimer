import type { BotMessageEntity, ChatTurnBlock } from '@oppenheimer/frontend-consumer';

/** A message of yours as the chat's margin shows it. */
export interface SentMessage {
  id: string;
  text: string;
  /** What the bot answered it with, as markdown; empty while it has said nothing. */
  reply: string;
  working: boolean;
}

/** The last thing the bot said among `messages`: its answer, after what it said on the way. */
function lastSaid(messages: readonly BotMessageEntity[]): string {
  const said = messages.filter(({ role, content }) => role === 'assistant' && content.trim());
  return said.at(-1)?.content ?? '';
}

/**
 * The answer to the message before `after`: up to the next one you steered
 * in, or past it when the bot had said nothing by then.
 */
function replyIn(after: readonly BotMessageEntity[]): string {
  const next = after.findIndex(({ role }) => role === 'user');
  return lastSaid(next < 0 ? after : after.slice(0, next)) || lastSaid(after);
}

/** A message that is only images goes by the first one's name. */
function textOf({ content, attachments }: BotMessageEntity): string {
  return content.trim() || (attachments[0]?.name ?? '');
}

/**
 * Every message of yours in the blocks the chat draws, oldest first, the ones
 * you steered into a turn among them; an event that opened a turn is not one.
 */
export function sentMessages(blocks: readonly ChatTurnBlock[]): SentMessage[] {
  return blocks.flatMap(({ asked, answer, turn }) => {
    const working = turn?.isActive ?? false;
    const sent = (message: BotMessageEntity, after: readonly BotMessageEntity[]): SentMessage[] =>
      message.role === 'user'
        ? [{ id: message.id, text: textOf(message), reply: replyIn(after), working }]
        : [];
    return [
      ...asked.flatMap((message) => sent(message, answer)),
      ...answer.flatMap((message, at) => sent(message, answer.slice(at + 1))),
    ];
  });
}
