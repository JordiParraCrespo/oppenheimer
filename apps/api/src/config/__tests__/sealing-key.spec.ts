/**
 * One `SECRETS_MASTER_KEY` stands in for the six sealing keys. What breaks if
 * this regresses: a deployment that already set an area's own key loses every
 * secret sealed under it (the own key must win), two areas share a key (one
 * leaked key opens both), or a restart derives a different key and forgets
 * every stored token (the derivation must be stable).
 */
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { botsConfig, botsProviderKeyOf } from '../bots.config';
import { calendarConfig, calendarTokenKeyOf } from '../calendar.config';
import { cloudAgentsConfig } from '../cloud-agents.config';
import { githubAppConfig } from '../github.config';
import { mailConfig } from '../mail.config';
import { SEALING_PURPOSES, type SealingPurpose } from '../sealing-key';
import { slackConfig } from '../slack.config';

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * Every area that seals, read through its own config: the key its config
 * ends up with, and the variable that is its own key. One row per purpose,
 * so an area added to `SEALING_PURPOSES` fails here until it has one.
 */
const AREAS: Record<SealingPurpose, { read: () => string | undefined; env: string }> = {
  bots: { read: () => botsConfig().providerKey, env: 'BOTS_PROVIDER_KEY' },
  calendar: { read: () => calendarConfig().tokenKey, env: 'CALENDAR_TOKEN_KEY' },
  mail: { read: () => mailConfig().tokenKey, env: 'MAIL_TOKEN_KEY' },
  cloudAgents: { read: () => cloudAgentsConfig().sealKey, env: 'CLOUD_AGENTS_KEY' },
  slack: { read: () => slackConfig().tokenKey, env: 'SLACK_TOKEN_KEY' },
  githubUserTokens: { read: () => githubAppConfig().userTokenKey, env: 'GITHUB_USER_TOKEN_KEY' },
};
const areas = Object.values(AREAS);

const key = () => randomBytes(32).toString('base64');

function derivedKeys() {
  return areas.map((area) => area.read());
}

describe('SECRETS_MASTER_KEY', () => {
  it('covers every area that seals', () => {
    expect(Object.keys(AREAS).sort()).toEqual(Object.keys(SEALING_PURPOSES).sort());
  });

  it('gives every area a valid key of its own', () => {
    for (const { env } of areas) vi.stubEnv(env, '');
    vi.stubEnv('SECRETS_MASTER_KEY', key());
    const keys = derivedKeys();
    for (const value of keys) expect(botsProviderKeyOf(value)).not.toBeNull();
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('derives the same keys on every boot', () => {
    vi.stubEnv('SECRETS_MASTER_KEY', key());
    expect(derivedKeys()).toEqual(derivedKeys());
  });

  it("never replaces an area's own key", () => {
    const own = key();
    vi.stubEnv('SECRETS_MASTER_KEY', key());
    vi.stubEnv('CALENDAR_TOKEN_KEY', own);
    expect(calendarConfig().tokenKey).toBe(own);
  });

  it('leaves every area off without one, or with one that is not 32 bytes', () => {
    for (const { env } of areas) vi.stubEnv(env, '');
    vi.stubEnv('SECRETS_MASTER_KEY', '');
    expect(derivedKeys().every((value) => value === undefined)).toBe(true);
    vi.stubEnv('SECRETS_MASTER_KEY', randomBytes(16).toString('base64'));
    expect(calendarTokenKeyOf(calendarConfig().tokenKey)).toBeNull();
  });
});
