import { accountStorage, activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useStoredBoolean } from './use-stored-boolean';

activeAccountStore.setState({ accountId: 'account-1' });
const KEY = 'test.stored-boolean';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

it('opens on what was chosen last, on or off', () => {
  const first = renderHook(() => useStoredBoolean(KEY));
  expect(first.result.current[0]).toBe(false);
  act(() => first.result.current[1](true));
  expect(first.result.current[0]).toBe(true);
  expect(renderHook(() => useStoredBoolean(KEY)).result.current[0]).toBe(true);

  act(() => first.result.current[1](false));
  expect(renderHook(() => useStoredBoolean(KEY)).result.current[0]).toBe(false);
});

it('holds the choice when storage refuses it', () => {
  vi.spyOn(accountStorage, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  const { result } = renderHook(() => useStoredBoolean(KEY));
  act(() => result.current[1](true));
  expect(result.current[0]).toBe(true);
});
