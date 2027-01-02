import type { Job } from 'bullmq';

/** The name BullMQ gives the error that skips the remaining retries. */
const UNRECOVERABLE = 'UnrecoverableError';

/** What BullMQ gives a job that names no `attempts`. */
const ATTEMPTS_UNLESS_SET = 1;

const attemptsAllowed = (job: Job | undefined): number => job?.opts.attempts ?? ATTEMPTS_UNLESS_SET;

/** How often a failed job was tried. BullMQ may hand over a failure without its job: that one spent all it had. */
export const attemptsMadeBy = (job: Job | undefined): number =>
  job?.attemptsMade ?? attemptsAllowed(job);

/**
 * Whether a failure is the job's last: out of retries, or `UnrecoverableError`.
 * A failure BullMQ will still retry is not reported; the retry may pass, and
 * the one that does not is.
 */
export function isFinalFailure(job: Job | undefined, error: Error): boolean {
  return error?.name === UNRECOVERABLE || attemptsMadeBy(job) >= attemptsAllowed(job);
}
