import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({}));

import { DeviceAccounts, type SecureKeyStore } from '../lib/device-accounts';

/**
 * Several accounts on one phone: each account's session cookie under keys of
 * its own, one active for the whole app, nothing of one ever sent as another.
 *
 * The regressions: one cookie blob for every account (a sign-in as a second
 * account overwrote the first's session, and five accounts pushed one value
 * past the secure store's size); an add that sent the active account's cookie
 * with the new sign-in; an update that moved the existing account's keys and
 * signed it out.
 */

function memoryStore() {
  const values = new Map<string, string>();
  const store: SecureKeyStore = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    deleteItemAsync: async (key) => {
      values.delete(key);
    },
  };
  return { values, store };
}

const jar = (token: string) =>
  JSON.stringify({ 'better-auth.session_token': { value: `${token}.sig`, expires: null } });

function session(id: string, workspace = `org-${id}`) {
  return {
    user: { id, name: `Person ${id}`, email: `${id}@example.com`, image: null },
    session: { activeOrganizationId: workspace },
  };
}

/** Signs a slot in as the plugin does: the cookie, then the session it reads back. */
function signIn(accounts: DeviceAccounts, token: string, userId: string) {
  accounts.storage.setItem('oppenheimer_cookie', jar(token));
  accounts.settle(session(userId));
}

describe('DeviceAccounts', () => {
  it('keeps the account from before several were possible under the keys it already had', () => {
    const { values, store } = memoryStore();
    values.set('oppenheimer_cookie', jar('old'));
    const accounts = new DeviceAccounts(store, 'oppenheimer');

    expect(accounts.storage.getItem('oppenheimer_cookie')).toBe(jar('old'));
    accounts.settle(session('a'));

    expect(accounts.snapshot().current).toMatchObject({ slot: '', userId: 'a' });
  });

  it('adds an account in a slot of its own, starting with no cookie, and leaves the first one whole', () => {
    const { values, store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');

    expect(accounts.beginAdd()).toBe(true);
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBeNull();
    signIn(accounts, 'b1', 'b');

    expect(values.get('oppenheimer_cookie')).toBe(jar('a1'));
    const { accounts: list, current } = accounts.snapshot();
    expect(list.map((account) => account.userId)).toEqual(['a', 'b']);
    expect(current?.userId).toBe('b');
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBe(jar('b1'));
  });

  it('switches every read to the chosen account', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    signIn(accounts, 'b1', 'b');

    accounts.switchTo('');

    expect(accounts.snapshot().current?.userId).toBe('a');
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBe(jar('a1'));
  });

  it('follows an account named by its user, and ignores one not on the phone', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    signIn(accounts, 'b1', 'b');

    accounts.switchToUser('a');
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBe(jar('a1'));
    accounts.switchToUser('someone-else');
    expect(accounts.snapshot().current?.userId).toBe('a');
  });

  it('remembers the accounts and the active one across a restart', () => {
    const { store } = memoryStore();
    const first = new DeviceAccounts(store, 'oppenheimer');
    signIn(first, 'a1', 'a');
    first.beginAdd();
    signIn(first, 'b1', 'b');

    const relaunched = new DeviceAccounts(store, 'oppenheimer');

    expect(relaunched.snapshot().accounts.map((account) => account.userId)).toEqual(['a', 'b']);
    expect(relaunched.storage.getItem('oppenheimer_cookie')).toBe(jar('b1'));
  });

  it('keeps only the main session cookie, never multiSession’s per-account one', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    accounts.storage.setItem(
      'oppenheimer_cookie',
      JSON.stringify({
        'better-auth.session_token': { value: 'a1.sig', expires: null },
        'better-auth.session_token_multi-a1': { value: 'a1.sig', expires: null },
      }),
    );

    expect(Object.keys(JSON.parse(accounts.storage.getItem('oppenheimer_cookie') ?? '{}'))).toEqual(
      ['better-auth.session_token'],
    );
  });

  it('treats the same identity signed in twice as one account, on its newest session', () => {
    const { values, store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    signIn(accounts, 'a2', 'a');

    const { accounts: list, current } = accounts.snapshot();
    expect(list).toHaveLength(1);
    expect(current?.slot).not.toBe('');
    expect(values.has('oppenheimer_cookie')).toBe(false);
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBe(jar('a2'));
  });

  it('marks an account whose session ended without dropping it, and never on a failed read', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');

    accounts.settle(undefined);
    expect(accounts.snapshot().current?.expired).toBe(false);

    accounts.settle(null);
    expect(accounts.snapshot().current).toMatchObject({ userId: 'a', expired: true });
  });

  it('refuses a sixth account', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    for (const id of ['a', 'b', 'c', 'd', 'e']) {
      expect(accounts.beginAdd()).toBe(true);
      signIn(accounts, `${id}1`, id);
    }

    expect(accounts.canAdd()).toBe(false);
    expect(accounts.beginAdd()).toBe(false);
    expect(accounts.snapshot().current?.userId).toBe('e');
  });

  it('forgets a signed-out account and hands the app to the next one still signed in', () => {
    const { values, store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    signIn(accounts, 'b1', 'b');
    const bSlot = accounts.snapshot().active;

    accounts.forget(bSlot);

    expect(accounts.snapshot().current?.userId).toBe('a');
    expect([...values.keys()].some((key) => key.includes(bSlot))).toBe(false);

    accounts.forget('');
    expect(accounts.snapshot()).toMatchObject({ current: null, accounts: [] });
    expect(accounts.storage.getItem('oppenheimer_cookie')).toBeNull();
  });

  it('drops an add that was abandoned when the person goes back to an account', () => {
    const { values, store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    const pending = accounts.snapshot().active;
    accounts.storage.setItem('oppenheimer_cookie', '{"oauth_state":{"value":"x","expires":null}}');

    accounts.switchTo('');

    expect(accounts.snapshot().current?.userId).toBe('a');
    expect([...values.keys()].some((key) => key.includes(pending))).toBe(false);
  });

  it('records a late session answer under the account it was asked as, never the active one', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    accounts.beginAdd();
    signIn(accounts, 'b1', 'b');
    const bSlot = accounts.snapshot().active;
    accounts.beginAdd();
    signIn(accounts, 'c1', 'c');

    accounts.switchTo(bSlot);
    const askedAs = accounts.snapshot().active;
    accounts.switchTo('');
    accounts.settle(session('b'), askedAs);

    expect(accounts.snapshot().accounts.map((account) => account.userId)).toEqual(['a', 'b', 'c']);
    expect(accounts.storageFor(bSlot).getItem('oppenheimer_cookie')).toBe(jar('b1'));
  });

  it('keeps the snapshot the same object until something changes, so React does not loop', () => {
    const { store } = memoryStore();
    const accounts = new DeviceAccounts(store, 'oppenheimer');
    signIn(accounts, 'a1', 'a');
    const listener = vi.fn();
    accounts.subscribe(listener);

    const before = accounts.snapshot();
    expect(accounts.snapshot()).toBe(before);
    accounts.settle(session('a'));
    expect(accounts.snapshot()).toBe(before);

    accounts.beginAdd();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(accounts.snapshot()).not.toBe(before);
  });
});
