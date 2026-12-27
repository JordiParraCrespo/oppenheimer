import { registerAs } from '@nestjs/config';
import { absoluteUrlSchema } from '@oppenheimer/shared';
import { z } from 'zod';
import { parseEnv } from './env';

/**
 * Mail: a person's own Gmail accounts, worked by their bots.
 *
 * `tokenKey` is optional capability config: with it and the Google sign-in
 * client (`GOOGLE_CLIENT_ID`/`_SECRET`, the same client), the `gmail`
 * capability is on; without either, the Gmail routes answer `MAIL_004` and no
 * bot is offered a mail tool. It is the AES-256-GCM key a connection's refresh
 * token is sealed under, 32 bytes as base64, and never leaves the API.
 */
const schema = z.object({
  tokenKey: z.string().optional(),
  /**
   * Google's endpoints, defaulted rather than optional: a deployment talks to
   * Google, and these are the seam an end-to-end run points at a stub.
   */
  googleAuthUrl: absoluteUrlSchema.default('https://accounts.google.com/o/oauth2/v2/auth'),
  googleOauthBaseUrl: absoluteUrlSchema.default('https://oauth2.googleapis.com'),
  gmailApiBaseUrl: absoluteUrlSchema.default('https://gmail.googleapis.com'),
});

export const mailConfig = registerAs('mail', () =>
  parseEnv(
    'mail',
    schema,
    {
      tokenKey: 'MAIL_TOKEN_KEY',
      googleAuthUrl: 'MAIL_GOOGLE_AUTH_URL',
      googleOauthBaseUrl: 'MAIL_GOOGLE_OAUTH_URL',
      gmailApiBaseUrl: 'MAIL_GMAIL_API_URL',
    },
    { tokenKey: 'mail' },
  ),
);

/** A key `MAIL_TOKEN_KEY` can hold: 32 bytes, base64. */
export function mailTokenKeyOf(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  return key.length === 32 ? key : null;
}
