import { Logger } from '@nestjs/common';
import { loggedError } from '@oppenheimer/backend-core';
import type { SlackAccountEntity } from '../domain/slack-account.entity';
import type { SlackSealerPort } from '../infrastructure/slack-sealer.port';
import { SlackAccountNotFoundError, SlackNotConfiguredError } from './slack-errors.factory';

const logger = new Logger('SlackSecret');

/**
 * An app's token or signing secret, opened. A server with no key answers
 * `SLACK_003`. One whose key was replaced cannot open it, so the app is not
 * connected (`SLACK_001`) until its owner connects it anew. The account is left
 * as it is: Slack refused nothing, and the old key may come back.
 */
export function openSlackSecret(
  sealer: SlackSealerPort,
  account: SlackAccountEntity,
  secret: 'sealedBotToken' | 'sealedSigningSecret',
): string {
  if (!sealer.isConfigured()) throw new SlackNotConfiguredError();
  try {
    return sealer.open(account[secret]);
  } catch (cause) {
    logger.warn({
      message: 'A Slack secret could not be opened; the app must be connected again',
      accountId: account.id,
      botId: account.botId,
      reason: loggedError(cause),
    });
    throw new SlackAccountNotFoundError({
      detail:
        'Its token was kept under a key this server no longer has; connect it again in the bot’s Slack settings',
      cause,
    });
  }
}
