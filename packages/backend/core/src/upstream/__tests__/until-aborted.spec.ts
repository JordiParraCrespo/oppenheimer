import { getEventListeners } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { untilAborted } from '../until-aborted';

/**
 * Several callers wait on one exchange. What breaks this: one of them giving up
 * and ending it for the rest, or waiting on after its own signal stopped it.
 */
describe('untilAborted', () => {
  it('answers what the work answers, or its failure', async () => {
    const { signal } = new AbortController();
    await expect(untilAborted(async () => 'rain', signal)).resolves.toBe('rain');
    await expect(untilAborted(() => Promise.reject(new Error('refused')), signal)).rejects.toThrow(
      'refused',
    );
  });

  it('stops one caller with its own reason, and the shared work goes on for the other', async () => {
    let finish = (_answer: string) => {};
    const shared = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const leaving = new AbortController();
    const left = untilAborted(() => shared, leaving.signal);
    const staying = untilAborted(() => shared, new AbortController().signal);
    leaving.abort(new Error('stopped by the person'));
    await expect(left).rejects.toThrow('stopped by the person');
    finish('rain');
    await expect(staying).resolves.toBe('rain');
  });

  // What breaks this: a turn that reads a hundred pages holding a listener for each.
  it('leaves nothing listening on a signal that never aborted', async () => {
    const { signal } = new AbortController();
    await untilAborted(async () => 'rain', signal);
    await vi.waitFor(() => expect(getEventListeners(signal, 'abort')).toHaveLength(0));
  });

  it('starts nothing for a signal that has already aborted', async () => {
    const work = vi.fn(async () => 'rain');
    await expect(untilAborted(work, AbortSignal.abort(new Error('late')))).rejects.toThrow('late');
    expect(work).not.toHaveBeenCalled();
  });
});
