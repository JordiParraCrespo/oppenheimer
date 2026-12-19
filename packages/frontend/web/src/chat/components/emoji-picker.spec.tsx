import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EmojiPicker } from './emoji-picker';

/**
 * The picker names the emoji pointed at inside itself. The regression this
 * guards: a native `title` tooltip per cell, which the browser draws past
 * the picker's edge, over the page beside it.
 */

afterEach(cleanup);

describe('EmojiPicker', () => {
  it("shows the pointed emoji's shortcode at its foot, and no cell has a native tooltip", async () => {
    const { container } = render(<EmojiPicker onPick={() => {}} />);
    // By label, not by role: a role query computes every cell's accessible
    // name on each retry, which over the whole grid starved a loaded CI run.
    const cell = await screen.findByLabelText(/zany face/, {}, { timeout: 5000 });
    expect(container.querySelector('[title^=":"]')).toBeNull();
    expect(screen.queryByText(':zany_face:')).toBeNull();

    fireEvent.pointerOver(cell);
    expect(screen.getByText(':zany_face:')).toBeTruthy();

    // The grid the cells scroll in: the box the pointer leaves.
    fireEvent.pointerLeave(cell.closest('section')?.parentElement as HTMLElement);
    expect(screen.queryByText(':zany_face:')).toBeNull();
    // The picker's emoji data loads lazily; past Vitest's 5s default, the 5s
    // wait above times out on a loaded machine before the test can.
  }, 15_000);
});
