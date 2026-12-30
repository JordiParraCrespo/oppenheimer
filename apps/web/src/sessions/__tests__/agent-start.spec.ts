import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchAgentStart } from '../session-terminal/lib/agent-start';

// What breaks this: a message typed into an agent that has drawn but still
// throws keys away, or one held for as long as a busy agent keeps writing.
describe('watchAgentStart', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('waits for the first glyph, and then for the screen to go still', () => {
    const started = vi.fn();
    const start = watchAgentStart(started);
    start.wrote();
    vi.advanceTimersByTime(60_000);
    expect(started).not.toHaveBeenCalled();

    start.drew();
    vi.advanceTimersByTime(400);
    start.wrote();
    vi.advanceTimersByTime(400);
    expect(started).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(started).toHaveBeenCalledTimes(1);
    start.wrote();
    vi.advanceTimersByTime(60_000);
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('does not wait on an agent that never stops writing', () => {
    const started = vi.fn();
    const start = watchAgentStart(started);
    start.drew();
    for (let at = 0; at < 3000; at += 100) {
      start.wrote();
      vi.advanceTimersByTime(100);
    }
    expect(started).toHaveBeenCalledTimes(1);
  });

  // What breaks this: a message typed into the question a CLI opens on, whose
  // Enter picks an answer nobody chose.
  it('waits out a question the agent opens on, however long it stands', () => {
    const started = vi.fn();
    let asking = true;
    const start = watchAgentStart(started, () => !asking);
    start.drew();
    vi.advanceTimersByTime(60_000);
    expect(started).not.toHaveBeenCalled();

    asking = false;
    start.wrote();
    vi.advanceTimersByTime(500);
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('starts soon after the answer, though the agent never goes still again', () => {
    const started = vi.fn();
    let asking = true;
    const start = watchAgentStart(started, () => !asking);
    start.drew();
    vi.advanceTimersByTime(60_000);
    asking = false;
    for (let at = 0; at < 3000; at += 100) {
      start.wrote();
      vi.advanceTimersByTime(100);
    }
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('says nothing once stopped', () => {
    const started = vi.fn();
    const start = watchAgentStart(started);
    start.drew();
    start.stop();
    vi.advanceTimersByTime(60_000);
    expect(started).not.toHaveBeenCalled();
  });
});
