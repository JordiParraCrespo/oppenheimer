import { hkdfSync } from 'node:crypto';

/**
 * Every secret the API keeps at rest is sealed under a key of its area's own,
 * so replacing one forgets only that area's secrets. The info string is what
 * a derived key is derived for: renaming one changes the key and forgets every
 * secret sealed under it, so they never change.
 */
export const SEALING_PURPOSES = {
  bots: 'oppenheimer/bots-provider-key',
  calendar: 'oppenheimer/calendar-token-key',
  mail: 'oppenheimer/mail-token-key',
  cloudAgents: 'oppenheimer/cloud-agents-key',
  slack: 'oppenheimer/slack-token-key',
  githubUserTokens: 'oppenheimer/github-user-token-key',
} as const;

export type SealingPurpose = keyof typeof SEALING_PURPOSES;

/**
 * An area's sealing key as its config holds it (base64), for `parseEnv`'s
 * `sealed` fields: the area's own
 * variable when it is set, so a deployment that set one keeps every secret
 * already sealed under it; otherwise a key derived from `SECRETS_MASTER_KEY`
 * with HKDF-SHA256, one per area; otherwise none, and the area is off.
 *
 * A master key that is not 32 bytes of base64 counts as unset, the way an
 * area's own key does.
 */
export function sealingKey(own: string | undefined, purpose: SealingPurpose): string | undefined {
  if (own) return own;
  const master = sealingKeyBytes(process.env.SECRETS_MASTER_KEY);
  if (!master) return undefined;
  const derived = hkdfSync('sha256', master, Buffer.alloc(0), SEALING_PURPOSES[purpose], 32);
  return Buffer.from(derived).toString('base64');
}

/** The bytes of a sealing key as a variable or a config holds it: 32, in base64; null for anything else. */
export function sealingKeyBytes(value: string | undefined): Buffer | null {
  if (!value) return null;
  const key = Buffer.from(value, 'base64');
  return key.length === 32 ? key : null;
}
