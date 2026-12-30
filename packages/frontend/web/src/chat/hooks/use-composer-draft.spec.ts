import { unsavedInput } from '@oppenheimer/frontend-core';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useComposerDraft } from './use-composer-draft';

describe('useComposerDraft before a switch of account', () => {
  // Regression: a session's chat held its draft in state only, and a switch of
  // account (or Add another account, Sign in again) threw it away without asking.
  it('reports a draft written but not sent, and nothing once it is blank, sent or gone', () => {
    const { result, unmount } = renderHook(() => useComposerDraft());
    expect(unsavedInput.any()).toBe(false);

    act(() => result.current[1]('half a message'));
    expect(unsavedInput.any()).toBe(true);

    act(() => result.current[1]('  \n'));
    expect(unsavedInput.any()).toBe(false);

    act(() => result.current[1]('again'));
    unmount();
    expect(unsavedInput.any()).toBe(false);
  });
});
