import { Duration, type Time } from '@oppenheimer/backend-core';
import { parsedRecordOf, recordOf, textOf } from '@oppenheimer/shared/json';
import type { ChatgptTokens } from './chatgpt-auth.port';

/** Where an OpenAI access token keeps the ChatGPT account it acts for. */
const AUTH_CLAIM = 'https://api.openai.com/auth';

/** The ChatGPT account an access token names, read from its claims (not verified: ChatGPT does that). */
export function accountIdOfAccessToken(accessToken: string): string | null {
  const payload = accessToken.split('.')[1];
  if (!payload) return null;
  const claims = parsedRecordOf(Buffer.from(payload, 'base64url').toString('utf8'));
  return textOf(recordOf(claims[AUTH_CLAIM]).chatgpt_account_id);
}

/** The tokens of an `/oauth/token` answer, or null when it is missing a part. */
export function chatgptTokensOf(body: Record<string, unknown>, now: Time): ChatgptTokens | null {
  const { access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn } = body;
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') return null;
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn)) return null;
  const accountId = accountIdOfAccessToken(accessToken);
  if (!accountId) return null;
  return {
    accessToken,
    refreshToken,
    expiresAt: now.add(Duration.milliseconds(Math.floor(expiresIn * 1000))).toDate(),
    accountId,
  };
}
