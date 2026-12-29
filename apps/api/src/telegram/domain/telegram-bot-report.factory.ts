import type { TelegramStateMessage } from '@oppenheimer/shared/protocol';
import { type TelegramBotReport } from './telegram-account.entity';

/** The host's `telegram.state`, as the aggregate takes it. */
export function botReportOf(message: TelegramStateMessage): TelegramBotReport {
  return {
    state: message.state,
    ...(message.botId ? { botId: message.botId } : {}),
    ...(message.username ? { username: message.username } : {}),
    ...(message.name ? { name: message.name } : {}),
    ...(message.reason ? { reason: message.reason } : {}),
  };
}
