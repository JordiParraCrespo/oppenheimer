import { activeAccountStore } from '@oppenheimer/frontend-core';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMarkRead } from '../hooks/use-inbox-read';
import { inboxRead } from '../lib/inbox-read';

// Device-local state is the tab's account's, kept under `<user id>:<key>`.
activeAccountStore.setState({ accountId: 'account-1' });

/**
 * An item is read once the reading pane shows it. On a phone the pane is
 * hidden until an item is opened, so the first item, which the pane would
 * hold, stays unread there until the reader opens it; side by side, the pane
 * shows it at once.
 */

const viewport = (sideBySide: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: sideBySide, media: query }));

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('useMarkRead', () => {
  it('leaves the first item unread on a phone until it is opened', () => {
    viewport(false);
    const { rerender } = renderHook(({ opened }) => useMarkRead('approval:phone', opened), {
      initialProps: { opened: false },
    });
    expect(inboxRead.get().has('approval:phone')).toBe(false);

    rerender({ opened: true });
    expect(inboxRead.get().has('approval:phone')).toBe(true);
  });

  it('reads the item in the pane at once beside the list', () => {
    viewport(true);
    renderHook(() => useMarkRead('approval:wide', false));
    expect(inboxRead.get().has('approval:wide')).toBe(true);
  });

  it('marks nothing when the window is made wider over an item never opened', () => {
    viewport(false);
    const { rerender } = renderHook(() => useMarkRead('approval:resized', false));
    viewport(true);
    rerender();
    expect(inboxRead.get().has('approval:resized')).toBe(false);
  });
});

describe('inboxRead across accounts', () => {
  // Regression: the marks were held in one module-level set, so a tab that
  // switched account showed the previous account's marks and wrote them over
  // the next account's on its first mark.
  it('reads and writes each account’s own marks after a switch', () => {
    inboxRead.mark('approval:a');
    activeAccountStore.setState({ accountId: 'account-2' });
    inboxRead.mark('approval:b');

    expect([...inboxRead.get()]).toEqual(['approval:b']);
    activeAccountStore.setState({ accountId: 'account-1' });
    expect(inboxRead.get().has('approval:a')).toBe(true);
    expect(inboxRead.get().has('approval:b')).toBe(false);
  });
});
