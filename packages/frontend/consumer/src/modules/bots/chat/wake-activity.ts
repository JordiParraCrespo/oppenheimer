import type { BotMessageEvent } from '@oppenheimer/shared/schemas/bot';
import type { BotConversationEntity, BotMessageEntity } from '../bot-conversation.entity';
import { isWakeEvent } from './bot-events';

/**
 * What came of a thing that reached the bot under the hood, as the activity
 * panel says it:
 *
 * - `waiting`: its turn is queued behind other work;
 * - `working`: its turn runs now;
 * - `told`: its turn ended with words for the reader;
 * - `quiet`: its turn ended with nothing to say;
 * - `failed`: its turn failed;
 * - `stopped`: its turn was stopped;
 * - `noted`: it opened no turn (a dream, a loop's or goal's end): the line is all there is.
 */
export type WakeOutcome = 'waiting' | 'working' | 'told' | 'quiet' | 'failed' | 'stopped' | 'noted';

export interface WakeActivity {
  /** The message that carried the event: its id, its time. */
  message: BotMessageEntity;
  event: BotMessageEvent;
  outcome: WakeOutcome;
}

/** Whether an event is one the panel lists: a wake, or a routine's run. */
function listsEvent(event: BotMessageEvent): boolean {
  if (event.kind === 'routine') return event.activity === 'ran';
  return isWakeEvent(event);
}

/** What came of a wake, from its turn and whether the turn kept any of the bot's words. */
function outcomeOf(conversation: BotConversationEntity, message: BotMessageEntity): WakeOutcome {
  const turn = conversation.turns.find((candidate) => candidate.id === message.turnId);
  if (!turn) return message.turnId === null ? 'noted' : 'told';
  if (turn.status === 'queued') return 'waiting';
  if (turn.status === 'running') return 'working';
  if (turn.status === 'failed') return 'failed';
  if (turn.status === 'cancelled') return 'stopped';
  const spoke = conversation.messages.some(
    (candidate) =>
      candidate.turnId === turn.id &&
      candidate.role === 'assistant' &&
      candidate.content.trim() !== '',
  );
  return spoke ? 'told' : 'quiet';
}

/**
 * Everything that reached the bot under the hood in the conversation the
 * chat holds, newest first, each with what came of it. Only what the chat
 * has read is here: older pages come as the reader scrolls up.
 */
export function wakeActivityOf(conversation: BotConversationEntity): WakeActivity[] {
  const items: WakeActivity[] = [];
  for (const message of conversation.messages) {
    if (!message.event || !listsEvent(message.event)) continue;
    items.push({ message, event: message.event, outcome: outcomeOf(conversation, message) });
  }
  return items.reverse();
}

/** How many wakes wait behind other work, and whether one runs now. */
export function wakesNow(items: readonly WakeActivity[]): { waiting: number; working: boolean } {
  return {
    waiting: items.filter((item) => item.outcome === 'waiting').length,
    working: items.some((item) => item.outcome === 'working'),
  };
}
