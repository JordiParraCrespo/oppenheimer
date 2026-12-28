import type { HostEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { cloudHostOptions } from '../dialogs/start-session/lib/host-options';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

function host(online: boolean, startsCloud: boolean, claudeAccount: string | null = null) {
  return {
    id: 'h-1',
    name: 'optimus',
    online,
    details: { startsCloud: { 'claude-code': startsCloud }, claudeAccount },
  } as unknown as HostEntity;
}

/** Which hosts a Claude Code cloud session can be started from, and on whose account. */
describe('cloudHostOptions', () => {
  it('disables a host that is online and cannot start one', () => {
    expect(cloudHostOptions([host(true, false)], t)[0]).toMatchObject({
      disabled: true,
      description: 'tasks.start.cannotStartCloud',
    });
  });

  it('keeps an offline host pickable: the session waits for it', () => {
    expect(cloudHostOptions([host(false, false)], t)[0]?.disabled).toBe(false);
  });

  it('names the account, or says it is not known', () => {
    expect(cloudHostOptions([host(true, true, 'ada@example.com')], t)[0]?.description).toBe(
      'ada@example.com',
    );
    expect(cloudHostOptions([host(true, true)], t)[0]?.description).toBe(
      'tasks.start.accountUnknown',
    );
  });
});
