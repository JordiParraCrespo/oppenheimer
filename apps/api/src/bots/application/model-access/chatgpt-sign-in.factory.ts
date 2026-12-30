import type { ChatgptLoginFlow } from '../../domain/model-access/chatgpt-login.policy';
import type { ChatgptTokens } from '../../infrastructure/chatgpt-auth.port';

/** The fields of a JSON object, or none. */
function recordOf(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function stringsOf<K extends string>(
  record: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> | null {
  const out = {} as Record<K, string>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value !== 'string' || value.length === 0) return null;
    out[key] = value;
  }
  return out;
}

/**
 * What a ChatGPT credential seals in place of a key: the sign-in's tokens as
 * one JSON text, the expiry in epoch milliseconds.
 */
export function chatgptSecretOf(tokens: ChatgptTokens): string {
  return JSON.stringify({
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt.getTime(),
    accountId: tokens.accountId,
  });
}

/** The tokens a ChatGPT credential's opened secret holds; null for one that is not that shape. */
export function chatgptTokensOf(secret: string): ChatgptTokens | null {
  const record = recordOf(secret);
  const strings = stringsOf(record, ['accessToken', 'refreshToken', 'accountId'] as const);
  if (!strings || typeof record.expiresAt !== 'number') return null;
  return { ...strings, expiresAt: new Date(record.expiresAt) };
}

/** A sign-in in progress as the text that is sealed into its `flowId`. */
export function loginFlowText(flow: ChatgptLoginFlow): string {
  return JSON.stringify({
    deviceAuthId: flow.deviceAuthId,
    userCode: flow.userCode,
    organizationId: flow.organizationId,
    expiresAt: flow.expiresAt.getTime(),
    intervalSeconds: flow.intervalSeconds,
  });
}

/** The sign-in an opened `flowId` holds; null for text that is not one. */
export function loginFlowOf(text: string): ChatgptLoginFlow | null {
  const record = recordOf(text);
  const strings = stringsOf(record, ['deviceAuthId', 'userCode', 'organizationId'] as const);
  const { expiresAt, intervalSeconds } = record;
  if (!strings || typeof expiresAt !== 'number') return null;
  if (typeof intervalSeconds !== 'number' || !(intervalSeconds > 0)) return null;
  return { ...strings, expiresAt: new Date(expiresAt), intervalSeconds };
}
