import { SlackErrors } from './slack.errors';

/** What a call asked of Slack: to post an answer, to put on or take off a reaction, to read a channel. */
export type SlackAsk = 'post' | 'react' | 'read_channel';

/**
 * What Slack refusing a call as the app (`SLACK_004`) says of the app:
 * - `revoked`: it cannot answer any more, so it reads `revoked` until it is connected anew;
 * - `missing_scope`: it was made before the manifest asked for what this call
 *   needs, and goes on without that one thing.
 */
export type SlackTokenRefusal = 'revoked' | 'missing_scope';

/**
 * What a failed call says of the app; null when the failure is not about its
 * token. A missing scope is a thing to go without for a reaction and a
 * channel read. For a post it is `revoked`: every answer would be lost while
 * the bot's settings said connected.
 */
export function slackTokenRefusal(
  asked: SlackAsk,
  failure: { code: string; extensions: Readonly<Record<string, unknown>> },
): SlackTokenRefusal | null {
  if (failure.code !== SlackErrors.TOKEN_REFUSED.code) return null;
  if (failure.extensions.upstreamCode !== 'missing_scope') return 'revoked';
  return asked === 'post' ? 'revoked' : 'missing_scope';
}
