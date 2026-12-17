import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dictation, DictationPhase } from '../hooks/use-dictation';
import { DictationMeter } from '../lib/dictation-meter';
import { DictationBar } from './dictation-bar';

/**
 * Escape drops a recording from the composer it replaced, in a session's
 * chat, New session and a bot's chat alike. The regressions this guards:
 * the press also reaching the screen's own Escape (a bot's turn stopped, a
 * session's agent interrupted) instead of only cancelling the recording, an
 * Escape meant for another field or an open menu cancelling it, and one in
 * the field being dictated into (a note beside its recorder) not cancelling.
 */

afterEach(cleanup);

function dictating(phase: DictationPhase) {
  const cancel = vi.fn();
  const dictation: Dictation = {
    available: true,
    recording: phase === 'recording',
    phase,
    problem: null,
    meter: new DictationMeter(),
    toggle: vi.fn(),
    stop: vi.fn(),
    finish: vi.fn(async () => true),
    cancel,
  };
  return { dictation, cancel };
}

function pressEscape(target: Element = document.body) {
  fireEvent.keyDown(target, { key: 'Escape' });
}

describe('DictationBar', () => {
  it('cancels the recording on Escape, and the screen behind never sees that press', () => {
    const { dictation, cancel } = dictating('recording');
    const screenEscape = vi.fn();
    window.addEventListener('keydown', screenEscape);
    render(<DictationBar dictation={dictation} />);

    pressEscape();
    window.removeEventListener('keydown', screenEscape);

    expect(cancel).toHaveBeenCalledOnce();
    expect(screenEscape).not.toHaveBeenCalled();
  });

  it('cancels while the microphone is still opening, not once the audio is being transcribed', () => {
    const waiting = dictating('waiting');
    const { unmount } = render(<DictationBar dictation={waiting.dictation} />);
    pressEscape();
    expect(waiting.cancel).toHaveBeenCalledOnce();
    unmount();

    const transcribing = dictating('transcribing');
    render(<DictationBar dictation={transcribing.dictation} />);
    pressEscape();
    expect(transcribing.cancel).not.toHaveBeenCalled();
  });

  it('cancels on an Escape pressed in the very field being dictated into', () => {
    const { dictation, cancel } = dictating('recording');
    render(
      <div data-slot="dictation-frame">
        <textarea aria-label="Note" />
        <DictationBar dictation={dictation} />
      </div>,
    );

    pressEscape(screen.getByRole('textbox', { name: 'Note' }));

    expect(cancel).toHaveBeenCalledOnce();
  });

  it('leaves an Escape pressed in another field, or with a menu open over the page, alone', () => {
    const { dictation, cancel } = dictating('recording');
    render(<DictationBar dictation={dictation} />);

    const search = document.createElement('input');
    document.body.append(search);
    pressEscape(search);
    search.remove();

    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    pressEscape();
    menu.remove();

    expect(cancel).not.toHaveBeenCalled();
  });
});
