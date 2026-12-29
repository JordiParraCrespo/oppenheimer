import { SCOPES, type Scope } from '@oppenheimer/shared';
import type { CheckBack } from './bot-check-backs.port';

/** A job's payload read back as the look it was staged from; null for one that does not read as one. */
export function checkBackOf(input: unknown): CheckBack | null {
  const data =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : null);
  const date = (key: string) => {
    const parsed = new Date(text(key) ?? Number.NaN);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const [botId, organizationId, originTurnId, chainId, about] = [
    'botId',
    'organizationId',
    'originTurnId',
    'chainId',
    'about',
  ].map(text);
  const chainStartedAt = date('chainStartedAt');
  const at = date('at');
  const step = data.step;
  if (!botId || !organizationId || !originTurnId || !chainId || !about) return null;
  if (!chainStartedAt || !at || typeof step !== 'number' || !Number.isInteger(step)) return null;
  return {
    botId,
    organizationId,
    originTurnId,
    chainId,
    step,
    chainStartedAt,
    about,
    at,
    credentialScopes: Array.isArray(data.credentialScopes)
      ? data.credentialScopes.filter((scope): scope is Scope =>
          (SCOPES as readonly unknown[]).includes(scope),
        )
      : null,
    timeZone: text('timeZone') ?? 'UTC',
  };
}
