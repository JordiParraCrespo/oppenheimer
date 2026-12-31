import type { BotMessageEntity } from '../bot-conversation.entity';
import { type ChatTurnBlock, type SessionMention, sessionsThatWoke } from './chat-turns';
import { sessionsOf } from './tool-action';

/** One line naming sessions. `key` is its place among the turn's lines, the same once streamed words are stored. */
export interface SessionThread {
  key: string;
  sessions: readonly SessionMention[];
}

/** Where a turn names the sessions the bot exchanged something with. */
export interface SessionThreads {
  /** The sessions named over each of the bot's messages, by the message's id. */
  over: ReadonlyMap<string, SessionThread>;
  /** The ones named after the last message: over the words streaming in, or alone when none came; null for none. */
  after: SessionThread | null;
}

/** The sessions the approved calls that opened a turn started, wrote to or answered. */
function sessionsApproved(asked: readonly BotMessageEntity[]): string[] {
  return asked.flatMap(({ event }) =>
    event?.kind === 'approval' && event.sessionId ? [event.sessionId] : [],
  );
}

/**
 * Which sessions stand over which of a turn's words. Each time the bot starts
 * a session, shows one, writes to one, answers one or hears from one, that
 * session is named over the next thing the bot says, so the reader sees which
 * conversation the words are about; an exchange after those words names it
 * again over the next ones. A session the bot reached and said nothing after is named
 * at the end, so the way to it is never lost; one that only woke the bot is
 * not, since a wake with nothing to say leaves no line. `writing` is whether
 * words are streaming in now.
 */
export function sessionThreads(block: ChatTurnBlock, writing: boolean): SessionThreads {
  const over = new Map<string, SessionThread>();
  const woke = block.about ?? sessionsThatWoke(block.asked);
  const pending = new Map(woke.map((mention) => [mention.sessionId, mention]));
  const reached = new Set<string>();
  const lineOf = (sessions: readonly SessionMention[]): SessionThread => ({
    key: `sessions-${over.size}`,
    sessions,
  });
  const reach = (sessionIds: readonly string[]) => {
    for (const sessionId of sessionIds) {
      reached.add(sessionId);
      if (!pending.has(sessionId)) pending.set(sessionId, { sessionId });
    }
  };

  reach(sessionsApproved(block.asked));
  for (const message of block.answer) {
    reach(sessionsOf(message.steps));
    if (message.role !== 'assistant' || message.content.trim() === '' || pending.size === 0) {
      continue;
    }
    over.set(message.id, lineOf([...pending.values()]));
    pending.clear();
  }
  const left = [...pending.values()].filter(({ sessionId }) => writing || reached.has(sessionId));
  return { over, after: left.length > 0 ? lineOf(left) : null };
}
