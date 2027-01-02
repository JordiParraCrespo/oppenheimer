import type { UserId } from '@oppenheimer/shared';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/**
 * The time zone a turn's times are in. The console and `opp` send it with each
 * message; WhatsApp, Telegram, Slack and MCP have none to send, so theirs is
 * the zone of the last message its owner sent with one, to any of their bots.
 * Null when they never have. Read as of when the turn was asked for, so what a
 * card said ("daily at 09:00, Europe/Madrid") is what its approval runs with.
 *
 * A contact's turn is told no zone of the owner's: where they are is not the
 * contact's to know.
 */
export async function turnTimeZone(
  turns: Pick<BotTurnRepositoryPort, 'findLastTimeZone'>,
  turn: BotTurnEntity,
  ownerUserId: UserId | null,
): Promise<string | null> {
  if (turn.timeZone !== null || turn.contact !== null) return turn.timeZone;
  if (ownerUserId === null) return null;
  const zone = await turns.findLastTimeZone(turn.organizationId, ownerUserId, turn.createdAt);
  return zone.isSome() ? zone.unwrap() : null;
}
