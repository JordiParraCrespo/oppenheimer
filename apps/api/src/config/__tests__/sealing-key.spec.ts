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
import { slackConfig } from '../slack.config';

afterEach(() => {
  vi.unstubAllEnvs();
});

const key = () => randomBytes(32).toString('base64');

function derivedKeys() {
  return [
    botsConfig().providerKey,
    calendarConfig().tokenKey,
    mailConfig().tokenKey,
    cloudAgentsConfig().sealKey,
    slackConfig().tokenKey,
    githubAppConfig().userTokenKey,
  ];
}

describe('SECRETS_MASTER_KEY', () => {
  it('gives every area a valid key of its own', () => {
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
    vi.stubEnv('SECRETS_MASTER_KEY', '');
    expect(derivedKeys().every((value) => value === undefined)).toBe(true);
    vi.stubEnv('SECRETS_MASTER_KEY', randomBytes(16).toString('base64'));
    expect(calendarTokenKeyOf(calendarConfig().tokenKey)).toBeNull();
  });
});
