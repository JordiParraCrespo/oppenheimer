import type { TelegramSendOutcome } from './telegram-device.port';
import {
  TelegramHostOfflineError,
  TelegramHostUnsupportedError,
  TelegramNotConnectedError,
  TelegramSendFailedError,
} from './telegram-errors.factory';

/**
 * The host's answer to a send a bot is waiting on: what went, or the problem it is
 * told, in the module's own codes. The runner's `TG_003` is the bot not connected.
 */
export function telegramSentOrThrow(outcome: TelegramSendOutcome): { id: string; sentAt: Date } {
  switch (outcome.kind) {
    case 'sent':
      return outcome;
    case 'host_offline':
      throw new TelegramHostOfflineError();
    case 'not_supported':
      throw new TelegramHostUnsupportedError();
    case 'timed_out':
      throw new TelegramSendFailedError({
        detail: 'The host did not answer in time; the message may still have gone.',
        reported: false,
      });
    case 'failed':
      if (outcome.code === 'TG_003') throw new TelegramNotConnectedError();
      throw new TelegramSendFailedError({
        detail: outcome.detail ?? outcome.code,
        extensions: { upstreamCode: outcome.code },
      });
  }
}
