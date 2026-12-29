import type { ErrorReportContext, ErrorReportLevel } from '@oppenheimer/backend-error-reporting';
import { BotTurnEntity } from '../../domain/turns/bot-turn.entity';

/**
 * What a failed turn is reported with: who and which model, never what was
 * said. Grouped by provider and failure, so one provider's bad hour is one
 * issue rather than one per turn.
 */
export function turnErrorReportOf(
  turn: BotTurnEntity,
  level: ErrorReportLevel,
): ErrorReportContext {
  return {
    level,
    tags: {
      'bot.id': turn.botId,
      'bot.turn_id': turn.id,
      'bot.provider': turn.provider,
      'bot.model': turn.model,
      'bot.origin': turn.origin,
      'bot.failure': turn.failure,
    },
    fingerprint: ['bot-turn-failed', turn.provider, turn.failure ?? 'thrown', String(level)],
    userId: turn.requestedByUserId,
    workspaceId: turn.organizationId,
  };
}
