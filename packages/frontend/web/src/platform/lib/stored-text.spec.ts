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

  it('keeps the text in memory when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const texts = storedTexts('oppenheimer.test.');
    texts.write('a', 'still here');

    expect(texts.read('a')).toBe('still here');
  });
});
