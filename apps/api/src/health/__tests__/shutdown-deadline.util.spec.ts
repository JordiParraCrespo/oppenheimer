import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exitWhenShutdownStalls, SHUTDOWN_SIGNALS } from '../infrastructure/shutdown-deadline.util';

/**
 * A stop that something holds (a job that runs for hours) still ends, on its
 * own and before the container's supervisor kills it.
 */
describe('exitWhenShutdownStalls', () => {
  const listeners = new Map<string | symbol, () => void>();
  let exit: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    listeners.clear();
    // The signals themselves would reach the test runner.
    vi.spyOn(process, 'once').mockImplementation((signal, listener) => {
      listeners.set(signal, listener as () => void);
      return process;
    });
    exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(SHUTDOWN_SIGNALS)('says so and exits once the deadline after %s passes', (signal) => {
    const onStall = vi.fn();
    exitWhenShutdownStalls(onStall);
    vi.advanceTimersByTime(60_000);
    expect(exit).not.toHaveBeenCalled();

    listeners.get(signal)?.();
    vi.advanceTimersByTime(7_999);
    expect(exit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onStall).toHaveBeenCalledWith(8_000);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
