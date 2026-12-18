import { unsavedInput } from '@oppenheimer/frontend-core';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ComposerEmojiBox } from './composer-emoji-box';

afterEach(cleanup);

function box(draft: string, kept?: boolean) {
  return (
    <ComposerEmojiBox draft={draft} setDraft={() => {}} kept={kept}>
      <textarea value={draft} readOnly />
    </ComposerEmojiBox>
  );
}

describe('ComposerEmojiBox before a switch of account', () => {
  // Regression: a session's chat held its draft in state only, and a switch of
  // account (or Add another account, Sign in again) threw it away without asking.
  it('reports a draft written but not sent, and nothing once it is empty or gone', () => {
    const { rerender, unmount } = render(box('half a message'));
    expect(unsavedInput.any()).toBe(true);

    rerender(box(''));
    expect(unsavedInput.any()).toBe(false);

    rerender(box('again'));
    unmount();
    expect(unsavedInput.any()).toBe(false);
  });

  it('does not ask for a draft the composer keeps per account, which comes back after a switch', () => {
    render(box('kept for later', true));
    expect(unsavedInput.any()).toBe(false);
  });

  it('counts whitespace alone as nothing written', () => {
    render(box('  \n'));
    expect(unsavedInput.any()).toBe(false);
  });
});
