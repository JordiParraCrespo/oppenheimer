import { SlackErrors } from '../domain/slack.errors';
import { slackTokenRefusal } from '../domain/slack-refusal.policy';

/**
 * What a refused call says of a bot's Slack app. What breaks it: an app
 * disconnected for a reaction it never had the scope for, or one that cannot
 * answer still shown as connected.
 */
describe('slackTokenRefusal', () => {
  const refused = SlackErrors.TOKEN_REFUSED.code;

  it.each([
    ['post', refused, 'missing_scope', 'revoked'],
    ['react', refused, 'missing_scope', 'missing_scope'],
    ['read_channel', refused, 'missing_scope', 'missing_scope'],
    ['post', refused, 'token_revoked', 'revoked'],
    ['react', refused, 'token_revoked', 'revoked'],
    ['read_channel', refused, 'token_revoked', 'revoked'],
    ['react', refused, undefined, 'revoked'],
    ['post', SlackErrors.UNAVAILABLE.code, 'missing_scope', null],
  ] as const)('%s refused with %s, %s: %s', (asked, code, upstreamCode, expected) => {
    expect(slackTokenRefusal(asked, { code, extensions: { upstreamCode } })).toBe(expected);
  });
});
