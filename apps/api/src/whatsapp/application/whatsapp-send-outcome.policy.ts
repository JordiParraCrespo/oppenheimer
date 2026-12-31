import type { WhatsappSendOutcome } from './whatsapp-device.port';
import {
  WhatsappHostOfflineError,
  WhatsappHostUnsupportedError,
  WhatsappNotConnectedError,
  WhatsappSendFailedError,
  WhatsappSendLimitReachedError,
} from './whatsapp-errors.factory';

/**
 * The host's answer to a send someone is waiting on (a bot's tool, a person
 * in Settings): what went, or the problem they are told, in the module's
 * own codes. The runner's `WA_002` is the device not connected and `WA_004`
 * its own budget spent; `WA_006` and `WA_008` are a voice note's audio it
 * would not send.
 */
export function whatsappSentOrThrow(outcome: WhatsappSendOutcome): { id: string; sentAt: Date } {
  switch (outcome.kind) {
    case 'sent':
      return outcome;
    case 'host_offline':
      throw new WhatsappHostOfflineError();
    case 'not_supported':
      throw new WhatsappHostUnsupportedError();
    case 'timed_out':
      throw new WhatsappSendFailedError({
        detail: 'The host did not answer in time; the message may still have gone.',
        reported: false,
      });
    case 'failed':
      if (outcome.code === 'WA_002') throw new WhatsappNotConnectedError();
      if (outcome.code === 'WA_004') {
        throw new WhatsappSendLimitReachedError({
          detail: 'The host’s own send budget is spent.',
        });
      }
      if (outcome.code === 'WA_006' || outcome.code === 'WA_008') {
        throw new WhatsappSendFailedError({
          detail: `The host would not send that audio as a voice note: ${outcome.detail ?? outcome.code}`,
          extensions: { upstreamCode: outcome.code },
        });
      }
      throw new WhatsappSendFailedError({
        detail: outcome.detail ?? outcome.code,
        extensions: { upstreamCode: outcome.code },
      });
  }
}
