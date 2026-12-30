import type { DeviceAccount } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import type { OrganizationEntity } from '../organization.entity';
import { tabWorkspace } from '../tab-workspace';

const org = (id: string, slug: string) => ({ id, slug }) as OrganizationEntity;
const account = (slug: string | null) =>
  ({ workspace: slug ? { name: slug, slug } : null }) as DeviceAccount;

describe('tabWorkspace', () => {
  it('is the tab’s account’s workspace, by the slug the device list names', () => {
    expect(tabWorkspace([org('1', 'acme'), org('2', 'home')], account('home'))?.id).toBe('2');
  });

  it('is the one workspace listed, before the device list is known', () => {
    expect(tabWorkspace([org('1', 'acme')], undefined)?.id).toBe('1');
  });

  // Regression: `organizations[0]`, which followed whichever workspace came first.
  it('follows none rather than guessing among several that do not match', () => {
    expect(tabWorkspace([org('1', 'acme'), org('2', 'home')], account('gone'))).toBeUndefined();
  });

  it('is none for an account with no workspace yet', () => {
    expect(tabWorkspace([], account(null))).toBeUndefined();
  });
});
