import type { BotId } from '@oppenheimer/shared';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
/**
 * Which sessions a bot may end for good: the ones it started itself. One the
 * person, an automation or a review started is theirs, and one another bot
 * started is that bot's, which may still come back to it; the bot says so
 * instead. The refusal is the model's to read, said before any card is
 * raised.
 */
export function botSessionRefusal(
  session: { id: string; origin: string; botId: BotId | null },
  botId: BotId,
): string | null {
  if (session.origin === 'bot') {
    if (session.botId === botId) return null;
    return promptText('sessions/tools.close-another-bots-session', { id: session.id });
  }
  const article = /^[aeiou]/.test(session.origin) ? 'an' : 'a';
  return promptText('sessions/tools.close-not-a-bots-session', {
    id: session.id,
    article,
    origin: session.origin,
  });
}
