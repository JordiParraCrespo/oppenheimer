import type { BotUrgentChannel } from '@oppenheimer/shared';
import { promptText } from '../tools/bot-prompt-text.policy';

/**
 * The words around a bot's notice (`notify`): what the tool answers the model,
 * and how many one turn may send. A
 * notice replaces the last, so a second in one turn is a correction at most;
 * more would only churn the person's Inbox.
 */

/** The most notices one turn may send. */
export const BOT_NOTICES_PER_TURN = 2;

/** What the model reads once its line is in the person's Inbox. */
export function noticeSent(): string {
  return promptText('core/tools-notice.notice-sent');
}

/** The channels by the name the model reads them as. */
const CHANNEL_NAMES = { telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack' } as const;

/**
 * What the model reads once an urgent line is in the Inbox: where else it
 * went (`channel`), or why it went nowhere else (`off`: the bot's settings
 * send urgent notices nowhere; `unreachable`: it does not answer the owner on
 * that channel now, or it is not connected).
 */
export function urgentNoticeSent(
  outcome:
    | { kind: 'sent'; channel: BotUrgentChannel }
    | { kind: 'off' }
    | { kind: 'unreachable'; channel: BotUrgentChannel },
): string {
  if (outcome.kind === 'sent') {
    return promptText('core/tools-notice.notice-sent-urgent', {
      channel: CHANNEL_NAMES[outcome.channel],
    });
  }
  const why =
    outcome.kind === 'off'
      ? promptText('core/tools-notice.urgent-off')
      : promptText('core/tools-notice.urgent-unreachable', {
          channel: CHANNEL_NAMES[outcome.channel],
        });
  return promptText('core/tools-notice.notice-sent-urgent-nowhere', { why });
}

/** What the model reads when the turn already sent its share. */
export function noticesSpent(): string {
  return promptText('core/tools-notice.notices-spent', {
    noticesPerTurn: String(BOT_NOTICES_PER_TURN),
  });
}

/**
 * When a bot speaks without being asked (2026-11-15, after OpenAI's dots:
 * "reaches out with results or decisions that need you"). One statement,
 * read by \`notify\` and by a routine's run, so the two cannot drift.
 */
export const WORTH_SAYING = promptText('core/wake-worth-saying');
