import type { SlackSealerPort } from '../infrastructure/slack-sealer.port';
import { SlackAccountNotFoundError, SlackNotConfiguredError } from './slack-errors.factory';

/**
 * An app's token or signing secret, opened. A server with no key answers
 * `SLACK_003`. One whose key was replaced can never open it again, so the app
 * is not connected (`SLACK_001`) until its owner connects it anew. The account
 * is left as it is: Slack refused nothing, and the old key may come back.
 */
export function openSlackSecret(sealer: SlackSealerPort, sealed: Buffer): string {
  if (!sealer.isConfigured()) throw new SlackNotConfiguredError();
  try {
    return sealer.open(sealed);
  } catch (cause) {
    throw new SlackAccountNotFoundError({
      detail:
        'Its token was kept under a key this server no longer has; connect it again in the bot’s Slack settings',
      cause,
    });
  }
}
