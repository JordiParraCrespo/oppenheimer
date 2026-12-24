import { WHATSAPP_ACCOUNTS_MAX } from '@oppenheimer/shared/schemas/whatsapp';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { linkRefusal } from '../screens/whatsapp-settings/lib/link-refusal';

const t = ((key: string, words?: object) =>
  words ? `${key} ${Object.values(words).join(' ')}` : key) as unknown as TFunction;

/** The button that adds one more is off with a reason, the limit's before the missing host's. */
describe('linkRefusal', () => {
  it('says the limit, then that no host is paired, else nothing', () => {
    expect(linkRefusal({ accounts: WHATSAPP_ACCOUNTS_MAX, hosts: 0 }, t)).toBe(
      `settings.whatsapp.atLimit ${WHATSAPP_ACCOUNTS_MAX}`,
    );
    expect(linkRefusal({ accounts: 0, hosts: 0 }, t)).toBe('settings.whatsapp.noHosts');
    expect(linkRefusal({ accounts: 0, hosts: 1 }, t)).toBeUndefined();
  });
});
