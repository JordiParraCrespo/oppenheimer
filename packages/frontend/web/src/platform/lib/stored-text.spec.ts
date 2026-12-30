import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { storedTexts } from './stored-text';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * A half-written text outlives its screen and a reload, and storage that
 * refuses to answer costs the reload, never the text in the tab.
 */

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('storedTexts', () => {
  it('reads back, after a reload, what was written', () => {
    storedTexts('oppenheimer.test.').write('a', 'half a thought');

    // A fresh store is what a reloaded page starts with.
    expect(storedTexts('oppenheimer.test.').read('a')).toBe('half a thought');
  });

  // Regression: the texts held in memory were keyed by id alone, so a tab that
  // switched account showed the previous account's half-written message.
  it('never shows one account’s text to another after a switch', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'for account 1');

    activeAccountStore.setState({ accountId: 'account-2' });
    const asSecond = texts.read('a');
    activeAccountStore.setState({ accountId: 'account-1' });

    expect(asSecond).toBe('');
    expect(texts.read('a')).toBe('for account 1');
  });

  it('forgets an empty text, in storage too', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'x');
    texts.write('a', '');

    expect(accountStorage.getItem('oppenheimer.test.a')).toBeNull();
  });

  it('tells subscribers which text changed, and only when it did', () => {
    const texts = storedTexts('oppenheimer.test.');
    const listener = vi.fn();
    texts.subscribe(listener);

    texts.write('a', 'x');
    texts.write('a', 'x');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('a');
  });

  // What breaks this: a message sent in one tab still waiting, ready to be sent
  // again, in another that has the same chat open.
  it('takes over what another tab wrote or forgot', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'being written');
    const listener = vi.fn();
    texts.subscribe(listener);

    const key = accountStorage.keyOf('oppenheimer.test.a') ?? '';
    window.localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key }));

    expect(texts.read('a')).toBe('');
    expect(listener).toHaveBeenCalledWith('a');
  });

  it('forgets a text that went, and not what was written since', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'first');
    const gone = texts.sending('a', 'first');
    texts.write('a', 'second');
    gone();
    expect(texts.read('a')).toBe('second');
    texts.sending('a', 'second')();
    expect(texts.read('a')).toBe('');
  });

  // What breaks this: a send that ends after a switch of account clearing the
  // new account's text and leaving the sent one to be sent twice.
  it('forgets a text that went for the account that sent it', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'same words');
    const gone = texts.sending('a', 'same words');

    activeAccountStore.setState({ accountId: 'account-2' });
    texts.write('a', 'same words');
    gone();
    const asSecond = texts.read('a');
    activeAccountStore.setState({ accountId: 'account-1' });

    expect(asSecond).toBe('same words');
    expect(texts.read('a')).toBe('');
    // The browser's copy too, which is what a reload reads.
    const reloaded = storedTexts('oppenheimer.test.');
    expect(reloaded.read('a')).toBe('');
    activeAccountStore.setState({ accountId: 'account-2' });
    expect(reloaded.read('a')).toBe('same words');
    activeAccountStore.setState({ accountId: 'account-1' });
  });

  // What breaks this: a task written in one tab of New session replacing, key
  // by key, another task being written in a second one.
  it('leaves this tab its own text where tabs are not to follow each other', () => {
    const texts = storedTexts('oppenheimer.test.', { follow: false });
    texts.write('a', 'this task');
    const key = accountStorage.keyOf('oppenheimer.test.a') ?? '';
    window.localStorage.setItem(key, 'another task');
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(texts.read('a')).toBe('this task');
    // Its own went; the other tab's is still there for a reload.
    texts.sending('a', 'this task')();
    expect(texts.read('a')).toBe('');
    expect(storedTexts('oppenheimer.test.').read('a')).toBe('another task');
  });

  // What breaks this: words dictated as the tab changed account written into
  // the next account's message.
  it('sets a text for the account its field was drawn for', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'Then');
    const set = texts.setter('a');
    activeAccountStore.setState({ accountId: 'account-2' });
    set((current) => `${current} rename it`);
    const asSecond = texts.read('a');
    activeAccountStore.setState({ accountId: 'account-1' });
    expect(asSecond).toBe('');
    expect(texts.read('a')).toBe('Then rename it');
  });

  it('puts a text that did not go ahead of what is there, for the account that sent it', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'being written');
    const giveBack = texts.returning('a');
    activeAccountStore.setState({ accountId: 'account-2' });
    giveBack('did not go');
    const asSecond = texts.read('a');
    activeAccountStore.setState({ accountId: 'account-1' });
    expect(asSecond).toBe('');
    expect(texts.read('a')).toBe('did not go\nbeing written');
  });

  // What breaks this: a full storage keeping the first half of a message that
  // was sent whole, ready to be sent again after a reload.
  it('forgets the older copy of a text that storage had no room for', () => {
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'half');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    texts.write('a', 'half and the rest');
    texts.sending('a', 'half and the rest')();
    expect(storedTexts('oppenheimer.test.').read('a')).toBe('');
  });

  it('keeps the text in memory when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'still here');

    expect(texts.read('a')).toBe('still here');
  });
});
