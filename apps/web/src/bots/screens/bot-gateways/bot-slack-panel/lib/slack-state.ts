import type { SlackAccountEntity } from '@oppenheimer/frontend-consumer';

/** How the app stands, as its dot's state and the word beside it (`bots.settings.slack.status.*`). */
export function slackState(account: Pick<SlackAccountEntity, 'needsToken' | 'ownerLinked'>) {
  if (account.needsToken) return { state: 'failed', word: 'revoked' } as const;
  if (account.ownerLinked) return { state: 'running', word: 'answering' } as const;
  return { state: 'queued', word: 'notLinked' } as const;
}
