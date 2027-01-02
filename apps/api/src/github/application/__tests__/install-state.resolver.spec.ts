import { Duration, Time } from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryCacheFake } from '../../../__tests__/cache-fake.spec-support';
import { testId } from '../../../__tests__/ids.spec-support';
import {
  INSTALL_STATE_TTL_SECONDS,
  InstallStateResolver,
} from '../installations/install-state.resolver';

/**
 * The state is the only thing tying a GitHub install redirect to the console
 * user whose browser posts it, so the properties that matter are the ones a
 * replayed or forwarded callback would lean on: single use, bound to one person
 * in one workspace, and the same refusal whichever of those failed.
 */

describe('InstallStateResolver', () => {
  let cache: ReturnType<typeof memoryCacheFake>;
  let resolver: InstallStateResolver;

  beforeEach(() => {
    cache = memoryCacheFake();
    resolver = new InstallStateResolver(cache);
  });

  it('mints a base64url state bound to the person and the workspace, for 900 seconds', async () => {
    const before = Time.now();
    const { state, expiresAt } = await resolver.mint(testId('ana'), testId('org-acme'));

    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const key = `github:install-state:${state}`;
    expect(await cache.get(key)).toEqual({ userId: 'ana', organizationId: 'org-acme' });
    expect(cache.setIfAbsent.mock.calls).toEqual([
      [key, expect.anything(), INSTALL_STATE_TTL_SECONDS],
    ]);
    expect(INSTALL_STATE_TTL_SECONDS).toBe(900);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(
      before.add(Duration.minutes(15)).toEpochMilliseconds(),
    );
  });

  it('mints a different state every time', async () => {
    const first = await resolver.mint(testId('ana'), testId('org-acme'));
    const second = await resolver.mint(testId('ana'), testId('org-acme'));

    expect(first.state).not.toBe(second.state);
  });

  it('redeems once, and refuses the second time', async () => {
    const { state } = await resolver.mint(testId('ana'), testId('org-acme'));

    await expect(
      resolver.redeem(state, testId('ana'), testId('org-acme')),
    ).resolves.toBeUndefined();
    expect(await cache.get(`github:install-state:${state}`)).toBeUndefined();
    await expect(resolver.redeem(state, testId('ana'), testId('org-acme'))).rejects.toMatchObject({
      code: 'GITHUB_011',
    });
  });

  it('refuses a state it never minted', async () => {
    await expect(
      resolver.redeem('never-minted-state', testId('ana'), testId('org-acme')),
    ).rejects.toMatchObject({
      code: 'GITHUB_011',
    });
  });

  it('refuses another person, and spends the state doing so', async () => {
    const { state } = await resolver.mint(testId('ana'), testId('org-acme'));

    await expect(
      resolver.redeem(state, testId('mallory'), testId('org-acme')),
    ).rejects.toMatchObject({
      code: 'GITHUB_011',
    });
    // Consumed on a mismatch too: the rightful owner cannot now be raced, and a
    // wrong guess cannot be retried against the same key.
    await expect(resolver.redeem(state, testId('ana'), testId('org-acme'))).rejects.toMatchObject({
      code: 'GITHUB_011',
    });
  });

  it('refuses another workspace, even for the same person', async () => {
    const { state } = await resolver.mint(testId('ana'), testId('org-acme'));

    await expect(resolver.redeem(state, testId('ana'), testId('org-other'))).rejects.toMatchObject({
      code: 'GITHUB_011',
    });
    expect(await cache.get(`github:install-state:${state}`)).toBeUndefined();
  });

  it('says nothing about which check failed', async () => {
    const { state } = await resolver.mint(testId('ana'), testId('org-acme'));
    const errors = await Promise.all([
      resolver
        .redeem('never-minted-state', testId('ana'), testId('org-acme'))
        .catch((e: unknown) => e),
      resolver.redeem(state, testId('mallory'), testId('org-acme')).catch((e: unknown) => e),
    ]);

    const [unknown, mismatch] = errors as { code: string; detail?: string }[];
    expect(unknown.code).toBe(mismatch.code);
    expect(unknown.detail).toBe(mismatch.detail);
  });
});
