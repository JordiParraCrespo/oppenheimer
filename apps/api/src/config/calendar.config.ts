import { registerAs } from '@nestjs/config';
import { absoluteUrlSchema } from '@oppenheimer/shared';
import { z } from 'zod';
import { parseEnv } from './env';

/**
 * Plan's calendar and its read-only Google Calendar layer.
 *
 * `tokenKey` is optional capability config: with it and the Google sign-in client
 * (`GOOGLE_CLIENT_ID`/`_SECRET`, the same client), the `google_calendar` capability
 * is on; without either, the Google layer's routes answer `CALENDAR_004` and the
 * rest of Plan is unaffected. It is the AES-256-GCM key a connection's refresh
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
  googleApiBaseUrl: absoluteUrlSchema.default('https://www.googleapis.com'),
});

export const calendarConfig = registerAs('calendar', () =>
  parseEnv(
    'calendar',
    schema,
    {
      tokenKey: 'CALENDAR_TOKEN_KEY',
      googleAuthUrl: 'CALENDAR_GOOGLE_AUTH_URL',
      googleOauthBaseUrl: 'CALENDAR_GOOGLE_OAUTH_URL',
      googleApiBaseUrl: 'CALENDAR_GOOGLE_API_URL',
    },
    { tokenKey: 'calendar' },
  ),
);
