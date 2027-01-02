import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addToBotDraft, botDraft, setBotDraft, subscribeBotDraftFocus } from '../lib/bot-drafts';

/** What breaks this: words started for the reader written over what they had typed, or twice. */
describe('addToBotDraft', () => {
  beforeEach(() => setBotDraft('bot-1', ''));

  it('fills an empty draft and asks for the focus', () => {
    const focus = vi.fn();
    const stop = subscribeBotDraftFocus(focus);
    addToBotDraft('bot-1', 'Set up a task: ');
    stop();
    expect(botDraft('bot-1')).toBe('Set up a task: ');
    expect(focus).toHaveBeenCalledWith('bot-1');
  });

  it('goes under what was typed, and only once', () => {
    setBotDraft('bot-1', 'Half a thought');
    addToBotDraft('bot-1', 'Set up a task: ');
    addToBotDraft('bot-1', 'Set up a task: ');
    expect(botDraft('bot-1')).toBe('Half a thought\nSet up a task: ');
  });
});
