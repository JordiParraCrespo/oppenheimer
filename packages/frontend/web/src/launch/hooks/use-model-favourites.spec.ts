import { activeAccountStore } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useModelFavourites } from './use-model-favourites';

activeAccountStore.setState({ accountId: 'account-1' });
afterEach(() => window.localStorage.clear());

/** Breaks if a star is only on screen: the next picker opened would not have it. */
it('keeps the stars for the next picker, in the order they were given', () => {
  const picker = renderHook(useModelFavourites);
  act(() => picker.result.current[1](['codex/b', 'claude/a']));
  expect(picker.result.current[0]).toEqual(['codex/b', 'claude/a']);
  expect(renderHook(useModelFavourites).result.current[0]).toEqual(['codex/b', 'claude/a']);
});
