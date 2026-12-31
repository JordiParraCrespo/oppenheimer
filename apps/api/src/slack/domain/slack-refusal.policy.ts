import { SlackErrors } from './slack.errors';

/**
 * What Slack refusing a call as the app (`SLACK_004`) says of its token:
 * - `revoked`: it will not work again, so the app reads `revoked` until it is connected anew;
 * - `missing_scope`: it works, but the app was made before the manifest asked
 *   for what this call needs. It goes on without that one thing.
 */
export type SlackTokenRefusal = 'revoked' | 'missing_scope';

/** What a failed call says of the app's token; null when the failure is not about the token. */
export function slackTokenRefusal(failure: {
  code: string;
  extensions: Readonly<Record<string, unknown>>;
}): SlackTokenRefusal | null {
  if (failure.code !== SlackErrors.TOKEN_REFUSED.code) return null;
  return failure.extensions.upstreamCode === 'missing_scope' ? 'missing_scope' : 'revoked';
}
