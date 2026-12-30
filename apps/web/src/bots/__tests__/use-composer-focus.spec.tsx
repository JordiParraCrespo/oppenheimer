import { act, cleanup, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useComposerFocus } from '../bot-composer/hooks/use-composer-focus';
import { botDraft, botDrafts, fillBotDraft, setBotDraft } from '../lib/bot-drafts';

/**
 * The composer's field takes focus as its chat opens. What breaks this: a
 * phone's keyboard raised over the chat it opened to read; a suggestion that
 * fills the draft leaving the caret before its text, or taking focus into
 * another bot's composer.
 */

function Composer({ botId }: { botId: string }) {
  const field = useComposerFocus(botId);
  const draft = useSyncExternalStore(botDrafts.subscribe, () => botDraft(botId));
  return <textarea ref={field} value={draft} onChange={() => {}} />;
}

const field = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const nextFrame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setBotDraft('b1', '');
});

describe('useComposerFocus', () => {
  it('opens on the field with the caret after a kept draft', () => {
    setBotDraft('b1', 'half written');
    render(<Composer botId="b1" />);
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe('half written'.length);
  });

  it('on a phone waits for a fill, and takes only its own bot’s', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<Composer botId="b1" />);
    expect(document.activeElement).toBe(document.body);

    act(() => fillBotDraft('b2', 'for another bot'));
    await nextFrame();
    expect(document.activeElement).toBe(document.body);

    act(() => fillBotDraft('b1', 'Plan my week'));
    await nextFrame();
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe('Plan my week'.length);
  });
});
