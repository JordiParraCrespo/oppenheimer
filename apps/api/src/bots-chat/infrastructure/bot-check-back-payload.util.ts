import { type BotId, knownScopes } from '@oppenheimer/shared';
import { recordOf } from '@oppenheimer/shared/json';
import { isOrganizationId } from '../../auth/domain/stored-id.policy';
import type { CheckBack } from './bot-check-backs.port';

/** A job's payload read back as the look it was staged from; null for one that does not read as one. */
export function checkBackOf(input: unknown): CheckBack | null {
  const data = recordOf(input);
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
  if (!isOrganizationId(organizationId) || organizationId === '') return null;
  if (!isBotId(botId) || !originTurnId || !chainId || !about) return null;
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
      ? knownScopes(data.credentialScopes)
      : null,
    timeZone: text('timeZone') ?? 'UTC',
  };
}

// The API staged the payload from the ids of the turn that set the look.
const isBotId = (value: string | null | undefined): value is BotId => Boolean(value);
