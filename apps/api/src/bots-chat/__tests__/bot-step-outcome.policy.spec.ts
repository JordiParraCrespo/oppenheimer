import { describe, expect, it } from 'vitest';
import { failedBecause } from '../domain/messages/bot-step-outcome.policy';

/** What breaks this: a host's page of an error stored on a step and drawn as its one-line reason. */
describe('failedBecause', () => {
  it('keeps the first line of a reason, cut to fit under the call', () => {
    expect(failedBecause('\nno such folder\n  at exec.go:41').reason).toBe('no such folder');
    expect(failedBecause('x'.repeat(5_000)).reason?.length).toBeLessThanOrEqual(300);
  });
});
