import { Duration } from '@oppenheimer/backend-core';

/** The signals that stop the API: a container's stop, and Ctrl-C. */
export const SHUTDOWN_SIGNALS: NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];

/** Under the ten seconds `docker stop` allows before it kills. */
const SHUTDOWN_DEADLINE_MS = Duration.seconds(8).toMilliseconds();

/**
 * Exits the process when a stop outlasts its deadline. Closing a queue's
 * worker waits for the job it runs, and a bot's turn can run for hours: such a
 * job is cut and left to what picks up a dead worker's job.
 */
export function exitWhenShutdownStalls(
  onStall: (deadlineMs: number) => void,
  deadlineMs = SHUTDOWN_DEADLINE_MS,
): void {
  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      setTimeout(() => {
        onStall(deadlineMs);
        process.exit(1);
      }, deadlineMs).unref();
    });
  }
}
